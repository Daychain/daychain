//! The bridge that runs on servers (linux/src/bridge.ts) instead of the made-up one. It needs Bun, so it only runs when asked for:
//! DAYCHAIN_LINUX=/a/copy/of/linux cargo test -- --ignored real_bridge

use daychain_connect::{Fetched, Scope};
use serde_json::json;
use std::{fs, path::Path};

use crate::{
    adding::kill,
    factory::{private_dir, Bad, Factory},
    world::{for_ms, json_of, open_dir, runs, server_key, until, App, World, ACTION, CODE},
};

/// A stand-in for the root folder of a server, with one factory in it.
pub fn server(world: &World) -> Factory {
    let linux = std::env::var("DAYCHAIN_LINUX").expect("DAYCHAIN_LINUX names a copy of linux/");
    let root = world.path().join("s");
    for folder in ["etc/daychain/shop", "run/daychain"] {
        fs::create_dir_all(root.join(folder)).unwrap();
    }
    private_dir(&root.join("run/daychain"));
    card(world, false);
    let start = world.path().join("start.ts");
    let bridge = Path::new(&linux).join("src/bridge");
    let program = format!("import {{ bridge }} from {bridge:?}\nprocess.exitCode = await bridge(process.argv.slice(3), process.argv[2])\n");
    fs::write(&start, program).unwrap();
    world.server(
        "build-01",
        json!({ "address": "203.0.113.7", "key": server_key(1), "runs": ["/usr/bin/env", "bun", start, root] }),
    );
    let shop = Factory::new(&root.join("run/daychain"), "shop", 1);
    shop.lets_in(CODE);
    shop
}

fn card(world: &World, updating: bool) {
    let card = json!({ "v": 1, "short": "shop", "name": "The shop", "updating": updating });
    fs::write(
        world.path().join("s/etc/daychain/shop/card.json"),
        card.to_string(),
    )
    .unwrap();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "needs Bun and DAYCHAIN_LINUX"]
async fn everything_goes_through_the_real_bridge() {
    let world = World::new();
    let mut shop = server(&world);
    let app = world.open(None);
    let id = app.add("anna@build-01", CODE).await;
    app.ready(&id).await;
    let (_, page) = app.page(&id, Scope::Full);
    until("it listens", || page.reloads() == 1).await;

    for n in 0..500 {
        shop.publish(json!({ "type": "task", "n": n }));
    }
    until("all came", || page.numbers().len() == 500).await;
    let bridge = world.calls().last().unwrap().pid;
    kill(bridge);
    for n in 500..600 {
        shop.publish(json!({ "type": "task", "n": n }));
    }
    until("all came", || page.numbers().len() == 600).await;
    assert_eq!(
        page.numbers(),
        (0..600).collect::<Vec<_>>(),
        "each once and in order"
    );
    assert_eq!(page.reloads(), 1);

    let bytes: Vec<u8> = (0..24 * 1024 * 1024)
        .map(|n: usize| (n * 31 % 251) as u8)
        .collect();
    let bundle = world.path().join("project.bundle");
    fs::write(&bundle, &bytes).unwrap();
    let answer = app
        .send_file(&id, ACTION, &bundle, |_, _| {})
        .await
        .unwrap();
    assert_eq!(serde_json::to_value(answer).unwrap()["status"], 200);
    assert!(shop.asked(&format!("/api/uploads/{ACTION}"))[0].body == bytes);
    shop.is(|is| is.result = bytes.clone());
    let into = world.path().join("result.bundle");
    assert!(matches!(
        app.fetch_result(&id, "w1", &into, |_, _| {}).await.unwrap(),
        Fetched::File(_)
    ));
    assert!(fs::read(&into).unwrap() == bytes);

    // One call that never ends holds up no other.
    shop.bad("/api/people", Bad::Silent);
    let slow = {
        let (app, id) = (app.clone(), id.clone());
        tokio::spawn(async move { app.ask(&id, "GET", "/api/people", None).await })
    };
    for _ in 0..50 {
        assert_eq!(
            app.ask(&id, "GET", "/api/workstreams", None).await["status"],
            200
        );
    }
    assert_eq!(slow.await.unwrap()["why"], "timeout");

    let before = world.calls().last().unwrap().pid;
    let running: Vec<_> = world
        .calls()
        .iter()
        .map(|c| c.pid)
        .filter(|p| runs(*p))
        .collect();
    assert_eq!(
        running.len(),
        1,
        "only the bridge of the connection is left of {before}"
    );

    shop.stop().await;
    app.is(&id, "away", "factory-down").await;
    shop.start();
    app.ready(&id).await;
    app.close();
    until("the bridge is gone", || {
        world.calls().iter().all(|c| !runs(c.pid))
    })
    .await;
}

#[tokio::test]
#[ignore = "needs Bun and DAYCHAIN_LINUX"]
async fn what_the_real_bridge_says_of_a_door_has_its_reason() {
    let world = World::new();
    let mut shop = server(&world);
    let app = world.open(None);
    let run = world.path().join("s/run/daychain/shop");
    let step = app.start(json!({ "typed": "build-01" })).await;
    let step = app.reply(&step, json!({ "go": true })).await;
    assert_eq!(json_of(&step)["step"], "compare-key");
    open_dir(&run);
    let step = app.reply(&step, json!({ "keyIsRight": true })).await;
    assert_eq!(
        json_of(&step),
        json!({ "step": "problem", "why": "login-not-allowed" })
    );
    private_dir(&run);
    card(&world, true);
    let step = app.reply(&step, json!({ "go": true })).await;
    assert_eq!(
        json_of(&step),
        json!({ "step": "problem", "why": "factory-updating" })
    );
    card(&world, false);
    shop.stop().await;
    let step = app.reply(&step, json!({ "go": true })).await;
    assert_eq!(
        json_of(&step),
        json!({ "step": "problem", "why": "factory-down" })
    );
    shop.start();
    let step = app.reply(&step, json!({ "go": true })).await;
    assert_eq!(
        json_of(&step),
        json!({ "step": "code", "factoryName": "The shop" })
    );
    for_ms(50).await;
    app.add_cancel(&step.attempt);
    until("nothing is left of it", || {
        world.calls().iter().all(|c| !runs(c.pid))
    })
    .await;
}
