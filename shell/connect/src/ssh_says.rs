//! Reads from what ssh prints why it failed. The text itself goes no further: a server or a program on the way can put anything in it.

use crate::{reason::Reason, ssh::Ended};

/// Why there was no first line of the bridge.
pub(crate) fn why_no_bridge(ended: &Ended, online: fn() -> bool) -> Reason {
    match ended.code {
        // 255 is ssh's own failure. Any other number comes from the server: the login worked and the command did not.
        Some(255) | None => why_ssh_failed(&ended.said, online),
        // There is no such program, or something else ran in its place and was content.
        Some(127 | 0) => Reason::NoDaychain,
        // It was killed, is being replaced, or the server is out of memory: all that passes.
        Some(_) => Reason::FactoryDown,
    }
}

pub(crate) fn why_ssh_failed(said: &str, online: fn() -> bool) -> Reason {
    let has = |words: &[&str]| words.iter().any(|w| said.contains(w));
    let line_down = has(&[
        "Could not resolve hostname",
        "timed out",
        "Connection refused",
        "No route to host",
        "Network is unreachable",
        "Host is down",
        "not responding",
    ]);
    let silent = || {
        if online() {
            Reason::ServerSilent
        } else {
            Reason::NoNetwork
        }
    };
    // Said of a road that goes through something else: that ended before the server itself was reached. All other text is then about
    // the server in between.
    if has(&["UNKNOWN port 65535"]) {
        return if line_down {
            silent()
        } else {
            Reason::BetweenRefused
        };
    }
    if has(&[
        "REMOTE HOST IDENTIFICATION HAS CHANGED",
        "has changed and you have requested strict checking",
    ]) {
        Reason::ServerKeyChanged
    } else if has(&["Host key verification failed"]) {
        Reason::ServerUnknown
    } else if has(&["Permission denied", "Too many authentication failures"]) {
        Reason::LoginRefused
    } else {
        silent()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn why(code: i32, said: &str) -> Reason {
        let ended = Ended {
            code: Some(code),
            said: said.into(),
        };
        why_no_bridge(&ended, || true)
    }

    /// The texts are those of ssh 10.6.
    #[test]
    fn each_failure_has_its_reason() {
        let changed = "@    WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!     @\nHost key for 203.0.113.7 has changed and you have requested strict checking.\r\nHost key verification failed.";
        let unknown = "No ED25519 host key is known for 203.0.113.7 and you have requested strict checking.\r\nHost key verification failed.";
        let between = "Connection closed by UNKNOWN port 65535";
        for (code, said, reason) in [
            (255, changed, Reason::ServerKeyChanged),
            (255, unknown, Reason::ServerUnknown),
            (255, "anna@203.0.113.7: Permission denied (publickey).", Reason::LoginRefused),
            (255, "Received disconnect from 203.0.113.7 port 22:2: Too many authentication failures", Reason::LoginRefused),
            (255, "ssh: Could not resolve hostname build-01: nodename nor servname provided, or not known", Reason::ServerSilent),
            (255, "ssh: connect to host 203.0.113.7 port 22: Connection refused", Reason::ServerSilent),
            (255, "ssh: connect to host 203.0.113.7 port 22: Operation timed out", Reason::ServerSilent),
            (255, "kex_exchange_identification: Connection closed by remote host", Reason::ServerSilent),
            (255, "Timeout, server 203.0.113.7 not responding.", Reason::ServerSilent),
            (255, "", Reason::ServerSilent),
            (255, between, Reason::BetweenRefused),
            (255, &format!("anna@gate: Permission denied (publickey).\r\n{between}"), Reason::BetweenRefused),
            (255, &format!("{unknown}\r\n{between}"), Reason::BetweenRefused),
            (255, &format!("{changed}\r\n{between}"), Reason::BetweenRefused),
            // The way is only down, and comes back by itself.
            (255, &format!("ssh: Could not resolve hostname gate\r\n{between}"), Reason::ServerSilent),
            (127, "sh: /opt/daychain/bin/daychain: No such file or directory", Reason::NoDaychain),
            (126, "sh: /opt/daychain/bin/daychain: Text file busy", Reason::FactoryDown),
            (1, "sh: fork: Cannot allocate memory", Reason::FactoryDown),
            (137, "Killed", Reason::FactoryDown),
            (0, "", Reason::NoDaychain),
        ] {
            assert_eq!(why(code, said), reason, "{code} {said}");
        }
    }

    #[test]
    fn without_a_network_it_is_this_computer_that_is_offline() {
        let no_name = "ssh: Could not resolve hostname build-01";
        assert_eq!(why_ssh_failed(no_name, || false), Reason::NoNetwork);
        let refused = "Permission denied (publickey).";
        assert_eq!(why_ssh_failed(refused, || false), Reason::LoginRefused);
    }
}
