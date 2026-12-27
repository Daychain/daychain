//! Adding factories, step by step.

use daychain_connect::{Connections, Scope};
use serde_json::{json, Value};
use std::os::unix::fs::PermissionsExt;

use crate::world::{json_of, server_key, App, World, CODE};

#[tokio::test]
async fn a_factory_on_a_server_from_the_typed_login_to_ready() {
    let world = World::new();
    let shop = world.factory("shop", 1);
    shop.lets_in(CODE);
    let mut server = world.serves("build-01", 1, &[&shop]);
    server["prints"] = json!("Welcome to build-01!\r\nMac password: \u{1b}[31mTYPE IT HERE\n");
    server["jump"] = json!("gate.example.com");
    world.server("build-01", server);
    let app = world.open(None);

    let step = app.start(json!({ "typed": "anna@build-01:2222" })).await;
    assert_eq!(
        json_of(&step),
        json!({ "step": "target", "server": "build-01.example.com", "login": "anna", "port": 2222, "through": "gate.example.com" })
    );
    // Until now it only asked how ssh reads the name.
    assert!(world.calls().iter().all(|c| c.words.contains(&"-G".into())));

    let step = app.reply(&step, json!({ "go": true })).await;
    let compare = json_of(&step);
    assert_eq!(compare["step"], "compare-key");
    assert_eq!(compare["keyType"], "ssh-ed25519");
    assert!(compare["fingerprint"]
        .as_str()
        .unwrap()
        .starts_with("SHA256:"));
    let look = world.calls().pop().unwrap().words;
    assert!(
        look.contains(&"PubkeyAuthentication=no".into()),
        "no key of ours is offered"
    );
    // Nothing is remembered before a person said yes.
    assert!(!world.app().join("servers").exists());

    let step = app.reply(&step, json!({ "keyIsRight": true })).await;
    assert_eq!(
        json_of(&step),
        json!({ "step": "code", "factoryName": "shop" })
    );
    assert!(!world.app().join("servers").exists());
    assert!(shop.asked("/api/join").is_empty());

    // What no code can be does not leave this computer.
    let step = app.reply(&step, json!({ "code": "nonsense" })).await;
    assert_eq!(
        json_of(&step),
        json!({ "step": "problem", "why": "wrong-code" })
    );
    assert!(shop.asked("/api/join").is_empty());
    let step = app.reply(&step, json!({ "code": "AB3D-AAAA-AAAA" })).await;
    assert_eq!(
        json_of(&step),
        json!({ "step": "problem", "why": "wrong-code" })
    );
    let step = app
        .reply(&step, json!({ "code": CODE.to_lowercase() }))
        .await;
    let done = json_of(&step);
    assert_eq!(done["step"], "done", "{done}");

    let id = serde_json::from_value(done["connection"].clone()).unwrap();
    app.ready(&id).await;
    let view = serde_json::to_value(app.view(&id)).unwrap();
    assert_eq!(
        (&view["name"], &view["kind"], &view["where"]),
        (&json!("shop"), &json!("ssh"), &json!("anna@build-01:2222"))
    );
    assert_eq!(view["me"], json!({ "name": "Anna", "role": "owner" }));
    assert_eq!(view["summary"]["dailyLimit"], 20.0);

    let join = shop.asked("/api/join").pop().unwrap();
    let body: Value = serde_json::from_slice(&join.body).unwrap();
    assert_eq!(
        body["device"],
        json!({ "name": "MacBook of Anna", "surface": "desktop", "way": "ssh", "login": "anna" })
    );

    // What the server printed is nowhere on the screens, and the sign-in is in one file only, that nobody else can read.
    let seen = serde_json::to_string(&app.views()).unwrap();
    assert!(!seen.contains("password") && !seen.contains("Welcome"));
    let token = shop.is(|is| is.tokens[0].clone());
    assert!(!seen.contains(&token));
    for (name, text) in world.kept() {
        assert_eq!(text.contains(&token), name == "sign-ins.json", "{name}");
        let mode = world
            .app()
            .join(&name)
            .metadata()
            .unwrap()
            .permissions()
            .mode();
        assert_eq!(mode & 0o777, 0o600, "{name}");
    }
    let info = serde_json::to_value(app.app_info()).unwrap();
    assert_eq!(
        info,
        json!({ "version": "0.7.0", "protocol": { "from": 2, "to": 2 }, "signIns": "file", "list": "good" })
    );

    // The app starts anew and connects without a question.
    app.close();
    drop(app);
    let app = world.open(None);
    app.ready(&id).await;
    assert_eq!(shop.asked("/api/join").len(), 2);
}

#[tokio::test]
async fn a_server_with_more_factories_lets_a_person_choose() {
    let world = World::new();
    let (a, b) = (world.factory("a", 1), world.factory("b", 2));
    b.lets_in(CODE);
    let mut server = world.serves("build-01", 1, &[&a, &b]);
    server["factories"][0]["can"] = json!("not-running");
    server["factories"]
        .as_array_mut()
        .unwrap()
        .push(json!({ "short": "x; reboot", "name": "Bad", "can": "open" }));
    world.server("build-01", server);
    let app = world.open(None);
    let step = app.start(json!({ "typed": "build-01" })).await;
    let step = app.reply(&step, json!({ "go": true })).await;
    let step = app.reply(&step, json!({ "keyIsRight": true })).await;
    // A name that could be something else in a command is not even shown.
    assert_eq!(
        json_of(&step),
        json!({ "step": "choose", "factories": [
            { "short": "a", "name": "a", "can": "not-running" },
            { "short": "b", "name": "b", "can": "open" },
        ] })
    );
    let wrong = serde_json::from_value(json!({ "factory": "x; reboot" })).unwrap();
    assert!(app.add_reply(&step.attempt, wrong).await.is_err());
    let step = app.reply(&step, json!({ "factory": "b" })).await;
    assert_eq!(json_of(&step)["step"], "code");
    // A reply that does not fit the step gets nowhere.
    for skip in [
        json!({ "go": true }),
        json!({ "useThisWay": true }),
        json!({ "factory": "a" }),
        json!({ "keyIsRight": true }),
    ] {
        let skip = serde_json::from_value(skip).unwrap();
        assert!(app.add_reply(&step.attempt, skip).await.is_err());
    }
    let step = app.reply(&step, json!({ "code": CODE })).await;
    assert_eq!(json_of(&step)["step"], "done");
}

#[tokio::test]
async fn problems_are_told_and_the_same_step_can_go_again() {
    let world = World::new();
    let shop = world.factory("shop", 1);
    let app = world.open(None);
    let step = app
        .start(json!({ "typed": "-oProxyCommand=touch /tmp/x" }))
        .await;
    assert_eq!(
        json_of(&step),
        json!({ "step": "problem", "why": "not-an-address" })
    );
    assert!(world.calls().is_empty());
    let step = app.start(json!({ "typed": "build-01" })).await;
    let step = app.reply(&step, json!({ "go": true })).await;
    assert_eq!(
        json_of(&step),
        json!({ "step": "problem", "why": "server-silent" })
    );
    let mut server = world.serves("build-01", 1, &[&shop]);
    let full = server.clone();
    server["refused_before"] = json!("anna@gate: Permission denied (publickey).");
    server["jump"] = json!("gate");
    world.server("build-01", server.clone());
    let step = app.reply(&step, json!({ "go": true })).await;
    assert_eq!(
        json_of(&step),
        json!({ "step": "problem", "why": "between-refused" })
    );
    server = full.clone();
    server["login"] = json!("refused");
    world.server("build-01", server.clone());
    let step = app.reply(&step, json!({ "go": true })).await;
    assert_eq!(json_of(&step)["step"], "compare-key");
    let step = app.reply(&step, json!({ "keyIsRight": true })).await;
    assert_eq!(
        json_of(&step),
        json!({ "step": "problem", "why": "login-refused" })
    );
    server["login"] = json!("yes");
    server["refused_before"] = json!("anna@gate: Permission denied (publickey).");
    server["jump"] = json!("gate");
    world.server("build-01", server.clone());
    let step = app.reply(&step, json!({ "go": true })).await;
    assert_eq!(
        json_of(&step),
        json!({ "step": "problem", "why": "between-refused" }),
        "also after the server itself was reached before"
    );
    server = full.clone();
    server["daychain"] = json!(false);
    world.server("build-01", server.clone());
    let step = app.reply(&step, json!({ "go": true })).await;
    assert_eq!(
        json_of(&step),
        json!({ "step": "problem", "why": "no-daychain" })
    );
    for (can, why) in [
        ("not-running", "factory-down"),
        ("updating", "factory-updating"),
        ("not-allowed", "login-not-allowed"),
    ] {
        server = full.clone();
        server["factories"][0]["can"] = json!(can);
        world.server("build-01", server);
        let step = app.reply(&step, json!({ "go": true })).await;
        assert_eq!(json_of(&step), json!({ "step": "problem", "why": why }));
    }
    world.server("build-01", full);
    // After five wrong tries the code has ended, also when the right one comes then.
    shop.lets_in(CODE);
    let mut step = app.reply(&step, json!({ "go": true })).await;
    for _ in 0..4 {
        step = app.reply(&step, json!({ "code": "AB3D-AAAA-AAAA" })).await;
        assert_eq!(
            json_of(&step),
            json!({ "step": "problem", "why": "wrong-code" })
        );
    }
    for code in ["AB3D-AAAA-AAAA", CODE] {
        step = app.reply(&step, json!({ "code": code })).await;
        assert_eq!(
            json_of(&step),
            json!({ "step": "problem", "why": "code-ended" })
        );
    }
    // Nothing of all this is kept.
    assert!(app.views().is_empty());
    let left = world.left();
    assert!(left.iter().all(|n| n.starts_with(".servers-")), "{left:?}");
    app.add_cancel(&step.attempt);
    assert!(world.left().is_empty());
    assert!(app
        .add_reply(
            &step.attempt,
            serde_json::from_value(json!({ "go": true })).unwrap()
        )
        .await
        .is_err());
}

#[tokio::test]
async fn the_same_factory_added_twice_is_one_line() {
    let world = World::new();
    let shop = world
        .factory("shop", 1)
        .with_local_sign_in("made-up-local-sign-in");
    shop.lets_in(CODE);
    world.serves("build-01", 1, &[&shop]);
    let app = world.open(Some(&shop));
    let id = app.add("anna@build-01", CODE).await;
    app.ready(&id).await;

    let step = app.start(json!({ "typed": "build-01" })).await;
    let step = app.reply(&step, json!({ "go": true })).await;
    // Its key was said yes to before.
    assert_eq!(json_of(&step), json!({ "step": "known", "connection": id }));
    let step = app.reply(&step, json!({ "useThisWay": true })).await;
    assert_eq!(json_of(&step), json!({ "step": "done", "connection": id }));
    assert_eq!(
        serde_json::to_value(app.view(&id)).unwrap()["where"],
        "build-01"
    );
    app.ready(&id).await;

    let step = app.start(json!({ "here": true })).await;
    assert_eq!(json_of(&step), json!({ "step": "known", "connection": id }));
    let step = app.reply(&step, json!({ "useThisWay": true })).await;
    assert_eq!(json_of(&step)["step"], "done");
    until_here(&app, &id).await;
    assert_eq!(app.views().len(), 1);
    // The server's key went with the last connection that needed it.
    let servers = std::fs::read_to_string(world.app().join("servers")).unwrap();
    assert!(!servers.contains(&server_key(1)), "{servers}");
}

async fn until_here(
    app: &std::sync::Arc<daychain_connect::Connections>,
    id: &daychain_connect::ConnectionId,
) {
    crate::world::until("here and ready", || {
        let view = serde_json::to_value(app.view(id)).unwrap();
        view["kind"] == "here" && view["state"]["is"] == "ready"
    })
    .await;
}

#[tokio::test]
async fn a_changed_server_key_stops_it_and_only_removing_helps() {
    let world = World::new();
    let shop = world.factory("shop", 1);
    shop.lets_in(CODE);
    world.serves("build-01", 1, &[&shop]);
    let app = world.open(None);
    let id = app.add("build-01", CODE).await;
    app.ready(&id).await;
    let (_, page) = app.page(&id, Scope::Full);

    // Another server answers now, and it cuts the line that there was.
    world.serves("build-01", 2, &[&shop]);
    let bridge = world
        .calls()
        .into_iter()
        .rfind(|c| c.words.last().unwrap().contains("--factory"))
        .unwrap();
    kill(bridge.pid);
    app.is(&id, "stopped", "server-key-changed").await;
    let mut before = world.calls().len();
    crate::world::for_ms(600).await;
    assert_eq!(world.calls().len(), before, "it does not try by itself");
    // Waking and a person make it look once more, and it stays as it was.
    for look in [Connections::woke, |app: &Connections| {
        app.try_now(&app.views()[0].id).unwrap()
    }] {
        look(&app);
        crate::world::until("looked", || world.calls().len() > before).await;
        crate::world::for_ms(300).await;
        app.is(&id, "stopped", "server-key-changed").await;
        before = world.calls().len();
    }
    assert_eq!(page.states().last().unwrap()["why"], "server-key-changed");

    // Adding it a second time does not get past it, and neither does signing in again.
    for how in [json!({ "typed": "build-01" }), json!({ "again": id })] {
        let mut step = app.start(how).await;
        if json_of(&step)["step"] == "target" {
            step = app.reply(&step, json!({ "go": true })).await;
        }
        assert_eq!(
            json_of(&step),
            json!({ "step": "problem", "why": "server-key-changed" })
        );
    }

    shop.forget_heard();
    let removed = app.remove(&id).await.unwrap();
    assert!(!removed.signed_out_there);
    assert_eq!(
        shop.everything(),
        "",
        "nothing goes to a server with the wrong key"
    );
    let step = app.start(json!({ "typed": "build-01" })).await;
    let step = app.reply(&step, json!({ "go": true })).await;
    assert_eq!(
        json_of(&step)["step"],
        "compare-key",
        "the new key has to be compared"
    );
}

/// What the app says when a key changed is enough, also when that server has more factories in the list.
#[tokio::test]
async fn after_a_reinstall_one_factory_can_be_removed_and_added_again() {
    let world = World::new();
    let (one, two) = (world.factory("one", 1), world.factory("two", 2));
    world.serves("build-01", 1, &[&one, &two]);
    // The same server, under the name of its address.
    let mut same = world.serves("by-address", 1, &[&one, &two]);
    same["address"] = json!("build-01.example.com");
    world.server("by-address", same.clone());
    let app = world.open(None);
    let mut ids = vec![];
    for (factory, typed) in [(&one, "build-01"), (&two, "by-address")] {
        factory.lets_in(CODE);
        let mut step = app.start(json!({ "typed": typed })).await;
        loop {
            let reply = match json_of(&step)["step"].as_str().unwrap() {
                "target" => json!({ "go": true }),
                "compare-key" => json!({ "keyIsRight": true }),
                "choose" => json!({ "factory": factory.is(|is| is.name.clone()) }),
                "code" => json!({ "code": CODE }),
                _ => break,
            };
            step = app.reply(&step, reply).await;
        }
        let done = json_of(&step);
        ids.push(serde_json::from_value(done["connection"].clone()).unwrap());
        app.ready(ids.last().unwrap()).await;
    }

    same["key"] = json!(server_key(2));
    world.server("by-address", same);
    world.serves("build-01", 2, &[&one, &two]);
    for call in world.calls() {
        if crate::world::runs(call.pid) {
            kill(call.pid);
        }
    }
    for id in &ids {
        app.is(id, "stopped", "server-key-changed").await;
    }
    one.forget_heard();
    two.forget_heard();
    app.remove(&ids[0]).await.unwrap();
    // The other one is not let through by that. It waits until the key was compared.
    app.is(&ids[1], "stopped", "server-unknown").await;
    let step = app.start(json!({ "typed": "build-01" })).await;
    let step = app.reply(&step, json!({ "go": true })).await;
    assert_eq!(json_of(&step)["step"], "compare-key");
    assert_eq!(one.everything() + &two.everything(), "", "nobody was asked");
    let step = app.reply(&step, json!({ "keyIsRight": true })).await;
    one.lets_in(CODE);
    let step = app.reply(&step, json!({ "factory": "one" })).await;
    let step = app.reply(&step, json!({ "code": CODE })).await;
    assert_eq!(json_of(&step)["step"], "done");
    // One look at the key was enough for both.
    app.ready(&ids[1]).await;
}

pub fn kill(pid: i32) {
    // SAFETY: a process that this test started through the library.
    assert_eq!(unsafe { libc::kill(pid, libc::SIGKILL) }, 0);
}
