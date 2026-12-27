//! What the tests need around the library: a folder, a made-up ssh with its servers, and a page that listens.

use base64::{engine::general_purpose::STANDARD, Engine};
use daychain_connect::{
    AddStep, ConnectionId, Connections, Limits, Outlet, Request, Scope, Settings, View,
};
use serde_json::{json, Value};
use std::{
    fs,
    os::unix::fs::PermissionsExt,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use crate::factory::{private_dir, Factory};

pub const CODE: &str = "AB3D-K7QM-2XWP";
pub const ACTION: &str = "AAAAAAAAAAAAAAAAAAAAAA";

/// Times that a test can wait for. The sizes stay those of the app.
pub fn quick() -> Limits {
    let ms = Duration::from_millis;
    Limits {
        connect: ms(3_000),
        read: ms(1_000),
        write: ms(1_000),
        answer: ms(5_000),
        transfer_silent: ms(1_500),
        silent: ms(1_500),
        slow: ms(800),
        first_wait: ms(50),
        longest_wait: ms(400),
        check: ms(500),
        ..Limits::default()
    }
}

/// A server's key, as in its .pub file.
pub fn server_key(letter: u8) -> String {
    let mut bytes = vec![0, 0, 0, 11];
    bytes.extend(b"ssh-ed25519");
    bytes.extend([0, 0, 0, 32]);
    bytes.extend([letter; 32]);
    format!("ssh-ed25519 {}", STANDARD.encode(bytes))
}

#[derive(Debug, Clone)]
pub struct Call {
    pub pid: i32,
    pub words: Vec<String>,
    pub env: Vec<String>,
}

pub struct World {
    dir: tempfile::TempDir,
}

fn made_up_ssh() -> PathBuf {
    let me = std::env::current_exe().unwrap();
    let mut above = me.ancestors();
    let found = above.find_map(|a| Some(a.join("examples/made-up-ssh")).filter(|p| p.is_file()));
    found.expect("cargo builds the examples together with the tests")
}

impl World {
    pub fn new() -> World {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir(dir.path().join("hosts")).unwrap();
        let world = World { dir };
        let (program, folder) = (made_up_ssh(), world.path());
        let script = format!(
            "#!/bin/sh\nexec '{}' '{}' \"$@\"\n",
            program.display(),
            folder.display()
        );
        let file = world.path().join("ssh");
        fs::write(&file, script).unwrap();
        fs::set_permissions(&file, fs::Permissions::from_mode(0o755)).unwrap();
        world
    }

    pub fn path(&self) -> &Path {
        self.dir.path()
    }
    /// Where the app keeps its things.
    pub fn app(&self) -> PathBuf {
        self.path().join("app")
    }

    pub fn factory(&self, name: &str, number: u8) -> Factory {
        Factory::new(self.path(), name, number)
    }

    /// The app, with the state folder of `here` as the factory on this computer.
    pub fn settings(&self, here: Option<&Factory>) -> Settings {
        let home = here.map_or(self.path().join("none"), |f| f.home.clone());
        let mut settings = Settings::new(self.app(), home, "0.7.0", "MacBook of Anna");
        settings.keychain = "daychain-spike".into();
        settings.ssh = self.path().join("ssh");
        settings.limits = quick();
        settings.online = || true;
        settings
    }

    pub fn open(&self, here: Option<&Factory>) -> Arc<Connections> {
        Connections::open(self.settings(here)).unwrap()
    }

    /// Makes or changes a server of the made-up ssh.
    pub fn server(&self, name: &str, is: Value) {
        let file = self.path().join("hosts").join(format!("{name}.json"));
        fs::write(file, is.to_string()).unwrap();
    }

    /// A server with these factories, all of them open.
    pub fn serves(&self, name: &str, key: u8, factories: &[&Factory]) -> Value {
        let list = factories.iter().map(|f| {
            let short = f.home.file_name().unwrap().to_str().unwrap();
            json!({ "short": short, "name": f.is(|is| is.name.clone()), "can": "open", "door": f.home.join("door.sock") })
        });
        let is = json!({ "address": format!("{name}.example.com"), "key": server_key(key), "factories": list.collect::<Vec<_>>() });
        self.server(name, is.clone());
        is
    }

    pub fn calls(&self) -> Vec<Call> {
        let text = fs::read_to_string(self.path().join("calls")).unwrap_or_default();
        let list = |v: &Value| {
            v.as_array()
                .unwrap()
                .iter()
                .map(|w| w.as_str().unwrap().to_string())
                .collect()
        };
        let read = |line: &str| {
            let v: Value = serde_json::from_str(line).unwrap();
            Call {
                pid: v["pid"].as_i64().unwrap() as i32,
                words: list(&v["words"]),
                env: list(&v["env"]),
            }
        };
        text.lines().map(read).collect()
    }

    /// The names of the app's files, without the one that only says that the folder is in use.
    pub fn left(&self) -> Vec<String> {
        let names = self.kept().into_iter().map(|(name, _)| name);
        names.filter(|name| name != "in-use").collect()
    }

    /// Every file of the app, to look for something that should not be there.
    pub fn kept(&self) -> Vec<(String, String)> {
        let mut all = vec![];
        for file in fs::read_dir(self.app()).unwrap() {
            let file = file.unwrap().path();
            let name = file.file_name().unwrap().to_str().unwrap().to_string();
            match fs::read_to_string(&file) {
                Ok(text) => all.push((name, text)),
                // The app has just put it in the place of another one.
                Err(e) => assert_eq!(e.kind(), std::io::ErrorKind::NotFound, "{name}"),
            }
        }
        all.sort();
        all
    }
}

pub fn runs(pid: i32) -> bool {
    // SAFETY: signal 0 only asks whether the process is there.
    unsafe { libc::kill(pid, 0) == 0 }
}

/// Waits up to ten seconds for something to become true.
pub async fn until(what: &str, mut is: impl FnMut() -> bool) {
    let start = Instant::now();
    while !is() {
        assert!(
            start.elapsed() < Duration::from_secs(10),
            "still not: {what}"
        );
        tokio::time::sleep(Duration::from_millis(5)).await;
    }
}

pub async fn for_ms(ms: u64) {
    tokio::time::sleep(Duration::from_millis(ms)).await;
}

/// A page that keeps what it hears, item by item, with the time.
#[derive(Clone, Default)]
pub struct Page {
    pub items: Arc<Mutex<Vec<(Instant, Value)>>>,
    pub batches: Arc<Mutex<usize>>,
}

impl Page {
    pub fn outlet(&self) -> Outlet {
        let page = self.clone();
        Box::new(move |text| {
            let Value::Array(items) = serde_json::from_str(&text).expect("the page gets JSON")
            else {
                panic!("the page gets lists");
            };
            assert!(!items.is_empty());
            *page.batches.lock().unwrap() += 1;
            let now = Instant::now();
            page.items
                .lock()
                .unwrap()
                .extend(items.into_iter().map(|i| (now, i)));
            true
        })
    }

    pub fn all(&self, name: &str) -> Vec<Value> {
        let items = self.items.lock().unwrap();
        items
            .iter()
            .filter_map(|(_, i)| i.get(name).cloned())
            .collect()
    }
    pub fn states(&self) -> Vec<Value> {
        self.all("state")
    }
    /// The numbers of the events of the kind "n", in the order in which they came.
    pub fn numbers(&self) -> Vec<u64> {
        self.all("event")
            .iter()
            .filter_map(|e| e["n"].as_u64())
            .collect()
    }
    pub fn reloads(&self) -> usize {
        self.all("reload").len()
    }
}

/// What a test does over and over with the app.
pub trait App {
    fn view(&self, id: &ConnectionId) -> View;
    fn state(&self, id: &ConnectionId) -> Value;
    fn ready(&self, id: &ConnectionId) -> impl std::future::Future<Output = ()>;
    fn is(
        &self,
        id: &ConnectionId,
        state: &str,
        why: &str,
    ) -> impl std::future::Future<Output = ()>;
    fn page(&self, id: &ConnectionId, scope: Scope) -> (u32, Page);
    fn start(&self, how: Value) -> impl std::future::Future<Output = AddStep>;
    fn reply(&self, step: &AddStep, reply: Value) -> impl std::future::Future<Output = AddStep>;
    fn add(&self, typed: &str, code: &str) -> impl std::future::Future<Output = ConnectionId>;
    fn add_here(&self) -> impl std::future::Future<Output = ConnectionId>;
    fn ask(
        &self,
        id: &ConnectionId,
        method: &str,
        path: &str,
        body: Option<Value>,
    ) -> impl std::future::Future<Output = Value>;
}

pub fn json_of(step: &AddStep) -> Value {
    let mut v = serde_json::to_value(step).unwrap();
    v.as_object_mut().unwrap().remove("attempt");
    v
}

impl App for Arc<Connections> {
    fn view(&self, id: &ConnectionId) -> View {
        self.views()
            .into_iter()
            .find(|v| v.id == *id)
            .expect("it is in the list")
    }
    fn state(&self, id: &ConnectionId) -> Value {
        serde_json::to_value(self.view(id).state).unwrap()
    }
    async fn ready(&self, id: &ConnectionId) {
        until("ready", || self.state(id)["is"] == "ready").await;
    }
    async fn is(&self, id: &ConnectionId, state: &str, why: &str) {
        let start = Instant::now();
        loop {
            let now = self.state(id);
            if now["is"] == state && now["why"] == why {
                return;
            }
            assert!(
                start.elapsed() < Duration::from_secs(10),
                "wanted {state} {why}, it is {now}"
            );
            for_ms(5).await;
        }
    }
    fn page(&self, id: &ConnectionId, scope: Scope) -> (u32, Page) {
        let page = Page::default();
        (self.stream_open(id, scope, page.outlet()).unwrap(), page)
    }
    async fn start(&self, how: Value) -> AddStep {
        self.add_start(serde_json::from_value(how).unwrap())
            .await
            .unwrap()
    }
    async fn reply(&self, step: &AddStep, reply: Value) -> AddStep {
        self.add_reply(&step.attempt, serde_json::from_value(reply).unwrap())
            .await
            .unwrap()
    }
    /// The whole way, for a server with one factory.
    async fn add(&self, typed: &str, code: &str) -> ConnectionId {
        let mut step = self.start(json!({ "typed": typed })).await;
        loop {
            let now = json_of(&step);
            let reply = match now["step"].as_str().unwrap() {
                "target" => json!({ "go": true }),
                "compare-key" => json!({ "keyIsRight": true }),
                "code" => json!({ "code": code }),
                "done" => return serde_json::from_value(now["connection"].clone()).unwrap(),
                other => panic!("not expected here: {other} {now}"),
            };
            step = self.reply(&step, reply).await;
        }
    }
    async fn add_here(&self) -> ConnectionId {
        let step = json_of(&self.start(json!({ "here": true })).await);
        assert_eq!(step["step"], "done", "{step}");
        serde_json::from_value(step["connection"].clone()).unwrap()
    }
    async fn ask(&self, id: &ConnectionId, method: &str, path: &str, body: Option<Value>) -> Value {
        let action = (method != "GET").then(|| ACTION.to_string());
        let (method, path) = (method.to_string(), path.to_string());
        let body = body.map(|b| b.to_string());
        let request = Request {
            connection: id.clone(),
            method,
            path,
            body,
            action,
        };
        serde_json::to_value(self.request(request).await.unwrap()).unwrap()
    }
}

impl Factory {
    pub fn lets_in(&self, code: &str) {
        self.is(|is| is.code = Some((code.replace('-', ""), 0)));
    }
}

pub fn open_dir(dir: &Path) {
    private_dir(dir);
    fs::set_permissions(dir, fs::Permissions::from_mode(0o777)).unwrap();
}
