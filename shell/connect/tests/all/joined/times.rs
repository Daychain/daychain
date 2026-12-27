//! How long things take with the real ssh on this computer. The limits here only catch a mistake; the numbers are printed.

use daychain_connect::Fetched;
use serde_json::json;
use std::{
    fs,
    time::{Duration, Instant},
};

use super::lab::{new_action, on_screen, pieces, tell, text, Lab};
use crate::world::{for_ms, until, App};

fn spread(mut all: Vec<f64>) -> (f64, f64, f64) {
    all.sort_by(f64::total_cmp);
    (
        all[all.len() / 2],
        all[all.len() * 99 / 100],
        all[all.len() - 1],
    )
}
fn show(what: &str, all: Vec<f64>) -> f64 {
    let many = all.len();
    let (middle, most, worst) = spread(all);
    println!("{what} ({many}): {middle:.1} ms in the middle, 99 of 100 within {most:.1} ms, {worst:.1} ms at worst");
    worst
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "needs Bun and DAYCHAIN_LINUX"]
async fn how_long_calls_events_and_files_take() {
    let (lab, code) = Lab::new();
    let start = Instant::now();
    let (app, id, page) = on_screen(&lab, &text(&code, "code")).await;
    println!("added and on the screen in {:.1?}", start.elapsed());
    let call = || {
        let (app, id) = (app.clone(), id.clone());
        async move {
            let start = Instant::now();
            let said = app.ask(&id, "GET", "/api/workstreams", None).await;
            assert_eq!(said["status"], 200, "{said}");
            start.elapsed().as_secs_f64() * 1000.0
        }
    };

    let mut one_by_one = vec![];
    for _ in 0..200 {
        one_by_one.push(call().await);
    }
    show("calls one after the other", one_by_one);
    let start = Instant::now();
    let all: Vec<_> = (0..200).map(|_| tokio::spawn(call())).collect();
    let mut at_once = vec![];
    for one in all {
        at_once.push(one.await.unwrap());
    }
    println!("200 calls at once were done in {:.1?}", start.elapsed());
    assert!(show("calls at once", at_once) < 5_000.0);

    // 200 events a second, first alone and then beside someone who reads.
    for (what, beside) in [("events", false), ("events beside calls", true)] {
        let had = pieces(&page).len();
        tell(&app, &id, "count 800 every 5 as one").await;
        let mut slowest: f64 = 0.0;
        while beside && pieces(&page).len() < had + 700 {
            slowest = slowest.max(call().await);
            for_ms(20).await;
        }
        until("all came", || pieces(&page).len() == had + 800).await;
        let late = pieces(&page)[had..].iter().map(|p| p.late).collect();
        assert!(show(what, late) < 2_000.0);
        if beside {
            println!("the slowest call beside them took {slowest:.1} ms");
        }
        // The turn has to end before the next one can begin.
        for_ms(200).await;
    }

    let bytes: Vec<u8> = (0..24 * 1024 * 1024)
        .map(|n: usize| (n * 31 % 251) as u8)
        .collect();
    let (bundle, back) = (
        lab.world.path().join("project"),
        lab.world.path().join("result"),
    );
    fs::write(&bundle, &bytes).unwrap();
    let start = Instant::now();
    let sent = app.send_file(&id, &new_action(), &bundle, |_, _| {}).await;
    let sent = serde_json::to_value(sent.unwrap()).unwrap();
    assert_eq!(sent["body"], json!({ "bytes": bytes.len() }).to_string());
    println!(
        "24 MB sent in {:.1?}, with a login of its own",
        start.elapsed()
    );
    let start = Instant::now();
    let got = app.fetch_result(&id, "demo", &back, |_, _| {}).await;
    let got = got.unwrap();
    assert!(matches!(got, Fetched::File(_)), "{got:?}");
    assert!(fs::read(&back).unwrap() == bytes);
    println!(
        "24 MB fetched in {:.1?}, with a login of its own",
        start.elapsed()
    );
    until("only the line of the connection is left", || {
        lab.ssh().len() == 1
    })
    .await;

    let start = Instant::now();
    lab.lines("SIGKILL");
    until("it noticed", || app.state(&id)["is"] != "ready").await;
    app.ready(&id).await;
    println!("connected again {:.1?} after a cut", start.elapsed());
    assert!(start.elapsed() < Duration::from_secs(10));
}
