//! The calls of the pages, carried as they are.
//!
//! The pages of the app speak with a factory the way a browser does: a request, and an answer that comes in pieces. A factory on another
//! computer they cannot reach themselves, so this takes the same request over the checked line and brings the same answer back. The pages
//! never have the sign-in of such a factory: it is added here, and an address that makes a sign-in is refused. What somebody may do there is
//! decided there, for every call, as it is for a page in a browser.

use bytes::Bytes;
use hyper::{header::HeaderValue, Method, StatusCode};
use std::{sync::Arc, time::Duration};
use tokio::sync::OwnedSemaphorePermit;

use crate::{
    ask::{NoAnswer, Sent},
    calls::{clean, is_part},
    connections::Connections,
    http::{self, Broke},
    line::{Failed, Line},
    reason::Reason,
    records::ConnectionId,
};

/// A request as a page wrote it.
#[derive(Clone, Debug, PartialEq)]
pub struct Call {
    pub connection: ConnectionId,
    pub method: String,
    /// From "/api/" on, with its query.
    pub path: String,
    pub headers: Vec<(String, String)>,
    pub body: Option<Vec<u8>>,
}

/// What a page may say beside its request. The sign-in is not among them, and neither is a name of the page's own choice.
const ASKS: [&str; 7] = [
    "accept",
    "content-type",
    "idempotency-key",
    "if-match",
    "if-none-match",
    "last-event-id",
    // Only asks what a call would do. Without these words the call would do it.
    "daychain-try",
];
/// What a page hears beside the answer. Nothing that a factory could set in the name of the app, such as a cookie.
const SAYS: [&str; 7] = [
    "content-type",
    "content-disposition",
    "content-length",
    "daychain-mark",
    "etag",
    "last-modified",
    "retry-after",
];
const METHODS: [&str; 5] = ["GET", "POST", "PUT", "PATCH", "DELETE"];
/// With these a device gets its sign-in, or a factory shows who it is. Both happen in this library, and in no page.
const OWN: [&str; 5] = [
    "/api/identity",
    "/api/join",
    "/api/join/look",
    "/api/pair/claim",
    "/api/v1/join",
];
const PATH: usize = 8 * 1024;
const VALUE: usize = 1024;
/// Goes with every call of a page, and no page can leave it out or say it itself. The factory lets whoever comes over its private socket do a
/// little more, because that is somebody on its own computer. A page here is not, so there it counts as one in a browser.
const PAGE: &str = "daychain-page";
/// The first protocol, which the pages speak outside of /api/v1.
const PAGES: &str = "1";

/// Why a page may not ask this, as a sentence. That is a mistake in the page, and nothing left this computer.
fn refused(call: &Call) -> Option<&'static str> {
    let (road, query) = call
        .path
        .split_once('?')
        .unwrap_or((call.path.as_str(), ""));
    let inside = road.strip_prefix("/api/").unwrap_or("");
    if !METHODS.contains(&call.method.as_str()) {
        Some("This is not a method that a page can use.")
    } else if call.path.len() > PATH
        || !inside.split('/').all(is_part)
        || !clean(query, b"._~!$'()*+,;=:@/?&-", false)
    {
        Some("This is not an address of a factory.")
    } else if OWN.contains(&road) {
        Some("Only the app itself asks this of a factory.")
    } else if call.method == "GET" && call.body.is_some() {
        Some("A question has no content.")
    } else {
        None
    }
}

/// The answer of a factory. Its pieces are read with `next`. Whoever lets go of it ends the call.
pub struct Reply {
    pub status: u16,
    pub headers: Vec<(&'static str, String)>,
    answer: http::Answer,
    line: Arc<Line>,
    /// How many bytes may still come. None for what goes on as long as somebody listens.
    left: Option<usize>,
    silent: Duration,
    _turn: Option<OwnedSemaphorePermit>,
}

pub enum Carried {
    Reply(Box<Reply>),
    Nothing { sent: Sent, why: NoAnswer },
}

fn nothing(sent: bool, why: NoAnswer) -> Carried {
    let sent = if sent { Sent::Maybe } else { Sent::No };
    Carried::Nothing { sent, why }
}

impl Connections {
    /// What a page asks. `Err`: it may not ask this. Everything else is an answer, or a reason why there is none.
    pub async fn carry(&self, call: Call) -> Result<Carried, String> {
        self.sends(call, true).await
    }

    /// What the app itself asks, and no page: over a private socket the factory lets it do what somebody on that computer may. Gives the status
    /// and the whole answer. `Err` is a sentence for the person.
    pub async fn own(&self, call: Call) -> Result<(u16, Vec<u8>), String> {
        const NOTHING: &str = "The factory does not answer. Try it again in a moment.";
        let Carried::Reply(mut reply) = self.sends(call, false).await? else {
            return Err(NOTHING.into());
        };
        let mut all = vec![];
        while let Some(piece) = reply.next().await.map_err(|_| NOTHING.to_string())? {
            all.extend_from_slice(&piece);
        }
        Ok((reply.status, all))
    }

    async fn sends(&self, call: Call, page: bool) -> Result<Carried, String> {
        if let Some(why) = refused(&call) {
            return Err(why.into());
        }
        let c = self.find(&call.connection)?;
        let Some(line) = c.line() else {
            return Ok(nothing(false, NoAnswer::Reason(c.why_not())));
        };
        let limits = line.limits().clone();
        let live = call.headers.iter().any(|(name, value)| {
            name.eq_ignore_ascii_case("accept") && value == "text/event-stream"
        });
        let Ok(turn) = tokio::time::timeout(limits.read, line.turn()).await else {
            return Ok(nothing(false, NoAnswer::Timeout));
        };
        // What /api/v1 speaks stands in its address.
        let protocol = (!call.path.starts_with("/api/v1/")).then_some(PAGES);
        // Left out without a word, such a header could make another call of this one.
        let ours = |name: &str| name.to_ascii_lowercase().starts_with("daychain-");
        let unknown = |name: &str| !ASKS.iter().any(|known| known.eq_ignore_ascii_case(name));
        if call
            .headers
            .iter()
            .any(|(name, _)| ours(name) && unknown(name))
        {
            return Err(
                "This app does not know what this page says beside its call. A newer one may."
                    .into(),
            );
        }
        let mut headers = line.page_headers(protocol);
        if page {
            headers.push((PAGE, HeaderValue::from_static("1")));
        }
        for name in ASKS {
            let said = call
                .headers
                .iter()
                .find(|(n, _)| n.eq_ignore_ascii_case(name));
            let Some((_, value)) = said else { continue };
            match HeaderValue::from_str(value) {
                Ok(value) if value.len() <= VALUE => headers.push((name, value)),
                _ => return Err("Something beside this call cannot be sent.".into()),
            }
        }
        let method = Method::from_bytes(call.method.as_bytes()).map_err(|e| e.to_string())?;
        let body = call.body.map_or_else(http::nothing, http::bytes);
        let sent = http::Sent::default();
        // A page has its own patience and lets go. This is only for one that forgot.
        let asked = line.send(method, &call.path, headers, body, limits.answer, &sent);
        let answer = tokio::select! {
            biased;
            answer = asked => answer,
            why = line.over() => Err(Failed::Road(why)),
        };
        let answer = match answer {
            Ok(answer) => answer,
            Err(Failed::Broke(Broke::Silent)) => return Ok(nothing(sent.any(), NoAnswer::Timeout)),
            Err(failed) => {
                let cut = matches!(failed, Failed::Broke(Broke::Cut));
                let why = line.reason(failed);
                if !cut {
                    line.fail(why);
                }
                return Ok(nothing(sent.any(), NoAnswer::Reason(why)));
            }
        };
        if answer.status == StatusCode::UNAUTHORIZED {
            line.fail(Reason::SignedOut);
        }
        let live = live && answer.status == StatusCode::OK;
        let says = |name: &'static str| {
            let value = answer.headers.get(name)?.to_str().ok()?;
            Some((name, value.to_string()))
        };
        Ok(Carried::Reply(Box::new(Reply {
            status: answer.status.as_u16(),
            headers: SAYS.into_iter().filter_map(says).collect(),
            answer,
            line: line.clone(),
            left: (!live).then_some(limits.answer_bytes),
            silent: if live {
                limits.silent
            } else {
                limits.transfer_silent
            },
            // Something that goes on for hours would take the place of a question.
            _turn: turn.filter(|_| !live),
        })))
    }
}

impl Reply {
    /// The next bytes, `None` at the end. After an error nothing more comes. Letting go of a wait loses nothing.
    pub async fn next(&mut self) -> Result<Option<Bytes>, NoAnswer> {
        let piece = tokio::select! {
            biased;
            piece = self.answer.next(self.silent) => piece,
            why = self.line.over() => return Err(NoAnswer::Reason(why)),
        };
        let piece = match piece {
            Ok(piece) => piece,
            Err(Broke::Silent) => return Err(NoAnswer::Timeout),
            Err(broke) => return Err(NoAnswer::Reason(self.line.reason(broke))),
        };
        if let (Some(left), Some(piece)) = (&mut self.left, &piece) {
            match left.checked_sub(piece.len()) {
                Some(now) => *left = now,
                None => return Err(NoAnswer::Reason(Reason::TooMuchData)),
            }
        }
        Ok(piece)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn call(method: &str, path: &str) -> Call {
        Call {
            connection: ConnectionId::from("c_1"),
            method: method.into(),
            path: path.into(),
            headers: vec![],
            body: None,
        }
    }

    #[test]
    fn a_page_asks_a_factory_and_nothing_else() {
        for (method, path) in [
            ("GET", "/api/me"),
            (
                "GET",
                "/api/v1/projects/shop/goals?limit=50&state=open&state=done",
            ),
            ("POST", "/api/v1/projects/a%20b/questions/Q1/answer"),
            ("GET", "/api/workstreams/w1/spend?since=1%2C2"),
            ("DELETE", "/api/devices/me"),
        ] {
            assert_eq!(refused(&call(method, path)), None, "{method} {path}");
        }
        for (method, path) in [
            ("GET", "/"),
            ("GET", "/index.html"),
            ("GET", "/shared/x"),
            ("GET", "/api/"),
            ("GET", "/api/../index.html"),
            ("GET", "/api/v1/%2e%2e/%2e%2e/shared"),
            ("GET", "/api/v1//me"),
            ("GET", "/api/me\r\nHost: other"),
            ("GET", "/api/me#x"),
            ("GET", "//other.example/api/me"),
            ("GET", "http://other.example/api/me"),
            ("POST", "/api/identity"),
            ("POST", "/api/join"),
            ("POST", "/api/join?x=1"),
            ("POST", "/api/pair/claim"),
            ("POST", "/api/v1/join"),
            ("CONNECT", "/api/me"),
            ("TRACE", "/api/me"),
        ] {
            assert!(refused(&call(method, path)).is_some(), "{method} {path}");
        }
        let long = format!("/api/v1/find?words={}", "x".repeat(PATH));
        assert!(refused(&call("GET", &long)).is_some());
    }
}
