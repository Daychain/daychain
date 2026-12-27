//! A stand-in factory behind a private socket. It keeps to the contract, except where a test tells it to misbehave.

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use ring::signature::{Ed25519KeyPair, KeyPair};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    fs,
    os::unix::fs::PermissionsExt,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicU64, AtomicUsize, Ordering::SeqCst},
        Arc, Mutex,
    },
    time::Duration,
};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{UnixListener, UnixStream},
    sync::broadcast,
    task::JoinHandle,
    time::{sleep, Instant},
};

/// What it does instead of answering a path in the proper way.
#[derive(Clone, Debug)]
pub enum Bad {
    Status(u16, Value),
    Redirect,
    /// Text that is not JSON.
    Web,
    /// This many bytes of JSON.
    Large(usize),
    /// Without a length before it, and without an end.
    Endless,
    /// Answers in the proper way, but this many ms later.
    Late(u64),
    /// Takes the question and never answers.
    Silent,
    /// One byte each 50 ms, without an end.
    Drip,
    /// Takes the question and hangs up.
    Cut,
    /// Bytes that are no HTTP.
    Noise,
    /// Any bytes on the live stream, over and over.
    Stream(Vec<u8>),
}

#[derive(Clone, Debug)]
pub struct Heard {
    pub method: String,
    pub path: String,
    pub head: String,
    pub body: Vec<u8>,
}

pub struct Is {
    pub seed: [u8; 32],
    pub name: String,
    pub person: String,
    pub protocol: (u32, u32),
    pub moved: bool,
    pub tls: Option<String>,
    /// Going on after a cut, it sends the last events a second time.
    pub repeats: bool,
    /// Signs something else than it was asked to.
    pub liar: bool,
    pub tokens: Vec<String>,
    /// The open code and how often it was wrong.
    pub code: Option<(String, u32)>,
    /// What a link is for. An owner has to say yes first while `waits`.
    pub invited: Option<Value>,
    pub waits: bool,
    pub bad: HashMap<String, Bad>,
    pub uploads: HashMap<String, usize>,
    pub result: Vec<u8>,
    /// What each path is answered with, beside the fixed ones.
    pub answers: HashMap<String, Value>,
    pub keep_alive: Duration,
}

pub struct Shared {
    pub is: Mutex<Is>,
    pub heard: Mutex<Vec<Heard>>,
    pub events: broadcast::Sender<(u64, String)>,
    past: Mutex<Vec<(u64, String)>>,
    id: AtomicU64,
    run: Mutex<String>,
    pub streams: AtomicUsize,
    /// How much of a large answer was taken from it.
    pub written: AtomicUsize,
    /// While set, nothing more is written to any stream, and nothing is closed: the line went dead.
    pub frozen: std::sync::atomic::AtomicBool,
}

pub struct Factory {
    pub home: PathBuf,
    pub all: Arc<Shared>,
    task: Option<JoinHandle<()>>,
}

pub fn public_key(seed: &[u8; 32]) -> String {
    let pair = Ed25519KeyPair::from_seed_unchecked(seed).unwrap();
    URL_SAFE_NO_PAD.encode(pair.public_key().as_ref())
}

pub fn private_dir(dir: &Path) {
    fs::create_dir_all(dir).unwrap();
    fs::set_permissions(dir, fs::Permissions::from_mode(0o700)).unwrap();
}

impl Factory {
    /// `number` makes its key. Its state folder is `folder`/`name`.
    pub fn new(folder: &Path, name: &str, number: u8) -> Factory {
        let home = folder.join(name);
        private_dir(&home);
        let is = Is {
            seed: [number; 32],
            name: name.to_string(),
            person: format!("person-{number}"),
            protocol: (2, 2),
            moved: false,
            tls: None,
            liar: false,
            repeats: false,
            tokens: vec![],
            code: None,
            invited: None,
            waits: false,
            bad: HashMap::new(),
            uploads: HashMap::new(),
            result: vec![],
            answers: HashMap::new(),
            keep_alive: Duration::from_millis(300),
        };
        let all = Shared {
            is: Mutex::new(is),
            heard: Mutex::default(),
            events: broadcast::channel(100_000).0,
            past: Mutex::default(),
            id: AtomicU64::new(1_000),
            run: Mutex::new("run-1".into()),
            streams: AtomicUsize::new(0),
            written: AtomicUsize::new(0),
            frozen: Default::default(),
        };
        let mut made = Factory {
            home,
            all: Arc::new(all),
            task: None,
        };
        made.start();
        made
    }

    /// With the file that the app on this computer signs in with.
    pub fn with_local_sign_in(self, token: &str) -> Factory {
        self.write_token(token);
        self.is(|is| is.tokens.push(token.into()));
        self
    }

    pub fn write_token(&self, token: &str) {
        let file = self.home.join("desktop.token");
        fs::write(&file, token).unwrap();
        fs::set_permissions(&file, fs::Permissions::from_mode(0o600)).unwrap();
    }

    pub fn is<T>(&self, how: impl FnOnce(&mut Is) -> T) -> T {
        how(&mut self.all.is.lock().unwrap())
    }

    pub fn bad(&self, path: &str, bad: Bad) {
        self.is(|is| is.bad.insert(path.into(), bad));
    }

    pub fn key(&self) -> String {
        self.is(|is| public_key(&is.seed))
    }

    pub fn start(&mut self) {
        let door = self.home.join("door.sock");
        let _ = fs::remove_file(&door);
        let listener = UnixListener::bind(&door).unwrap();
        let all = self.all.clone();
        self.task = Some(tokio::spawn(async move {
            let mut calls = tokio::task::JoinSet::new();
            loop {
                let (stream, _) = listener.accept().await.unwrap();
                calls.spawn(answer(all.clone(), stream));
                while calls.try_join_next().is_some() {}
            }
        }));
    }

    /// Ends the service and everything it has open. Its door stays behind, as after a crash.
    pub async fn stop(&mut self) {
        if let Some(task) = self.task.take() {
            task.abort();
            let _ = task.await;
        }
        self.all.streams.store(0, SeqCst);
    }

    /// Ends and starts it, as after an update: another run, and what was published before is not kept.
    pub async fn restart(&mut self, run: &str) {
        self.stop().await;
        *self.all.run.lock().unwrap() = run.into();
        self.all.past.lock().unwrap().clear();
        self.start();
    }

    /// Publishes an event and returns its number.
    pub fn publish(&self, event: Value) -> u64 {
        let id = self.all.id.fetch_add(1, SeqCst) + 1;
        let text = event.to_string();
        self.all.past.lock().unwrap().push((id, text.clone()));
        let _ = self.all.events.send((id, text));
        id
    }

    /// Everything that was asked with this path.
    pub fn asked(&self, path: &str) -> Vec<Heard> {
        let heard = self.all.heard.lock().unwrap();
        heard
            .iter()
            .filter(|h| h.path.split('?').next() == Some(path))
            .cloned()
            .collect()
    }

    /// Every byte that ever came in, to look for something that should not be there.
    pub fn everything(&self) -> String {
        let heard = self.all.heard.lock().unwrap();
        let all = heard
            .iter()
            .map(|h| h.head.clone() + &String::from_utf8_lossy(&h.body));
        all.collect::<Vec<_>>().join("\n")
    }

    pub fn forget_heard(&self) {
        self.all.heard.lock().unwrap().clear();
    }
}

impl Drop for Factory {
    fn drop(&mut self) {
        if let Some(task) = self.task.take() {
            task.abort();
        }
    }
}

async fn read(stream: &mut UnixStream) -> Option<Heard> {
    let mut held = vec![];
    let end = loop {
        if let Some(end) = held.windows(4).position(|w| w == b"\r\n\r\n") {
            break end + 4;
        }
        if stream.read_buf(&mut held).await.ok()? == 0 {
            return None;
        }
    };
    let head = String::from_utf8(held[..end].to_vec()).ok()?;
    let mut line = head.lines().next()?.split(' ');
    let (method, path) = (line.next()?.to_string(), line.next()?.to_string());
    let mut body = held.split_off(end);
    let length: usize = header(&head, "content-length")
        .and_then(|l| l.parse().ok())
        .unwrap_or(0);
    while body.len() < length {
        if stream.read_buf(&mut body).await.ok()? == 0 {
            return None;
        }
    }
    Some(Heard {
        method,
        path,
        head,
        body,
    })
}

pub fn header(head: &str, name: &str) -> Option<String> {
    head.lines()
        .filter_map(|l| l.split_once(": "))
        .find(|(n, _)| n.eq_ignore_ascii_case(name))
        .map(|(_, v)| v.trim().to_string())
}

async fn send(stream: &mut UnixStream, status: u16, more: &str, body: &[u8]) {
    // As Bun does: somebody who has ended their side gets no answer.
    let mut byte = [0];
    if matches!(stream.try_read(&mut byte), Ok(0)) {
        return;
    }
    let length = body.len();
    let head = format!("HTTP/1.1 {status} x\r\ncontent-type: application/json; charset=utf-8\r\ncontent-length: {length}\r\n{more}\r\n");
    let _ = stream.write_all(head.as_bytes()).await;
    let _ = stream.write_all(body).await;
}

async fn answer(all: Arc<Shared>, mut stream: UnixStream) {
    let Some(heard) = read(&mut stream).await else {
        return;
    };
    all.heard.lock().unwrap().push(heard.clone());
    let path = heard.path.split('?').next().unwrap().to_string();
    let bad = all.is.lock().unwrap().bad.get(&path).cloned();
    match bad {
        Some(Bad::Late(ms)) => sleep(Duration::from_millis(ms)).await,
        Some(bad) => return misbehave(&all, bad, stream).await,
        None => {}
    }
    if header(&heard.head, "host").as_deref() != Some("localhost") {
        return send(
            &mut stream,
            400,
            "",
            b"{\"error\":\"host\",\"code\":\"wrong\"}",
        )
        .await;
    }
    let body: Value = serde_json::from_slice(&heard.body).unwrap_or(Value::Null);
    if path == "/api/identity" {
        let said = prove(&all, body["nonce"].as_str().unwrap_or(""));
        return send(&mut stream, 200, "", said.to_string().as_bytes()).await;
    }
    let refuse = |code: &str| json!({ "error": "no", "code": code }).to_string();
    // The pages say which protocol they speak, or their address does.
    let says = header(&heard.head, "x-daychain-protocol");
    let pages = says.as_deref() == Some("1") || path.starts_with("/api/v1/");
    if !pages && says.as_deref() != Some("2") {
        return send(&mut stream, 400, "", refuse("protocol").as_bytes()).await;
    }
    if path == "/api/join/look" {
        let (status, said) = look(&all, &body);
        return send(&mut stream, status, "", said.to_string().as_bytes()).await;
    }
    if path == "/api/join" {
        let (status, said) = join(&all, &body);
        return send(&mut stream, status, "", said.to_string().as_bytes()).await;
    }
    let bearer = header(&heard.head, "authorization").unwrap_or_default();
    let token = bearer.strip_prefix("Bearer ").unwrap_or("").to_string();
    if !all.is.lock().unwrap().tokens.contains(&token) {
        return send(&mut stream, 401, "", refuse("signed-out").as_bytes()).await;
    }
    if matches!(heard.method.as_str(), "POST" | "DELETE")
        && !pages
        && header(&heard.head, "x-daychain-action").is_none_or(|a| a.len() != 22)
    {
        return send(&mut stream, 400, "", refuse("wrong").as_bytes()).await;
    }
    if path == "/api/events" {
        return live(all, &heard, &token, stream).await;
    }
    if header(&heard.head, "if-none-match").as_deref() == Some("\"v1\"") {
        let _ = stream
            .write_all(b"HTTP/1.1 304 x\r\ndaychain-mark: m7\r\nset-cookie: a=b\r\n\r\n")
            .await;
        return;
    }
    if path.ends_with("/result") {
        let result = all.is.lock().unwrap().result.clone();
        let head = json!({ "branch": "daychain/shop", "commit": "a".repeat(40), "base": null });
        let more = format!("x-daychain-result: {head}\r\n");
        return send(&mut stream, 200, &more, &result).await;
    }
    let said = {
        let mut is = all.is.lock().unwrap();
        let factory = json!({ "key": public_key(&is.seed), "name": is.name, "version": "1.0.0", "zone": "Europe/Amsterdam", "can": ["chat", "projects.send"] });
        match path.as_str() {
            "/api/me" => {
                json!({ "person": { "id": is.person, "name": "Anna", "role": "owner" }, "device": { "id": "d1", "name": "x" }, "factory": factory })
            }
            "/api/summary" => summary(0),
            "/api/devices/me" => {
                is.tokens.retain(|t| *t != token);
                json!({ "devices": ["d1"], "invites": [], "streamsEnded": 1 })
            }
            _ if path.starts_with("/api/uploads/") => {
                is.uploads.insert(path[13..].to_string(), heard.body.len());
                json!({ "bytes": heard.body.len() })
            }
            _ => match is.answers.get(&path) {
                Some(said) => said.clone(),
                None => json!({ "from": is.name, "path": path }),
            },
        }
    };
    let more = "etag: \"v1\"\r\ndaychain-mark: m7\r\nset-cookie: a=b\r\n";
    let more = if pages { more } else { "" };
    send(&mut stream, 200, more, said.to_string().as_bytes()).await;
}

pub fn summary(waits: u64) -> Value {
    json!({ "waitsOnYou": waits, "oldest": null, "working": 1, "engine": "running", "spentToday": 1.5, "dailyLimit": 20, "trouble": null })
}

fn prove(all: &Shared, nonce: &str) -> Value {
    let is = all.is.lock().unwrap();
    let key = public_key(&is.seed);
    let (from, to) = is.protocol;
    let asked = if is.liar { "something else" } else { nonce };
    let place = if is.moved { "moved" } else { "here" };
    let tls = is.tls.as_deref().unwrap_or("-");
    let text = format!("daychain-identity-1\n{key}\n{asked}\n{tls}\n{from}\n{to}\n{place}");
    let pair = Ed25519KeyPair::from_seed_unchecked(&is.seed).unwrap();
    let signature = URL_SAFE_NO_PAD.encode(pair.sign(text.as_bytes()).as_ref());
    json!({ "key": key, "protocol": { "from": from, "to": to }, "tls": is.tls, "moved": is.moved, "signature": signature })
}

fn typed(body: &Value) -> String {
    let part = |name: &str| body[name].as_str().unwrap_or("").to_string();
    part("invite") + &part("secret")
}

fn look(all: &Shared, body: &Value) -> (u16, Value) {
    let is = all.is.lock().unwrap();
    match (&is.code, &is.invited) {
        (Some((code, _)), Some(invited)) if *code == typed(body) => (200, invited.clone()),
        _ => (410, json!({ "error": "no", "code": "settled" })),
    }
}

fn join(all: &Shared, body: &Value) -> (u16, Value) {
    let mut is = all.is.lock().unwrap();
    let (typed, waits) = (typed(body), is.waits);
    match &mut is.code {
        Some((code, _)) if *code == typed && waits => {
            (200, json!({ "state": "waits-for-owner", "ends": 1 }))
        }
        Some((code, _)) if *code == typed => {
            is.code = None;
            let token = format!("made-up-token-{}-{}", is.name, is.tokens.len());
            is.tokens.push(token.clone());
            (200, json!({ "state": "in", "token": token, "me": {} }))
        }
        Some((_, wrong)) if *wrong < 4 => {
            *wrong += 1;
            (403, json!({ "error": "wrong", "code": "wrong" }))
        }
        _ => {
            is.code = None;
            (410, json!({ "error": "ended", "code": "settled" }))
        }
    }
}

async fn chunk(stream: &mut UnixStream, bytes: &[u8]) -> std::io::Result<()> {
    stream
        .write_all(format!("{:x}\r\n", bytes.len()).as_bytes())
        .await?;
    stream.write_all(bytes).await?;
    stream.write_all(b"\r\n").await
}

async fn live(all: Arc<Shared>, heard: &Heard, token: &str, mut stream: UnixStream) {
    let light = heard.path.ends_with("scope=summary");
    let after: Option<u64> = header(&heard.head, "last-event-id").and_then(|i| i.parse().ok());
    let mut news = all.events.subscribe();
    let head = "HTTP/1.1 200 x\r\ncontent-type: text/event-stream; charset=utf-8\r\ntransfer-encoding: chunked\r\n\r\n";
    if stream.write_all(head.as_bytes()).await.is_err() {
        return;
    }
    let past = all.past.lock().unwrap().clone();
    let now = all.id.load(SeqCst);
    // Everything after that number is still here.
    let kept = after
        .is_some_and(|a| a == now || a < now && past.first().is_some_and(|(id, _)| *id <= a + 1));
    let hello = json!({ "type": "hello", "protocol": 2, "at": 1, "run": *all.run.lock().unwrap(), "resumed": kept });
    // The hello has the number after which the stream goes on.
    let from = if kept { after.unwrap() } else { now };
    let mut first = format!("id: {from}\ndata: {hello}\n\n");
    let again = if all.is.lock().unwrap().repeats { 3 } else { 0 };
    for (id, text) in past.iter().filter(|(id, _)| kept && *id + again > from) {
        first += &format!("id: {id}\ndata: {text}\n\n");
    }
    all.streams.fetch_add(1, SeqCst);
    let mut sent = now;
    let mut ok = chunk(&mut stream, first.as_bytes()).await.is_ok();
    let keep_alive = all.is.lock().unwrap().keep_alive;
    let mut next = Instant::now() + keep_alive;
    let mut byte = [0; 64];
    while ok {
        tokio::select! {
            event = news.recv() => {
                let Ok((id, text)) = event else { break };
                if all.frozen.load(SeqCst) { continue }
                if id > sent && (!light || text.contains("\"type\":\"summary\"") || text.contains("\"type\":\"bye\"")) {
                    sent = id;
                    ok = chunk(&mut stream, format!("id: {id}\ndata: {text}\n\n").as_bytes()).await.is_ok();
                    if text.contains("\"type\":\"bye\"") { break }
                }
            }
            () = tokio::time::sleep_until(next) => {
                next = Instant::now() + keep_alive;
                if all.frozen.load(SeqCst) { continue }
                if !all.is.lock().unwrap().tokens.iter().any(|t| t == token) { break }
                ok = chunk(&mut stream, b": keep-alive\n\n").await.is_ok();
            }
            n = stream.read(&mut byte) => if matches!(n, Ok(0) | Err(_)) { break },
        }
    }
    all.streams.fetch_sub(1, SeqCst);
    let _ = stream.write_all(b"0\r\n\r\n").await;
}

async fn misbehave(all: &Shared, bad: Bad, mut stream: UnixStream) {
    const JSON: &str = "HTTP/1.1 200 x\r\ncontent-type: application/json\r\n";
    match bad {
        Bad::Status(status, said) => {
            send(&mut stream, status, "", said.to_string().as_bytes()).await
        }
        Bad::Redirect => {
            send(
                &mut stream,
                302,
                "location: http://localhost/followed\r\n",
                b"{}",
            )
            .await
        }
        Bad::Web => {
            send(
                &mut stream,
                200,
                "",
                b"<html><script>alert(1)</script></html>",
            )
            .await
        }
        Bad::Large(size) => {
            let head = format!("{JSON}transfer-encoding: chunked\r\n\r\n");
            let _ = stream.write_all(head.as_bytes()).await;
            let piece = vec![b'1'; 64 * 1024];
            for _ in 0..size / piece.len() {
                if chunk(&mut stream, &piece).await.is_err() {
                    return;
                }
                all.written.fetch_add(piece.len(), SeqCst);
            }
            let _ = stream.write_all(b"0\r\n\r\n").await;
        }
        Bad::Endless => {
            let head = format!("{JSON}transfer-encoding: chunked\r\n\r\n");
            let _ = stream.write_all(head.as_bytes()).await;
            while chunk(&mut stream, &[b'1'; 16 * 1024]).await.is_ok() {}
        }
        Bad::Late(_) => unreachable!(),
        Bad::Silent => sleep(Duration::from_secs(600)).await,
        Bad::Drip => {
            let head = format!("{JSON}content-length: 100000\r\n\r\n");
            let _ = stream.write_all(head.as_bytes()).await;
            while stream.write_all(b"1").await.is_ok() {
                sleep(Duration::from_millis(50)).await;
            }
        }
        Bad::Cut => {}
        Bad::Noise => {
            let _ = stream
                .write_all(b"\x00\x01SSH-2.0-nothing here\r\n\r\n")
                .await;
        }
        Bad::Stream(bytes) => {
            let head = "HTTP/1.1 200 x\r\ncontent-type: text/event-stream\r\ntransfer-encoding: chunked\r\n\r\n";
            let _ = stream.write_all(head.as_bytes()).await;
            let hello =
                json!({ "type": "hello", "protocol": 2, "at": 1, "run": "bad", "resumed": false });
            let _ = chunk(&mut stream, format!("id: 1\ndata: {hello}\n\n").as_bytes()).await;
            while !bytes.is_empty() && chunk(&mut stream, &bytes).await.is_ok() {}
        }
    }
}
