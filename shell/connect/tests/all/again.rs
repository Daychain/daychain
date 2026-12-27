//! What passes by itself is waited for, however it looked at first. What does not pass is not tried again and again.

use daychain_connect::{ConnectionId, Connections, LocalFactory, Need, Scope, Settings, Started};
use serde_json::{json, Value};
use std::{
    path::Path,
    sync::{
        atomic::{AtomicUsize, Ordering::SeqCst},
        Arc,
    },
    time::{Duration, Instant},
};

use crate::{
    adding::kill,
    factory::{Bad, Factory},
    world::{for_ms, json_of, until, App, World, CODE},
};

struct One {
    world: World,
    shop: Factory,
    app: Arc<Connections>,
    id: ConnectionId,
    /// How the server is when it is well.
    well: Value,
}

async fn connected(how: impl FnOnce(&mut Settings)) -> One {
    let world = World::new();
    let shop = world.factory("shop", 1);
    shop.lets_in(CODE);
    let well = world.serves("build-01", 1, &[&shop]);
    let mut settings = world.settings(None);
    how(&mut settings);
    let app = Connections::open(settings).unwrap();
    let id = app.add("build-01", CODE).await;
    app.ready(&id).await;
    One {
        world,
        shop,
        app,
        id,
        well,
    }
}

impl One {
    /// Changes the server, and cuts the line that there is.
    fn turns(&self, more: Value) {
        let mut is = self.well.clone();
        for (name, value) in more.as_object().unwrap() {
            is[name] = value.clone();
        }
        self.world.server("build-01", is);
        self.cut();
    }
    fn cut(&self) {
        kill(self.world.calls().last().unwrap().pid);
    }
    fn is_well_again(&self) {
        self.world.server("build-01", self.well.clone());
        self.shop.is(|is| {
            (is.seed, is.protocol) = ([1; 32], (2, 2));
            is.bad.clear();
        });
    }
}

/// The server took the login and could not start the bridge. Only "there is no such program" means that there is no Daychain.
#[tokio::test]
async fn a_bridge_that_does_not_start_for_a_moment_is_waited_for() {
    let one = connected(|_| {}).await;
    for (code, says) in [
        (1, "sh: fork: Cannot allocate memory"),
        (137, "Killed"),
        (126, "sh: /opt/daychain/bin/daychain: Text file busy"),
    ] {
        one.turns(json!({ "exits": code, "says": says }));
        one.app.is(&one.id, "away", "factory-down").await;
        one.is_well_again();
        one.app.ready(&one.id).await;
    }
}

#[tokio::test]
async fn a_door_that_is_busy_for_a_moment_is_waited_for() {
    let one = connected(|_| {}).await;
    for status in [404, 429, 503] {
        let busy = Bad::Status(status, json!({ "error": "busy" }));
        one.shop.bad("/api/identity", busy);
        one.cut();
        one.app.is(&one.id, "away", "factory-down").await;
        one.is_well_again();
        one.app.ready(&one.id).await;
    }
}

type How = fn(&One);

/// The cause was on the other side and is gone. Nobody has to press anything, and nobody saw the looks in between.
#[tokio::test]
async fn a_stop_ends_by_itself_when_its_cause_is_gone() {
    let one = connected(|s| s.limits.recheck = Duration::from_millis(200)).await;
    let (_, page) = one.app.page(&one.id, Scope::Full);
    let all: [(&str, How); 5] = [
        ("factory-too-old", |o| {
            o.shop.is(|is| is.protocol = (1, 1));
            o.cut();
        }),
        ("other-factory", |o| {
            o.shop.is(|is| is.seed = [9; 32]);
            o.cut();
        }),
        ("not-proven", |o| {
            o.shop.bad("/api/identity", Bad::Web);
            o.cut();
        }),
        ("no-daychain", |o| o.turns(json!({ "daychain": false }))),
        ("server-key-changed", |o| {
            o.turns(json!({ "key": crate::world::server_key(2) }))
        }),
    ];
    for (why, how) in all {
        how(&one);
        one.app.is(&one.id, "stopped", why).await;
        let (calls, states) = (one.world.calls().len(), page.states().len());
        until("looked at again", || one.world.calls().len() > calls + 1).await;
        assert_eq!(page.states().len(), states, "{why}: nothing moves");
        one.is_well_again();
        one.app.ready(&one.id).await;
    }
}

/// On another network the same name can lead to another machine.
#[tokio::test]
async fn back_on_the_own_network_it_connects_by_itself() {
    let one = connected(|_| {}).await;
    one.turns(json!({ "key": crate::world::server_key(2) }));
    one.app.is(&one.id, "stopped", "server-key-changed").await;
    one.is_well_again();
    one.app.woke();
    one.app.ready(&one.id).await;
}

/// A server that refused our key counts how often, and may shut us out.
#[tokio::test]
async fn a_login_that_was_refused_is_only_tried_again_by_a_person() {
    let one = connected(|s| s.limits.recheck = Duration::from_millis(50)).await;
    one.turns(json!({ "login": "refused" }));
    one.app.is(&one.id, "stopped", "login-refused").await;
    let calls = one.world.calls().len();
    one.app.woke();
    for_ms(500).await;
    assert_eq!(one.world.calls().len(), calls);
    one.is_well_again();
    one.app.try_now(&one.id).unwrap();
    one.app.ready(&one.id).await;
}

/// Somebody has to touch a key first, or the way there is slow.
#[tokio::test]
async fn a_line_that_needs_longer_gets_longer() {
    let slow = |s: &mut Settings| {
        s.limits.connect = Duration::from_millis(400);
        s.limits.longest_connect = Duration::from_secs(8);
    };
    let one = connected(slow).await;
    one.turns(json!({ "late": 1_000 }));
    one.app.is(&one.id, "away", "server-silent").await;
    one.app.ready(&one.id).await;
    one.app.close();

    let fresh = World::new();
    let mut is = one.well.clone();
    is["late"] = json!(1_000);
    fresh.server("build-01", is);
    one.shop.lets_in(CODE);
    let mut settings = fresh.settings(None);
    slow(&mut settings);
    let app = Connections::open(settings).unwrap();
    let mut step = app.start(json!({ "typed": "build-01" })).await;
    let mut presses = 0;
    let id = loop {
        let now = json_of(&step);
        let reply = match now["step"].as_str().unwrap() {
            "compare-key" => json!({ "keyIsRight": true }),
            "code" => json!({ "code": CODE }),
            "done" => break serde_json::from_value(now["connection"].clone()).unwrap(),
            _ => {
                presses += 1;
                json!({ "go": true })
            }
        };
        step = app.reply(&step, reply).await;
    };
    assert!(presses <= 4, "{presses}");
    app.ready(&id).await;
}

#[tokio::test]
async fn a_network_that_keeps_changing_does_not_keep_a_line_from_connecting() {
    let one = connected(|s| s.limits.check = Duration::from_secs(5)).await;
    one.turns(json!({ "late": 700 }));
    let start = Instant::now();
    until("connected", || one.app.state(&one.id)["is"] != "ready").await;
    while one.app.state(&one.id)["is"] != "ready" {
        assert!(
            start.elapsed() < Duration::from_secs(4),
            "it never connects"
        );
        one.app.woke();
        for_ms(200).await;
    }
}

/// Starts the factory on this computer, which ends again a moment after the app has connected.
struct Dying {
    factory: Arc<tokio::sync::Mutex<Factory>>,
    starts: Arc<AtomicUsize>,
}

impl LocalFactory for Dying {
    fn start(&self, _: &Path, _: Need) -> Started {
        let factory = self.factory.clone();
        let run = format!("run-{}", self.starts.fetch_add(1, SeqCst));
        Box::pin(async move {
            factory.lock().await.restart(&run).await;
            tokio::spawn(async move {
                for_ms(200).await;
                factory.lock().await.stop().await;
            });
            true
        })
    }
}

#[tokio::test]
async fn a_factory_here_that_keeps_ending_is_not_started_without_end() {
    let world = World::new();
    let here = world
        .factory("here", 1)
        .with_local_sign_in("made-up-local-sign-in");
    let mut settings = world.settings(Some(&here));
    let factory = Arc::new(tokio::sync::Mutex::new(here));
    let starts = Arc::<AtomicUsize>::default();
    settings.local = Arc::new(Dying {
        factory: factory.clone(),
        starts: starts.clone(),
    });
    let app = Connections::open(settings).unwrap();
    let step = app.start(json!({ "here": true })).await;
    let id = serde_json::from_value(json_of(&step)["connection"].clone()).unwrap();
    app.ready(&id).await;
    factory.lock().await.stop().await;
    for_ms(3_000).await;
    assert_eq!(starts.load(SeqCst), 1);
    app.is(&id, "away", "factory-down").await;
    // A person says so, and then it is tried once more.
    app.try_now(&id).unwrap();
    until("started again", || starts.load(SeqCst) == 2).await;
}
