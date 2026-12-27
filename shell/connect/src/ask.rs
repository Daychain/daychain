//! What a screen may ask of a factory, and what it hears: `ScreenRequest` and `Answer` of the contract.

use hyper::Method;
use serde::{Deserialize, Serialize};
use serde_json::value::RawValue;

use crate::{calls::screen_call, reason::Reason, records::ConnectionId, typed::base64url};

/// `ScreenRequest` of the contract.
#[derive(Clone, Debug, Deserialize)]
pub struct Request {
    pub connection: ConnectionId,
    pub method: String,
    pub path: String,
    pub body: Option<String>,
    pub action: Option<String>,
}

/// `Answer` of the contract.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "got", rename_all = "lowercase")]
pub enum Answer {
    Answer { status: u16, body: String },
    Nothing { sent: Sent, why: NoAnswer },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Sent {
    /// It never left, or the factory refused it unread. It can be offered again.
    No,
    /// The line broke while waiting.
    Maybe,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum NoAnswer {
    Timeout,
    Reason(Reason),
}

impl Serialize for NoAnswer {
    fn serialize<S: serde::Serializer>(&self, to: S) -> Result<S::Ok, S::Error> {
        match self {
            NoAnswer::Timeout => to.serialize_str("timeout"),
            NoAnswer::Reason(why) => why.serialize(to),
        }
    }
}

pub(crate) fn nothing(sent: bool, why: Option<Reason>) -> Answer {
    Answer::Nothing {
        sent: if sent { Sent::Maybe } else { Sent::No },
        why: why.map_or(NoAnswer::Timeout, NoAnswer::Reason),
    }
}

/// `Err`: a mistake in the screens, as a sentence.
pub(crate) fn allowed(asked: &Request) -> Result<Method, String> {
    let refused = |why: &str| Err(format!("The app may not ask this of a factory: {why}."));
    if screen_call(&asked.method, &asked.path).is_none() {
        return refused("it is not on the list of calls");
    }
    let action = asked.action.as_ref();
    if asked.method == "GET" {
        return if asked.body.is_some() || action.is_some() {
            refused("a question changes nothing, so it has no content and no action")
        } else {
            Ok(Method::GET)
        };
    }
    if !action.is_some_and(|a| a.len() == 22 && a.bytes().all(base64url)) {
        return refused("a change needs an action id");
    }
    let json = |b: &String| serde_json::from_str::<&RawValue>(b).is_ok();
    if !asked.body.as_ref().is_none_or(json) {
        return refused("its content is not JSON");
    }
    Method::from_bytes(asked.method.as_bytes()).map_err(|_| "This is not a method.".into())
}
