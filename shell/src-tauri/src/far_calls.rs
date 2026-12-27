//! What the pages may ask about factories on other computers, in which forms, and how it is done with `far.rs`.

use std::collections::BTreeMap;

use base64::{engine::general_purpose::STANDARD, Engine};
use daychain_connect::{AddReply, AddStart, ConnectionId, Settings};
use serde::Deserialize;
use serde_json::Value;
use tauri::ipc::{InvokeResponseBody, JavaScriptChannelId};
use tauri::{async_runtime, AppHandle, Manager, WebviewWindow};

use crate::agree::{self, Sure};
use crate::calls::Answer;
use crate::far::{Listener, Outlet, FOLDER};
use crate::notices::given;
use crate::shell::Shell;
use crate::{keep, mac};

/// The largest file that a page brings to a factory, and some room.
const BODY: usize = 48 * 1024 * 1024;
const TYPED: usize = 4096;

/// What was typed, or a connection that needs a new code or another look at its key.
#[derive(Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Add {
    #[serde(default)]
    pub typed: Option<String>,
    #[serde(default)]
    pub again: Option<String>,
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Replied {
    pub attempt: String,
    /// `AddReply` of shell/connect.
    pub reply: Value,
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Attempt {
    pub attempt: String,
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct One {
    pub connection: String,
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Change {
    pub connection: String,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub off: Option<bool>,
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Asked {
    pub connection: String,
    pub method: String,
    pub path: String,
    pub headers: BTreeMap<String, String>,
    #[serde(deserialize_with = "given")]
    pub body: Option<String>,
    /// Where the answer goes. Its number is the name of this call as well.
    pub to: String,
}

fn says(good: bool, text: &str) -> Result<(), String> {
    if good { Ok(()) } else { Err(text.into()) }
}

/// The number of an outlet of a page: "__CHANNEL__:17".
pub fn number(outlet: &str) -> Result<u32, String> {
    outlet.strip_prefix("__CHANNEL__:").and_then(|n| n.parse().ok()).ok_or_else(|| "This is not an outlet of a page.".into())
}

pub fn is_connection(id: &str) -> bool {
    crate::items::is_id(id) && id.starts_with("c_")
}

impl Add {
    pub fn check(&self) -> Result<(), String> {
        match (&self.typed, &self.again) {
            (Some(typed), None) => says(!typed.trim().is_empty() && typed.len() <= TYPED, "Type an address first."),
            (None, Some(again)) => says(is_connection(again), "This is not a factory of the app."),
            _ => Err("Give what was typed, or a factory that is in the app already.".into()),
        }
    }

    fn how(self) -> AddStart {
        match (self.typed, self.again) {
            (_, Some(again)) => AddStart::Again { again: ConnectionId::from(again.as_str()) },
            (typed, _) => AddStart::Typed { typed: typed.unwrap_or_default() },
        }
    }
}

impl Replied {
    /// The reason of serde would name what was typed, which can be a code. So it is not passed on.
    fn read(&self) -> Result<AddReply, String> {
        serde_json::from_value(self.reply.clone()).map_err(|_| "This is no answer to a step.".into())
    }

    pub fn check(&self) -> Result<(), String> {
        self.read().map(drop)
    }
}

impl Change {
    pub fn check(&self) -> Result<(), String> {
        says(is_connection(&self.connection) && (self.name.is_some() != self.off.is_some()), "Give a factory of the app, and either its name or whether it is off.")
    }
}

impl One {
    pub fn check(&self) -> Result<(), String> {
        says(is_connection(&self.connection), "This is not a factory of the app.")
    }
}

impl Asked {
    pub fn check(&self) -> Result<(), String> {
        says(is_connection(&self.connection), "This is not a factory of the app.")?;
        says(self.headers.len() <= 20, "Too much stands beside this call.")?;
        says(self.body.as_ref().is_none_or(|body| body.len() <= BODY), "This is too large to send.")?;
        number(&self.to).map(drop)
    }

    fn call(self) -> Result<daychain_connect::Call, String> {
        let body = self.body.map(|body| STANDARD.decode(body)).transpose().map_err(|_| "The content of this call is not base64.")?;
        Ok(daychain_connect::Call { connection: ConnectionId::from(self.connection.as_str()), method: self.method, path: self.path, headers: self.headers.into_iter().collect(), body })
    }
}

#[derive(Debug, PartialEq)]
pub enum What {
    Watch(String),
    Add(Add),
    Reply(Replied),
    Cancel(Attempt),
    Change(Change),
    Try(One),
    Remove(One),
    Ask(Asked),
    Stop(String),
}

impl What {
    /// Whether somebody has to look at the page for it. A connection that is in the list already is one that the app opens by itself as well, so
    /// beginning with it again leads to no new place.
    fn needs_a_look(&self) -> bool {
        matches!(self, What::Add(Add { typed: Some(_), .. }) | What::Reply(_) | What::Change(_) | What::Remove(_))
    }
}

/// Where this app keeps its connections, and how this Mac is called in the list of devices of a factory.
fn settings(app: &AppHandle) -> Result<Settings, String> {
    let shell = app.state::<Shell>();
    let home = shell.home.clone()?;
    let folder = keep::folder(&home).map_err(|e| format!("Daychain cannot use its folder: {e}."))?.join(FOLDER);
    let mut settings = Settings::new(folder, home, &app.package_info().version.to_string(), &mac::computer_name());
    settings.keychain = app.config().identifier.clone();
    Ok(settings)
}

/// On the main thread. What may take a moment goes on beside it.
pub fn does(app: &AppHandle, window: &WebviewWindow, what: What, answer: Answer) {
    let (handle, label) = (app.clone(), window.label().to_string());
    let shell = app.state::<Shell>();
    let far = &shell.far;
    // A page in the background, or one that somebody else wrote into, opens no line out of this computer and changes no list.
    if what.needs_a_look() {
        if let Err(why) = agree::looked_at(app, window) {
            return answer(Err(why));
        }
    }
    let done = match what {
        What::Watch(to) => {
            let outlet = match to.parse::<JavaScriptChannelId>() {
                Ok(id) => id.channel_on::<_, String>(window.as_ref().clone()),
                Err(why) => return answer(Err(why.into())),
            };
            let tell: Listener = Box::new(move |list| outlet.send(list.to_string()).is_ok());
            far.watch(&label, tell, || settings(&handle)).map(|()| Value::Null)
        }
        What::Add(add) => return beside(async move { handle.state::<Shell>().far.start(&label, add.how(), || settings(&handle)).await.and_then(crate::desk::to_json) }, answer),
        What::Reply(replied) => {
            let reply = match replied.read() {
                Ok(reply) => reply,
                Err(why) => return answer(Err(why)),
            };
            return beside(async move { handle.state::<Shell>().far.reply(&replied.attempt, reply).await.and_then(crate::desk::to_json) }, answer);
        }
        What::Cancel(Attempt { attempt }) => {
            far.cancel(&attempt);
            Ok(Value::Null)
        }
        What::Change(Change { connection, name, off }) => far.change(&ConnectionId::from(connection.as_str()), name.as_deref(), off).map(|()| Value::Null),
        What::Try(One { connection }) => far.try_now(&ConnectionId::from(connection.as_str())).map(|()| Value::Null),
        What::Remove(One { connection }) => {
            let id = ConnectionId::from(connection.as_str());
            let name = far.name_of(&id).unwrap_or_else(|| "this factory".into());
            let sure = Sure {
                title: format!("Take “{name}” off this Mac?"),
                more: "The factory goes on with all its work, and nothing is deleted there. This Mac is signed out there, so to come back you need a new code.".into(),
                stay: "Keep It",
                go: "Take It Off",
            };
            return sure.ask(app, window, answer, move |yes, answer| {
                if yes { beside(async move { handle.state::<Shell>().far.remove(&id).await }, answer) } else { answer(Ok(Value::Null)) }
            });
        }
        What::Ask(asked) => number(&asked.to).and_then(|number| {
            let outlet = asked.to.parse::<JavaScriptChannelId>()?.channel_on::<_, InvokeResponseBody>(window.as_ref().clone());
            let to: Outlet = Box::new(move |part| outlet.send(part).is_ok());
            far.call(&label, number, asked.call()?, to).map(|()| Value::Null)
        }),
        What::Stop(to) => number(&to).map(|number| {
            far.stop(&label, number);
            Value::Null
        }),
    };
    answer(done);
}

fn beside(work: impl std::future::Future<Output = Result<Value, String>> + Send + 'static, answer: Answer) {
    async_runtime::spawn(async move { answer(work.await) });
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_page_that_nobody_looks_at_opens_no_way_out_and_changes_no_list() {
        fn of<T: serde::de::DeserializeOwned>(form: Value) -> T {
            serde_json::from_value(form).expect("form")
        }
        let (typed, again) = (of(json!({ "typed": "olive@build.example" })), of(json!({ "again": "c_7" })));
        for (what, looks) in [
            (What::Add(typed), true),
            (What::Reply(of(json!({ "attempt": "a_7", "reply": { "go": true } }))), true),
            (What::Change(of(json!({ "connection": "c_7", "off": true }))), true),
            (What::Remove(of(json!({ "connection": "c_7" }))), true),
            // The app keeps up what is in its list without anybody, and hears and stops what is under way.
            (What::Add(again), false),
            (What::Try(of(json!({ "connection": "c_7" }))), false),
            (What::Cancel(of(json!({ "attempt": "a_7" }))), false),
            (What::Watch("__CHANNEL__:1".into()), false),
        ] {
            assert_eq!(what.needs_a_look(), looks, "{what:?}");
        }
    }
}
