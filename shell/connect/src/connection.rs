//! One connection: what is known of it now, and the line to its factory while there is one.

use std::sync::{Arc, Mutex};
use tokio::{
    sync::{mpsc, watch, Notify},
    task::AbortHandle,
};

use crate::{
    factory_says::{FactoryInfo, Role, Summary},
    line::Line,
    reason::{Millis, Reason, State},
    records::ConnectionId,
};

/// What the screens see of a connection, beside its record. Kept in memory only.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Seen {
    pub state: State,
    pub factory: Option<FactoryInfo>,
    pub summary: Option<Summary>,
    pub me: Option<(String, Role)>,
    /// The last sign of life.
    pub alive: Option<Millis>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Poke {
    /// A person pressed "Try now".
    Try,
    /// The computer woke, or its network changed.
    Woke,
    /// Its record changed: switched on or off, or another way to it.
    Changed,
}

pub(crate) struct Connection {
    pub id: ConnectionId,
    seen: watch::Sender<Seen>,
    line: watch::Sender<Option<Arc<Line>>>,
    pokes: mpsc::UnboundedSender<Poke>,
    /// Rings when anything in the list of connections changed.
    changed: Arc<Notify>,
    task: Mutex<Option<AbortHandle>>,
}

impl Connection {
    pub fn new(
        id: ConnectionId,
        alive: Option<Millis>,
        changed: Arc<Notify>,
    ) -> (Arc<Self>, mpsc::UnboundedReceiver<Poke>) {
        let (pokes, hears) = mpsc::unbounded_channel();
        let seen = Seen {
            state: State::Off,
            factory: None,
            summary: None,
            me: None,
            alive,
        };
        let made = Self {
            id,
            seen: watch::channel(seen).0,
            line: watch::channel(None).0,
            pokes,
            changed,
            task: Mutex::new(None),
        };
        (Arc::new(made), hears)
    }

    pub fn runs(&self, task: AbortHandle) {
        *self.task.lock().unwrap() = Some(task);
    }

    /// Ends everything of this connection. Whoever still listens hears that it is off.
    pub fn end(&self) {
        if let Some(task) = self.task.lock().unwrap().take() {
            task.abort();
        }
        self.set_line(None, Reason::FactoryDown);
        self.update(|seen| seen.state = State::Off);
    }

    pub fn poke(&self, why: Poke) {
        let _ = self.pokes.send(why);
    }

    pub fn seen(&self) -> Seen {
        self.seen.borrow().clone()
    }
    pub fn watch_seen(&self) -> watch::Receiver<Seen> {
        self.seen.subscribe()
    }
    pub fn update(&self, how: impl FnOnce(&mut Seen)) {
        let changed = self.seen.send_if_modified(|seen| {
            let before = seen.clone();
            how(seen);
            // The last sign of life alone is not worth drawing the list again.
            seen.state != before.state
                || seen.factory != before.factory
                || seen.summary != before.summary
                || seen.me != before.me
        });
        if changed {
            self.changed.notify_one();
        }
    }

    /// Why there is no line, for somebody who asks something meanwhile.
    pub fn why_not(&self) -> Reason {
        self.seen
            .borrow()
            .state
            .why()
            .unwrap_or(Reason::ServerSilent)
    }

    pub fn line(&self) -> Option<Arc<Line>> {
        self.line.borrow().clone()
    }
    pub fn watch_line(&self) -> watch::Receiver<Option<Arc<Line>>> {
        self.line.subscribe()
    }
    /// `why` goes to whoever still waits on the line that was there.
    pub fn set_line(&self, line: Option<Arc<Line>>, why: Reason) {
        if let Some(before) = self.line.send_replace(line) {
            before.fail(why);
        }
    }
}
