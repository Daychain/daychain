//! Factories on other computers. shell/connect does the work: reaching them, checking who answers, keeping the sign-ins. This is what the
//! app adds: where things are kept, which window hears what, and that nothing of it runs as long as there is no such factory.
//!
//! A page names a connection and never a sign-in, an address or a key. Its calls to one factory go over the line of that factory alone.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard};

use daychain_connect::{AddReply, AddStart, AddStep, Call, Carried, ConnectionId, Connections, NoAnswer, Reply, Settings};
use serde_json::{json, Value};
use tauri::async_runtime::{self, JoinHandle};
use tauri::ipc::InvokeResponseBody;

use crate::health::nonce;
use crate::proof::Ways;
use crate::secret::refused;
use crate::shell::held;
use crate::words::one_line;

/// In the app's own folder, `desktop/`.
pub const FOLDER: &str = "factories";
/// How many calls one window can have under way. Each live stream is one of them.
const CALLS: usize = 200;
/// What comes from a factory within this time goes to the page together, up to a size. Two hundred events a second would else be two hundred
/// interruptions of the page.
const GATHER: std::time::Duration = std::time::Duration::from_millis(16);
const LARGE: usize = 256 * 1024;

/// Takes the list of connections, as text, to one window. False: the page there is gone.
pub type Listener = Box<dyn Fn(&str) -> bool + Send + Sync>;
/// Takes the parts of an answer to a page.
pub type Outlet = Box<dyn Fn(InvokeResponseBody) -> bool + Send + Sync>;

#[derive(Default)]
struct Told {
    list: String,
    windows: HashMap<String, Listener>,
}

type Calls = Arc<Mutex<HashMap<(String, u32), JoinHandle<()>>>>;

#[derive(Default)]
pub struct Far {
    all: Mutex<Option<Arc<Connections>>>,
    told: Arc<Mutex<Told>>,
    /// By window, and the number that its page gave the call.
    calls: Calls,
    /// Which window is adding which factory.
    adding: Mutex<HashMap<String, String>>,
}

impl Far {
    /// The connections, opened when somebody needs them. `settings` says where they are kept.
    fn open(&self, settings: impl FnOnce() -> Result<Settings, String>) -> Result<Arc<Connections>, String> {
        let mut all = held(&self.all);
        if let Some(all) = all.as_ref() {
            return Ok(all.clone());
        }
        let settings = settings()?;
        // The library starts its own work, and for that it has to be inside the runtime.
        let _inside = async_runtime::handle().inner().enter();
        let opened = Connections::open(settings)?;
        let told = self.told.clone();
        opened.watch(Box::new(move |list| {
            let mut told = held(&told);
            told.windows.retain(|_, tell| tell(&list));
            told.list = list;
            true
        }));
        *all = Some(opened.clone());
        Ok(opened)
    }

    /// The list goes to this window now and after every change. Without a factory in the list nothing is started for it.
    pub fn watch(&self, window: &str, tell: Listener, settings: impl FnOnce() -> Result<Settings, String>) -> Result<(), String> {
        let settings = settings()?;
        let there = std::fs::metadata(settings.folder.join("connections.json")).is_ok();
        let running = held(&self.all).is_some();
        {
            let mut told = held(&self.told);
            let now = if told.list.is_empty() { "[]" } else { told.list.as_str() };
            tell(now);
            told.windows.insert(window.into(), tell);
        }
        if there && !running {
            self.open(|| Ok(settings))?;
        }
        Ok(())
    }

    pub async fn start(&self, window: &str, how: AddStart, settings: impl FnOnce() -> Result<Settings, String>) -> Result<AddStep, String> {
        // The factory on this computer is the one that the pages come from. A second line to it would be the same factory twice.
        if matches!(how, AddStart::Here { .. }) {
            return Err("The factory on this computer is there already.".into());
        }
        let step = self.open(settings)?.add_start(how).await?;
        held(&self.adding).insert(step.attempt.clone(), window.into());
        Ok(step)
    }

    fn there(&self) -> Result<Arc<Connections>, String> {
        held(&self.all).clone().ok_or_else(|| "There is no such factory in the app.".into())
    }

    pub async fn reply(&self, attempt: &str, reply: AddReply) -> Result<AddStep, String> {
        self.there()?.add_reply(attempt, reply).await
    }

    pub fn cancel(&self, attempt: &str) {
        held(&self.adding).remove(attempt);
        if let Ok(all) = self.there() {
            all.add_cancel(attempt);
        }
    }

    pub fn change(&self, id: &ConnectionId, name: Option<&str>, off: Option<bool>) -> Result<(), String> {
        self.there()?.change(id, name, off)
    }

    pub fn try_now(&self, id: &ConnectionId) -> Result<(), String> {
        self.there()?.try_now(id)
    }

    pub async fn remove(&self, id: &ConnectionId) -> Result<Value, String> {
        serde_json::to_value(self.there()?.remove(id).await?).map_err(|e| e.to_string())
    }

    /// What a factory is called in the list of this app.
    pub fn name_of(&self, id: &ConnectionId) -> Option<String> {
        let list: Value = serde_json::from_str(&held(&self.told).list).ok()?;
        let one = list.as_array()?.iter().find(|one| one["id"] == id.as_str())?;
        Some(one_line(one["name"].as_str()?, 60)).filter(|name| !name.is_empty())
    }

    /// Asks a factory for a page. Everything that comes back goes to the outlet: first the head as JSON, then the bytes, then how it ended.
    pub fn call(&self, window: &str, number: u32, call: Call, to: Outlet) -> Result<(), String> {
        let all = self.there()?;
        let mut calls = held(&self.calls);
        if calls.keys().filter(|(of, _)| of == window).count() >= CALLS {
            return Err("This page asks too much at once.".into());
        }
        let (key, book) = ((window.to_string(), number), self.calls.clone());
        let done = key.clone();
        let task = async_runtime::spawn(async move {
            match all.carry(call).await {
                Ok(Carried::Reply(reply)) => bring(*reply, &to).await,
                Ok(Carried::Nothing { sent, why }) => {
                    say(&to, json!({ "broke": why, "sent": sent }));
                }
                Err(why) => {
                    say(&to, json!({ "refused": why }));
                }
            }
            held(&book).remove(&done);
        });
        // Kept while the list is held, so that a call that is done at once is not put in after it was taken out.
        if let Some(before) = calls.insert(key, task) {
            before.abort();
        }
        Ok(())
    }

    /// The page does not want this answer any more.
    pub fn stop(&self, window: &str, number: u32) {
        if let Some(task) = held(&self.calls).remove(&(window.to_string(), number)) {
            task.abort();
        }
    }

    /// The page of this window goes, or loads again: it has forgotten what it asked for.
    pub fn leave(&self, window: &str) {
        held(&self.told).windows.remove(window);
        held(&self.calls).retain(|(of, _), task| {
            let stays = of != window;
            if !stays {
                task.abort();
            }
            stays
        });
        let gone: Vec<String> = held(&self.adding).iter().filter(|(_, of)| *of == window).map(|(attempt, _)| attempt.clone()).collect();
        gone.iter().for_each(|attempt| self.cancel(attempt));
    }

    /// For quitting: every line ends, and each ssh with it.
    pub fn close(&self) {
        let all: MutexGuard<'_, Option<Arc<Connections>>> = held(&self.all);
        if let Some(all) = all.as_ref() {
            all.close();
        }
    }

    #[cfg(test)]
    fn under_way(&self) -> usize {
        held(&self.calls).len()
    }
}

/// How the app itself speaks with one factory elsewhere, for `proof.rs`. Never on the main thread: it waits.
pub struct Own<'a>(pub &'a Far, pub ConnectionId);

impl Ways for Own<'_> {
    fn call(&self, method: &str, path: &str, body: Option<&str>) -> Result<(u16, Vec<u8>), String> {
        let mut headers = vec![];
        if body.is_some() {
            let key = nonce().ok_or("The system gives no random numbers.")?;
            headers = vec![("content-type".into(), "application/json".into()), ("idempotency-key".into(), key)];
        }
        let call = Call { connection: self.1.clone(), method: method.into(), path: path.into(), headers, body: body.map(|body| body.as_bytes().to_vec()) };
        match async_runtime::block_on(self.0.there()?.own(call))? {
            (status @ 200..=299, body) => Ok((status, body)),
            (status, body) => Err(refused(status, &body)),
        }
    }
}

fn say(to: &Outlet, what: Value) -> bool {
    to(InvokeResponseBody::Json(what.to_string()))
}

async fn bring(mut reply: Reply, to: &Outlet) {
    if !say(to, json!({ "status": reply.status, "headers": reply.headers })) {
        return;
    }
    loop {
        let (mut held, mut end) = (Vec::new(), None::<Result<(), NoAnswer>>);
        match reply.next().await {
            Ok(Some(piece)) => held.extend_from_slice(&piece),
            Ok(None) => end = Some(Ok(())),
            Err(why) => end = Some(Err(why)),
        }
        let until = tokio::time::Instant::now() + GATHER;
        while end.is_none() && held.len() < LARGE {
            match tokio::time::timeout_at(until, reply.next()).await {
                Ok(Ok(Some(piece))) => held.extend_from_slice(&piece),
                Ok(Ok(None)) => end = Some(Ok(())),
                Ok(Err(why)) => end = Some(Err(why)),
                Err(_) => break,
            }
        }
        if !held.is_empty() && !to(InvokeResponseBody::Raw(held)) {
            return;
        }
        match end {
            None => {}
            Some(end) => {
                say(to, end.map_or_else(|why| json!({ "broke": why }), |()| json!({ "end": true })));
                return;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicBool, Ordering};

    fn settings(folder: &std::path::Path) -> Settings {
        let mut settings = Settings::new(folder.join("factories"), folder.join("home"), "0.7.0", "A Mac");
        settings.keychain = "dev.daychain.trial.test".into();
        settings
    }

    fn listener() -> (Listener, Arc<Mutex<Vec<String>>>) {
        let heard = Arc::new(Mutex::new(Vec::new()));
        let book = heard.clone();
        (Box::new(move |list: &str| (held(&book).push(list.to_string()), true).1), heard)
    }

    #[test]
    fn without_a_factory_elsewhere_nothing_runs() {
        let dir = tempfile::tempdir().expect("temp dir");
        let far = Far::default();
        let (tell, heard) = listener();
        far.watch("main", tell, || Ok(settings(dir.path()))).expect("watch");
        assert_eq!(*held(&heard), ["[]"]);
        assert!(held(&far.all).is_none() && !dir.path().join("factories").exists());
        let id = ConnectionId::from("c_x");
        assert!(far.try_now(&id).is_err() && far.change(&id, None, Some(true)).is_err());
        let call = Call { connection: id, method: "GET".into(), path: "/api/me".into(), headers: vec![], body: None };
        assert!(far.call("main", 1, call, Box::new(|_| true)).is_err());
        far.leave("main");
        far.close();
    }

    #[test]
    fn a_window_that_goes_takes_what_it_began_with_it() {
        let dir = tempfile::tempdir().expect("temp dir");
        let far = Far::default();
        let (tell, heard) = listener();
        far.watch("main-2", tell, || Ok(settings(dir.path()))).expect("watch");
        // A name that no ssh is asked for yet: the first step only shows what was understood.
        let begun = async_runtime::block_on(far.start("main-2", serde_json::from_value(json!({ "typed": "olive@build.example" })).expect("form"), || Ok(settings(dir.path()))));
        let attempt = begun.expect("a step").attempt;
        assert_eq!(held(&far.adding).get(&attempt).map(String::as_str), Some("main-2"));
        far.leave("main");
        assert_eq!(held(&far.adding).len(), 1, "another window has nothing to do with it");
        far.leave("main-2");
        assert!(held(&far.adding).is_empty() && held(&far.told).windows.is_empty());
        let after = async_runtime::block_on(far.reply(&attempt, serde_json::from_value(json!({ "go": true })).expect("form")));
        assert!(after.is_err(), "it was ended");
        assert!(held(&heard).iter().all(|list| list == "[]"));
        let here = async_runtime::block_on(far.start("main", serde_json::from_value(json!({ "here": true })).expect("form"), || Ok(settings(dir.path()))));
        assert!(here.is_err(), "the factory of this computer is not there twice");
        far.close();
    }

    #[test]
    fn a_factory_is_named_as_the_app_has_it_and_not_as_a_page_says() {
        let far = Far::default();
        held(&far.told).list = json!([{ "id": "c_7", "name": "Garden\nshop" }, { "id": "c_8", "name": "" }]).to_string();
        let name = |id: &str| far.name_of(&ConnectionId::from(id));
        assert_eq!((name("c_7").as_deref(), name("c_8"), name("c_9")), (Some("Garden shop"), None, None));
        // Without such a factory there is nobody to ask, and no key is made.
        assert!(Own(&far, ConnectionId::from("c_7")).call("GET", "/api/v1/proofs", None).is_err());
    }

    #[test]
    fn a_call_is_answered_or_stopped_and_leaves_nothing_behind() {
        let dir = tempfile::tempdir().expect("temp dir");
        let far = Far::default();
        far.open(|| Ok(settings(dir.path()))).expect("open");
        let call = |path: &str| Call { connection: ConnectionId::from("c_none"), method: "GET".into(), path: path.into(), headers: vec![], body: None };
        let (tell, heard) = std::sync::mpsc::channel();
        far.call("main", 7, call("/api/join"), Box::new(move |said| tell.send(said).is_ok())).expect("call");
        let InvokeResponseBody::Json(said) = heard.recv_timeout(std::time::Duration::from_secs(5)).expect("said") else { panic!("bytes") };
        assert!(said.starts_with(r#"{"refused":"#), "{said}");
        let gone = AtomicBool::new(false);
        for _ in 0..200 {
            if far.under_way() == 0 {
                gone.store(true, Ordering::SeqCst);
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(10));
        }
        assert!(gone.load(Ordering::SeqCst));
        far.stop("main", 7);
        far.close();
    }
}
