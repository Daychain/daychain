//! The live streams that the screens have open.

use serde::Deserialize;
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
};
use tokio::task::AbortHandle;

use crate::{
    connection::Connection,
    follow::{follow, Mark},
    line::Line,
    pen::{Outlet, Pen, Screen},
    records::ConnectionId,
};

/// `Full` for the factory on screen, `Summary` for all others.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Scope {
    Full,
    Summary,
}

struct Open {
    of: ConnectionId,
    task: AbortHandle,
}

#[derive(Default)]
struct List {
    used: u32,
    open: HashMap<u32, Open>,
}

#[derive(Clone, Default)]
pub(crate) struct Streams(Arc<Mutex<List>>);

impl Streams {
    pub fn open(&self, c: Arc<Connection>, scope: Scope, pen: Pen) -> u32 {
        let mut list = self.0.lock().unwrap();
        list.used += 1;
        let (id, of) = (list.used, c.id.clone());
        let all = self.clone();
        let task = tokio::spawn(async move {
            tokio::select! {
                () = states(&c, &pen) => {}
                () = events(&c, scope, &pen) => {}
                () = pen.gone.notified() => {}
            }
            all.0.lock().unwrap().open.remove(&id);
        });
        let task = task.abort_handle();
        list.open.insert(id, Open { of, task });
        id
    }

    pub fn close(&self, id: u32) {
        if let Some(open) = self.0.lock().unwrap().open.remove(&id) {
            open.task.abort();
        }
    }

    pub fn close_those(&self, which: impl Fn(&ConnectionId) -> bool) {
        self.0.lock().unwrap().open.retain(|_, open| {
            let close = which(&open.of);
            if close {
                open.task.abort();
            }
            !close
        });
    }

    pub fn count(&self) -> usize {
        self.0.lock().unwrap().open.len()
    }
}

/// Every state, from the present one on.
async fn states(c: &Connection, pen: &Pen) {
    let mut seen = c.watch_seen();
    let mut told = None;
    loop {
        let now = seen.borrow_and_update().state.clone();
        if told.as_ref() != Some(&now) {
            pen.state(&now);
            told = Some(now);
        }
        if seen.changed().await.is_err() {
            return;
        }
    }
}

async fn events(c: &Connection, scope: Scope, pen: &Pen) {
    match scope {
        Scope::Full => all_events(c, pen).await,
        Scope::Summary => summaries(c, pen).await,
    }
}

/// A stream of its own at the factory, opened again on every new line.
async fn all_events(c: &Connection, pen: &Pen) {
    let mut lines = c.watch_line();
    let mut mark = Mark::default();
    let mut person = String::new();
    loop {
        let Some(line) = next_line(&mut lines).await else {
            return;
        };
        if person != line.person {
            // Somebody else there may see other things: nothing goes on from before.
            person.clone_from(&line.person);
            mark = Mark::default();
        }
        let why = follow(&line, "full", &mut mark, &mut Screen(pen)).await;
        pen.send();
        // When only this stream ended, the line is made anew as well: then it is certain that nothing was missed.
        line.fail(why);
        let over = |now: &Option<Arc<Line>>| !now.as_ref().is_some_and(|l| Arc::ptr_eq(l, &line));
        if lines.wait_for(over).await.is_err() {
            return;
        }
    }
}

async fn next_line(
    lines: &mut tokio::sync::watch::Receiver<Option<Arc<Line>>>,
) -> Option<Arc<Line>> {
    lines.wait_for(Option::is_some).await.ok()?.clone()
}

/// The numbers for the list. The connection follows the light stream anyway, so this opens nothing at the factory.
async fn summaries(c: &Connection, pen: &Pen) {
    let mut seen = c.watch_seen();
    let mut told = None;
    loop {
        let now = seen.borrow_and_update().summary.clone();
        if let Some(summary) = now.as_ref().filter(|_| told != now) {
            let summary = serde_json::to_string(summary).expect("plain data");
            pen.event(&format!("{{\"type\":\"summary\",\"summary\":{summary}}}"));
            pen.send();
        }
        told = now;
        if seen.changed().await.is_err() {
            return;
        }
    }
}

pub(crate) fn pen(to: Outlet, limits: &crate::limits::Limits) -> Pen {
    Pen::new(to, limits.gather)
}
