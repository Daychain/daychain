//! Follows one live stream of a factory until it ends, and says why it did.

use serde::Deserialize;
use std::borrow::Cow;
use tokio::time::{sleep_until, Instant};

use crate::{
    events::{Event, Pace, Splitter},
    http::Broke,
    line::Line,
    reason::Reason,
};

/// Where the stream was, so that the next one can go on there.
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct Mark {
    /// Changes when the service starts anew. Its numbers then mean something else.
    run: Option<String>,
    last: Option<u64>,
}

/// Who listens to a stream.
pub(crate) trait Ear: Send {
    /// The first event came. `whole`: nothing was missed since the last stream.
    fn began(&mut self, whole: bool);
    /// `raw` is the event as JSON. It was checked to be that, and nothing more.
    fn event(&mut self, kind: &str, raw: &str);
    /// Something came in, if only a sign of life.
    fn alive(&mut self) {}
    /// When it wants to be called again without an event.
    fn due(&self) -> Option<Instant> {
        None
    }
    fn ring(&mut self) {}
}

/// Read by itself first: other events may use the names of the fields below for something else.
#[derive(Deserialize)]
struct Head<'a> {
    #[serde(borrow, rename = "type")]
    kind: Cow<'a, str>,
}
#[derive(Deserialize)]
struct Hello {
    run: String,
    resumed: bool,
}
#[derive(Deserialize)]
struct Bye {
    why: String,
}

fn read<'a, T: Deserialize<'a>>(text: &'a str) -> Result<T, Broke> {
    serde_json::from_str(text).map_err(|_| Broke::Nonsense)
}

pub(crate) async fn follow(line: &Line, scope: &str, mark: &mut Mark, ear: &mut dyn Ear) -> Reason {
    tokio::select! {
        biased;
        why = line.over() => why,
        why = listen(line, scope, mark, ear) => why,
    }
}

async fn listen(line: &Line, scope: &str, mark: &mut Mark, ear: &mut dyn Ear) -> Reason {
    let limits = line.limits();
    let mut answer = match line.events(scope, mark.last).await {
        Ok(answer) => answer,
        Err(why) => return why,
    };
    let mut splitter = Splitter::new(limits.event_bytes);
    let mut pace = Pace::new(limits);
    let mut began = false;
    let mut bye = None;
    let mut quiet_until = Instant::now() + limits.silent;
    loop {
        let next = tokio::select! {
            biased;
            () = sleep_until(ear.due().unwrap_or(quiet_until)), if ear.due().is_some() => {
                ear.ring();
                continue;
            }
            next = answer.next(quiet_until - Instant::now()) => next,
        };
        let piece = match next {
            Ok(Some(piece)) => piece,
            Ok(None) => return bye.unwrap_or(Reason::FactoryDown),
            Err(broke) => return bye.unwrap_or_else(|| line.reason(broke)),
        };
        quiet_until = Instant::now() + limits.silent;
        ear.alive();
        let done = pace.count(0, piece.len()).and_then(|()| {
            splitter.feed(&piece, |event| {
                pace.count(1, 0)?;
                hear(&event, mark, &mut began, &mut bye, ear)
            })
        });
        if let Err(broke) = done {
            return line.reason(broke);
        }
    }
}

fn hear(
    event: &Event,
    mark: &mut Mark,
    began: &mut bool,
    bye: &mut Option<Reason>,
    ear: &mut dyn Ear,
) -> Result<(), Broke> {
    // This also proves that the whole event is JSON.
    let kind = read::<Head>(&event.data)?.kind;
    if kind == "hello" {
        let hello: Hello = read(&event.data)?;
        let same = mark.run.as_ref() == Some(&hello.run) && mark.last.is_some();
        let whole = hello.resumed && same;
        if !whole {
            *mark = Mark {
                run: Some(hello.run),
                last: event.id,
            };
        }
        *began = true;
        ear.began(whole);
        ear.event("hello", &event.data);
        return Ok(());
    }
    // Without the hello nobody knows whether something was missed.
    if !*began {
        return Err(Broke::Nonsense);
    }
    if let Some(id) = event.id {
        // It came before, on the stream that broke.
        if mark.last.is_some_and(|last| id <= last) {
            return Ok(());
        }
        mark.last = Some(id);
    }
    if kind == "bye" {
        *bye = Some(match read::<Bye>(&event.data)?.why.as_str() {
            "signed-out" => Reason::SignedOut,
            "updating" => Reason::FactoryUpdating,
            _ => Reason::FactoryDown,
        });
    }
    ear.event(&kind, &event.data);
    Ok(())
}
