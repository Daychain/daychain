//! Writes to the screens. Everything goes as one JSON text that the page parses itself, so nothing from a factory is ever run as script.

use serde::Serialize;
use std::sync::Mutex;
use tokio::{
    sync::Notify,
    time::{Duration, Instant},
};

use crate::follow::Ear;

/// Takes a text to the page. `false`: the page is gone.
pub type Outlet = Box<dyn Fn(String) -> bool + Send + Sync>;

/// A batch this large goes at once.
const LARGE: usize = 256 * 1024;

/// Gathers the items of one stream for a moment and sends them together, as `StreamItem[]`.
pub(crate) struct Pen {
    to: Outlet,
    gather: Duration,
    now: Mutex<Batch>,
    pub gone: Notify,
}

#[derive(Default)]
struct Batch {
    text: String,
    due: Option<Instant>,
}

impl Pen {
    pub fn new(to: Outlet, gather: Duration) -> Self {
        Self {
            to,
            gather,
            now: Mutex::default(),
            gone: Notify::new(),
        }
    }

    /// `json` is the value beside `name`, already as JSON.
    fn put(&self, name: &str, json: &str) {
        let mut now = self.now.lock().unwrap();
        let mark = if now.text.is_empty() { '[' } else { ',' };
        now.text.push(mark);
        now.text.push_str(&format!("{{\"{name}\":{json}}}"));
        let large = now.text.len() > LARGE;
        now.due.get_or_insert(Instant::now() + self.gather);
        drop(now);
        if large {
            self.send();
        }
    }

    pub fn state(&self, state: &impl Serialize) {
        self.put("state", &serde_json::to_string(state).expect("plain data"));
        self.send();
    }
    pub fn event(&self, raw: &str) {
        self.put("event", raw);
    }
    pub fn reload(&self) {
        self.put("reload", "true");
    }

    fn due(&self) -> Option<Instant> {
        self.now.lock().unwrap().due
    }

    pub fn send(&self) {
        let mut now = self.now.lock().unwrap();
        let batch = std::mem::take(&mut *now);
        // Sent under the lock, so batches arrive in the order in which they were made.
        if !batch.text.is_empty() && !(self.to)(batch.text + "]") {
            self.gone.notify_one();
        }
    }
}

/// A screen that listens to a whole stream.
pub(crate) struct Screen<'a>(pub &'a Pen);

impl Ear for Screen<'_> {
    fn began(&mut self, whole: bool) {
        if !whole {
            self.0.reload();
        }
    }
    fn event(&mut self, _: &str, raw: &str) {
        self.0.event(raw);
    }
    fn due(&self) -> Option<Instant> {
        self.0.due()
    }
    fn ring(&mut self) {
        self.0.send();
    }
}
