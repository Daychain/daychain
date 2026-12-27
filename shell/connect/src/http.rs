//! One HTTP client for every road: a request and its answer over one byte stream, which carries nothing else.

use bytes::Bytes;
use http_body_util::{channel, combinators::UnsyncBoxBody, BodyExt, Empty, Full};
use hyper::{
    body::Incoming,
    client::conn::http1,
    header::{HeaderMap, HeaderValue, CONNECTION, CONTENT_LENGTH, HOST},
    Method, Request, StatusCode,
};
use hyper_util::rt::TokioIo;
use std::{
    io,
    pin::Pin,
    sync::{
        atomic::{AtomicBool, Ordering::Relaxed},
        Arc,
    },
    task::{Context, Poll},
    time::Duration,
};
use tokio::{
    io::{AsyncRead, AsyncWrite, ReadBuf},
    task::JoinHandle,
    time::timeout,
};

use crate::road::{Opened, Stream};

/// The name of the service on a private socket. It checks that name on every request.
pub(crate) const DOOR_HOST: &str = "localhost";
/// Far more than the service sends in the head of an answer.
const HEAD: usize = 64 * 1024;

pub(crate) type Body = UnsyncBoxBody<Bytes, io::Error>;

pub(crate) fn nothing() -> Body {
    Empty::new().map_err(|e| match e {}).boxed_unsync()
}
pub(crate) fn text(body: String) -> Body {
    Full::from(body).map_err(|e| match e {}).boxed_unsync()
}
pub(crate) fn bytes(body: Vec<u8>) -> Body {
    Full::from(body).map_err(|e| match e {}).boxed_unsync()
}
/// A body that is handed over in pieces.
pub(crate) fn pieces() -> (channel::Sender<Bytes, io::Error>, Body) {
    let (to, body) = channel::Channel::new(2);
    (to, body.boxed_unsync())
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Broke {
    /// The stream ended before the answer did.
    Cut,
    /// Too long without a byte.
    Silent,
    TooMuch,
    /// Not HTTP, or a redirect. Nothing is ever followed.
    Nonsense,
}

/// Whether anything of a request left this computer.
#[derive(Clone, Default)]
pub(crate) struct Sent(Arc<AtomicBool>);

impl Sent {
    pub fn any(&self) -> bool {
        self.0.load(Relaxed)
    }
}

pub(crate) struct Answer {
    pub status: StatusCode,
    pub headers: HeaderMap,
    body: Incoming,
    /// Carries the stream. Ended with this answer when that was not read to its end.
    carrying: Carrying,
}

struct Carrying(Option<JoinHandle<()>>);
impl Drop for Carrying {
    fn drop(&mut self) {
        if let Some(task) = self.0.take() {
            task.abort();
        }
    }
}

/// Sends one request and waits for the head of its answer.
pub(crate) async fn ask(
    to: Opened,
    method: Method,
    path: &str,
    headers: Vec<(&'static str, HeaderValue)>,
    body: Body,
    silent: Duration,
    sent: &Sent,
) -> Result<Answer, Broke> {
    let mut request = Request::new(body);
    *request.method_mut() = method;
    *request.uri_mut() = path.parse().map_err(|_| Broke::Nonsense)?;
    let head = request.headers_mut();
    head.insert(HOST, to.host);
    head.insert(CONNECTION, HeaderValue::from_static("close"));
    for (name, value) in headers {
        head.insert(name, value);
    }

    let noted = Noted {
        stream: to.stream,
        sent: sent.clone(),
    };
    let made = http1::Builder::new()
        .max_buf_size(HEAD)
        .handshake(TokioIo::new(noted))
        .await;
    let (mut client, connection) = made.map_err(|_| Broke::Cut)?;
    let carrying = Carrying(Some(tokio::spawn(async move {
        let _ = connection.await;
    })));
    let answer = match timeout(silent, client.send_request(request)).await {
        Ok(Ok(answer)) => answer,
        Ok(Err(e)) if e.is_parse() => return Err(Broke::Nonsense),
        Ok(Err(_)) => return Err(Broke::Cut),
        Err(_) => return Err(Broke::Silent),
    };
    // "It is still what you have" is no way to somewhere else, although its number is one of those.
    if answer.status().is_redirection() && answer.status() != StatusCode::NOT_MODIFIED {
        return Err(Broke::Nonsense);
    }
    let (head, body) = answer.into_parts();
    Ok(Answer {
        status: head.status,
        headers: head.headers,
        body,
        carrying,
    })
}

impl Answer {
    /// The next bytes of the answer. `None` at its end.
    pub async fn next(&mut self, silent: Duration) -> Result<Option<Bytes>, Broke> {
        loop {
            match timeout(silent, self.body.frame()).await {
                Ok(Some(Ok(frame))) => {
                    if let Ok(bytes) = frame.into_data() {
                        return Ok(Some(bytes));
                    }
                }
                Ok(None) => {
                    // Read to the end: the stream closes itself in the proper way.
                    self.carrying.0.take();
                    return Ok(None);
                }
                Ok(Some(Err(e))) if e.is_parse() => return Err(Broke::Nonsense),
                Ok(Some(Err(_))) => return Err(Broke::Cut),
                Err(_) => return Err(Broke::Silent),
            }
        }
    }

    /// The whole answer as text, at most `most` bytes.
    pub async fn text(mut self, most: usize, silent: Duration) -> Result<String, Broke> {
        if self.length().is_some_and(|l| l > most as u64) {
            return Err(Broke::TooMuch);
        }
        let mut all = Vec::new();
        while let Some(bytes) = self.next(silent).await? {
            if all.len() + bytes.len() > most {
                return Err(Broke::TooMuch);
            }
            all.extend_from_slice(&bytes);
        }
        String::from_utf8(all).map_err(|_| Broke::Nonsense)
    }

    pub fn length(&self) -> Option<u64> {
        self.headers
            .get(CONTENT_LENGTH)?
            .to_str()
            .ok()?
            .parse()
            .ok()
    }
}

/// Remembers whether anything was written.
struct Noted {
    stream: Box<dyn Stream>,
    sent: Sent,
}

impl AsyncRead for Noted {
    fn poll_read(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        into: &mut ReadBuf<'_>,
    ) -> Poll<io::Result<()>> {
        Pin::new(&mut self.stream).poll_read(cx, into)
    }
}

impl AsyncWrite for Noted {
    fn poll_write(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        bytes: &[u8],
    ) -> Poll<io::Result<usize>> {
        let wrote = Pin::new(&mut self.stream).poll_write(cx, bytes);
        if matches!(wrote, Poll::Ready(Ok(n)) if n > 0) {
            self.sent.0.store(true, Relaxed);
        }
        wrote
    }
    fn poll_flush(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        Pin::new(&mut self.stream).poll_flush(cx)
    }
    fn poll_shutdown(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        Pin::new(&mut self.stream).poll_shutdown(cx)
    }
}
