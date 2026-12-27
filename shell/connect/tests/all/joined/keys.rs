//! Servers that show another key, that do not take ours, and that are reached through another one.

use serde_json::json;
use std::fs;

use super::lab::{numbers, on_screen, tell, text, Lab};
use crate::world::{for_ms, json_of, until, App};

/// How often somebody called since the last time.
fn called(lab: &Lab, name: &str) -> usize {
    lab.log(name).matches("Connection from").count()
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "needs Bun and DAYCHAIN_LINUX"]
async fn a_changed_key_and_a_refused_one_stop_it_without_more_tries() {
    let (lab, code) = Lab::new();
    let (app, id, _) = on_screen(&lab, &text(&code, "code")).await;

    lab.hush();
    lab.log("build");
    lab.listen(json!({ "name": "build", "keys": ["ed25519-new"], "shorts": ["one"] }));
    app.is(&id, "stopped", "server-key-changed").await;
    for_ms(3_000).await;
    let log = lab.log("build");
    assert_eq!(
        log.matches("Connection from").count(),
        2,
        "one is the lab's own, to see that it listens: {log}"
    );
    assert!(!log.contains("userauth"), "not even our name was told");

    // The old key is back, and a person says: try again.
    lab.hush();
    lab.listen(json!({ "name": "build", "keys": ["ed25519"], "shorts": ["one"] }));
    app.try_now(&id).unwrap();
    app.ready(&id).await;

    // The key of this computer is taken away.
    lab.hush();
    lab.log("build");
    lab.listen(
        json!({ "name": "build", "keys": ["ed25519"], "shorts": ["one"], "person": "stranger" }),
    );
    app.is(&id, "stopped", "login-refused").await;
    for_ms(3_000).await;
    assert_eq!(called(&lab, "build"), 2, "one is the lab's own");
    lab.hush();
    lab.listen(json!({ "name": "build", "keys": ["ed25519"], "shorts": ["one"] }));
    app.try_now(&id).unwrap();
    app.ready(&id).await;

    // Another kind of key beside the known one is no news. Alone it counts as changed: ssh knows this server by the other one.
    lab.hush();
    lab.listen(json!({ "name": "build", "keys": ["rsa", "ed25519"], "shorts": ["one"] }));
    app.ready(&id).await;
    lab.hush();
    lab.listen(json!({ "name": "build", "keys": ["rsa"], "shorts": ["one"] }));
    app.is(&id, "stopped", "server-key-changed").await;

    // The app lost its list of keys. A person compares this one, and the sign-in is still good.
    fs::remove_file(lab.world.app().join("servers")).unwrap();
    app.try_now(&id).unwrap();
    app.is(&id, "stopped", "server-unknown").await;
    let step = app.start(json!({ "again": id })).await;
    let now = json_of(&step);
    assert_eq!(
        (&now["step"], &now["keyType"]),
        (&json!("compare-key"), &json!("ssh-rsa"))
    );
    let done = app.reply(&step, json!({ "keyIsRight": true })).await;
    assert_eq!(json_of(&done), json!({ "step": "done", "connection": id }));
    app.ready(&id).await;

    // The server was set up anew. Only removing and adding again gets past that, and it begins with comparing.
    lab.hush();
    lab.listen(json!({ "name": "build", "keys": ["ed25519-new"], "shorts": ["one"] }));
    app.is(&id, "stopped", "server-key-changed").await;
    assert!(!app.remove(&id).await.unwrap().signed_out_there);
    let shown = lab.does(json!({ "do": "invite", "short": "one" }));
    let step = app.start(json!({ "typed": "build" })).await;
    let step = app.reply(&step, json!({ "go": true })).await;
    let now = json_of(&step);
    assert_eq!(now["step"], "compare-key");
    assert_eq!(now["fingerprint"], shown["serverKeys"][0]["fingerprint"]);
    app.add_cancel(&step.attempt);
    let id = app.add("build", &text(&shown, "code")).await;
    app.ready(&id).await;
}

/// This server allows no forwarding, so the way is one that a person makes with a command of their own: a login on the gate gets a pipe to it.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "needs Bun and DAYCHAIN_LINUX"]
async fn through_another_server() {
    let (lab, _) = Lab::new();
    let code = lab.does(json!({ "do": "invite", "short": "one" }));
    lab.listen(json!({ "name": "gate", "keys": ["ed25519-gate"], "to": "build" }));
    let config = lab.world.path().join("config");
    let port = |name| lab.port(name).unwrap();
    let to_build = format!("  HostName 127.0.0.1\n  Port {}\n", port("build"));
    lab.settings(&format!(
        "Host behind\n{to_build}  ProxyCommand /usr/bin/ssh -F '{}' gate\nHost jump\n{to_build}  ProxyJump gate\n",
        config.display()
    ));
    let app = lab.open();
    let problem = |why| json!({ "step": "problem", "why": why });

    // Its key is the person's own business, and they have not said yes to it. Nobody is asked, and it is not called the server's fault.
    let step = app.start(json!({ "typed": "behind" })).await;
    assert_eq!(json_of(&step)["through"], "a command in your ssh settings");
    let first = app.reply(&step, json!({ "go": true })).await;
    assert_eq!(json_of(&first), problem("between-refused"));

    let gate = fs::read_to_string(lab.file("ed25519-gate.pub")).unwrap();
    let known = format!("[127.0.0.1]:{} {gate}", port("gate"));
    fs::write(lab.file("known-to-the-person"), known).unwrap();
    // A jump asks the gate to forward, which it does not.
    let jump = app.start(json!({ "typed": "jump" })).await;
    assert_eq!(json_of(&jump)["through"], "gate");
    let jump = app.reply(&jump, json!({ "go": true })).await;
    assert_eq!(json_of(&jump), problem("between-refused"));

    let step = app.reply(&step, json!({ "go": true })).await;
    let shown = json_of(&step);
    assert_eq!(shown["step"], "compare-key", "{shown}");
    assert_eq!(
        shown["fingerprint"], code["serverKeys"][0]["fingerprint"],
        "the key of the server, not of the gate"
    );
    app.add_cancel(&step.attempt);
    let id = app.add("behind", &text(&code, "code")).await;
    app.ready(&id).await;
    let (_, page) = app.page(&id, daychain_connect::Scope::Full);
    until("it listens", || page.reloads() == 1).await;
    tell(&app, &id, "count 100 every 5 as one").await;
    until("all came", || numbers(&page).len() == 100).await;
    assert_eq!(numbers(&page), (0..100).collect::<Vec<_>>());

    // The gate goes away: that passes. It does not let us through any more: that does not.
    lab.does(json!({ "do": "hush", "name": "gate" }));
    app.is(&id, "away", "server-silent").await;
    lab.listen(json!({ "name": "gate", "keys": ["ed25519-gate"], "person": "stranger" }));
    app.try_now(&id).unwrap();
    app.is(&id, "stopped", "between-refused").await;
    lab.does(json!({ "do": "hush", "name": "gate" }));
    lab.listen(json!({ "name": "gate", "keys": ["ed25519-gate"] }));
    app.try_now(&id).unwrap();
    app.ready(&id).await;

    app.close();
    until("no ssh is left, also not the one to the gate", || {
        lab.ssh().is_empty()
    })
    .await;
    until("nobody is logged in", || lab.logins() == 0).await;
}
