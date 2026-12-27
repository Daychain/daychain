//! Lines that break, servers and services that go and come back, and an app that is killed.

use serde_json::json;
use std::time::Instant;

use super::lab::{body, change, new_action, numbers, on_screen, pieces, tell, text, Lab};
use crate::{
    adding::kill,
    ssh_ends::app_apart,
    world::{for_ms, until, App},
};

const COUNT: &str = "count 1000 every 4 as one";

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "needs Bun and DAYCHAIN_LINUX"]
async fn a_line_that_is_cut_in_a_stream_loses_and_doubles_nothing() {
    let (lab, code) = Lab::new();
    let (app, id, page) = on_screen(&lab, &text(&code, "code")).await;
    tell(&app, &id, COUNT).await;
    until("some came", || numbers(&page).len() > 200).await;
    // First on the server's side, then on ours.
    lab.lines("SIGKILL");
    until("it noticed", || app.state(&id)["is"] != "ready").await;
    app.ready(&id).await;
    until("more came", || numbers(&page).len() > 600).await;
    let ssh = lab.ssh();
    assert_eq!(ssh.len(), 1);
    kill(ssh[0]);
    until("all came", || numbers(&page).len() >= 1000).await;
    for_ms(100).await;
    assert_eq!(numbers(&page), (0..1000).collect::<Vec<_>>());
    assert_eq!(page.reloads(), 1, "nothing had to be loaded again");
    until("one line is left", || lab.ssh().len() == 1).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "needs Bun and DAYCHAIN_LINUX"]
async fn a_line_that_is_cut_in_an_answer() {
    let (lab, code) = Lab::new();
    let (app, id, page) = on_screen(&lab, &text(&code, "code")).await;
    let half = |path: Option<&str>| lab.does(json!({ "do": "half", "short": "one", "path": path }));
    let halfway = || lab.does(json!({ "do": "halfway", "short": "one" }))["yes"] == true;

    // A long answer to a question. It is worth nothing in part.
    let chat = tell(&app, &id, "write 3000000 as one").await;
    let written = || {
        let events = page.all("event");
        events.iter().any(|e| {
            e["type"] == "chat"
                && e["message"]["state"] == "done"
                && e["message"]["role"] == "orchestrator"
        })
    };
    until("it was written", written).await;
    let path = format!("/api/chat/sessions/{chat}/messages");
    half(Some(&path));
    let asked = {
        let (app, id, path) = (app.clone(), id.clone(), path.clone());
        tokio::spawn(async move { app.ask(&id, "GET", &path, None).await })
    };
    until("half of it came", halfway).await;
    lab.lines("SIGKILL");
    let lost = json!({ "got": "nothing", "sent": "maybe", "why": "server-silent" });
    assert_eq!(asked.await.unwrap(), lost);
    half(None);
    app.ready(&id).await;
    let whole = body(&app.ask(&id, "GET", &path, None).await);
    assert_eq!(whole[1]["body"].as_str().unwrap().len(), 3_000_004);

    // The answer to a decision. The factory says afterwards that it was received, and a repeat does not do it again.
    let list = body(
        &app.ask(&id, "GET", "/api/workstreams/demo/attention?open=1", None)
            .await,
    );
    let item = text(&list[0], "id");
    let (path, action) = (format!("/api/attention/{item}/resolve"), new_action());
    let answer = json!({ "answer": "Yes, from Monday", "seen": list[0]["seen"] });
    half(Some(&path));
    let asked = {
        let (app, id, path) = (app.clone(), id.clone(), path.clone());
        let (answer, action) = (answer.clone(), action.clone());
        tokio::spawn(async move { change(&app, &id, &path, answer, &action).await })
    };
    until("half of it came", halfway).await;
    kill(lab.ssh()[0]);
    let said = asked.await.unwrap();
    assert_eq!(
        (&said["got"], &said["sent"]),
        (&json!("nothing"), &json!("maybe"))
    );
    half(None);
    until("it noticed", || app.state(&id)["is"] != "ready").await;
    app.ready(&id).await;
    let known = body(
        &app.ask(&id, "GET", &format!("/api/actions/{action}"), None)
            .await,
    );
    assert_eq!(
        (&known["done"], &known["status"]),
        (&json!(true), &json!(200))
    );
    let again = change(&app, &id, &path, answer.clone(), &action).await;
    assert_eq!(body(&again)["id"], item.as_str());
    let twice = change(&app, &id, &path, answer, &new_action()).await;
    assert_eq!(twice["status"], 409, "the service itself has it once");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "needs Bun and DAYCHAIN_LINUX"]
async fn the_server_of_ssh_stops_and_starts() {
    let (lab, code) = Lab::new();
    let (app, id, page) = on_screen(&lab, &text(&code, "code")).await;
    let start = || lab.listen(json!({ "name": "build", "keys": ["ed25519"], "shorts": ["one"] }));
    tell(&app, &id, COUNT).await;
    until("some came", || numbers(&page).len() > 100).await;

    // Restarted as an update of the server does it: who is logged in stays.
    let before = lab.ssh();
    lab.does(json!({ "do": "hush", "name": "build", "lines": false }));
    start();
    for_ms(300).await;
    assert!(app.state(&id)["is"] == "ready" && lab.ssh() == before);

    // That line belongs to the server before, so the lab does not know it any more. This cuts it.
    kill(before[0]);
    app.ready(&id).await;
    lab.hush();
    app.is(&id, "away", "server-silent").await;
    for_ms(1_500).await;
    let back = Instant::now();
    start();
    app.ready(&id).await;
    println!(
        "connected again {:.1?} after the server was back",
        back.elapsed()
    );
    until("all came", || numbers(&page).len() >= 1000).await;
    assert_eq!(numbers(&page), (0..1000).collect::<Vec<_>>());
    assert_eq!(page.reloads(), 1);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "needs Bun and DAYCHAIN_LINUX"]
async fn the_service_stops_and_starts() {
    let (lab, code) = Lab::new();
    let (app, id, page) = on_screen(&lab, &text(&code, "code")).await;
    let chat = tell(&app, &id, "count 10 every 1 as before").await;
    until("all came", || numbers(&page).len() == 10).await;

    lab.service("stop", "one");
    app.is(&id, "away", "factory-down").await;
    let back = Instant::now();
    lab.service("start", "one");
    app.ready(&id).await;
    println!(
        "connected again {:.1?} after the service was started",
        back.elapsed()
    );
    until("everything is loaded again", || page.reloads() == 2).await;
    // The same factory, the same sign-in, and the same record.
    let path = format!("/api/chat/sessions/{chat}/messages");
    let kept = body(&app.ask(&id, "GET", &path, None).await);
    assert_eq!(kept.as_array().unwrap().len(), 2);

    // It breaks down in the middle of work.
    tell(&app, &id, "count 1000 every 4 as during").await;
    until("some came", || numbers(&page).len() > 60).await;
    let back = Instant::now();
    lab.service("crash", "one");
    until("everything is loaded again", || page.reloads() == 3).await;
    app.ready(&id).await;
    println!("connected again {:.1?} after a crash", back.elapsed());
    // The service gives the answer that it was in again, so only the pieces of the new one count.
    let after = || -> Vec<_> {
        let all = pieces(&page).into_iter();
        all.filter(|p| p.name == "after").map(|p| p.n).collect()
    };
    tell(&app, &id, "count 50 every 1 as after").await;
    until("all came", || after().len() == 50).await;
    assert_eq!(after(), (0..50).collect::<Vec<_>>());
}

/// The other side is there and says nothing more, as after a night asleep or on a network that is gone.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "needs Bun and DAYCHAIN_LINUX"]
async fn a_line_that_went_dead_is_replaced_after_waking() {
    let (lab, code) = Lab::new();
    let (app, id, page) = on_screen(&lab, &text(&code, "code")).await;
    let before = lab.ssh();
    lab.lines("SIGSTOP");
    let start = Instant::now();
    app.woke();
    until("another line", || {
        !lab.ssh().is_empty() && lab.ssh() != before
    })
    .await;
    app.ready(&id).await;
    println!("a dead line was replaced after {:.1?}", start.elapsed());
    assert_eq!(lab.ssh().len(), 1, "the dead one is gone");
    tell(&app, &id, "count 20 every 1 as one").await;
    until("all came", || numbers(&page).len() == 20).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "needs Bun and DAYCHAIN_LINUX"]
async fn after_a_hard_kill_of_the_app_nothing_is_left_on_either_side() {
    let (lab, code) = Lab::new();
    let (app, _, _) = on_screen(&lab, &text(&code, "code")).await;
    assert!(lab.logins() > 0);
    app.close();
    until("ssh is gone after quitting", || lab.ssh().is_empty()).await;
    until("nobody is logged in", || lab.logins() == 0).await;

    let child = app_apart(&lab.world, "app");
    let summaries = lab.calls("one", "GET /api/events?scope=summary");
    until("it is connected", || {
        lab.calls("one", "GET /api/events?scope=summary") > summaries
    })
    .await;
    assert_eq!(lab.ssh().len(), 1);
    assert!(lab.logins() > 0);
    let start = Instant::now();
    drop(child);
    until("ssh is gone", || lab.ssh().is_empty()).await;
    until("nobody is logged in and no bridge runs", || {
        lab.logins() == 0
    })
    .await;
    println!("nothing was left {:.1?} after a hard kill", start.elapsed());
}
