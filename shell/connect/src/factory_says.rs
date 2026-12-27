//! What a factory says about itself and about who we are there. Everything is read field by field, cleaned and cut to length.

use serde::{Deserialize, Serialize};

use crate::{
    names::{one_line, NAME},
    reason::{Engine, Millis},
};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    Viewer,
    Member,
    Owner,
}

/// `FactoryInfo` of the contract.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct FactoryInfo {
    pub key: String,
    pub name: String,
    pub version: String,
    pub zone: String,
    pub can: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
pub(crate) struct Person {
    pub id: String,
    pub name: String,
    pub role: Role,
}

/// The part of `Me` that this library needs. The screens ask for all of it themselves.
#[derive(Clone, Debug, PartialEq, Deserialize)]
pub(crate) struct Me {
    pub person: Person,
    pub factory: FactoryInfo,
}

impl Me {
    pub fn read(answer: &str) -> Option<Me> {
        let mut me: Me = serde_json::from_str(answer).ok()?;
        me.person.name = one_line(&me.person.name, NAME);
        if me.person.id.is_empty() || me.person.id.len() > 128 {
            return None;
        }
        let factory = &mut me.factory;
        factory.name = one_line(&factory.name, NAME);
        factory.version = one_line(&factory.version, NAME);
        factory.zone = one_line(&factory.zone, 64);
        let known = |c: &u8| c.is_ascii_lowercase() || *c == b'.' || *c == b'-';
        factory
            .can
            .retain(|c| (1..=40).contains(&c.len()) && c.as_bytes().iter().all(known));
        factory.can.truncate(64);
        Some(me)
    }
}

/// `JoinLookAnswer` of the contract: what somebody is invited to.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Invited {
    pub factory_name: String,
    pub person: String,
    pub role: Role,
    pub by: String,
}

impl Invited {
    pub fn read(answer: &str) -> Option<Invited> {
        let mut said: Invited = serde_json::from_str(answer).ok()?;
        for text in [&mut said.factory_name, &mut said.person, &mut said.by] {
            *text = one_line(text, NAME);
        }
        Some(said)
    }
}

/// `Summary` of the contract.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    pub waits_on_you: u64,
    pub oldest: Option<Millis>,
    pub working: u64,
    pub engine: Engine,
    pub spent_today: f64,
    pub daily_limit: Option<f64>,
    pub trouble: Option<Trouble>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Trouble {
    pub kind: TroubleKind,
    pub what: String,
    pub next: String,
    pub since: Millis,
    pub fixes: Fixes,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum TroubleKind {
    EngineSilent,
    EngineStopped,
    ModelSignIn,
    ModelKey,
    Computers,
    Disk,
    AnswerStuck,
    Record,
    /// Also what a newer factory names and this app does not know.
    #[serde(other)]
    Other,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Fixes {
    Factory,
    Operator,
}

const SENTENCE: usize = 300;

impl Summary {
    pub(crate) fn read(answer: &str) -> Option<Summary> {
        let mut summary: Summary = serde_json::from_str(answer).ok()?;
        if let Some(trouble) = &mut summary.trouble {
            trouble.what = one_line(&trouble.what, SENTENCE);
            trouble.next = one_line(&trouble.next, SENTENCE);
        }
        Some(summary)
    }
}

/// The `code` of an error. The text beside it is the screens' business.
pub(crate) fn error_code(answer: &str) -> Option<String> {
    #[derive(Deserialize)]
    struct Error {
        code: String,
    }
    serde_json::from_str::<Error>(answer).ok().map(|e| e.code)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_and_troubles_are_cleaned() {
        let me = r#"{"person":{"id":"p1","name":"An\u202ena\n","role":"owner"},"device":{"id":"d","name":"x"},
            "factory":{"key":"k","name":"Acme\u0000 <b>shop</b>","version":"1.0","zone":"Europe/Amsterdam","can":["chat","<script>","projects.send"]},"may":{},"decides":[]}"#;
        let me = Me::read(me).unwrap();
        assert_eq!(
            (me.person.name.as_str(), me.person.role),
            ("Anna", Role::Owner)
        );
        assert_eq!(me.factory.name, "Acme <b>shop</b>");
        assert_eq!(me.factory.can, ["chat", "projects.send"]);
        assert!(Me::read(r#"{"person":{"id":"p","name":"x","role":"god"}}"#).is_none());

        let summary = format!(
            r#"{{"waitsOnYou":1,"oldest":null,"working":2,"engine":"running","spentToday":1.5,"dailyLimit":null,
            "trouble":{{"kind":"from-a-newer-one","what":"{}","next":"y","since":1,"fixes":"factory"}}}}"#,
            "w".repeat(5_000)
        );
        let trouble = Summary::read(&summary).unwrap().trouble.unwrap();
        assert_eq!(
            (trouble.kind, trouble.what.len()),
            (TroubleKind::Other, SENTENCE)
        );
        assert!(Summary::read("{}").is_none());
    }
}
