//! Nothing secret leaves before the factory has proved who it is.

use daychain_connect::{ConnectionId, Connections, LocalFactory, Need, Started};
use serde_json::json;
use std::{
    fs,
    os::unix::fs::PermissionsExt,
    path::Path,
    sync::{Arc, Mutex},
};

use crate::{
    adding::kill,
    factory::Factory,
    world::{for_ms, json_of, open_dir, until, App, World, CODE},
};

const TOKEN: &str = "made-up-local-sign-in";

fn no_secret_reached(factory: &Factory) {
    let all = factory.everything().to_lowercase();
    for secret in ["authorization", "bearer", TOKEN, "made-up-token", "k7qm"] {
        assert!(!all.contains(secret), "{secret} in {all}");
    }
}

#[tokio::test]
async fn a_program_at_the_door_with_another_key_gets_no_sign_in() {
    let world = World::new();
    let mut shop = world.factory("shop", 1).with_local_sign_in(TOKEN);
    let app = world.open(Some(&shop));
    let id = app.add_here().await;
    app.ready(&id).await;
    let (_, _page) = app.page(&id, daychain_connect::Scope::Full);
    shop.stop().await;
    let other = world.factory("shop", 9);
    app.is(&id, "stopped", "other-factory").await;
    app.try_now(&id).unwrap();
    for_ms(200).await;
    app.is(&id, "stopped", "other-factory").await;
    assert!(!other.asked("/api/identity").is_empty());
    assert!(other.asked("/api/me").is_empty() && other.asked("/api/events").is_empty());
    no_secret_reached(&other);
}

#[tokio::test]
async fn a_folder_that_others_can_write_in_is_no_road() {
    let world = World::new();
    let shop = world.factory("shop", 1).with_local_sign_in(TOKEN);
    let app = world.open(Some(&shop));
    let id = app.add_here().await;
    app.ready(&id).await;
    app.change(&id, None, Some(true)).unwrap();
    until("off", || app.state(&id)["is"] == "off").await;
    shop.forget_heard();
    open_dir(&shop.home);
    app.change(&id, None, Some(false)).unwrap();
    app.is(&id, "stopped", "not-proven").await;
    assert_eq!(shop.everything(), "", "not even a question");
    fs::set_permissions(&shop.home, fs::Permissions::from_mode(0o700)).unwrap();
    app.try_now(&id).unwrap();
    app.ready(&id).await;
}

/// Each of these ends the attempt before anything secret was sent, and the same holds for a connection that was fine before.
#[tokio::test]
async fn each_failed_proof_ends_it_before_the_sign_in() {
    type How = fn(&Factory);
    let all: [(&str, How); 6] = [
        ("not-proven", |f| f.is(|is| is.liar = true)),
        ("not-proven", |f| f.is(|is| is.tls = Some("A".repeat(43)))),
        ("other-factory", |f| f.is(|is| is.seed = [7; 32])),
        ("moved", |f| f.is(|is| is.moved = true)),
        ("app-too-old", |f| f.is(|is| is.protocol = (3, 4))),
        ("factory-too-old", |f| f.is(|is| is.protocol = (1, 1))),
    ];
    for (why, how) in all {
        let world = World::new();
        let shop = world.factory("shop", 1);
        shop.lets_in(CODE);
        world.serves("build-01", 1, &[&shop]);
        let app = world.open(None);
        let id = app.add("build-01", CODE).await;
        app.ready(&id).await;
        app.change(&id, None, Some(true)).unwrap();
        until("off", || app.state(&id)["is"] == "off").await;
        shop.forget_heard();
        how(&shop);
        app.change(&id, None, Some(false)).unwrap();
        app.is(&id, "stopped", why).await;
        assert_eq!(
            shop.asked("/api/identity").len(),
            1,
            "{why}: it does not try by itself"
        );
        no_secret_reached(&shop);
        app.close();

        if why == "other-factory" {
            // At a first contact every key is a new one.
            continue;
        }
        let fresh = World::new();
        fresh.serves("build-01", 1, &[&shop]);
        let app = fresh.open(None);
        let mut step = app.start(json!({ "typed": "build-01" })).await;
        for reply in [json!({ "go": true }), json!({ "keyIsRight": true })] {
            step = app.reply(&step, reply).await;
        }
        assert_eq!(json_of(&step), json!({ "step": "problem", "why": why }));
        no_secret_reached(&shop);
    }
}

/// Another factory takes the place while a person looks for the code.
#[tokio::test]
async fn a_code_goes_only_to_the_factory_that_asked_for_it() {
    let world = World::new();
    let shop = world.factory("shop", 1);
    shop.lets_in(CODE);
    world.serves("build-01", 1, &[&shop]);
    let app = world.open(None);
    let mut step = app.start(json!({ "typed": "build-01" })).await;
    for reply in [json!({ "go": true }), json!({ "keyIsRight": true })] {
        step = app.reply(&step, reply).await;
    }
    assert_eq!(json_of(&step)["step"], "code");
    kill(world.calls().last().unwrap().pid);
    for_ms(100).await;
    shop.is(|is| is.seed = [9; 32]);
    let step = app.reply(&step, json!({ "code": CODE })).await;
    assert_eq!(
        json_of(&step),
        json!({ "step": "problem", "why": "other-factory" })
    );
    assert!(shop.asked("/api/join").is_empty());
    no_secret_reached(&shop);
    // The right one is back: the code can still be used, over a new line.
    shop.is(|is| is.seed = [1; 32]);
    let step = app.reply(&step, json!({ "go": true })).await;
    assert_eq!(json_of(&step)["step"], "code");
    let step = app.reply(&step, json!({ "code": CODE })).await;
    assert_eq!(json_of(&step)["step"], "done");
}

/// Stands for the shell, which starts the service on this computer.
struct Shell {
    asked: Mutex<Vec<Need>>,
    does: Box<dyn Fn(Need) -> bool + Send + Sync>,
}

impl LocalFactory for Shell {
    fn start(&self, _: &Path, need: Need) -> Started {
        self.asked.lock().unwrap().push(need);
        let done = (self.does)(need);
        Box::pin(async move { done })
    }
}

fn with_shell(
    world: &World,
    shop: &Factory,
    does: impl Fn(Need) -> bool + Send + Sync + 'static,
) -> (Arc<Connections>, Arc<Shell>) {
    let shell = Arc::new(Shell {
        asked: Mutex::default(),
        does: Box::new(does),
    });
    let mut settings = world.settings(Some(shop));
    settings.local = shell.clone();
    (Connections::open(settings).unwrap(), shell)
}

#[tokio::test]
async fn the_factory_on_this_computer_is_started_once_and_gets_a_new_sign_in() {
    let world = World::new();
    let shop = world.factory("shop", 1).with_local_sign_in(TOKEN);
    let (home, all) = (shop.home.clone(), shop.all.clone());
    let (app, shell) = with_shell(&world, &shop, move |need| {
        if need == Need::SignInRefused {
            // What the service does when it starts: a new sign-in in its file.
            let new = "made-up-new-local-sign-in";
            fs::write(home.join("desktop.token"), new).unwrap();
            all.is.lock().unwrap().tokens = vec![new.into()];
        }
        true
    });
    shop.is(|is| is.tokens.clear());
    let id: ConnectionId = app.add_here().await;
    app.ready(&id).await;
    assert_eq!(*shell.asked.lock().unwrap(), [Need::SignInRefused]);
}

#[tokio::test]
async fn a_factory_here_that_does_not_start_is_asked_for_once() {
    let world = World::new();
    let mut shop = world.factory("shop", 1).with_local_sign_in(TOKEN);
    let (app, shell) = with_shell(&world, &shop, |_| false);
    let id = app.add_here().await;
    app.ready(&id).await;
    shop.stop().await;
    app.is(&id, "away", "factory-down").await;
    for_ms(1_000).await;
    assert_eq!(
        *shell.asked.lock().unwrap(),
        [Need::NotRunning],
        "a person may have stopped it"
    );
    app.try_now(&id).unwrap();
    until("asked again", || shell.asked.lock().unwrap().len() == 2).await;
    shop.start();
    app.ready(&id).await;
}
