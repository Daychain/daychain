//! From the code that `server:install` shows to a factory on the screen.

use daychain_connect::Connections;
use serde_json::json;

use super::lab::{body, text, Lab};
use crate::world::{json_of, App, World};

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "needs Bun and DAYCHAIN_LINUX"]
async fn a_factory_is_added_with_what_the_installation_shows() {
    let lab = Lab::empty();
    lab.install("one", "Shop");
    // What a server may print before and after a login. None of it is a reason and none of it is shown.
    lab.listen(json!({
        "name": "build", "keys": ["ecdsa", "ed25519", "rsa"], "shorts": ["one"],
        "banner": "Permission denied to strangers. Sessions are timed out after an hour.\n",
        "prints": "Welcome! 3 updates.\nMac password: \n",
    }));
    lab.settings("");
    let shown = lab.does(json!({ "do": "invite", "short": "one" }));
    let app = lab.open();

    let step = app.start(json!({ "typed": "build" })).await;
    let target = json_of(&step);
    assert_eq!(
        (&target["step"], &target["server"], &target["through"]),
        (&json!("target"), &json!("127.0.0.1"), &json!(null))
    );
    assert!(!lab.log("build").contains("userauth"), "nobody was asked");

    // The first look: the key is shown, and none of ours was offered.
    let step = app.reply(&step, json!({ "go": true })).await;
    let compare = json_of(&step);
    assert_eq!(compare["step"], "compare-key", "{compare}");
    let line = json!({ "type": compare["keyType"], "fingerprint": compare["fingerprint"] });
    let printed = shown["serverKeys"].as_array().unwrap();
    assert_eq!(printed.len(), 3);
    assert!(printed.contains(&line), "{line} is not in {printed:?}");
    let log = lab.log("build");
    assert!(log.contains("method none"), "{log}");
    assert!(!log.contains("method publickey") && !log.contains("Accepted"));
    assert!(!lab.world.app().join("servers").exists());

    // After the yes our key is used, and the factory has to prove itself before it gets anything.
    let step = app.reply(&step, json!({ "keyIsRight": true })).await;
    assert_eq!(
        json_of(&step),
        json!({ "step": "code", "factoryName": "Shop" })
    );
    assert!(lab.log("build").contains("Accepted publickey"));
    let heard = lab.heard("one");
    assert!(heard.iter().all(|h| h["call"] == "POST /api/identity"));

    let step = app.reply(&step, json!({ "code": "AAAA-AAAA-AAAA" })).await;
    assert_eq!(json_of(&step)["why"], "code-ended", "there is no such code");
    let code = text(&shown, "code");
    let wrong = code[..5].to_string() + "AAAA-AAAA";
    let step = app.reply(&step, json!({ "code": wrong })).await;
    assert_eq!(json_of(&step)["why"], "wrong-code");
    let typed = code.to_lowercase().replace('-', " ");
    let done = json_of(&app.reply(&step, json!({ "code": typed })).await);
    assert_eq!(done["step"], "done", "{done}");
    let id = serde_json::from_value(done["connection"].clone()).unwrap();
    app.ready(&id).await;
    let view = serde_json::to_value(app.view(&id)).unwrap();
    assert_eq!(
        (&view["name"], &view["where"], &view["me"]["name"]),
        (&json!("Shop"), &json!("build"), &json!("anna"))
    );
    let there = body(&app.ask(&id, "GET", "/api/workstreams", None).await);
    assert_eq!(there[0]["id"], "demo", "today's service has answered");

    // The code has worked once. A second device gets nothing with it.
    let mut settings = lab.world.settings(None);
    settings.folder = lab.world.path().join("another app");
    settings.limits = daychain_connect::Limits::default();
    let other = Connections::open(settings).unwrap();
    let mut step = other.start(json!({ "typed": "build" })).await;
    for reply in [
        json!({ "go": true }),
        json!({ "keyIsRight": true }),
        json!({ "code": code }),
    ] {
        step = other.reply(&step, reply).await;
    }
    assert_eq!(json_of(&step)["why"], "code-ended");
}

/// Whoever has the key of a person can start the bridge there and nothing else, also not with words of their own.
#[test]
#[ignore = "needs Bun and DAYCHAIN_LINUX"]
fn a_login_of_the_test_gives_no_shell() {
    let (lab, _) = Lab::new();
    let world: &World = &lab.world;
    let ssh = |words: &[&str]| {
        let mut command = std::process::Command::new(world.path().join("ssh"));
        command.args(["-o", "StrictHostKeyChecking=accept-new", "-T"]);
        let done = command.args(words).stdin(std::process::Stdio::null());
        let done = done.output().unwrap();
        (
            done.status.code(),
            String::from_utf8_lossy(&done.stdout).into_owned(),
        )
    };
    for words in [
        &["build"][..],
        &["build", "id"],
        &["build", "/opt/daychain/bin/daychain bridge --list; id"],
        &["build", "/opt/daychain/bin/daychain bridge --factory two"],
    ] {
        assert_eq!(ssh(words), (Some(1), String::new()), "{words:?}");
    }
    let (code, said) = ssh(&["build", "/opt/daychain/bin/daychain bridge --list"]);
    assert!(code == Some(0) && said.contains("DAYCHAIN-BRIDGE"));
    // Forwarded to itself, that server would say hello.
    let itself = format!("127.0.0.1:{}", lab.port("build").unwrap());
    assert!(!ssh(&["-W", &itself, "build"]).1.contains("SSH-"));
}
