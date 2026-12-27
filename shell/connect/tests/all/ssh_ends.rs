//! ssh never waits without an end, and never outlives the app.

use daychain_connect::{Connections, Limits};
use serde_json::{json, Value};
use std::{
    process::{Child, Command, Stdio},
    time::{Duration, Instant},
};

use crate::{
    factory::Factory,
    world::{for_ms, json_of, runs, until, App, World, CODE},
};

/// With the times of the app itself.
#[tokio::test]
async fn a_greeting_that_never_comes_ends_in_ten_seconds() {
    let world = World::new();
    let shop = world.factory("shop", 1);
    let mut server = world.serves("build-01", 1, &[&shop]);
    server["prints"] = json!("Mac password: ");
    server["hangs"] = json!("greeting");
    world.server("build-01", server);
    let mut settings = world.settings(None);
    settings.limits = Limits::default();
    let app = Connections::open(settings).unwrap();
    let step = app.start(json!({ "typed": "build-01" })).await;
    let step = app.reply(&step, json!({ "go": true })).await;
    let start = Instant::now();
    let step = app.reply(&step, json!({ "keyIsRight": true })).await;
    let took = start.elapsed();
    assert_eq!(
        json_of(&step),
        json!({ "step": "problem", "why": "server-silent" })
    );
    println!("ended after {took:.1?}");
    assert!((9..12).contains(&took.as_secs()), "{took:?}");
    let ssh = world.calls().last().unwrap().pid;
    until("ssh is gone", || !runs(ssh)).await;
}

#[tokio::test]
async fn ending_an_attempt_ends_its_ssh() {
    let world = World::new();
    world.server("build-01", json!({ "hangs": "before", "helper": true }));
    let app = world.open(None);
    let step = app.start(json!({ "typed": "build-01" })).await;
    let going = {
        let (app, step) = (app.clone(), step.attempt.clone());
        tokio::spawn(async move {
            app.add_reply(
                &step,
                serde_json::from_value(json!({ "go": true })).unwrap(),
            )
            .await
        })
    };
    let helper = world.path().join("helper");
    until("ssh and its helper run", || helper.exists()).await;
    for_ms(50).await;
    let ssh = world.calls()[1].pid;
    let helper: Value = serde_json::from_str(&std::fs::read_to_string(helper).unwrap()).unwrap();
    let helper = helper["pid"].as_i64().unwrap() as i32;
    assert!(runs(ssh) && runs(helper));
    app.add_cancel(&step.attempt);
    assert!(going.await.unwrap().is_err());
    until("ssh is gone", || !runs(ssh)).await;
    until("and so is what it started", || !runs(helper)).await;
    assert!(world.left().is_empty(), "nothing is left of it");
}

/// What ssh gets to see of this app's surroundings.
#[tokio::test]
async fn ssh_gets_little_of_the_environment() {
    let world = World::new();
    let app = world.open(None);
    app.start(json!({ "typed": "build-01" })).await;
    let env = world.calls()[0].env.clone();
    // The last ones come from the shell script in front of it.
    let known = [
        "HOME",
        "USER",
        "LOGNAME",
        "PATH",
        "SSH_AUTH_SOCK",
        "TMPDIR",
        "PWD",
        "SHLVL",
        "_",
        "OLDPWD",
        "__CF_USER_TEXT_ENCODING",
    ];
    assert!(
        env.iter().all(|name| known.contains(&name.as_str())),
        "{env:?}"
    );
}

const CHILD: &str = "DAYCHAIN_TEST_CHILD";
const APP: &str = "DAYCHAIN_TEST_APP";

/// Not a test of its own: the app in a process that other tests can stop and kill.
#[tokio::test]
#[ignore = "started by other tests"]
async fn the_app_in_a_process_of_its_own() {
    let folder = std::env::var(CHILD).unwrap();
    let mut settings = daychain_connect::Settings::new(
        std::env::var(APP).unwrap().into(),
        format!("{folder}/none").into(),
        "0.7.0",
        "x",
    );
    settings.ssh = format!("{folder}/ssh").into();
    let _app = Connections::open(settings).unwrap();
    tokio::time::sleep(Duration::from_secs(60)).await;
}

/// It ends with this value.
pub struct Apart(Child);
impl Drop for Apart {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

/// The app in a process of its own, with what it kept in the folder `app` before.
pub fn app_apart(world: &World, app: &str) -> Apart {
    let child = Command::new(std::env::current_exe().unwrap())
        .args([
            "ssh_ends::the_app_in_a_process_of_its_own",
            "--exact",
            "--ignored",
        ])
        .env(CHILD, world.path())
        .env(APP, world.path().join(app))
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn();
    Apart(child.unwrap())
}

/// Connected to a factory over the made-up ssh.
async fn apart(world: &World) -> (Factory, Apart) {
    let shop = world.factory("shop", 1);
    shop.lets_in(CODE);
    world.serves("build-01", 1, &[&shop]);
    let app = world.open(None);
    app.add("build-01", CODE).await;
    app.close();
    let calls = world.calls().len();
    shop.forget_heard();
    let child = app_apart(world, "app");
    until("it is connected", || {
        world.calls().len() > calls && !shop.asked("/api/events").is_empty()
    })
    .await;
    (shop, child)
}

#[tokio::test]
async fn a_hard_kill_of_the_app_ends_ssh() {
    let world = World::new();
    let (_shop, child) = apart(&world).await;
    let ssh = world.calls().last().unwrap().pid;
    assert!(runs(ssh));
    drop(child);
    until("ssh is gone", || !runs(ssh)).await;
}

/// For the app a stopped process is the same as a computer that slept: time has passed that it knows nothing of.
#[tokio::test]
async fn after_a_sleep_the_line_is_looked_at_by_itself() {
    let world = World::new();
    let (shop, child) = apart(&world).await;
    let looks = || shop.asked("/api/summary").len();
    let before = looks();
    for_ms(1_500).await;
    assert_eq!(looks(), before, "awake it asks for nothing");
    // SAFETY: a process that this test started.
    let signal = |s| assert_eq!(unsafe { libc::kill(child.0.id() as i32, s) }, 0);
    signal(libc::SIGSTOP);
    for_ms(5_000).await;
    signal(libc::SIGCONT);
    let start = Instant::now();
    until("it looked", || looks() > before).await;
    println!("looked {:.1?} after waking", start.elapsed());
    assert!(start.elapsed() < Duration::from_secs(2));
}
