//! Talks to linux/test/joined/lab.ts, which has the servers. It ends all of them when this value goes, and also when this process is killed.

use daychain_connect::{ConnectionId, Connections, Limits, Request, Scope};
use serde_json::{json, Value};
use std::{
    fs,
    io::{BufRead, BufReader, Write},
    path::PathBuf,
    process::{Child, ChildStdin, ChildStdout, Command, Stdio},
    sync::{
        atomic::{AtomicU64, Ordering::SeqCst},
        Arc, Mutex,
    },
    time::{Instant, SystemTime, UNIX_EPOCH},
};

use crate::{
    real_ssh::only_these_settings,
    world::{json_of, until, App, Page, World},
};

pub struct Lab {
    pub world: World,
    child: Child,
    pipes: Mutex<Option<(ChildStdin, BufReader<ChildStdout>)>>,
}

impl Drop for Lab {
    fn drop(&mut self) {
        // It ends everything when its input closes.
        self.pipes.lock().unwrap().take();
        let _ = self.child.wait();
    }
}

impl Lab {
    /// With the factory "one" behind the server "build", and the code that `server:install` has shown for it.
    pub fn new() -> (Lab, Value) {
        let lab = Lab::empty();
        let code = lab.install("one", "Shop");
        lab.listen(json!({ "name": "build", "keys": ["ed25519"], "shorts": ["one"] }));
        lab.settings("");
        (lab, code)
    }

    pub fn empty() -> Lab {
        let linux = std::env::var("DAYCHAIN_LINUX").expect("DAYCHAIN_LINUX names a copy of linux/");
        let world = World::new();
        fs::create_dir(world.path().join("servers")).unwrap();
        let mut child = Command::new("bun")
            .arg(PathBuf::from(linux).join("test/joined/lab.ts"))
            .arg(world.path().join("servers"))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let out = BufReader::new(child.stdout.take().unwrap());
        let pipes = Mutex::new(Some((child.stdin.take().unwrap(), out)));
        only_these_settings(&world);
        Lab {
            world,
            child,
            pipes,
        }
    }

    pub fn does(&self, what: Value) -> Value {
        let mut line = String::new();
        {
            let mut pipes = self.pipes.lock().unwrap();
            let (to, from) = pipes.as_mut().unwrap();
            writeln!(to, "{what}").unwrap();
            from.read_line(&mut line).unwrap();
        }
        let said: Value = serde_json::from_str(&line).expect("the lab answers");
        assert!(said.get("error").is_none(), "{what}: {said}");
        said
    }

    pub fn install(&self, short: &str, name: &str) -> Value {
        self.does(json!({ "do": "install", "short": short, "name": name }))
    }
    pub fn service(&self, what: &str, short: &str) {
        self.does(json!({ "do": what, "short": short }));
    }
    pub fn listen(&self, mut how: Value) {
        how["do"] = json!("listen");
        self.does(how);
    }
    /// Stops the server "build" and cuts every line to it.
    pub fn hush(&self) {
        self.does(json!({ "do": "hush", "name": "build" }));
    }
    /// Does this to every process that serves a login on "build".
    pub fn lines(&self, how: &str) {
        let hit = self.does(json!({ "do": "lines", "name": "build", "how": how }));
        assert!(hit["processes"].as_u64().unwrap() > 0, "nobody was there");
    }
    pub fn logins(&self) -> usize {
        let there = self.does(json!({ "do": "logins", "name": "build" }));
        there["pids"].as_array().unwrap().len()
    }
    /// Every call that a factory was sent, as "GET /api/me".
    pub fn heard(&self, short: &str) -> Vec<Value> {
        let heard = self.does(json!({ "do": "heard", "short": short }));
        heard["lines"].as_array().unwrap().clone()
    }
    pub fn calls(&self, short: &str, call: &str) -> usize {
        let heard = self.heard(short);
        heard.iter().filter(|h| h["call"] == call).count()
    }
    pub fn has(&self, short: &str, words: &str) -> bool {
        self.does(json!({ "do": "has", "short": short, "words": words }))["yes"] == true
    }

    pub fn file(&self, name: &str) -> PathBuf {
        self.world.path().join("servers").join(name)
    }
    pub fn port(&self, name: &str) -> Option<String> {
        let text = fs::read_to_string(self.file(&format!("{name}.sshd"))).ok()?;
        text.lines().next()?.strip_prefix("Port ").map(Into::into)
    }
    /// What this server's sshd has written down since the last time.
    pub fn log(&self, name: &str) -> String {
        let file = self.file(&format!("{name}.log"));
        let text = fs::read_to_string(&file).unwrap();
        // Emptied and not removed: sshd writes on at the end of it.
        fs::write(&file, "").unwrap();
        text
    }

    /// The person's own ssh settings: the names of the servers, and one key. `more` stands first, so it wins.
    pub fn settings(&self, more: &str) {
        let me = std::env::var("USER").unwrap();
        let mut text = more.to_string();
        for name in ["build", "gate"] {
            if let Some(port) = self.port(name) {
                text += &format!("Host {name}\n  HostName 127.0.0.1\n  Port {port}\n");
            }
        }
        text += &format!("Host *\n  User {me}\n  IdentityFile \"{}\"\n  IdentitiesOnly yes\n  IdentityAgent none\n  UserKnownHostsFile \"{}\"\n", self.file("person").display(), self.file("known-to-the-person").display());
        fs::write(self.world.path().join("config"), text).unwrap();
    }

    /// The app with the limits and waits that it really has.
    pub fn open(&self) -> Arc<Connections> {
        let mut settings = self.world.settings(None);
        settings.limits = Limits::default();
        Connections::open(settings).unwrap()
    }

    /// Every ssh on this computer that uses this test's settings.
    pub fn ssh(&self) -> Vec<i32> {
        let mine = self.world.path().join("config").display().to_string();
        let said = Command::new("/bin/ps")
            .args(["-axo", "pid=,command="])
            .output()
            .unwrap();
        let all = String::from_utf8_lossy(&said.stdout).into_owned();
        all.lines()
            .filter(|l| l.contains("/usr/bin/ssh ") && l.contains(&mine))
            .map(|l| l.split_whitespace().next().unwrap().parse().unwrap())
            .collect()
    }
}

pub fn text(of: &Value, name: &str) -> String {
    of[name].as_str().unwrap().to_string()
}

/// The answer's own JSON.
pub fn body(answer: &Value) -> Value {
    assert_eq!(answer["got"], "answer", "{answer}");
    serde_json::from_str(answer["body"].as_str().unwrap()).unwrap()
}

/// Everything up to a factory that is on the screen, for a server with one.
pub async fn on_screen(lab: &Lab, code: &str) -> (Arc<Connections>, ConnectionId, Page) {
    let app = lab.open();
    let id = app.add("build", code).await;
    app.ready(&id).await;
    let (_, page) = app.page(&id, Scope::Full);
    until("it listens", || page.reloads() == 1).await;
    (app, id, page)
}

/// Adds the factory `short` of a server with several.
pub async fn choose(app: &Arc<Connections>, short: &str, code: &str) -> ConnectionId {
    let mut step = app.start(json!({ "typed": "build" })).await;
    loop {
        let now = json_of(&step);
        let reply = match now["step"].as_str().unwrap() {
            "target" => json!({ "go": true }),
            "compare-key" => json!({ "keyIsRight": true }),
            "choose" => json!({ "factory": short }),
            "code" => json!({ "code": code }),
            "done" => return serde_json::from_value(now["connection"].clone()).unwrap(),
            _ => panic!("not expected here: {now}"),
        };
        step = app.reply(&step, reply).await;
    }
}

/// An id for one press of a button.
pub fn new_action() -> String {
    static LAST: AtomicU64 = AtomicU64::new(0);
    format!("{:A>22}", LAST.fetch_add(1, SeqCst))
}

pub async fn change(
    app: &Arc<Connections>,
    id: &ConnectionId,
    path: &str,
    what: Value,
    action: &str,
) -> Value {
    let request = Request {
        connection: id.clone(),
        method: "POST".into(),
        path: path.into(),
        body: Some(what.to_string()),
        action: Some(action.into()),
    };
    serde_json::to_value(app.request(request).await.unwrap()).unwrap()
}

/// Lets the made-up model of this factory do something: "count 800 every 5 as one". Its answers come over the live stream.
pub async fn tell(app: &Arc<Connections>, id: &ConnectionId, what: &str) -> String {
    let made = json!({ "workstream": "demo" });
    let chat = change(app, id, "/api/chat/sessions", made, &new_action()).await;
    let chat = text(&body(&chat), "id");
    let path = format!("/api/chat/sessions/{chat}/messages");
    let sent = change(app, id, &path, json!({ "text": what }), &new_action()).await;
    assert_eq!(sent["status"], 200, "{sent}");
    chat
}

pub struct Piece {
    pub name: String,
    pub n: u64,
    /// From the moment the model wrote it to the moment the page had it, in ms.
    pub late: f64,
}

/// The pieces of the made-up model that a page got, in the order in which they came.
pub fn pieces(page: &Page) -> Vec<Piece> {
    let ago = |at: &Instant| at.elapsed().as_secs_f64() * 1000.0;
    let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap();
    let now = now.as_secs_f64() * 1000.0;
    let items = page.items.lock().unwrap();
    let read = |(at, item): &(Instant, Value)| {
        let event = item.get("event")?;
        if event["type"] != "chat.delta" {
            return None;
        }
        let words: Vec<_> = event["text"].as_str()?.trim().split(' ').collect();
        let [name, n, written] = words[..] else {
            return None;
        };
        let written: f64 = written.parse().ok()?;
        Some(Piece {
            name: name.to_string(),
            n: n.parse().ok()?,
            late: now - ago(at) - written,
        })
    };
    items.iter().filter_map(read).collect()
}

pub fn numbers(page: &Page) -> Vec<u64> {
    pieces(page).iter().map(|p| p.n).collect()
}
