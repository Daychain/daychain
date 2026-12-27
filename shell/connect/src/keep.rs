//! Keeps one connection: connects, watches for signs of life, and tries again when that can help.

use serde::Deserialize;
use serde_json::value::RawValue;
use std::{future::pending, pin::pin, sync::Arc, time::Duration};
use tokio::{
    sync::mpsc::UnboundedReceiver,
    time::{sleep, sleep_until, Instant},
};

use crate::{
    bridge::Way,
    connection::{Connection, Poke},
    core::{Core, Need},
    factory_says::{Me, Summary},
    follow::{follow, Ear, Mark},
    line::{Line, Reached},
    reason::{now, Again, Millis, Reason, State, Step},
    records::{LastSeen, Place, Record},
};

/// How often the last sign of life is written to disk.
const NOTE: Duration = Duration::from_secs(60);

/// What was already done for the factory on this computer since it last held.
#[derive(Default)]
pub(crate) struct Helped {
    read_again: bool,
    started: bool,
}

/// Runs until the connection is removed. `first`: a line that adding this factory has just made.
pub(crate) async fn keep(
    core: Arc<Core>,
    c: Arc<Connection>,
    mut pokes: UnboundedReceiver<Poke>,
    mut first: Option<(Line, Me)>,
) {
    let limits = &core.settings.limits;
    let mut wait = limits.first_wait;
    let mut helped = Helped::default();
    let mut way = core.way.clone();
    let mut away_since = None;
    // A try in the background changes nothing on the screen before the factory has taken the sign-in.
    let mut quiet = false;
    loop {
        let Some(record) = core.records.get(&c.id) else {
            return;
        };
        if record.off {
            c.update(|seen| seen.state = State::Off);
            if pokes.recv().await.is_none() {
                return;
            }
            (away_since, quiet) = (None, false);
            continue;
        }

        let began = Instant::now();
        let connected = tokio::select! {
            line = connect(&core, &way, &c, &record, first.take(), quiet) => line,
            () = interrupted(&mut pokes, limits.check) => continue,
        };
        let why = match connected {
            Err(why) => {
                if why == Reason::ServerSilent {
                    way.unanswered(began);
                }
                why
            }
            Ok(line) => {
                let mut pulse = Pulse::new(&core, &c);
                let end = watch(&core, &record, &line, &mut pulse, &mut pokes).await;
                c.set_line(None, end.unwrap_or(Reason::FactoryDown));
                if end == Some(Reason::SignedOut) {
                    refused(&core, &c);
                }
                if let Some(since) = pulse.ready {
                    note(&core, &c);
                    away_since = None;
                    if since.elapsed() > limits.steady {
                        (helped, wait) = (Helped::default(), limits.first_wait);
                    }
                }
                let Some(why) = end else {
                    quiet = false;
                    continue;
                };
                why
            }
        };

        let why = match &record.place {
            Place::Here { home } => {
                quiet = away_since.is_some();
                match help(&core, home, why, &mut helped).await {
                    None => continue,
                    Some(why) => why,
                }
            }
            _ => why,
        };
        if why.again() != Again::Soon {
            c.update(|seen| {
                if why == Reason::SignedOut {
                    (seen.factory, seen.summary, seen.me) = (None, None, None);
                }
                let since = match seen.state {
                    State::Stopped { why: w, since, .. } if w == why => since,
                    _ => now(),
                };
                seen.state = State::Stopped {
                    why,
                    since,
                    last_seen: seen.alive,
                };
            });
            let Some(poke) = stopped(why.again(), limits.recheck, &mut pokes).await else {
                return;
            };
            quiet = poke == Poke::Woke;
            if !quiet {
                helped = Helped::default();
            }
            (away_since, wait) = (None, limits.first_wait);
            continue;
        }
        let since = *away_since.get_or_insert_with(now);
        c.update(|seen| {
            seen.state = State::Away {
                why,
                since,
                last_seen: seen.alive,
                next_try: now() + wait.as_millis() as Millis,
            }
        });
        tokio::select! {
            () = sleep(wait) => {
                wait = (wait * 2).min(limits.longest_wait);
                quiet = true;
            }
            poke = pokes.recv() => match poke {
                None => return,
                Some(poke) => {
                    (wait, quiet) = (limits.first_wait, poke == Poke::Woke);
                    if poke == Poke::Try {
                        helped = Helped::default();
                    }
                }
            }
        }
    }
}

/// Follows the light stream until the line is over. `None`: the person switched it off, or it is reached another way from now on.
async fn watch(
    core: &Core,
    record: &Record,
    line: &Arc<Line>,
    pulse: &mut Pulse<'_>,
    pokes: &mut UnboundedReceiver<Poke>,
) -> Option<Reason> {
    let mut mark = Mark::default();
    let mut beating = pin!(follow(line, "summary", &mut mark, pulse));
    loop {
        let poke = tokio::select! {
            why = &mut beating => return Some(why),
            poke = pokes.recv() => poke?,
        };
        if poke == Poke::Changed {
            let now = core.records.get(&record.id)?;
            if now.off || now.place != record.place {
                return None;
            }
        } else {
            let line = line.clone();
            tokio::spawn(async move { line.check().await });
        }
    }
}

/// Waits until a stopped connection is to be tried again, and says why. `None`: it was removed.
async fn stopped(
    again: Again,
    recheck: Duration,
    pokes: &mut UnboundedReceiver<Poke>,
) -> Option<Poke> {
    loop {
        tokio::select! {
            () = sleep(recheck), if again == Again::Later => return Some(Poke::Woke),
            poke = pokes.recv() => match poke {
                Some(Poke::Woke) if again == Again::Asked => {}
                poke => return poke,
            }
        }
    }
}

/// What a person switched off is not waited for. After waking, or on another network, a try may hang on a road from before, so it gets
/// `moment` to finish. Starting anew at once would never get anywhere on a network that keeps changing.
async fn interrupted(pokes: &mut UnboundedReceiver<Poke>, moment: Duration) {
    let mut end = None;
    loop {
        let over = async move {
            match end {
                Some(end) => sleep_until(end).await,
                None => pending().await,
            }
        };
        tokio::select! {
            () = over => return,
            poke = pokes.recv() => match poke {
                Some(Poke::Try) => {}
                Some(Poke::Woke) => end = end.or(Some(Instant::now() + moment)),
                Some(Poke::Changed) | None => return,
            }
        }
    }
}

/// All checks, in their order. Then what the factory says about itself is read again.
async fn connect(
    core: &Core,
    way: &Way,
    c: &Connection,
    record: &Record,
    first: Option<(Line, Me)>,
    quiet: bool,
) -> Result<Arc<Line>, Reason> {
    let show = |step| {
        c.update(|seen| {
            seen.state = State::Connecting {
                step,
                last_seen: seen.alive,
            }
        })
    };
    let (line, me) = match first {
        Some(made) => made,
        None => {
            if !quiet {
                show(Step::Reaching);
            }
            let reached = Reached::over(&record.place, way).await?;
            if !quiet {
                show(Step::Checking);
            }
            let proven = reached.prove(Some(&record.factory)).await?;
            // When there is none here, the factory has refused nothing, so nothing is forgotten.
            let secret = core.sign_in(record)?;
            let made = proven.sign_in(&secret).await;
            if let Err(Reason::SignedOut) = made {
                refused(core, c);
            }
            made?
        }
    };
    show(Step::Loading);
    let summary = line.summary().await?;
    if record.person.as_ref() != Some(&me.person.id) {
        // A list that cannot be written is no reason not to work. It is tried again the next time.
        let _ = core
            .records
            .change(&c.id, |r| r.person = Some(me.person.id.clone()));
    }
    c.update(|seen| {
        seen.me = Some((me.person.name, me.person.role));
        seen.factory = Some(me.factory);
        seen.summary = Some(summary);
        seen.alive = Some(now());
    });
    let line = Arc::new(line);
    c.set_line(Some(line.clone()), Reason::FactoryDown);
    Ok(line)
}

/// The factory did not take the sign-in, so it is worth nothing any more.
fn refused(core: &Core, c: &Connection) {
    let _ = core.sign_ins.forget(&c.id);
}

/// Puts right by itself what it can for the factory on this computer. `None`: try again now.
pub(crate) async fn help(
    core: &Core,
    home: &std::path::Path,
    why: Reason,
    helped: &mut Helped,
) -> Option<Reason> {
    let need = match why {
        // The service may have written a new sign-in since.
        Reason::SignedOut if !std::mem::replace(&mut helped.read_again, true) => return None,
        Reason::SignedOut => Need::SignInRefused,
        Reason::FactoryTooOld => Need::TooOld,
        Reason::FactoryDown => Need::NotRunning,
        other => return Some(other),
    };
    let first = !std::mem::replace(&mut helped.started, true);
    if first && core.settings.local.start(home, need).await {
        return None;
    }
    Some(Reason::FactoryDown)
}

/// Writes down when the factory was last seen, and one word about its engine.
fn note(core: &Core, c: &Connection) {
    let seen = c.seen();
    let (Some(at), Some(summary)) = (seen.alive, seen.summary) else {
        return;
    };
    let engine = summary.engine;
    let _ = core
        .records
        .change(&c.id, |r| r.last_seen = Some(LastSeen { at, engine }));
}

/// Listens to the light stream. Its signs of life decide whether the connection is well.
struct Pulse<'a> {
    core: &'a Core,
    c: &'a Connection,
    ready: Option<Instant>,
    heard: Instant,
    slow: bool,
    noted: Instant,
}

impl<'a> Pulse<'a> {
    fn new(core: &'a Core, c: &'a Connection) -> Self {
        Self {
            core,
            c,
            ready: None,
            heard: Instant::now(),
            slow: false,
            noted: Instant::now(),
        }
    }

    fn slow(&mut self, slow: bool) {
        self.slow = slow;
        self.c.update(|seen| {
            if let State::Ready { slow: shown, .. } = &mut seen.state {
                *shown = slow;
            }
        });
    }
}

impl Ear for Pulse<'_> {
    fn began(&mut self, _: bool) {
        self.ready = Some(Instant::now());
        self.c.update(|seen| {
            seen.state = State::Ready {
                since: now(),
                slow: false,
            }
        });
        note(self.core, self.c);
    }

    fn event(&mut self, kind: &str, raw: &str) {
        #[derive(Deserialize)]
        struct Event<'a> {
            #[serde(borrow)]
            summary: &'a RawValue,
        }
        if kind != "summary" {
            return;
        }
        let read = serde_json::from_str::<Event>(raw).ok();
        if let Some(summary) = read.and_then(|e| Summary::read(e.summary.get())) {
            self.c.update(|seen| seen.summary = Some(summary));
        }
    }

    fn alive(&mut self) {
        self.heard = Instant::now();
        self.c.update(|seen| seen.alive = Some(now()));
        if self.slow {
            self.slow(false);
        }
        if self.noted.elapsed() > NOTE {
            self.noted = Instant::now();
            note(self.core, self.c);
        }
    }

    fn due(&self) -> Option<Instant> {
        let slow_at = self.heard + self.core.settings.limits.slow;
        (self.ready.is_some() && !self.slow).then_some(slow_at)
    }

    fn ring(&mut self) {
        self.slow(true);
    }
}
