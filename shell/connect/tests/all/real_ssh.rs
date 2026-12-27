//! This computer's own ssh against its own sshd, through a pipe or, for one test, a port of 127.0.0.1. Nothing in ~/.ssh is read and no key
//! of the person is used. Nobody can log in to these servers: what is proved is all that comes before it. The rest is in joined/.

use daychain_connect::Connections;
use serde_json::json;
use std::{
    fs,
    net::TcpListener,
    os::{fd::OwnedFd, unix::fs::PermissionsExt},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::Arc,
};

use crate::world::{json_of, App, World};

const SSH: &str = "/usr/bin/ssh";
const SSHD: &str = "/usr/sbin/sshd";

/// From now on this test's app starts the real ssh, which reads no settings but the file `config`.
pub fn only_these_settings(world: &World) {
    let config = world.path().join("config");
    let script = format!("#!/bin/sh\nexec {SSH} -F '{}' \"$@\"\n", config.display());
    let file = world.path().join("ssh");
    fs::write(&file, script).unwrap();
    fs::set_permissions(&file, fs::Permissions::from_mode(0o755)).unwrap();
}

struct Lab {
    world: World,
}

impl Lab {
    fn new() -> Option<Lab> {
        if !Path::new(SSH).exists() || !Path::new(SSHD).exists() {
            eprintln!("NOT TESTED: this computer has no ssh and sshd");
            return None;
        }
        let lab = Lab {
            world: World::new(),
        };
        for key in ["first", "second", "gate"] {
            let made = Command::new("/usr/bin/ssh-keygen")
                .args(["-q", "-t", "ed25519", "-N", "", "-C", "made up", "-f"])
                .arg(lab.at(key))
                .status();
            assert!(made.unwrap().success());
        }
        lab.shows("build", "first");
        lab.shows("gate", "gate");
        lab.settings("");
        only_these_settings(&lab.world);
        Some(lab)
    }

    fn at(&self, name: &str) -> PathBuf {
        self.world.path().join(name)
    }

    /// The server `name` has the key `key` from now on.
    fn shows(&self, name: &str, key: &str) {
        let config = format!(
            "HostKey {}\nAuthorizedKeysFile none\nPasswordAuthentication no\nKbdInteractiveAuthentication no\nUsePAM no\nPidFile none\nStrictModes no\n",
            self.at(key).display()
        );
        fs::write(self.at(&format!("{name}.sshd")), config).unwrap();
    }

    /// The person's own ssh settings. `more` stands before everything else, so it wins from the settings below it.
    fn settings(&self, more: &str) {
        let sshd = |name: &str| {
            format!(
                "ProxyCommand {SSHD} -i -f {}",
                self.at(&format!("{name}.sshd")).display()
            )
        };
        let config = format!(
            "{more}\nHost build\n  HostName 203.0.113.7\n  {}\nHost gate\n  HostName 203.0.113.8\n  {}\nHost closed\n  HostName 203.0.113.9\n  ProxyCommand /usr/bin/false\nHost behind\n  HostName 203.0.113.10\n  ProxyJump gate\nHost *\n  User anna\n  IdentityAgent none\n  IdentityFile none\n  IdentitiesOnly yes\n  UserKnownHostsFile {}\n",
            sshd("build"),
            sshd("gate"),
            self.at("known-to-the-person").display(),
        );
        fs::write(self.at("config"), config).unwrap();
    }

    fn open(&self) -> Arc<Connections> {
        let mut settings = self.world.settings(None);
        // Such a path has to survive the way through ssh's own reading.
        settings.folder = self.at("Day chain 100% \u{e9}");
        settings.limits.connect = std::time::Duration::from_secs(10);
        Connections::open(settings).unwrap()
    }

    fn public(&self, key: &str) -> String {
        fs::read_to_string(self.at(&format!("{key}.pub")))
            .unwrap()
            .trim_end_matches(" made up\n")
            .to_string()
    }

    fn fingerprint(&self, key: &str) -> String {
        let said = Command::new("/usr/bin/ssh-keygen")
            .arg("-lf")
            .arg(self.at(&format!("{key}.pub")))
            .output()
            .unwrap();
        String::from_utf8(said.stdout)
            .unwrap()
            .split(' ')
            .nth(1)
            .unwrap()
            .to_string()
    }
}

#[tokio::test]
async fn the_key_that_ssh_shows_is_the_servers_and_settings_do_not_change_the_check() {
    let Some(lab) = Lab::new() else { return };
    let app = lab.open();
    let step = app.start(json!({ "typed": "bob@build:2222" })).await;
    assert_eq!(
        json_of(&step),
        json!({ "step": "target", "server": "203.0.113.7", "login": "bob", "port": 2222, "through": "a command in your ssh settings" })
    );
    let step = app.start(json!({ "typed": "build" })).await;
    let step = app.reply(&step, json!({ "go": true })).await;
    let shown = json_of(&step);
    assert_eq!(
        shown,
        json!({ "step": "compare-key", "server": "build", "keyType": "ssh-ed25519", "fingerprint": lab.fingerprint("first") })
    );
    // The key was said yes to, so ssh gets as far as the login. No key of a person was offered.
    let step = app.reply(&step, json!({ "keyIsRight": true })).await;
    assert_eq!(
        json_of(&step),
        json!({ "step": "problem", "why": "login-refused" })
    );

    // Another key, and settings that try to make it a known one or to hide what ssh says.
    lab.shows("build", "second");
    let second = lab.public("second");
    let line = format!("203.0.113.7 {second}");
    for file in ["known-to-the-person", "known-to-all"] {
        fs::write(lab.at(file), format!("{line}\n")).unwrap();
    }
    let command = lab.at("known.sh");
    fs::write(&command, format!("#!/bin/sh\necho '{line}'\n")).unwrap();
    fs::set_permissions(&command, fs::Permissions::from_mode(0o755)).unwrap();
    let hostile = format!(
        "NoHostAuthenticationForProxyCommand yes\nNoHostAuthenticationForLocalhost yes\nStrictHostKeyChecking no\nKnownHostsCommand {}\nGlobalKnownHostsFile {}\nLogLevel QUIET\nUpdateHostKeys yes\nVerifyHostKeyDNS yes\nBatchMode no\nControlMaster auto\nControlPath {}\nRemoteCommand none\nPermitLocalCommand yes\nLocalCommand touch {}\nForwardAgent yes\n",
        command.display(),
        lab.at("known-to-all").display(),
        lab.at("control").display(),
        lab.at("local-command-ran").display(),
    );
    for settings in ["", hostile.as_str()] {
        lab.settings(settings);
        let step = app.reply(&step, json!({ "go": true })).await;
        assert_eq!(
            json_of(&step),
            json!({ "step": "problem", "why": "server-key-changed" }),
            "{settings}"
        );
    }
    assert!(!lab.at("control").exists() && !lab.at("local-command-ran").exists());
    // With the right key the reason stays the right one too, though the settings ask ssh to be quiet.
    lab.shows("build", "first");
    let again = app.reply(&step, json!({ "go": true })).await;
    assert_eq!(
        json_of(&again),
        json!({ "step": "problem", "why": "login-refused" })
    );
    // What stands between ends the road now. ssh prints nothing about that with the options for the bridge.
    let closed = "Host build\n  ProxyCommand /usr/bin/false\n".to_string() + &hostile;
    lab.settings(&closed);
    let again = app.reply(&step, json!({ "go": true })).await;
    assert_eq!(
        json_of(&again),
        json!({ "step": "problem", "why": "between-refused" })
    );
}

/// ssh can be told to compare no key at all for this computer itself. That is also where a tunnel to a server ends.
#[tokio::test]
async fn a_server_behind_a_tunnel_is_checked_whatever_the_settings_say() {
    let Some(lab) = Lab::new() else { return };
    let door = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = door.local_addr().unwrap().port();
    let config = lab.at("build.sshd");
    // Ends with this test's process.
    std::thread::spawn(move || {
        for caller in door.incoming().map_while(Result::ok) {
            let answers = OwnedFd::from(caller.try_clone().unwrap());
            let mut sshd = Command::new(SSHD)
                .args(["-i", "-f"])
                .arg(&config)
                .stdin(OwnedFd::from(caller))
                .stdout(answers)
                .stderr(Stdio::null())
                .spawn()
                .unwrap();
            std::thread::spawn(move || sshd.wait());
        }
    });
    let tunnel = format!("Host tunnel\n  HostName 127.0.0.1\n  Port {port}\n");
    let careless = format!("NoHostAuthenticationForLocalhost yes\n{tunnel}");
    let app = lab.open();
    lab.settings(&careless);
    let step = app.start(json!({ "typed": "tunnel" })).await;
    let step = app.reply(&step, json!({ "go": true })).await;
    let shown = json_of(&step);
    assert_eq!(shown["step"], "compare-key", "{shown}");
    assert_eq!(shown["fingerprint"], json!(lab.fingerprint("first")));
    let problem = |why| json!({ "step": "problem", "why": why });
    let step = app.reply(&step, json!({ "keyIsRight": true })).await;
    assert_eq!(json_of(&step), problem("login-refused"));
    lab.shows("build", "second");
    for settings in [&tunnel, &careless] {
        lab.settings(settings);
        let step = app.reply(&step, json!({ "go": true })).await;
        assert_eq!(json_of(&step), problem("server-key-changed"), "{settings}");
    }
}

#[tokio::test]
async fn what_is_in_between_is_told_apart_from_the_server() {
    let Some(lab) = Lab::new() else { return };
    let app = lab.open();
    for name in ["closed", "behind"] {
        let step = app.start(json!({ "typed": name })).await;
        let through = json_of(&step)["through"].clone();
        assert_eq!(
            through,
            if name == "behind" {
                "gate"
            } else {
                "a command in your ssh settings"
            }
        );
        let step = app.reply(&step, json!({ "go": true })).await;
        assert_eq!(
            json_of(&step),
            json!({ "step": "problem", "why": "between-refused" }),
            "{name}"
        );
    }
}
