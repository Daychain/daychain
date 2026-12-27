//! What the pages of the app ask of a factory on another computer, carried as it is.

use daychain_connect::{Call, Carried, ConnectionId, Connections, NoAnswer, Reason, Reply, Sent};
use serde_json::{json, Value};
use std::{sync::atomic::Ordering::SeqCst, time::Duration};

use crate::{
    factory::{header, Bad, Factory},
    world::{for_ms, until, App, World, CODE},
};

fn call(id: &ConnectionId, method: &str, path: &str) -> Call {
    Call {
        connection: id.clone(),
        method: method.into(),
        path: path.into(),
        headers: vec![],
        body: None,
    }
}

async fn reply(app: &Connections, call: Call) -> Reply {
    match app.carry(call).await.unwrap() {
        Carried::Reply(reply) => *reply,
        Carried::Nothing { why, .. } => panic!("no answer: {why:?}"),
    }
}

async fn whole(mut reply: Reply) -> Vec<u8> {
    let mut all = vec![];
    while let Some(piece) = reply.next().await.unwrap() {
        all.extend_from_slice(&piece);
    }
    all
}

async fn joined(world: &World) -> (Factory, std::sync::Arc<Connections>, ConnectionId) {
    let there = world.factory("two", 2);
    there.lets_in(CODE);
    world.serves("build-01", 1, &[&there]);
    let app = world.open(None);
    let id = app.add("build-01", CODE).await;
    app.ready(&id).await;
    there.forget_heard();
    (there, app, id)
}

#[tokio::test]
async fn a_page_gets_the_answer_as_it_was_given() {
    let world = World::new();
    let (there, app, id) = joined(&world).await;
    let token = there.is(|is| is.tokens[0].clone());

    let mut asked = call(&id, "POST", "/api/v1/projects/shop/questions/Q1/answer?a=1");
    asked.body = Some(br#"{"option":"yes"}"#.to_vec());
    asked.headers = [
        ("Content-Type", "application/json"),
        ("Idempotency-Key", "k-1"),
        ("If-Match", "\"v1\""),
        // A page cannot say who it is, and not where this goes.
        ("Authorization", "Bearer of-the-page"),
        ("Host", "other.example"),
        ("Cookie", "a=b"),
        ("X-Forwarded-For", "10.0.0.1"),
    ]
    .map(|(n, v)| (n.to_string(), v.to_string()))
    .to_vec();
    let answer = reply(&app, asked).await;
    assert_eq!(answer.status, 200);
    let said = |name: &str| {
        answer
            .headers
            .iter()
            .find(|(n, _)| *n == name)
            .map(|(_, v)| v.as_str())
    };
    assert_eq!(
        (said("etag"), said("daychain-mark")),
        (Some("\"v1\""), Some("m7"))
    );
    assert_eq!(said("set-cookie"), None);
    let body: Value = serde_json::from_slice(&whole(answer).await).unwrap();
    assert_eq!(body["from"], "two");

    let heard = there
        .asked("/api/v1/projects/shop/questions/Q1/answer")
        .remove(0);
    let sent = |name: &str| header(&heard.head, name);
    assert_eq!(heard.body, br#"{"option":"yes"}"#);
    assert_eq!(sent("authorization"), Some(format!("Bearer {token}")));
    assert_eq!(sent("host").as_deref(), Some("localhost"));
    assert_eq!(
        (
            sent("idempotency-key").as_deref(),
            sent("if-match").as_deref()
        ),
        (Some("k-1"), Some("\"v1\""))
    );
    // What makes a trial of a call has to arrive. What the app does not know is refused, and not left out.
    let mut trial = call(&id, "POST", "/api/v1/goals");
    trial.headers = vec![("Daychain-Try".into(), "1".into())];
    reply(&app, trial.clone()).await;
    let there_said = header(&there.asked("/api/v1/goals")[0].head, "daychain-try");
    assert_eq!(there_said.as_deref(), Some("1"));
    trial.headers = vec![("Daychain-Later".into(), "1".into())];
    assert!(app.carry(trial.clone()).await.is_err());
    assert_eq!(there.asked("/api/v1/goals").len(), 1);
    assert_eq!(
        (
            sent("cookie"),
            sent("x-forwarded-for"),
            sent("x-daychain-protocol")
        ),
        (None, None, None)
    );

    // The private socket trusts whoever is on that computer, and a page here is not. So the factory hears that it is one, with every call.
    assert_eq!(sent("daychain-page").as_deref(), Some("1"));
    trial.headers = vec![("Daychain-Page".into(), "0".into())];
    assert!(app.carry(trial).await.is_err());

    // What the app asks itself has no such mark, and is held to the same addresses.
    let own = call(&id, "GET", "/api/v1/proofs");
    let (status, body) = app.own(own).await.unwrap();
    assert_eq!(status, 200);
    assert_eq!(
        serde_json::from_slice::<Value>(&body).unwrap()["from"],
        "two"
    );
    let heard = there.asked("/api/v1/proofs").remove(0);
    assert_eq!(header(&heard.head, "daychain-page"), None);
    assert!(app.own(call(&id, "POST", "/api/v1/join")).await.is_err());

    // Outside of /api/v1 the pages speak the first protocol, and say so.
    assert_eq!(reply(&app, call(&id, "GET", "/api/me")).await.status, 200);
    let heard = there.asked("/api/me").remove(0);
    assert_eq!(
        header(&heard.head, "x-daychain-protocol").as_deref(),
        Some("1")
    );

    // "It is still what you have" is an answer, and leads nowhere.
    let mut again = call(&id, "GET", "/api/v1/me");
    again.headers = vec![("If-None-Match".into(), "\"v1\"".into())];
    let answer = reply(&app, again).await;
    assert_eq!((answer.status, whole(answer).await.len()), (304, 0));
}

#[tokio::test]
async fn a_page_asks_nothing_that_makes_a_sign_in() {
    let world = World::new();
    let (there, app, id) = joined(&world).await;
    for (method, path) in [
        ("POST", "/api/join"),
        ("POST", "/api/join/look"),
        ("POST", "/api/pair/claim"),
        ("POST", "/api/v1/join"),
        ("POST", "/api/identity"),
        ("GET", "/x"),
    ] {
        assert!(app.carry(call(&id, method, path)).await.is_err(), "{path}");
    }
    assert!(app
        .carry(call(&ConnectionId::from("c_other"), "GET", "/api/me"))
        .await
        .is_err());
    assert_eq!(there.everything(), "");
}

#[tokio::test]
async fn a_live_stream_comes_as_it_happens_and_ends_with_its_page() {
    let world = World::new();
    let (there, app, id) = joined(&world).await;
    let before = there.all.streams.load(SeqCst);
    let mut asked = call(&id, "GET", "/api/events");
    asked.headers = vec![("Accept".into(), "text/event-stream".into())];
    let mut live = reply(&app, asked).await;
    let first = live.next().await.unwrap().unwrap();
    assert!(String::from_utf8_lossy(&first).contains("hello"));
    until("it stands", || there.all.streams.load(SeqCst) == before + 1).await;
    // Longer than a question may take in all, with nothing but signs of life.
    let end = tokio::time::Instant::now() + Duration::from_millis(1_800);
    while let Ok(piece) = tokio::time::timeout_at(end, live.next()).await {
        assert!(piece.unwrap().is_some());
    }
    there.publish(json!({ "type": "task", "n": 1 }));
    let news = live.next().await.unwrap().unwrap();
    assert!(String::from_utf8_lossy(&news).contains("\"n\":1"));
    drop(live);
    until("it is closed there", || {
        there.all.streams.load(SeqCst) == before
    })
    .await;
}

#[tokio::test]
async fn what_breaks_is_said_and_costs_no_other_call() {
    let world = World::new();
    let (there, app, id) = joined(&world).await;
    let why = |carried: Carried| match carried {
        Carried::Nothing { sent, why } => (sent, why),
        Carried::Reply(_) => panic!("an answer"),
    };
    there.bad("/api/v1/cut", Bad::Cut);
    let got = why(app.carry(call(&id, "POST", "/api/v1/cut")).await.unwrap());
    assert_eq!(got.0, Sent::Maybe, "it may have been done");
    // More than one answer may have.
    there.bad("/api/v1/endless", Bad::Endless);
    let mut endless = reply(&app, call(&id, "GET", "/api/v1/endless")).await;
    let end = loop {
        match endless.next().await {
            Ok(Some(_)) => {}
            other => break other,
        }
    };
    assert_eq!(end, Err(NoAnswer::Reason(Reason::TooMuchData)));
    drop(endless);
    assert_eq!(
        reply(&app, call(&id, "GET", "/api/v1/me")).await.status,
        200
    );

    // Signed out there: the page hears it, and the line is over until somebody signs in again.
    there.is(|is| is.tokens.clear());
    assert_eq!(
        reply(&app, call(&id, "GET", "/api/v1/me")).await.status,
        401
    );
    app.is(&id, "stopped", "signed-out").await;
    let got = why(app.carry(call(&id, "GET", "/api/v1/me")).await.unwrap());
    assert_eq!(got, (Sent::No, NoAnswer::Reason(Reason::SignedOut)));
}

#[tokio::test]
async fn a_slow_page_does_not_hold_up_the_others() {
    let world = World::new();
    let (there, app, id) = joined(&world).await;
    there.bad("/api/v1/large", Bad::Large(8 * 1024 * 1024));
    let held = reply(&app, call(&id, "GET", "/api/v1/large")).await;
    for_ms(200).await;
    let start = std::time::Instant::now();
    assert_eq!(
        reply(&app, call(&id, "GET", "/api/v1/me")).await.status,
        200
    );
    assert!(
        start.elapsed() < Duration::from_millis(500),
        "{:?}",
        start.elapsed()
    );
    assert_eq!(whole(held).await.len(), 8 * 1024 * 1024);
}
