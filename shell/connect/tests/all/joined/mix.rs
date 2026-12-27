//! Two factories on one server, with one name and the same ids, over one login.

use daychain_connect::Scope;
use serde_json::{json, Value};
use std::collections::HashSet;

use super::lab::{body, change, choose, new_action, pieces, tell, text, Lab};
use crate::world::{until, App};

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "needs Bun and DAYCHAIN_LINUX"]
async fn nothing_of_one_factory_reaches_the_other() {
    let lab = Lab::empty();
    let codes = ["one", "two"].map(|short| text(&lab.install(short, "Shop"), "code"));
    lab.listen(json!({ "name": "build", "keys": ["ed25519"], "shorts": ["one", "two"] }));
    lab.settings("");
    let app = lab.open();
    let one = choose(&app, "one", &codes[0]).await;
    let two = choose(&app, "two", &codes[1]).await;
    let both = [&one, &two];
    for id in both {
        app.ready(id).await;
    }
    assert_ne!(app.view(&one).mark, app.view(&two).mark);
    assert_eq!(app.view(&one).lookalike, Some(two.clone()));

    // The same ids in both.
    let mut open = vec![];
    let mut seen = json!(null);
    for id in both {
        let list = body(
            &app.ask(id, "GET", "/api/workstreams/demo/attention?open=1", None)
                .await,
        );
        open.push(text(&list[0], "id"));
        seen = list[0]["seen"].clone();
    }
    assert_eq!(open[0], open[1]);

    // An answer to the one, while the other shows a question with the same id.
    let path = format!("/api/attention/{}/resolve", open[0]);
    let said = json!({ "answer": "words-for-one-only", "seen": seen });
    let done = change(&app, &one, &path, said, &new_action()).await;
    assert_eq!(done["status"], 200);
    let left = |list: Value| list.as_array().unwrap().len();
    let ask = "/api/workstreams/demo/attention?open=1";
    assert_eq!(left(body(&app.ask(&one, "GET", ask, None).await)), 0);
    assert_eq!(left(body(&app.ask(&two, "GET", ask, None).await)), 1);

    // Both write at the same time.
    let pages = both.map(|id| app.page(id, Scope::Full).1);
    until("both listen", || pages.iter().all(|p| p.reloads() == 1)).await;
    let chats = [
        tell(&app, &one, "count 500 every 4 as one").await,
        tell(&app, &two, "count 500 every 4 as two").await,
    ];
    until("all came", || pages.iter().all(|p| pieces(p).len() >= 500)).await;
    for (page, name) in pages.iter().zip(["one", "two"]) {
        let all = pieces(page);
        assert!(all.iter().all(|p| p.name == name));
        let numbers: Vec<_> = all.iter().map(|p| p.n).collect();
        assert_eq!(numbers, (0..500).collect::<Vec<_>>());
    }
    let path = format!("/api/chat/sessions/{}/messages", chats[0]);
    assert_eq!(app.ask(&one, "GET", &path, None).await["status"], 200);
    assert_eq!(app.ask(&two, "GET", &path, None).await["status"], 404);

    // What each was sent, down to the sign-ins, and what each has written down.
    let used = || {
        ["one", "two"].map(|short| -> HashSet<String> {
            let heard = lab.heard(short);
            let used = heard.iter().filter_map(|h| h["authorization"].as_str());
            used.map(Into::into).collect()
        })
    };
    let sign_ins = used();
    assert!(sign_ins.iter().all(|s| s.len() == 1), "each knows one");
    assert!(sign_ins[0] != sign_ins[1]);
    let codes = codes.map(|c| c[5..].replace('-', ""));
    for (words, of) in [
        ("words-for-one-only", "one"),
        ("every 4 as one", "one"),
        ("every 4 as two", "two"),
        (&chats[1], "two"),
        (&codes[0], "one"),
        (&codes[1], "two"),
    ] {
        let other = if of == "one" { "two" } else { "one" };
        assert!(lab.has(of, words) && !lab.has(other, words), "{words}");
    }

    // On the server each one is put in the place of the other. Neither gets the sign-in of the other.
    lab.does(json!({ "do": "swap" }));
    lab.lines("SIGKILL");
    for id in both {
        app.is(id, "stopped", "other-factory").await;
    }
    assert!(used() == sign_ins);
    lab.does(json!({ "do": "swap" }));
    for id in both {
        app.try_now(id).unwrap();
        app.ready(id).await;
    }

    // The one goes. The other stays as it is, on a server whose key is still known.
    lab.service("stop", "one");
    app.is(&one, "away", "factory-down").await;
    assert_eq!(app.state(&two)["is"], "ready");
    lab.service("start", "one");
    app.ready(&one).await;
    assert!(app.remove(&one).await.unwrap().signed_out_there);
    assert_eq!(
        app.ask(&two, "GET", "/api/workstreams", None).await["status"],
        200
    );
    lab.lines("SIGKILL");
    until("it noticed", || app.state(&two)["is"] != "ready").await;
    app.ready(&two).await;
    assert_eq!(pages[1].reloads(), 1);
}
