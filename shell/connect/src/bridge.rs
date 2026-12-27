//! The road over SSH: one ssh that runs `daychain bridge` on the server, and the channels through it.

use bytes::BytesMut;
use serde::Deserialize;
use std::{io, path::PathBuf, sync::Arc};
use tokio::{
    io::{AsyncRead, AsyncReadExt},
    process::{ChildStdin, ChildStdout},
    task::JoinHandle,
    time::{timeout, Instant},
};

use crate::{
    channels::{Channel, Channels, Stop},
    limits::Limits,
    names::{one_line, NAME},
    reason::Reason,
    road::Over,
    ssh::{ssh_call, Ssh},
    ssh_says::{why_no_bridge, why_ssh_failed},
    target::who_refused,
    tls::Checks,
    typed::{is_factory_name, Target},
};

/// The system's ssh and what this app gives it.
#[derive(Clone)]
pub(crate) struct Way {
    pub ssh: PathBuf,
    /// The file of server keys that counts.
    pub known: PathBuf,
    pub online: fn() -> bool,
    /// For a factory that has an address.
    pub checks: Checks,
    /// This bridge carries one large file: the server is held up when this side cannot keep up.
    pub waits: bool,
    pub limits: Limits,
}

impl Way {
    /// After a try from `began` on that nobody answered. When it had used up its time, the next one gets twice as much.
    pub fn unanswered(&mut self, began: Instant) {
        let connect = &mut self.limits.connect;
        if began.elapsed() >= *connect {
            *connect = (*connect * 2).min(self.limits.longest_connect);
        }
    }
}

/// What the bridge says about a door.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, serde::Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Door {
    Open,
    NotRunning,
    Updating,
    NotAllowed,
}

impl Door {
    pub(crate) fn open(self) -> Result<(), Reason> {
        match self {
            Door::Open => Ok(()),
            Door::NotRunning => Err(Reason::FactoryDown),
            Door::Updating => Err(Reason::FactoryUpdating),
            Door::NotAllowed => Err(Reason::LoginNotAllowed),
        }
    }
}

/// A factory in the list of a server.
#[derive(Clone, Debug, PartialEq, Deserialize, serde::Serialize)]
pub struct Listed {
    pub short: String,
    pub name: String,
    pub can: Door,
}

pub(crate) const MARK: &[u8] = b"\nDAYCHAIN-BRIDGE ";
/// The most that is read up to the end of the first line. A login may print something before it.
const GREETING: usize = 64 * 1024;

/// Which factories a server has.
pub(crate) async fn list(way: &Way, to: &Target) -> Result<Vec<Listed>, Reason> {
    #[derive(Deserialize)]
    struct Hello {
        factories: Vec<Listed>,
    }
    let started = start(way, to, None).await?;
    let hello: Hello = said(&started.hello)?;
    let mut found = hello.factories;
    // No other name goes into a command on that server.
    found.retain(|f| is_factory_name(&f.short));
    for factory in &mut found {
        factory.name = one_line(&factory.name, NAME);
        if factory.name.is_empty() {
            factory.name = factory.short.clone();
        }
    }
    if found.is_empty() {
        return Err(Reason::NoDaychain);
    }
    Ok(found)
}

/// Reaches one factory. `over` hears why, when the road ends later.
pub(crate) async fn reach(
    way: &Way,
    to: &Target,
    factory: &str,
    over: Over,
) -> Result<Bridge, Reason> {
    #[derive(Deserialize)]
    struct Hello {
        short: String,
        can: Door,
    }
    let started = start(way, to, Some(factory)).await?;
    let hello: Hello = said(&started.hello)?;
    if hello.short != factory {
        return Err(Reason::NoDaychain);
    }
    hello.can.open()?;
    Ok(Bridge::over(started, way.clone(), over))
}

fn said<'a, T: Deserialize<'a>>(hello: &'a str) -> Result<T, Reason> {
    #[derive(Deserialize)]
    struct Version {
        v: u32,
    }
    let version: Version = serde_json::from_str(hello).map_err(|_| Reason::NoDaychain)?;
    if version.v != 1 {
        return Err(Reason::AppTooOld);
    }
    serde_json::from_str(hello).map_err(|_| Reason::NoDaychain)
}

struct Started {
    ssh: Ssh,
    stdin: ChildStdin,
    stdout: ChildStdout,
    hello: String,
    after: BytesMut,
}

async fn start(way: &Way, to: &Target, factory: Option<&str>) -> Result<Started, Reason> {
    let words = ssh_call(&way.known, to, factory);
    let mut ssh = Ssh::start(way, words).map_err(|_| Reason::ServerSilent)?;
    let (stdin, mut stdout) = ssh.pipes().ok_or(Reason::ServerSilent)?;
    match timeout(way.limits.connect, greeting(&mut stdout)).await {
        Ok(Ok(Some((hello, after)))) => Ok(Started {
            ssh,
            stdin,
            stdout,
            hello,
            after,
        }),
        // 64 KB of something else.
        Ok(Ok(None)) => Err(Reason::NoDaychain),
        Ok(Err(_)) => {
            let ended = ssh.ended().await;
            let why = why_no_bridge(&ended, way.online);
            Err(match why {
                Reason::LoginRefused | Reason::ServerUnknown | Reason::ServerKeyChanged => {
                    who_refused(way, to, why).await
                }
                Reason::ServerSilent if ended.said.trim().is_empty() => {
                    who_refused(way, to, why).await
                }
                _ => why,
            })
        }
        Err(_) if (way.online)() => Err(Reason::ServerSilent),
        Err(_) => Err(Reason::NoNetwork),
    }
}

/// The JSON of the first line, and what came after that line.
pub(crate) async fn greeting(
    from: &mut (impl AsyncRead + Unpin),
) -> io::Result<Option<(String, BytesMut)>> {
    let mut held = BytesMut::new();
    let mut looked = 0;
    loop {
        if let Some(mark) = position(&held[looked..], MARK) {
            let begin = looked + mark + MARK.len();
            if let Some(end) = held[begin..].iter().position(|b| *b == b'\n') {
                let line = held.split_to(begin + end + 1);
                let hello = String::from_utf8_lossy(&line[begin..begin + end]).into_owned();
                return Ok(Some((hello, held)));
            }
            looked += mark;
        } else {
            looked = held.len().saturating_sub(MARK.len() - 1);
        }
        if held.len() > GREETING {
            return Ok(None);
        }
        if from.read_buf(&mut held).await? == 0 {
            return Err(io::ErrorKind::UnexpectedEof.into());
        }
    }
}

fn position(within: &[u8], wanted: &[u8]) -> Option<usize> {
    within.windows(wanted.len()).position(|w| w == wanted)
}

pub(crate) struct Bridge {
    channels: Arc<Channels>,
    carrying: [JoinHandle<()>; 2],
}

impl Bridge {
    fn over(started: Started, way: Way, over: Over) -> Bridge {
        let channels = Arc::<Channels>::default();
        let out = {
            let channels = channels.clone();
            tokio::spawn(async move { channels.write_to(started.stdin).await })
        };
        let into = {
            let channels = channels.clone();
            tokio::spawn(async move {
                let mut ssh = started.ssh;
                let most = way.limits.answer_bytes + 1024 * 1024;
                let stop = channels
                    .read_from(started.stdout, started.after, most, way.waits)
                    .await;
                // The reason first, so whoever finds a channel closed can read it.
                over.set(match stop {
                    Stop::TooMuch => Reason::TooMuchData,
                    Stop::NotAFrame => Reason::FactoryDown,
                    Stop::Closed => {
                        let ended = ssh.ended().await;
                        match ended.code {
                            Some(255) | None => why_ssh_failed(&ended.said, way.online),
                            // The login still works. The bridge itself stopped.
                            Some(_) => Reason::FactoryDown,
                        }
                    }
                });
                channels.close();
            })
        };
        Bridge {
            channels,
            carrying: [out, into],
        }
    }

    pub fn open(&self) -> io::Result<Channel> {
        self.channels.open()
    }
}

impl Drop for Bridge {
    fn drop(&mut self) {
        // With them go both ends of the pipe and ssh itself.
        self.carrying.iter().for_each(JoinHandle::abort);
        self.channels.close();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn the_first_line_is_found_however_it_is_cut() {
        let printed = b"Welcome!\r\nMac password: \nDAYCHAIN-BRIDGE {\"v\":1}\nrest";
        for size in 1..printed.len() {
            let (mut to, mut from) = tokio::io::duplex(16);
            tokio::spawn(async move {
                use tokio::io::AsyncWriteExt;
                for piece in printed.chunks(size) {
                    to.write_all(piece).await.unwrap();
                }
            });
            let (hello, mut after) = greeting(&mut from).await.unwrap().unwrap();
            assert_eq!(hello, "{\"v\":1}", "in pieces of {size}");
            while from.read_buf(&mut after).await.unwrap() > 0 {}
            assert_eq!(&after[..], b"rest", "in pieces of {size}");
        }
    }

    #[tokio::test]
    async fn a_login_that_prints_without_end_is_given_up() {
        let mut endless = tokio::io::repeat(b'x');
        assert!(greeting(&mut endless).await.unwrap().is_none());
        let mut nothing = tokio::io::empty();
        assert!(greeting(&mut nothing).await.is_err());
    }

    #[test]
    fn another_version_and_no_json_are_told_apart() {
        #[derive(Debug, Deserialize)]
        struct Any {}
        assert_eq!(
            said::<Any>("{\"v\":2,\"new\":true}").unwrap_err(),
            Reason::AppTooOld
        );
        assert_eq!(said::<Any>("{}").unwrap_err(), Reason::NoDaychain);
        assert_eq!(
            said::<Any>("Mac password:").unwrap_err(),
            Reason::NoDaychain
        );
        assert!(said::<Any>("{\"v\":1}").is_ok());
    }
}
