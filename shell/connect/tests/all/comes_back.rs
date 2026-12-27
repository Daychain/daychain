//! After a cut, a silence, a restart or a sleep: connected again and loaded again, and nothing twice.

use daychain_connect::{ConnectionId, Connections, Scope};
use serde_json::json;
use std::sync::{atomic::Ordering::SeqCst, Arc};

use crate::{
    adding::kill,
    factory::Factory,
    world::{for_ms, json_of, runs, until, App, Page, World, CODE},
};

struct One {
    world: World,
    shop: Factory,
    app: Arc<Connections>,
    id: ConnectionId,
    page: Page,
}

async fn over_ssh() -> One {
    let world = World::new();
    let shop = world.factory("shop", 1);
    shop.lets_in(CODE);
    world.serves("build-01", 1, &[&shop]);
    let app = world.open(None);
    let id = app.add("build-01", CODE).await;
    app.ready(&id).await;
    let (_, page) = app.page(&id, Scope::Full);
    until("it listens", || page.reloads() == 1).await;
    One {
        world,
        shop,
        app,
        id,
        page,
    }
}

impl One {
    fn publish(&self, numbers: std::ops::Range<u64>) {
        for n in numbers {
            self.shop.publish(json!({ "type": "task", "n": n }));
        }
    }
    fn ssh(&self) -> i32 {
        self.world.calls().last().unwrap().pid
    }
    async fn came(&self, to: u64) {
        until("all came", || self.page.numbers().len() as u64 >= to).await;
        for_ms(50).await;
        assert_eq!(
            self.page.numbers(),
            (0..to).collect::<Vec<_>>(),
            "each once and in order"
        );
    }
}

#[tokio::test]
async fn after_a_cut_nothing_is_missed_and_nothing_doubled() {
    let one = over_ssh().await;
    one.publish(0..5);
    one.came(5).await;
    for round in 1..4 {
        let ssh = one.ssh();
        kill(ssh);
        // Published while nobody listens.
        one.publish(round * 5..round * 5 + 5);
        until("a new ssh", || one.ssh() != ssh).await;
        one.app.ready(&one.id).await;
        one.came(round * 5 + 5).await;
    }
    assert_eq!(
        one.page.reloads(),
        1,
        "it went on where it was, so there is nothing to load again"
    );
    assert!(one.page.states().iter().any(|s| s["is"] == "away"));
}

#[tokio::test]
async fn what_a_factory_sends_twice_arrives_once() {
    let one = over_ssh().await;
    one.shop.is(|is| is.repeats = true);
    one.publish(0..10);
    one.came(10).await;
    let ssh = one.ssh();
    kill(ssh);
    one.publish(10..12);
    until("a new ssh", || one.ssh() != ssh).await;
    one.came(12).await;
    assert_eq!(one.page.reloads(), 1);
}

#[tokio::test]
async fn after_a_restart_everything_is_loaded_again() {
    let mut one = over_ssh().await;
    one.publish(0..5);
    one.came(5).await;
    one.shop.restart("run-2").await;
    until("loaded again", || one.page.reloads() == 2).await;
    one.publish(5..10);
    one.came(10).await;
    // The new run counts from a lower number. What it says is new all the same.
    one.shop.stop().await;
    one.app.is(&one.id, "away", "factory-down").await;
    one.shop.restart("run-3").await;
    until("loaded again", || one.page.reloads() == 3).await;
    one.publish(10..12);
    one.came(12).await;
}

#[tokio::test]
async fn a_silent_line_is_first_slow_and_then_lost() {
    let one = over_ssh().await;
    one.shop.all.frozen.store(true, SeqCst);
    until("slow", || one.app.state(&one.id)["slow"] == true).await;
    until("lost", || one.app.state(&one.id)["is"] != "ready").await;
    one.shop.all.frozen.store(false, SeqCst);
    one.app.ready(&one.id).await;
    until("listens", || one.shop.all.streams.load(SeqCst) == 2).await;
    one.publish(0..3);
    one.came(3).await;
    let states = one.page.states();
    let away = states
        .iter()
        .find(|s| s["is"] == "away")
        .expect("it was away");
    assert_eq!(away["why"], "server-silent");
    assert!(away["lastSeen"].as_u64().is_some());
}

/// The other side is gone without a word, as after a night asleep. Waking finds that out at once.
#[tokio::test]
async fn after_waking_a_dead_line_is_replaced_at_once() {
    let one = over_ssh().await;
    let ssh = one.ssh();
    // SAFETY: a process that this test started through the library.
    unsafe { libc::kill(ssh, libc::SIGSTOP) };
    let start = std::time::Instant::now();
    one.app.woke();
    until("a new ssh", || one.ssh() != ssh).await;
    one.app.ready(&one.id).await;
    println!("connected again {:.1?} after waking", start.elapsed());
    assert!(
        start.elapsed().as_millis() < 1_400,
        "sooner than the silence would have shown it"
    );
    until("the old ssh is gone", || !runs(ssh)).await;
    one.publish(0..3);
    one.came(3).await;
}

/// A line that still works is kept.
#[tokio::test]
async fn waking_does_not_disturb_a_good_line() {
    let one = over_ssh().await;
    let ssh = one.ssh();
    one.app.woke();
    for_ms(700).await;
    assert_eq!(one.ssh(), ssh);
    assert_eq!(one.page.reloads(), 1);
    assert!(one.page.states().iter().all(|s| s["is"] == "ready"));
}

#[tokio::test]
async fn a_factory_that_says_goodbye_is_believed() {
    let one = over_ssh().await;
    one.shop
        .publish(json!({ "type": "bye", "why": "updating" }));
    until("away", || {
        one.page
            .states()
            .iter()
            .any(|s| s["is"] == "away" && s["why"] == "factory-updating")
    })
    .await;
    one.app.ready(&one.id).await;

    // Signed out there: its sign-in is forgotten, and only a new code helps.
    one.shop.is(|is| is.tokens.clear());
    one.shop
        .publish(json!({ "type": "bye", "why": "signed-out" }));
    one.app.is(&one.id, "stopped", "signed-out").await;
    assert!(!one
        .world
        .kept()
        .iter()
        .any(|(_, text)| text.contains("made-up-token")));
    let view = serde_json::to_value(one.app.view(&one.id)).unwrap();
    assert!(view["summary"].is_null() && view["me"].is_null());
    one.shop.lets_in(CODE);
    let step = one.app.start(json!({ "again": one.id })).await;
    assert_eq!(
        json_of(&step),
        json!({ "step": "code", "factoryName": "shop" })
    );
    let step = one.app.reply(&step, json!({ "code": CODE })).await;
    assert_eq!(
        json_of(&step),
        json!({ "step": "done", "connection": one.id })
    );
    one.app.ready(&one.id).await;
    assert_eq!(one.app.views().len(), 1);
}

#[tokio::test]
async fn off_means_that_nothing_runs() {
    let one = over_ssh().await;
    let ssh = one.ssh();
    one.app.change(&one.id, None, Some(true)).unwrap();
    until("ssh is gone", || !runs(ssh)).await;
    assert_eq!(one.app.state(&one.id)["is"], "off");
    let calls = one.world.calls().len();
    one.app.woke();
    for_ms(300).await;
    assert_eq!(one.world.calls().len(), calls);
    let asked = one.app.ask(&one.id, "GET", "/api/me", None).await;
    assert_eq!(
        (&asked["got"], &asked["sent"]),
        (&json!("nothing"), &json!("no"))
    );
    one.app.change(&one.id, None, Some(false)).unwrap();
    one.app.ready(&one.id).await;
}

#[tokio::test]
async fn a_removed_factory_is_signed_out_and_forgotten() {
    let one = over_ssh().await;
    let other = one.world.factory("other", 2);
    other.lets_in(CODE);
    let mut server = one.world.serves("build-01", 1, &[&one.shop]);
    let mut second = one.world.serves("again", 1, &[&other]);
    // The same server under another name: a key is kept for each name that a person typed.
    second["address"] = server["address"].take();
    one.world.server("again", second);
    one.world.serves("build-01", 1, &[&one.shop]);
    let kept = one.app.add("again", CODE).await;
    let ssh = one.ssh();
    one.app.ready(&kept).await;

    let removed = one.app.remove(&one.id).await.unwrap();
    assert!(removed.signed_out_there);
    let goodbye = one.shop.asked("/api/devices/me").pop().unwrap();
    assert_eq!(
        (goodbye.method.as_str(), &goodbye.body[..]),
        ("DELETE", &b"{\"alsoWhatItAdded\":false}"[..])
    );
    assert!(one.shop.is(|is| is.tokens.is_empty()));
    assert_eq!(one.app.views().len(), 1);
    assert_eq!(one.app.open_streams(), 0);
    let kept_text: String = one.world.kept().into_iter().map(|(_, text)| text).collect();
    assert!(!kept_text.contains(&one.shop.key()) && !kept_text.contains("made-up-token-shop"));
    let servers = std::fs::read_to_string(one.world.app().join("servers")).unwrap();
    assert!(
        !servers.contains(" build-01\n") && servers.contains(" again\n"),
        "{servers}"
    );
    assert!(runs(ssh), "the other one goes on");
    assert!(one.app.remove(&one.id).await.is_err());

    // One that cannot be reached goes from the list just the same, and it says so.
    one.world.server(
        "again",
        json!({ "key": "x", "refused_before": "Connection refused" }),
    );
    kill(ssh);
    one.app.is(&kept, "away", "server-silent").await;
    assert!(!one.app.remove(&kept).await.unwrap().signed_out_there);
    assert!(one.app.views().is_empty());
}

/// The page loaded again and forgot its streams.
#[tokio::test]
async fn a_page_that_loads_again_leaves_no_stream_behind() {
    let one = over_ssh().await;
    until("two streams", || one.shop.all.streams.load(SeqCst) == 2).await;
    one.app.page_loads();
    assert_eq!(one.app.open_streams(), 0);
    until("one is left", || one.shop.all.streams.load(SeqCst) == 1).await;
    one.app.ready(&one.id).await;
    let list = Page::default();
    one.app.watch(list.outlet());
    until("the list came", || list.items.lock().unwrap().len() == 1).await;
    one.app.change(&one.id, Some("New name"), None).unwrap();
    until("the list again", || {
        list.items.lock().unwrap().last().unwrap().1["name"] == "New name"
    })
    .await;
    one.app.close();
    one.app.watch(list.outlet());
}
