//! Two factories at once, with the same ids in both.

use daychain_connect::Scope;
use serde_json::{json, Value};
use std::time::{Duration, Instant};

use crate::{
    factory::Bad,
    world::{for_ms, until, App, World, CODE},
};

#[tokio::test]
async fn the_same_ids_in_two_factories_never_mix() {
    let world = World::new();
    let one = world
        .factory("one", 1)
        .with_local_sign_in("made-up-local-sign-in");
    let two = world.factory("two", 2);
    two.lets_in(CODE);
    world.serves("build-01", 1, &[&two]);
    for f in [&one, &two] {
        let name = f.is(|is| is.name.clone());
        f.is(|is| {
            is.answers.insert(
                "/api/workstreams/w1".into(),
                json!({ "id": "w1", "of": name }),
            )
        });
    }
    let app = world.open(Some(&one));
    let (a, b) = (app.add_here().await, app.add("build-01", CODE).await);
    app.ready(&a).await;
    app.ready(&b).await;

    let (shown, a_page) = app.page(&a, Scope::Full);
    let (_, b_light) = app.page(&b, Scope::Summary);
    until("both listen", || {
        a_page.reloads() == 1 && !b_light.all("event").is_empty()
    })
    .await;
    // The answer of the first comes after a person has gone on to the second.
    one.bad("/api/workstreams/w1", Bad::Late(300));
    let late = {
        let (app, a) = (app.clone(), a.clone());
        tokio::spawn(async move { app.ask(&a, "GET", "/api/workstreams/w1", None).await })
    };
    for_ms(50).await;
    app.stream_close(shown);
    let (_, b_page) = app.page(&b, Scope::Full);
    until("the second listens", || b_page.reloads() == 1).await;
    let now = app.ask(&b, "GET", "/api/workstreams/w1", None).await;
    let of = |answer: &Value| {
        serde_json::from_str::<Value>(answer["body"].as_str().unwrap()).unwrap()["of"].clone()
    };
    assert_eq!(of(&now), "two");
    assert_eq!(of(&late.await.unwrap()), "one");

    // The same event numbers, at the same time, about the same workstream.
    let before = a_page.all("event").len();
    for n in 0..50 {
        let ids = [(&one, "one"), (&two, "two")].map(|(f, of)| {
            f.publish(json!({ "type": "task", "workstream": "w1", "n": n, "of": of }))
        });
        assert_eq!(ids[0], ids[1]);
    }
    until("all came", || b_page.numbers().len() == 50).await;
    for_ms(50).await;
    assert_eq!(b_page.numbers(), (0..50).collect::<Vec<_>>());
    assert!(b_page.all("event").iter().all(|e| e["of"] != "one"));
    assert_eq!(
        a_page.all("event").len(),
        before,
        "a closed stream says nothing more"
    );
    assert!(b_light.all("event").iter().all(|e| e["type"] == "summary"));

    // Each got only its own sign-in, and what was asked of the one was not asked of the other.
    let tokens = [&one, &two].map(|f| f.is(|is| is.tokens[0].clone()));
    assert!(one.everything().contains(&tokens[0]) && !one.everything().contains(&tokens[1]));
    assert!(two.everything().contains(&tokens[1]) && !two.everything().contains(&tokens[0]));

    // Two names that look the same point at each other.
    app.change(&a, Some("Shop"), None).unwrap();
    app.change(&b, Some("sh\u{200b}op"), None).unwrap();
    assert_eq!(app.view(&a).lookalike, Some(b.clone()));
    assert_ne!(app.view(&a).mark, app.view(&b).mark);
}

/// 200 events a second from two factories at once, for four seconds, with a person who reads meanwhile.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn two_hundred_events_a_second_from_both() {
    let world = World::new();
    let one = world
        .factory("one", 1)
        .with_local_sign_in("made-up-local-sign-in");
    let two = world.factory("two", 2);
    two.lets_in(CODE);
    world.serves("build-01", 1, &[&two]);
    let app = world.open(Some(&one));
    let (a, b) = (app.add_here().await, app.add("build-01", CODE).await);
    let pages = [&a, &b].map(|id| app.page(id, Scope::Full).1);
    until("both listen", || pages.iter().all(|p| p.reloads() == 1)).await;

    const MANY: u64 = 800;
    let mut sent = vec![];
    let mut turn = tokio::time::interval(Duration::from_millis(5));
    let slowest = {
        let (app, a, b) = (app.clone(), a.clone(), b.clone());
        tokio::spawn(async move {
            let mut slowest = Duration::ZERO;
            for _ in 0..60 {
                for id in [&a, &b] {
                    let start = Instant::now();
                    assert_eq!(
                        app.ask(id, "GET", "/api/workstreams", None).await["status"],
                        200
                    );
                    slowest = slowest.max(start.elapsed());
                }
                for_ms(50).await;
            }
            slowest
        })
    };
    for n in 0..MANY {
        turn.tick().await;
        sent.push(Instant::now());
        for f in [&one, &two] {
            f.publish(json!({ "type": "task", "n": n, "text": "x".repeat(300) }));
        }
    }
    let took = sent[0].elapsed();
    until("all came", || {
        pages.iter().all(|p| p.numbers().len() as u64 == MANY)
    })
    .await;
    let slowest = slowest.await.unwrap();
    for page in &pages {
        assert_eq!(
            page.numbers(),
            (0..MANY).collect::<Vec<_>>(),
            "each once and in order"
        );
        let mut late: Vec<_> = {
            let items = page.items.lock().unwrap();
            let came = items
                .iter()
                .filter_map(|(at, i)| Some((at, i["event"]["n"].as_u64()?)));
            came.map(|(at, n)| at.duration_since(sent[n as usize]))
                .collect()
        };
        late.sort();
        let (middle, worst) = (late[late.len() / 2], *late.last().unwrap());
        let batches = *page.batches.lock().unwrap();
        println!("{MANY} events in {took:.1?}: {middle:.1?} late in the middle, {worst:.1?} at worst, in {batches} pieces");
        assert!(middle < Duration::from_millis(60), "{middle:?}");
        assert!(batches < MANY as usize, "they are gathered");
    }
    println!("slowest call meanwhile: {slowest:.1?}");
    assert!(slowest < Duration::from_millis(500), "{slowest:?}");
    assert!([&a, &b].iter().all(|id| app.state(id)["is"] == "ready"));
}
