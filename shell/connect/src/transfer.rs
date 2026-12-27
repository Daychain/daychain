//! Moves one large file: a project to the factory, or a result back. Each gets a line of its own, with all checks, because one
//! pipe has no brake per channel: on this one either side may wait for the other.

use bytes::Bytes;
use hyper::{Method, StatusCode};
use serde::Deserialize;
use std::{
    path::Path,
    sync::{Arc, Mutex},
    time::Duration,
};
use tokio::{
    fs::{self, File, OpenOptions},
    io::{AsyncReadExt, AsyncWriteExt},
    time::{sleep_until, Instant},
};

use crate::{
    ask::{nothing, Answer},
    calls::is_part,
    connections::Connections,
    http::{self, Broke},
    line::{Failed, Line},
    reason::Reason,
    records::{ConnectionId, Record},
    typed::base64url,
};

/// `ResultHead` of the contract. The branch is the factory's word: check it before it goes into a git command.
#[derive(Clone, Debug, PartialEq, Deserialize)]
pub struct ResultHead {
    pub branch: String,
    pub commit: String,
    pub base: Option<String>,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Fetched {
    /// The bundle is in the file.
    File(ResultHead),
    /// The factory said something else, or nothing.
    Answer(Answer),
}

pub(crate) const RESULT_HEADER: &str = "x-daychain-result";
const PIECE: usize = 64 * 1024;
const NO_ID: &str = "This is not an id that a factory can have.";

/// When something last moved. A transfer may take long, but not stay silent.
#[derive(Clone)]
struct Clock(Arc<Mutex<Instant>>);

impl Clock {
    fn new() -> Self {
        Self(Arc::new(Mutex::new(Instant::now())))
    }
    fn moved(&self) {
        *self.0.lock().unwrap() = Instant::now();
    }
    async fn silent_for(&self, limit: Duration) {
        loop {
            let end = *self.0.lock().unwrap() + limit;
            if end <= Instant::now() {
                return;
            }
            sleep_until(end).await;
        }
    }
}

impl Connections {
    /// Sends a file to `PUT /api/uploads/{upload}`. The app makes that id itself, like an action id. `progress` hears how much is sent, and of how much.
    pub async fn send_file(
        &self,
        id: &ConnectionId,
        upload: &str,
        file: &Path,
        progress: impl Fn(u64, u64) + Send + Sync,
    ) -> Result<Answer, String> {
        if upload.len() != 22 || !upload.bytes().all(base64url) {
            return Err(NO_ID.into());
        }
        let unread = |e| format!("The file to send could not be read: {e}.");
        let mut from = File::open(file).await.map_err(unread)?;
        let length = from.metadata().await.map_err(unread)?.len();
        let line = match self.line_for_files(id).await? {
            Ok(line) => line,
            Err(why) => return Ok(nothing(false, Some(why))),
        };
        let limits = line.limits().clone();
        if length > limits.transfer_bytes {
            return Err("This project is too large to send.".into());
        }

        let clock = Clock::new();
        let (mut to, body) = http::pieces();
        let sending = async {
            let mut sent = 0;
            let mut piece = vec![0; PIECE];
            while sent < length {
                let n = from.read(&mut piece).await?;
                if n == 0 {
                    break;
                }
                let bytes = Bytes::copy_from_slice(&piece[..n]);
                if to.send_data(bytes).await.is_err() {
                    // The factory answered before it had everything.
                    break;
                }
                sent += n as u64;
                clock.moved();
                progress(sent, length);
            }
            drop(to);
            Ok::<_, std::io::Error>(())
        };
        let asking = async {
            let path = format!("/api/uploads/{upload}");
            let headers = line.file_headers(Some(length));
            let answer = line.open(Method::PUT, &path, headers, body, Duration::MAX);
            let answer = answer.await?;
            let status = answer.status.as_u16();
            let text = answer
                .text(limits.event_bytes, limits.transfer_silent)
                .await?;
            Ok::<_, Failed>(Answer::Answer { status, body: text })
        };
        let both = async {
            let (sent, answer) = tokio::join!(sending, asking);
            sent.map_err(unread).map(|()| answer)
        };
        tokio::select! {
            biased;
            done = both => Ok(done?.unwrap_or_else(|failed| lost(&line, failed))),
            why = line.over() => Ok(nothing(true, Some(why))),
            () = clock.silent_for(limits.transfer_silent) => Ok(nothing(true, None)),
        }
    }

    /// Gets the finished work of a workstream into a new file. A file that did not come whole is removed again.
    pub async fn fetch_result(
        &self,
        id: &ConnectionId,
        workstream: &str,
        into: &Path,
        progress: impl Fn(u64, Option<u64>) + Send + Sync,
    ) -> Result<Fetched, String> {
        if !is_part(workstream) {
            return Err(NO_ID.into());
        }
        let line = match self.line_for_files(id).await? {
            Ok(line) => line,
            Err(why) => return Ok(Fetched::Answer(nothing(false, Some(why)))),
        };
        let unwritten = |e| format!("The result could not be saved on this computer: {e}.");
        let mut out = OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(into)
            .await
            .map_err(unwritten)?;
        let path = format!("/api/workstreams/{workstream}/result");
        let got = tokio::select! {
            biased;
            got = fetch(&line, &path, &mut out, progress) => got,
            why = line.over() => Ok(Fetched::Answer(nothing(true, Some(why)))),
        };
        if !matches!(got, Ok(Fetched::File(_))) {
            let _ = fs::remove_file(into).await;
        }
        got.map_err(unwritten)
    }

    async fn line_for_files(&self, id: &ConnectionId) -> Result<Result<Line, Reason>, String> {
        let c = self.find(id)?;
        // While the connection does not work, a second one would not either.
        if c.line().is_none() {
            return Ok(Err(c.why_not()));
        }
        let record: Option<Record> = self.core.records.get(id);
        let record = record.ok_or("This factory is not in the list any more.")?;
        Ok(self.fresh_line(&record, true).await.map(|(line, _)| line))
    }
}

async fn fetch(
    line: &Line,
    path: &str,
    out: &mut File,
    progress: impl Fn(u64, Option<u64>),
) -> std::io::Result<Fetched> {
    let limits = line.limits();
    let silent = limits.transfer_silent;
    let broken = |failed| Ok(Fetched::Answer(lost(line, failed)));
    let asked = line.open(
        Method::GET,
        path,
        line.file_headers(None),
        http::nothing(),
        silent,
    );
    let mut answer = match asked.await {
        Ok(answer) => answer,
        Err(failed) => return broken(failed),
    };
    if answer.status != StatusCode::OK {
        let status = answer.status.as_u16();
        return match answer.text(limits.event_bytes, silent).await {
            Ok(body) => Ok(Fetched::Answer(Answer::Answer { status, body })),
            Err(broke) => broken(broke.into()),
        };
    }
    let head = answer.headers.get(RESULT_HEADER).map(|h| h.as_bytes());
    let Some(head) = head.and_then(read_head) else {
        return broken(Broke::Nonsense.into());
    };
    let of = answer.length();
    let mut got = 0;
    if of.is_some_and(|of| of > limits.transfer_bytes) {
        return broken(Broke::TooMuch.into());
    }
    loop {
        match answer.next(silent).await {
            Ok(Some(bytes)) => {
                got += bytes.len() as u64;
                if got > limits.transfer_bytes {
                    return broken(Broke::TooMuch.into());
                }
                out.write_all(&bytes).await?;
                progress(got, of);
            }
            Ok(None) => break,
            Err(broke) => return broken(broke.into()),
        }
    }
    out.sync_all().await?;
    Ok(Fetched::File(head))
}

fn lost(line: &Line, failed: Failed) -> Answer {
    match failed {
        Failed::Broke(Broke::Silent) => nothing(true, None),
        // The road was gone before anything went over it.
        Failed::Road(why) => nothing(false, Some(why)),
        failed => nothing(true, Some(line.reason(failed))),
    }
}

fn read_head(text: &[u8]) -> Option<ResultHead> {
    let head: ResultHead = serde_json::from_slice(text).ok()?;
    let commit = |c: &String| {
        (c.len() == 40 || c.len() == 64)
            && c.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
    };
    let clear = !head.branch.is_empty() && !head.branch.chars().any(char::is_control);
    (clear && commit(&head.commit) && head.base.as_ref().is_none_or(commit)).then_some(head)
}
