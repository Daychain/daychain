//! A factory that does harm is disconnected, and only that one.

use daychain_connect::{ConnectionId, Connections, Scope};
use serde_json::json;
use std::{
    sync::{
        atomic::{AtomicBool, Ordering::SeqCst},
        Arc,
    },
    time::{Duration, Instant},
};

use crate::{
    factory::{Bad, Factory},
    world::{for_ms, until, App, Page, World, CODE},
};

struct Both {
    _world: World,
    good: Factory,
    bad: Factory,
    app: Arc<Connections>,
    good_id: ConnectionId,
    bad_id: ConnectionId,
    good_page: Page,
}

/// One on each road, both over the made-up ssh, each with a line of its own.
async fn both() -> Both {
    let world = World::new();
    let (good, bad) = (world.factory("good", 1), world.factory("bad", 2));
    for f in [&good, &bad] {
        f.lets_in(CODE);
    }
    world.serves("build-01", 1, &[&good]);
    world.serves("build-02", 2, &[&bad]);
    let app = world.open(None);
    let good_id = app.add("build-01", CODE).await;
    let bad_id = app.add("build-02", CODE).await;
    app.ready(&good_id).await;
    app.ready(&bad_id).await;
    let (_, good_page) = app.page(&good_id, Scope::Full);
    until("the good one listens", || good_page.reloads() == 1).await;
    Both {
        _world: world,
        good,
        bad,
        app,
        good_id,
        bad_id,
        good_page,
    }
}

impl Both {
    /// Uses the good factory until `done`, and returns its slowest call.
    async fn good_works_while<T>(
        &self,
        done: impl std::future::Future<Output = T>,
    ) -> (T, Duration) {
        let over = AtomicBool::new(false);
        let work = async {
            let (mut slowest, mut n) = (Duration::ZERO, 0);
            while n < 20 || !over.load(SeqCst) {
                self.good.publish(json!({ "type": "task", "n": n }));
                n += 1;
                let start = Instant::now();
                let answer = self
                    .app
                    .ask(&self.good_id, "GET", "/api/workstreams", None)
                    .await;
                assert_eq!(answer["status"], 200, "{answer}");
                slowest = slowest.max(start.elapsed());
                for_ms(5).await;
            }
            (slowest, n)
        };
        let harm = async {
            let last = done.await;
            over.store(true, SeqCst);
            last
        };
        let (last, (slowest, n)) = tokio::join!(harm, work);
        until("the good one's events", || {
            self.good_page.numbers().len() as u64 == n
        })
        .await;
        assert_eq!(self.good_page.numbers(), (0..n).collect::<Vec<_>>());
        assert_eq!(self.app.state(&self.good_id)["is"], "ready");
        assert_eq!(self.good_page.reloads(), 1, "it was never disconnected");
        (last, slowest)
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_stream_that_does_harm_disconnects_that_factory_only() {
    let line = |text: &str| Bad::Stream(text.as_bytes().to_vec());
    let many = "data: {\"type\":\"task\"}\n\n".repeat(200);
    let all = [
        (
            "an endless line",
            line(&"x".repeat(64 * 1024)),
            "stopped",
            "too-much-data",
        ),
        (
            "an endless event",
            line(&format!("data: {}\n", "1".repeat(9_000))),
            "stopped",
            "too-much-data",
        ),
        (
            "50,000 events a second and more",
            line(&many),
            "stopped",
            "too-much-data",
        ),
        ("no JSON", line("data: <html>\n\n"), "away", "factory-down"),
        (
            "no text",
            Bad::Stream(vec![b'd', b'a', b't', b'a', b':', 0xff, 0xfe, b'\n', b'\n']),
            "away",
            "factory-down",
        ),
        ("a web page in its place", Bad::Web, "away", "factory-down"),
        ("a redirect", Bad::Redirect, "away", "factory-down"),
        ("no HTTP", Bad::Noise, "away", "factory-down"),
    ];
    for (what, bad, state, why) in all {
        let both = both().await;
        both.bad.bad("/api/events", bad);
        let (_, page) = both.app.page(&both.bad_id, Scope::Full);
        let ((), slowest) = both
            .good_works_while(both.app.is(&both.bad_id, state, why))
            .await;
        println!("{what}: {state} {why}; slowest call to the good factory {slowest:.1?}");
        assert!(slowest < Duration::from_millis(500), "{what}: {slowest:?}");
        assert!(page.numbers().is_empty());
        if state == "stopped" {
            let asked = both.bad.asked("/api/identity").len();
            for_ms(500).await;
            assert_eq!(
                both.bad.asked("/api/identity").len(),
                asked,
                "{what}: it does not come back by itself"
            );
        }
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn an_answer_that_does_harm() {
    let path = "/api/workstreams";
    let nothing = |sent: &str, why: &str| json!({ "got": "nothing", "sent": sent, "why": why });
    let all = [
        (
            "100 MB",
            Bad::Large(100 << 20),
            nothing("maybe", "too-much-data"),
            "stopped",
        ),
        (
            "no end",
            Bad::Endless,
            nothing("maybe", "too-much-data"),
            "stopped",
        ),
        (
            "a redirect",
            Bad::Redirect,
            nothing("maybe", "factory-down"),
            "ready",
        ),
        (
            "a web page",
            Bad::Web,
            nothing("maybe", "factory-down"),
            "ready",
        ),
        (
            "no HTTP",
            Bad::Noise,
            nothing("maybe", "factory-down"),
            "ready",
        ),
        // One call that hangs is not a broken line.
        ("silence", Bad::Silent, nothing("maybe", "timeout"), "ready"),
        (
            "one byte at a time",
            Bad::Drip,
            nothing("maybe", "timeout"),
            "ready",
        ),
        // The bridge still stands, so it is the factory and not the server.
        (
            "hanging up",
            Bad::Cut,
            nothing("maybe", "factory-down"),
            "ready",
        ),
    ];
    for (what, bad, said, state) in all {
        let both = both().await;
        both.bad.bad(path, bad);
        let ask = both.app.ask(&both.bad_id, "GET", path, None);
        let (answer, slowest) = both.good_works_while(ask).await;
        println!("{what}: {answer}; slowest call to the good factory {slowest:.1?}");
        assert_eq!(answer, said, "{what}");
        assert!(
            both.bad.asked("/followed").is_empty(),
            "a redirect is not followed"
        );
        assert!(slowest < Duration::from_millis(500), "{what}: {slowest:?}");
        if state == "ready" {
            both.app.ready(&both.bad_id).await;
        } else {
            both.app.is(&both.bad_id, state, "too-much-data").await;
            let taken = both.bad.all.written.load(SeqCst);
            // 32 MB in the answer, and at most as much again that had come in and was not looked at yet.
            assert!(taken < 70 << 20, "{what}: {taken} bytes were taken");
        }
    }
}

#[tokio::test]
async fn script_in_an_event_stays_text() {
    let world = World::new();
    let shop = world
        .factory("shop", 1)
        .with_local_sign_in("made-up-local-sign-in");
    let nasty = "</script><script>alert(1)</script>\u{2028}\"]};alert(1);//";
    shop.is(|is| is.name = format!("{nasty}\u{202e}\nshop"));
    let app = world.open(Some(&shop));
    let id = app.add_here().await;
    let (_, page) = app.page(&id, Scope::Full);
    until("it listens", || page.reloads() == 1).await;
    shop.publish(json!({ "type": "task", "n": 1, "text": nasty }));
    until("it came", || page.numbers() == [1]).await;
    // The page parses one JSON text, and what was in it comes out as it went in.
    assert_eq!(page.all("event").last().unwrap()["text"], nasty);
    let name = app.view(&id).name;
    assert!(
        name.chars().count() <= 40 && !name.contains(['\n', '\u{202e}', '\u{2028}']),
        "{name:?}"
    );
}

#[tokio::test]
async fn a_bridge_that_does_not_speak_in_frames() {
    let world = World::new();
    let shop = world.factory("shop", 1);
    shop.lets_in(CODE);
    let mut server = world.serves("build-01", 1, &[&shop]);
    let app = world.open(None);
    let id = app.add("build-01", CODE).await;
    app.ready(&id).await;
    app.change(&id, None, Some(true)).unwrap();
    until("off", || app.state(&id)["is"] == "off").await;
    server["noise"] = json!("Mac password: ");
    world.server("build-01", server.clone());
    app.change(&id, None, Some(false)).unwrap();
    app.is(&id, "away", "factory-down").await;
    server.as_object_mut().unwrap().remove("noise");
    server["greets"] = json!("{\"v\":2}");
    world.server("build-01", server.clone());
    app.is(&id, "stopped", "app-too-old").await;
    server["greets"] = json!("{\"v\":1,\"short\":\"other\",\"can\":\"open\"}");
    world.server("build-01", server);
    app.try_now(&id).unwrap();
    app.is(&id, "stopped", "no-daychain").await;
}

#[tokio::test]
async fn calls_that_are_not_on_the_list_never_leave() {
    let world = World::new();
    let shop = world
        .factory("shop", 1)
        .with_local_sign_in("made-up-local-sign-in");
    let app = world.open(Some(&shop));
    let id = app.add_here().await;
    app.ready(&id).await;
    shop.forget_heard();
    let action = Some(crate::world::ACTION);
    let all = [
        ("GET", "/api/config", None, None),
        ("POST", "/api/join", Some("{}"), action),
        ("DELETE", "/api/devices/me", None, action),
        ("GET", "http://example.com/api/me", None, None),
        ("GET", "/api/me", Some("{}"), None),
        ("GET", "/api/me", None, action),
        ("POST", "/api/projects", Some("{}"), None),
        ("POST", "/api/projects", Some("{}"), Some("short")),
        (
            "POST",
            "/api/projects",
            Some("{}"),
            Some("AAAAAAAAAAAAAAAAAAAA\r\n"),
        ),
        ("POST", "/api/projects", Some("no json"), action),
    ];
    for (method, path, body, action) in all {
        let asked = json!({ "connection": id, "method": method, "path": path, "body": body, "action": action });
        let refused = app
            .request(serde_json::from_value(asked.clone()).unwrap())
            .await;
        assert!(refused.is_err(), "{asked}");
    }
    assert_eq!(shop.everything(), "");
    let done = app
        .ask(&id, "POST", "/api/projects", Some(json!({ "name": "x" })))
        .await;
    assert_eq!(done["status"], 200);
    let heard = shop.asked("/api/projects").pop().unwrap();
    let said = |name| crate::factory::header(&heard.head, name);
    assert_eq!(
        said("x-daychain-action").as_deref(),
        Some(crate::world::ACTION)
    );
    assert_eq!(said("x-daychain-surface").as_deref(), Some("desktop"));
    assert_eq!(heard.body, b"{\"name\":\"x\"}");
}
