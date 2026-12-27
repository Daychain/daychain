//! All connections of the app, and everything that its commands may do with them. One function for each command of the contract's `Native`.

use hyper::Method;
use serde::Serialize;
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::Duration,
};
use tokio::{sync::Notify, task::AbortHandle, time::sleep};

use crate::{
    add::Attempt,
    ask::{allowed, nothing, Answer, Request},
    connection::{Connection, Poke},
    core::{Core, Settings},
    factory_says::Me,
    identity::{random, Range, PROTOCOLS},
    keep::keep,
    line::{Line, Reached},
    names::{one_line, NAME},
    pen::Outlet,
    reason::{now, Reason, State},
    records::{ConnectionId, ListWas, Place, Record},
    sign_ins::Kept,
    steps::{AddReply, AddStart, Step},
    streams::{pen, Scope, Streams},
    target::goes,
    view::{views, View},
    wake,
};

/// `AppInfo` of the contract.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub version: String,
    pub protocol: Range,
    pub sign_ins: Kept,
    pub list: ListWas,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct AddStep {
    pub attempt: String,
    #[serde(flatten)]
    pub step: Step,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Removed {
    pub signed_out_there: bool,
    /// False: the disk or the keychain did not take the change. The factory can be back at the next start of the app.
    pub erased_here: bool,
}

struct Adding {
    attempt: Arc<tokio::sync::Mutex<Attempt>>,
    canceled: Arc<Notify>,
}

/// `Err` is always a sentence for a person. A failure of a factory or a server is never an `Err`: it is a state, or a step.
pub struct Connections {
    pub(crate) core: Arc<Core>,
    open: Mutex<HashMap<ConnectionId, Arc<Connection>>>,
    streams: Streams,
    adding: Mutex<HashMap<String, Adding>>,
    watching: Mutex<Watching>,
}

#[derive(Default)]
struct Watching {
    sleep: Option<AbortHandle>,
    page: Option<AbortHandle>,
}

const GONE: &str = "This factory is not in the list any more.";
/// How long removing a factory waits for it to answer.
const GOODBYE: Duration = Duration::from_secs(15);
/// The list is drawn again at most this often.
const DRAWN: Duration = Duration::from_millis(50);

impl Connections {
    /// Reads the list and starts connecting. Has to be called inside a Tokio runtime.
    pub fn open(settings: Settings) -> Result<Arc<Self>, String> {
        let core = Arc::new(Core::open(settings)?);
        let all = Arc::new(Self {
            core: core.clone(),
            open: Mutex::default(),
            streams: Streams::default(),
            adding: Mutex::default(),
            watching: Mutex::default(),
        });
        for record in core.records.all() {
            all.keep(&record, None);
        }
        let weak = Arc::downgrade(&all);
        let watch = tokio::spawn(wake::watch(move || {
            if let Some(all) = weak.upgrade() {
                all.woke();
            }
        }));
        all.watching.lock().unwrap().sleep = Some(watch.abort_handle());
        Ok(all)
    }

    pub fn app_info(&self) -> AppInfo {
        AppInfo {
            version: self.core.settings.version.clone(),
            protocol: PROTOCOLS,
            sign_ins: self.core.sign_ins.kept(),
            list: self.core.records.was,
        }
    }

    // ── The list ─────────────────────────────────────────────────────────────

    pub fn views(&self) -> Vec<View> {
        let open = self.open.lock().unwrap();
        let all = self.core.records.all();
        let seen = |r: Record| open.get(&r.id).map(|c| (r, c.seen()));
        views(all.into_iter().filter_map(seen).collect())
    }

    /// Sends the whole list now and after every change, until the outlet says that the page is gone. One page watches at a time.
    pub fn watch(self: &Arc<Self>, to: Outlet) {
        let weak = Arc::downgrade(self);
        let changed = self.core.changed.clone();
        let task = tokio::spawn(async move {
            let mut told = String::new();
            loop {
                let Some(all) = weak.upgrade() else { return };
                let list = serde_json::to_string(&all.views()).expect("plain data");
                drop(all);
                if list != told && !to(list.clone()) {
                    return;
                }
                told = list;
                sleep(DRAWN).await;
                changed.notified().await;
            }
        });
        let mut watching = self.watching.lock().unwrap();
        if let Some(before) = watching.page.replace(task.abort_handle()) {
            before.abort();
        }
    }

    /// Gives a connection the person's own name, or switches it off or on.
    pub fn change(
        &self,
        id: &ConnectionId,
        name: Option<&str>,
        off: Option<bool>,
    ) -> Result<(), String> {
        self.find(id)?;
        let name = name.map(|n| one_line(n, NAME));
        if name.as_ref().is_some_and(String::is_empty) {
            return Err("A factory needs a name.".into());
        }
        self.core.records.change(id, |r| {
            r.name = name.unwrap_or(std::mem::take(&mut r.name));
            r.off = off.unwrap_or(r.off);
        })?;
        self.core.changed.notify_one();
        self.poke(id, Poke::Changed);
        Ok(())
    }

    /// Tries now. After some stops this is the only thing that does.
    pub fn try_now(&self, id: &ConnectionId) -> Result<(), String> {
        self.find(id)?.poke(Poke::Try);
        Ok(())
    }

    /// The computer woke or its network changed. The library notices both by itself.
    pub fn woke(&self) {
        let open = self.open.lock().unwrap();
        open.values().for_each(|c| c.poke(Poke::Woke));
    }

    /// Signs this device out at the factory when that can be reached, and forgets the factory here in any case.
    pub async fn remove(&self, id: &ConnectionId) -> Result<Removed, String> {
        let c = self.find(id)?;
        let record = self.core.records.get(id).ok_or(GONE)?;
        let signed_out_there = self.sign_out(&c, &record).await;
        let key_changed = c.seen().state.why() == Some(Reason::ServerKeyChanged);
        self.streams.close_those(|of| of == id);
        self.open.lock().unwrap().remove(id);
        c.end();
        let mut erased = vec![
            self.core.sign_ins.forget(id),
            self.core.records.remove(id),
            self.forget_server(&record.place),
        ];
        if key_changed {
            erased.push(self.forget_changed_key(&record.place).await);
        }
        self.core.changed.notify_one();
        Ok(Removed {
            signed_out_there,
            erased_here: erased.iter().all(Result::is_ok),
        })
    }

    async fn sign_out(&self, c: &Connection, record: &Record) -> bool {
        // The sign-in for this computer's own factory is the service's file. Ending it would lock the app out until the service starts anew.
        if matches!(record.place, Place::Here { .. }) {
            return false;
        }
        match c.seen().state {
            State::Stopped {
                why: Reason::SignedOut,
                ..
            } => return true,
            // Nothing is sent to something that failed a check.
            State::Stopped { .. } => return false,
            _ => {}
        }
        let goodbye = async {
            let line = match c.line() {
                Some(line) => line,
                None => Arc::new(self.fresh_line(record, false).await.ok()?.0),
            };
            let body = r#"{"alsoWhatItAdded":false}"#.to_string();
            let (path, action) = ("/api/devices/me", random(16));
            let answer = line.call(Method::DELETE, path, Some(body), Some(&action));
            match answer.await {
                Ok((200..=299, _)) => Some(true),
                Err(lost) if lost.why == Some(Reason::SignedOut) => Some(true),
                _ => None,
            }
        };
        let done = tokio::time::timeout(GOODBYE, goodbye).await;
        matches!(done, Ok(Some(true)))
    }

    /// A server's key goes with the last connection to it.
    fn forget_server(&self, place: &Place) -> Result<(), String> {
        let Some(server) = place.server() else {
            return Ok(());
        };
        let list = self.core.records.all();
        if list
            .iter()
            .any(|r| r.place.server().as_ref() == Some(&server))
        {
            return Ok(());
        }
        self.core.keys.forget(&server)
    }

    /// Whoever removes a factory because its server's key changed wants to add it again, and that begins with comparing the new key. The old
    /// one would stand in the way as long as another factory of that server is in the list. That one now waits for the comparison as well.
    async fn forget_changed_key(&self, place: &Place) -> Result<(), String> {
        let Place::Ssh { to, .. } = place else {
            return Ok(());
        };
        if let Some(goes) = goes(&self.core.way, to).await {
            self.core.keys.forget_all_of(&goes.known_as)?;
            self.keys_changed();
        }
        Ok(())
    }

    /// Another key is in the app's list, or gone from it. Connections that were stopped for a key look again.
    pub(crate) fn keys_changed(&self) {
        for c in self.open.lock().unwrap().values() {
            let why = c.seen().state.why();
            if matches!(why, Some(Reason::ServerUnknown | Reason::ServerKeyChanged)) {
                c.poke(Poke::Try);
            }
        }
    }

    // ── Adding ───────────────────────────────────────────────────────────────

    pub async fn add_start(&self, how: AddStart) -> Result<AddStep, String> {
        let (attempt, step) = Attempt::start(self, how).await?;
        let id = format!("a_{}", random(16));
        if !matches!(step, Step::Done { .. }) {
            let adding = Adding {
                attempt: Arc::new(tokio::sync::Mutex::new(attempt)),
                canceled: Arc::default(),
            };
            self.adding.lock().unwrap().insert(id.clone(), adding);
        }
        Ok(AddStep { attempt: id, step })
    }

    pub async fn add_reply(&self, id: &str, reply: AddReply) -> Result<AddStep, String> {
        let ended = "Adding this factory was ended. Begin again.";
        let (attempt, canceled) = {
            let adding = self.adding.lock().unwrap();
            let found = adding.get(id).ok_or(ended)?;
            (found.attempt.clone(), found.canceled.clone())
        };
        let mut attempt = attempt
            .try_lock_owned()
            .map_err(|_| "The step before is still running.")?;
        let step = tokio::select! {
            biased;
            () = canceled.notified() => return Err(ended.into()),
            step = attempt.reply(self, reply) => step?,
        };
        if matches!(step, Step::Done { .. }) {
            self.adding.lock().unwrap().remove(id);
        }
        Ok(AddStep {
            attempt: id.to_string(),
            step,
        })
    }

    pub fn add_cancel(&self, id: &str) {
        if let Some(adding) = self.adding.lock().unwrap().remove(id) {
            adding.canceled.notify_one();
        }
    }

    // ── What the screens ask ─────────────────────────────────────────────────

    /// `Err`: the call is not one that the screens may make. That is a mistake in them, and nothing left this computer.
    pub async fn request(&self, asked: Request) -> Result<Answer, String> {
        let method = allowed(&asked)?;
        let c = self.find(&asked.connection)?;
        let Some(line) = c.line() else {
            return Ok(nothing(false, Some(c.why_not())));
        };
        let answer = line.call(method, &asked.path, asked.body, asked.action.as_deref());
        Ok(match answer.await {
            Ok((status, body)) => Answer::Answer { status, body },
            Err(lost) => nothing(lost.sent, lost.why),
        })
    }

    /// The outlet gets `StreamItem[]` as text: the present state at once, then whatever comes.
    pub fn stream_open(&self, id: &ConnectionId, scope: Scope, to: Outlet) -> Result<u32, String> {
        let c = self.find(id)?;
        if scope == Scope::Full {
            // Only for the order in the list, so a full disk is no reason not to open it.
            let _ = self.core.records.change(id, |r| r.last_used = now());
            self.core.changed.notify_one();
        }
        let pen = pen(to, &self.core.settings.limits);
        Ok(self.streams.open(c, scope, pen))
    }

    pub fn stream_close(&self, stream: u32) {
        self.streams.close(stream);
    }

    /// The page loads again. It has forgotten its streams and what it was adding, and would never close them.
    pub fn page_loads(&self) {
        self.streams.close_those(|_| true);
        let adding = std::mem::take(&mut *self.adding.lock().unwrap());
        adding.values().for_each(|a| a.canceled.notify_one());
    }

    pub fn open_streams(&self) -> usize {
        self.streams.count()
    }

    /// Ends every connection, and each ssh with it. For quitting: from then on another app may use the folder.
    pub fn close(&self) {
        self.page_loads();
        let watching = std::mem::take(&mut *self.watching.lock().unwrap());
        let tasks = [watching.sleep, watching.page];
        tasks.iter().flatten().for_each(AbortHandle::abort);
        self.open.lock().unwrap().drain().for_each(|(_, c)| c.end());
        self.core.let_go();
    }

    // ── For the other parts ──────────────────────────────────────────────────

    pub(crate) fn find(&self, id: &ConnectionId) -> Result<Arc<Connection>, String> {
        self.open
            .lock()
            .unwrap()
            .get(id)
            .cloned()
            .ok_or(GONE.into())
    }

    pub(crate) fn why(&self, id: &ConnectionId) -> Option<Reason> {
        self.find(id).ok()?.seen().state.why()
    }

    pub(crate) fn poke(&self, id: &ConnectionId, why: Poke) {
        if let Ok(c) = self.find(id) {
            c.poke(why);
        }
    }

    /// A second line to the same factory, checked like the first. `waits`: it carries one large file, and either side may wait.
    pub(crate) async fn fresh_line(
        &self,
        record: &Record,
        waits: bool,
    ) -> Result<(Line, Me), Reason> {
        let mut way = self.core.way.clone();
        way.waits = waits;
        // A person waits for this one, and may have to approve the use of a key once more.
        way.limits.connect = way.limits.longest_connect;
        let reached = Reached::over(&record.place, &way).await?;
        let proven = reached.prove(Some(&record.factory)).await?;
        proven.sign_in(&self.core.sign_in(record)?).await
    }

    /// Puts a new connection in the list and starts it.
    pub(crate) fn begin(&self, record: Record, first: Option<(Line, Me)>) -> Result<(), String> {
        self.core.records.add(record.clone())?;
        self.keep(&record, first);
        self.core.changed.notify_one();
        Ok(())
    }

    /// From now on this factory is reached another way.
    pub(crate) fn moves(&self, id: &ConnectionId, place: Place) -> Result<(), String> {
        let before = self.core.records.get(id).ok_or(GONE)?.place;
        self.core.records.change(id, |r| {
            r.place = place;
            r.off = false;
        })?;
        // A key that stays too long does no harm.
        let _ = self.forget_server(&before);
        self.core.changed.notify_one();
        self.poke(id, Poke::Changed);
        Ok(())
    }

    fn keep(&self, record: &Record, first: Option<(Line, Me)>) {
        let alive = record.last_seen.as_ref().map(|s| s.at);
        let changed = self.core.changed.clone();
        let (c, pokes) = Connection::new(record.id.clone(), alive, changed);
        self.open
            .lock()
            .unwrap()
            .insert(record.id.clone(), c.clone());
        let task = tokio::spawn(keep(self.core.clone(), c.clone(), pokes, first));
        c.runs(task.abort_handle());
    }
}

impl Drop for Connections {
    fn drop(&mut self) {
        self.close();
    }
}
