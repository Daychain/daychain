//! Why a connection does not work, in the words of the contract, and the states it can be in.

use serde::{Deserialize, Serialize};
use std::time::{SystemTime, UNIX_EPOCH};

pub type Millis = u64;

pub(crate) fn now() -> Millis {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as Millis)
}

/// `AwayReason` and `StopReason` of the contract. The app has a sentence for each; no other text about a failure leaves this library.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Reason {
    NoNetwork,
    ServerSilent,
    FactoryDown,
    FactoryUpdating,
    TooMuchData,
    SignedOut,
    /// The keychain does not open, or the file cannot be read now.
    SignInLocked,
    ServerUnknown,
    ServerKeyChanged,
    LoginRefused,
    BetweenRefused,
    NoDaychain,
    LoginNotAllowed,
    OtherFactory,
    NotProven,
    /// The one behind an address does not count on this computer: it is out of date, or made for another name.
    Certificate,
    AppTooOld,
    FactoryTooOld,
    Moved,
}

/// When a connection that does not work is tried again by itself.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Again {
    /// It passes: soon, and then slower.
    Soon,
    /// Nothing of ours was refused, and the cause can go away on the other side: now and then, and after waking.
    Later,
    /// It has to do with where this computer is, or with a question on its screen: after waking and on another network.
    Woken,
    /// Trying again cannot help, sends too much once more, or gets this computer blocked. Only a person does.
    Asked,
}

impl Reason {
    #[cfg(test)]
    pub const ALL: [Reason; 19] = [
        Reason::NoNetwork,
        Reason::ServerSilent,
        Reason::FactoryDown,
        Reason::FactoryUpdating,
        Reason::TooMuchData,
        Reason::SignedOut,
        Reason::SignInLocked,
        Reason::ServerUnknown,
        Reason::ServerKeyChanged,
        Reason::LoginRefused,
        Reason::BetweenRefused,
        Reason::NoDaychain,
        Reason::LoginNotAllowed,
        Reason::OtherFactory,
        Reason::NotProven,
        Reason::Certificate,
        Reason::AppTooOld,
        Reason::FactoryTooOld,
        Reason::Moved,
    ];

    pub(crate) fn again(self) -> Again {
        match self {
            Reason::NoNetwork
            | Reason::ServerSilent
            | Reason::FactoryDown
            | Reason::FactoryUpdating => Again::Soon,
            Reason::ServerKeyChanged
            | Reason::NoDaychain
            | Reason::LoginNotAllowed
            | Reason::OtherFactory
            | Reason::NotProven
            | Reason::Certificate
            | Reason::AppTooOld
            | Reason::FactoryTooOld
            | Reason::Moved => Again::Later,
            Reason::BetweenRefused | Reason::SignInLocked => Again::Woken,
            Reason::TooMuchData
            | Reason::SignedOut
            | Reason::ServerUnknown
            | Reason::LoginRefused => Again::Asked,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Step {
    Reaching,
    Checking,
    Loading,
}

/// `ConnectionState` of the contract.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "is", rename_all = "lowercase", rename_all_fields = "camelCase")]
pub enum State {
    Off,
    Connecting {
        step: Step,
        last_seen: Option<Millis>,
    },
    Ready {
        since: Millis,
        slow: bool,
    },
    Away {
        why: Reason,
        since: Millis,
        last_seen: Option<Millis>,
        next_try: Millis,
    },
    Stopped {
        why: Reason,
        since: Millis,
        last_seen: Option<Millis>,
    },
}

impl State {
    pub fn why(&self) -> Option<Reason> {
        match self {
            State::Away { why, .. } | State::Stopped { why, .. } => Some(*why),
            _ => None,
        }
    }
}

/// The engine of a factory in one word. Kept on disk, so it is read back as well.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Engine {
    Running,
    Paused,
    Stopped,
}
