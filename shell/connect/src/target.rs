//! Before and at the first contact with a server: where a name really goes, and which key the server shows.

use std::time::Duration;
use tokio::{io::AsyncReadExt, time::timeout};

use crate::{
    bridge::Way,
    names::one_line,
    reason::Reason,
    server_keys::{KeyCopy, NewKey, ServerKeys},
    ssh::{look_call, settings_call, Ssh},
    ssh_says::why_ssh_failed,
    typed::Target,
};

/// Where a name goes, as ssh reads it from the person's own settings.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Goes {
    pub server: String,
    pub login: String,
    pub port: u16,
    pub through: Option<String>,
    /// How ssh calls this server in a list of keys.
    pub known_as: String,
}

const SETTINGS: Duration = Duration::from_secs(10);

/// Contacts nobody. `None`: ssh cannot do anything with this name, or with the person's settings.
pub(crate) async fn goes(way: &Way, to: &Target) -> Option<Goes> {
    let mut ssh = Ssh::start(way, settings_call(&way.known, to)).ok()?;
    let (stdin, stdout) = ssh.pipes()?;
    drop(stdin);
    let mut said = String::new();
    let mut most = stdout.take(256 * 1024);
    let read = timeout(SETTINGS, most.read_to_string(&mut said)).await;
    read.ok()?.ok()?;
    if ssh.ended().await.code != Some(0) {
        return None;
    }
    read_settings(&said)
}

fn read_settings(said: &str) -> Option<Goes> {
    let of = |name: &str| {
        said.lines()
            .filter_map(|l| l.split_once(' '))
            .find(|(n, v)| *n == name && !v.is_empty() && *v != "none")
            .map(|(_, v)| one_line(v, 255))
    };
    // A jump host comes first in ssh as well. The text of a command can be long and holds things nobody should read out.
    let command = || of("proxycommand").map(|_| "a command in your ssh settings".to_string());
    let (server, port) = (of("hostname")?, of("port")?.parse().ok()?);
    let by_address = || match port {
        22 => server.clone(),
        _ => format!("[{server}]:{port}"),
    };
    Some(Goes {
        known_as: of("hostkeyalias").unwrap_or_else(by_address),
        login: of("user")?,
        through: of("proxyjump").or_else(command),
        server,
        port,
    })
}

/// What the first look found. The copy holds all keys that count for this attempt, the new one included.
pub(crate) struct Looked {
    pub copy: KeyCopy,
    /// `None`: the app knows this server already.
    pub new: Option<NewKey>,
}

/// Asks the server for its key. Nothing of ours is offered but the login's name, and nothing is remembered yet. `known_as` is what `goes`
/// says of it.
pub(crate) async fn look(
    way: &Way,
    keys: &ServerKeys,
    to: &Target,
    known_as: Option<&str>,
) -> Result<Looked, Reason> {
    let copy = keys.copy().map_err(|_| Reason::ServerUnknown)?;
    let mut ssh = Ssh::start(way, look_call(copy.file(), to)).map_err(|_| Reason::ServerSilent)?;
    let pipes = ssh.pipes();
    let ended = async {
        let (stdin, mut stdout) = pipes?;
        drop(stdin);
        let mut piece = [0; 1024];
        while stdout.read(&mut piece).await.ok()? > 0 {}
        Some(ssh.ended().await)
    };
    let Ok(Some(ended)) = timeout(way.limits.connect, ended).await else {
        return Err(why_ssh_failed("", way.online));
    };
    let new = copy.added().map_err(|_| Reason::ServerUnknown)?;
    if new.is_some() {
        return Ok(Looked { copy, new });
    }
    match why_ssh_failed(&ended.said, way.online) {
        // ssh got as far as the login, which was not allowed to succeed.
        Reason::LoginRefused => {}
        _ if ended.code == Some(0) => {}
        why => return Err(why),
    }
    // That should mean that the key fits a known one. A setting that let it pass uncompared does not make a server known.
    if known_as.is_some_and(|name| copy.knows(name)) {
        Ok(Looked { copy, new })
    } else {
        Err(Reason::ServerUnknown)
    }
}

/// With the contract's options ssh does not say whether the server refused or something on the way to it. So when there is something in
/// between, the server is asked for its key once more, by a call that does say it.
pub(crate) async fn who_refused(way: &Way, to: &Target, why: Reason) -> Reason {
    let Some(goes) = goes(way, to).await.filter(|goes| goes.through.is_some()) else {
        return why;
    };
    let keys = ServerKeys::new(way.known.clone());
    match look(way, &keys, to, Some(&goes.known_as)).await {
        Err(Reason::BetweenRefused) => Reason::BetweenRefused,
        _ => why,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn settings_are_read_as_ssh_prints_them() {
        let said = "host build-01\nuser root\nhostname 203.0.113.7\nport 2222\nproxyusefdpass no\nproxyjump gate.example.com\n";
        let goes = read_settings(said).unwrap();
        assert_eq!(
            (goes.server.as_str(), goes.login.as_str(), goes.port),
            ("203.0.113.7", "root", 2222)
        );
        assert_eq!(goes.through.as_deref(), Some("gate.example.com"));
        assert_eq!(goes.known_as, "[203.0.113.7]:2222");
        let plain = "user anna\nhostname build-01\nport 22\nproxycommand none\n";
        assert_eq!(read_settings(plain).unwrap().through, None);
        assert_eq!(read_settings(plain).unwrap().known_as, "build-01");
        let alias = format!("{plain}hostkeyalias mine\n");
        assert_eq!(read_settings(&alias).unwrap().known_as, "mine");
        let command =
            "user anna\nhostname build-01\nport 22\nproxycommand nc --key made-up %h %p\n";
        let through = read_settings(command).unwrap().through.unwrap();
        assert_eq!(through, "a command in your ssh settings");
        assert_eq!(read_settings("user anna\n"), None);
    }
}
