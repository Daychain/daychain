//! The app's own folder: used twice, damaged, or on a disk that takes nothing more.

use daychain_connect::{ConnectionId, Connections, Scope};
use serde_json::{json, Value};
use std::{fs, os::unix::fs::PermissionsExt, path::Path, sync::Arc};

use crate::{
    factory::{Bad, Factory},
    world::{for_ms, json_of, until, App, Page, World, CODE},
};

struct One {
    world: World,
    shop: Factory,
    id: ConnectionId,
}

/// One factory was added, and the app was closed again.
async fn added() -> One {
    let world = World::new();
    let shop = world.factory("shop", 1);
    shop.lets_in(CODE);
    world.serves("build-01", 1, &[&shop]);
    let app = world.open(None);
    let id = app.add("build-01", CODE).await;
    app.ready(&id).await;
    app.close();
    One { world, shop, id }
}

fn mode(file: &Path, mode: u32) {
    fs::set_permissions(file, fs::Permissions::from_mode(mode)).unwrap();
}

fn info(app: &Arc<Connections>) -> Value {
    serde_json::to_value(app.app_info()).unwrap()
}

/// At the step where the code is asked for.
async fn at_the_code(app: &Arc<Connections>, typed: &str) -> daychain_connect::AddStep {
    let mut step = app.start(json!({ "typed": typed })).await;
    for reply in [json!({ "go": true }), json!({ "keyIsRight": true })] {
        step = app.reply(&step, reply).await;
    }
    assert_eq!(json_of(&step)["step"], "code");
    step
}

#[tokio::test]
async fn a_folder_is_used_by_one_app_at_a_time() {
    let world = World::new();
    let first = world.open(None);
    let sentence = Connections::open(world.settings(None)).err().unwrap();
    assert!(sentence.contains("already open"), "{sentence}");
    first.close();
    world.open(None).close();
}

#[tokio::test]
async fn files_that_others_can_read_are_made_private_again() {
    let one = added().await;
    for name in ["sign-ins.json", "connections.json"] {
        mode(&one.world.app().join(name), 0o644);
    }
    let app = one.world.open(None);
    app.ready(&one.id).await;
    for name in ["sign-ins.json", "connections.json"] {
        let found = one.world.app().join(name).metadata().unwrap();
        assert_eq!(found.permissions().mode() & 0o777, 0o600, "{name}");
    }
}

#[tokio::test]
async fn after_the_sign_ins_were_damaged_a_new_code_works() {
    let one = added().await;
    let file = one.world.app().join("sign-ins.json");
    let text = fs::read_to_string(&file).unwrap();
    fs::write(&file, &text[..text.len() / 2]).unwrap();
    let app = one.world.open(None);
    app.is(&one.id, "stopped", "signed-out").await;
    one.shop.lets_in(CODE);
    let step = app.start(json!({ "again": one.id })).await;
    let step = app.reply(&step, json!({ "code": CODE })).await;
    assert_eq!(json_of(&step)["step"], "done", "{}", json_of(&step));
    app.ready(&one.id).await;
}

/// As when the keychain is locked: nobody is signed out, so nobody is sent for a new code.
#[tokio::test]
async fn sign_ins_that_cannot_be_read_now_are_not_called_signed_out() {
    let one = added().await;
    let (file, away) = (
        one.world.app().join("sign-ins.json"),
        one.world.path().join("away"),
    );
    fs::rename(&file, &away).unwrap();
    fs::create_dir(&file).unwrap();
    let app = one.world.open(None);
    app.is(&one.id, "stopped", "sign-in-locked").await;
    fs::remove_dir(&file).unwrap();
    fs::rename(&away, &file).unwrap();
    app.woke();
    app.ready(&one.id).await;
}

#[tokio::test]
async fn a_full_disk_uses_up_no_code_and_stops_nothing_that_works() {
    let one = added().await;
    let other = one.world.factory("other", 2);
    other.lets_in(CODE);
    one.world.serves("build-02", 2, &[&other]);
    let app = one.world.open(None);
    app.ready(&one.id).await;
    let step = at_the_code(&app, "build-02").await;

    // A folder that takes nothing stands for the full disk.
    mode(&one.world.app(), 0o500);
    let page = Page::default();
    app.stream_open(&one.id, Scope::Full, page.outlet())
        .expect("looking at a factory writes nothing that matters");
    until("it listens", || page.reloads() == 1).await;
    let problem = app.reply(&step, json!({ "code": CODE })).await;
    let not_saved = json!({ "step": "problem", "why": "not-saved" });
    assert_eq!(json_of(&problem), not_saved);
    assert!(
        other.asked("/api/join").is_empty(),
        "the code is still good"
    );

    // Removing works: it goes from the list and signs out there, and says that it comes back at the next start.
    let removed = serde_json::to_value(app.remove(&one.id).await.unwrap()).unwrap();
    assert_eq!(
        removed,
        json!({ "signedOutThere": true, "erasedHere": false })
    );
    assert!(app.views().is_empty());
    assert!(one.shop.is(|is| is.tokens.is_empty()));

    // There is room again.
    mode(&one.world.app(), 0o700);
    let step = app.reply(&step, json!({ "go": true })).await;
    assert_eq!(json_of(&step)["step"], "code");
    let step = app.reply(&step, json!({ "code": CODE })).await;
    assert_eq!(json_of(&step)["step"], "done", "{}", json_of(&step));
    app.close();
    one.world.open(None).close();
    let kept: String = one.world.kept().into_iter().map(|(_, text)| text).collect();
    assert!(!kept.contains(one.id.as_str()), "now it is erased as well");
}

/// The disk filled up between sending the code and the answer. The code is used, so the sign-in must not be lost.
#[tokio::test]
async fn a_sign_in_that_could_not_be_saved_is_saved_later() {
    let world = World::new();
    let shop = world.factory("shop", 1);
    shop.lets_in(CODE);
    world.serves("build-01", 1, &[&shop]);
    let app = world.open(None);
    let step = at_the_code(&app, "build-01").await;
    shop.bad("/api/join", Bad::Late(300));
    let full = async {
        until("the code is there", || !shop.asked("/api/join").is_empty()).await;
        mode(&world.app(), 0o500);
    };
    let (problem, ()) = tokio::join!(app.reply(&step, json!({ "code": CODE })), full);
    let not_saved = json!({ "step": "problem", "why": "not-saved" });
    assert_eq!(json_of(&problem), not_saved);
    let still = app.reply(&step, json!({ "go": true })).await;
    assert_eq!(json_of(&still), not_saved);
    assert!(app.views().is_empty());
    mode(&world.app(), 0o700);
    let done = json_of(&app.reply(&step, json!({ "go": true })).await);
    assert_eq!(done["step"], "done", "{done}");
    assert_eq!(shop.asked("/api/join").len(), 1);
    let id = serde_json::from_value(done["connection"].clone()).unwrap();
    app.ready(&id).await;
}

#[tokio::test]
async fn a_damaged_list_does_not_keep_the_app_shut() {
    let one = added().await;
    let file = one.world.app().join("connections.json");
    let good = fs::read_to_string(&file).unwrap();
    let app = one.world.open(None);
    app.ready(&one.id).await;
    assert_eq!(info(&app)["list"], "good");
    app.close();
    for damaged in [
        "",
        &good[..good.len() / 2],
        "{\"v\":1,\"connections\":[{}]}",
    ] {
        fs::write(&file, damaged).unwrap();
        let app = one.world.open(None);
        assert_eq!(info(&app)["list"], "restored", "{damaged}");
        app.ready(&one.id).await;
        app.close();
        // Nothing is thrown away: whoever knows more than the app can still look at it.
        let kept = one.world.kept();
        let aside = |(name, text): &&(String, String)| name.contains("damaged") && text == damaged;
        assert_eq!(kept.iter().filter(aside).count(), 1, "{damaged}");
    }
    // As when the power goes just after it was set aside.
    fs::remove_file(&file).unwrap();
    let app = one.world.open(None);
    assert_eq!(info(&app)["list"], "restored");
    app.ready(&one.id).await;
    app.close();
    // Both are gone. The app opens, says so each time, and keeps the sign-in: somebody can still put the list back.
    fs::write(&file, "x").unwrap();
    fs::write(one.world.app().join("connections.last.json"), "x").unwrap();
    for _ in 0..2 {
        let app = one.world.open(None);
        assert_eq!(info(&app)["list"], "lost");
        assert!(app.views().is_empty());
        app.close();
        let sign_ins = fs::read_to_string(one.world.app().join("sign-ins.json")).unwrap();
        assert!(sign_ins.contains(one.id.as_str()));
    }
    let app = one.world.open(None);
    one.shop.lets_in(CODE);
    app.add("build-01", CODE).await;
    app.close();
    assert_eq!(info(&one.world.open(None))["list"], "good");
}

/// It can hold what this version does not understand, and would lose.
#[tokio::test]
async fn a_list_of_a_newer_app_is_left_alone() {
    let one = added().await;
    let file = one.world.app().join("connections.json");
    let newer = "{\"v\":2,\"connections\":{}}";
    fs::write(&file, newer).unwrap();
    let sentence = Connections::open(one.world.settings(None)).err().unwrap();
    assert!(sentence.contains("newer version"), "{sentence}");
    for_ms(50).await;
    assert_eq!(fs::read_to_string(&file).unwrap(), newer);
}
