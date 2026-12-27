//! What the screens say and hear while a factory is added: `AddReply` and `AddStep` of the contract.

use serde::{Deserialize, Serialize};

use crate::{bridge::Listed, factory_says::Role, reason::Reason, records::ConnectionId};

/// What `add_start` is given.
#[derive(Clone, Debug, Deserialize)]
#[serde(untagged)]
pub enum AddStart {
    Typed { typed: String },
    Here { here: bool },
    Again { again: ConnectionId },
}

/// What a person answers to a step.
#[derive(Clone, Deserialize)]
#[serde(untagged, rename_all_fields = "camelCase")]
pub enum AddReply {
    Go { go: bool },
    KeyIsRight { key_is_right: bool },
    Factory { factory: String },
    Code { code: String },
    UseThisWay { use_this_way: bool },
}

/// `AddStep` of the contract, without `attempt`.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(
    tag = "step",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase"
)]
pub enum Step {
    Target {
        server: String,
        login: String,
        port: u16,
        through: Option<String>,
    },
    CompareKey {
        server: String,
        key_type: String,
        fingerprint: String,
    },
    Choose {
        factories: Vec<Listed>,
    },
    /// Whoever comes with a link sees first what it is for. Name, role and inviter are what the factory says.
    Invited {
        address: String,
        factory_name: String,
        #[serde(rename = "as")]
        person: String,
        role: Role,
        by: String,
    },
    Code {
        factory_name: String,
    },
    Approval {
        factory_name: String,
    },
    Known {
        connection: ConnectionId,
    },
    Done {
        connection: ConnectionId,
    },
    Problem {
        why: Problem,
    },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(untagged)]
pub enum Problem {
    Reason(Reason),
    Own(OwnProblem),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum OwnProblem {
    NotAnAddress,
    WrongCode,
    CodeEnded,
    /// This computer did not take it: the disk is full, or the keychain does not open. No code is used up by that.
    NotSaved,
}
