//! Starts the system's ssh with the contract's options, and ends it again.

use std::{ffi::OsString, io, path::Path, process::Stdio, time::Duration};
use tokio::{
    io::{AsyncRead, AsyncReadExt},
    process::{Child, ChildStdin, ChildStdout, Command},
    task::JoinHandle,
    time::timeout,
};

use crate::{bridge::Way, typed::Target};

/// Fixed, so nothing on the server's search path can take its place.
pub const SERVER_COMMAND: &str = "/opt/daychain/bin/daychain";

/// The options of the contract. `known` is the file of server keys that counts, and the only one.
pub fn ssh_words(known: &Path) -> Vec<OsString> {
    // ssh splits this one at spaces and fills in "%" words, so it is quoted and "%" is doubled.
    let known = known.to_string_lossy().replace('%', "%%");
    let options = [
        "IgnoreUnknown=*",
        "BatchMode=yes",
        "StrictHostKeyChecking=yes",
        &format!("UserKnownHostsFile=\"{known}\""),
        "GlobalKnownHostsFile=/dev/null",
        "KnownHostsCommand=none",
        "NoHostAuthenticationForLocalhost=no",
        "NoHostAuthenticationForProxyCommand=no",
        "CheckHostIP=no",
        "UpdateHostKeys=no",
        "VerifyHostKeyDNS=no",
        "ClearAllForwardings=yes",
        "ForwardAgent=no",
        "GSSAPIDelegateCredentials=no",
        "AddKeysToAgent=no",
        "ForwardX11=no",
        "Tunnel=no",
        "PermitLocalCommand=no",
        "RemoteCommand=none",
        "SessionType=default",
        "ControlMaster=no",
        "ControlPath=none",
        "ForkAfterAuthentication=no",
        "StdinNull=no",
        "ConnectTimeout=10",
        "ServerAliveInterval=15",
        "ServerAliveCountMax=3",
        "LogLevel=ERROR",
    ];
    let mut words = vec!["-T".into()];
    words.extend(options.iter().flat_map(|o| ["-o".into(), (*o).into()]));
    words
}

/// The contract's ten seconds, unless this line has shown that it needs longer. Of each option ssh takes the first value it is
/// given, so this stands before all others.
fn first_words(connect: Duration) -> Vec<OsString> {
    if connect <= Duration::from_secs(10) {
        return vec![];
    }
    let longer = format!("ConnectTimeout={}", connect.as_secs());
    vec!["-o".into(), longer.into()]
}

/// Everything after the name of the program. `factory` is the one to reach; `None` asks which there are.
pub fn ssh_call(known: &Path, to: &Target, factory: Option<&str>) -> Vec<OsString> {
    let ask = factory.map_or("--list".into(), |short| format!("--factory {short}"));
    let mut words = ssh_words(known);
    words.extend(ending(to, Some(&format!("{SERVER_COMMAND} bridge {ask}"))));
    words
}

/// The first contact with a server: it writes the server's key into `known` when that file has none for it, and gives no key of
/// ours. These come before the contract's options, because the first value counts.
pub(crate) fn look_call(known: &Path, to: &Target) -> Vec<OsString> {
    let first = [
        "StrictHostKeyChecking=accept-new",
        "HashKnownHosts=no",
        "PreferredAuthentications=none",
        "PubkeyAuthentication=no",
        // From here on ssh also says when the road ended before the server was reached.
        "LogLevel=INFO",
    ];
    let mut words: Vec<OsString> = vec![];
    words.extend(first.iter().flat_map(|o| ["-o".into(), (*o).into()]));
    words.extend(ssh_words(known));
    // Some servers let a login in without a key. Then this is what runs there, and it does nothing.
    words.extend(ending(to, Some("true")));
    words
}

/// Asks ssh how it reads the person's own settings. This contacts nobody.
pub(crate) fn settings_call(known: &Path, to: &Target) -> Vec<OsString> {
    let mut words = vec!["-G".into()];
    words.extend(ssh_words(known));
    words.extend(ending(to, None));
    words
}

fn ending(to: &Target, command: Option<&str>) -> Vec<OsString> {
    let mut words: Vec<OsString> = vec![];
    if let Some(user) = to.user() {
        words.extend(["-l".into(), user.into()]);
    }
    if let Some(port) = to.port() {
        words.extend(["-p".into(), port.to_string().into()]);
    }
    words.extend(["--".into(), to.host().into()]);
    words.extend(command.map(Into::into));
    words
}

/// All that ssh gets to know of this app's environment.
const PASSED_ON: [&str; 6] = ["HOME", "USER", "LOGNAME", "PATH", "SSH_AUTH_SOCK", "TMPDIR"];

/// A running ssh. When this goes, ssh goes, and with it what it started to get there.
pub(crate) struct Ssh {
    child: Child,
    said: Option<JoinHandle<String>>,
}

/// How ssh ended, and what it printed about it. The text is only compared with known sentences and never passed on.
pub(crate) struct Ended {
    pub code: Option<i32>,
    pub said: String,
}

impl Ssh {
    pub fn start(way: &Way, words: Vec<OsString>) -> io::Result<Ssh> {
        let mut command = Command::new(&way.ssh);
        command
            .args(first_words(way.limits.connect))
            .args(words)
            .env_clear()
            .envs(
                PASSED_ON
                    .iter()
                    .filter_map(|n| Some((n, std::env::var_os(n)?))),
            )
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);
        // A session of its own: no terminal on which something below ssh could ask a question, and one group to end.
        // SAFETY: setsid is one of the few calls that are allowed between fork and exec.
        unsafe {
            command.pre_exec(|| match libc::setsid() {
                -1 => Err(io::Error::last_os_error()),
                _ => Ok(()),
            });
        }
        let mut child = command.spawn()?;
        let said = child.stderr.take().map(|e| tokio::spawn(last_words(e)));
        Ok(Ssh { child, said })
    }

    pub fn pipes(&mut self) -> Option<(ChildStdin, ChildStdout)> {
        Some((self.child.stdin.take()?, self.child.stdout.take()?))
    }

    /// Waits until ssh is gone. One that closed its output and stays gets a second, and is then ended.
    pub async fn ended(&mut self) -> Ended {
        let code = match timeout(Duration::from_secs(1), self.child.wait()).await {
            Ok(Ok(status)) => status.code(),
            _ => {
                self.end();
                None
            }
        };
        let said = match self.said.take() {
            // Something that ssh started may still hold its error output.
            Some(said) => timeout(Duration::from_millis(300), said).await,
            None => Ok(Ok(String::new())),
        };
        Ended {
            code,
            said: said.ok().and_then(Result::ok).unwrap_or_default(),
        }
    }

    fn end(&mut self) {
        // Only while it was not waited for, so the number cannot belong to something else by now.
        if let Some(pid) = self.child.id().and_then(|p| libc::pid_t::try_from(p).ok()) {
            // SAFETY: a plain system call, to the group that `start` made.
            unsafe { libc::kill(-pid, libc::SIGTERM) };
        }
    }
}

impl Drop for Ssh {
    fn drop(&mut self) {
        self.end();
    }
}

const KEPT: usize = 16 * 1024;

async fn last_words(mut from: impl AsyncRead + Unpin) -> String {
    let (mut kept, mut piece) = (vec![], [0; 1024]);
    while let Ok(n) = from.read(&mut piece).await {
        if n == 0 {
            break;
        }
        kept.extend_from_slice(&piece[..n]);
        if kept.len() > 2 * KEPT {
            kept.drain(..KEPT);
        }
    }
    String::from_utf8_lossy(&kept).into_owned()
}
