//! Large files, each on a line of its own.

use daychain_connect::{AddReply, AddStart, ConnectionId, Connections, Fetched};
use serde_json::json;
use std::{
    fs,
    path::Path,
    sync::atomic::{AtomicU64, Ordering::SeqCst},
};

use crate::{
    factory::Bad,
    world::{runs, until, App, World, ACTION, CODE},
};

const SIZE: usize = 24 * 1024 * 1024;

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_project_goes_there_and_a_result_comes_back() {
    let world = World::new();
    let here = world
        .factory("here", 1)
        .with_local_sign_in("made-up-local-sign-in");
    let there = world.factory("there", 2);
    there.lets_in(CODE);
    world.serves("build-01", 1, &[&there]);
    let app = world.open(Some(&here));
    let ids = [app.add_here().await, app.add("build-01", CODE).await];
    let bytes: Vec<u8> = (0..SIZE).map(|n| (n * 31 % 251) as u8).collect();
    let bundle = world.path().join("project.bundle");
    fs::write(&bundle, &bytes).unwrap();
    for (id, factory) in ids.iter().zip([&here, &there]) {
        app.ready(id).await;
        let calls = world.calls().len();
        let far = AtomicU64::new(0);
        let start = std::time::Instant::now();
        let sent = app.send_file(id, ACTION, &bundle, |now, of| {
            assert_eq!(of, SIZE as u64);
            assert!(now > far.swap(now, SeqCst));
        });
        let answer = serde_json::to_value(sent.await.unwrap()).unwrap();
        assert_eq!(answer["status"], 200, "{answer}");
        assert_eq!(far.load(SeqCst), SIZE as u64);
        println!("24 MB sent in {:.1?}", start.elapsed());
        assert_eq!(factory.is(|is| is.uploads[ACTION]), SIZE);
        let heard = factory
            .asked(&format!("/api/uploads/{ACTION}"))
            .pop()
            .unwrap();
        assert!(heard.method == "PUT" && heard.body == bytes);

        factory.is(|is| is.result = bytes.clone());
        let into = world.path().join(format!("{}.bundle", factory.key()));
        let got = app.fetch_result(id, "w1", &into, |_, of| assert_eq!(of, Some(SIZE as u64)));
        let Fetched::File(head) = got.await.unwrap() else {
            panic!("no file")
        };
        assert_eq!((head.branch.as_str(), head.base), ("daychain/shop", None));
        assert!(fs::read(&into).unwrap() == bytes);
        // Nothing is written over.
        assert!(app.fetch_result(id, "w1", &into, |_, _| {}).await.is_err());
        assert!(fs::read(&into).unwrap() == bytes);
        let extra = &world.calls()[calls..];
        for call in extra {
            until("the line for the file is gone", || !runs(call.pid)).await;
        }
        app.ready(id).await;
    }
}

#[tokio::test]
async fn a_file_that_does_not_come_whole_leaves_nothing_behind() {
    let world = World::new();
    let shop = world
        .factory("shop", 1)
        .with_local_sign_in("made-up-local-sign-in");
    let app = world.open(Some(&shop));
    let id = app.add_here().await;
    app.ready(&id).await;
    let into = world.path().join("result.bundle");
    let path = "/api/workstreams/w1/result";
    for (bad, said) in [
        (
            Bad::Status(409, json!({ "error": "not yet", "code": "settled" })),
            json!({ "got": "answer", "status": 409, "body": "{\"code\":\"settled\",\"error\":\"not yet\"}" }),
        ),
        (
            Bad::Web,
            json!({ "got": "nothing", "sent": "maybe", "why": "factory-down" }),
        ),
        (
            Bad::Silent,
            json!({ "got": "nothing", "sent": "maybe", "why": "timeout" }),
        ),
        (
            Bad::Redirect,
            json!({ "got": "nothing", "sent": "maybe", "why": "factory-down" }),
        ),
    ] {
        shop.bad(path, bad.clone());
        let got = app.fetch_result(&id, "w1", &into, |_, _| {}).await.unwrap();
        let Fetched::Answer(answer) = got else {
            panic!("a file from {bad:?}")
        };
        assert_eq!(serde_json::to_value(answer).unwrap(), said, "{bad:?}");
        assert!(!into.exists());
    }
    assert!(app
        .fetch_result(&id, "../x", &into, |_, _| {})
        .await
        .is_err());
    assert!(app.send_file(&id, "short", &into, |_, _| {}).await.is_err());
    assert!(app
        .send_file(&id, ACTION, &into, |_, _| {})
        .await
        .unwrap_err()
        .contains("could not be read"));
    app.ready(&id).await;
}

/// Tauri runs its commands on several threads, so what they wait for has to be able to move between them.
#[test]
fn every_function_can_be_a_command() {
    fn moves<T: Send>(_: fn(&'static Connections, &'static ConnectionId) -> T) {}
    moves(|all, id| all.remove(id));
    moves(|all, id| all.send_file(id, "", Path::new(""), |_, _| {}));
    moves(|all, id| all.fetch_result(id, "", Path::new(""), |_, _| {}));
    moves(|all, id| all.add_start(AddStart::Again { again: id.clone() }));
    moves(|all, _| all.add_reply("", AddReply::Go { go: true }));
}
