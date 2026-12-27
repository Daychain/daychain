//! A page asks for a person's yes: opens the window for it, and keeps the key of this app known at its factories. What no page may do alone is
//! asked here as well.

use std::path::Path;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Instant;

use daychain_connect::ConnectionId;
use tauri::{AppHandle, Manager, WebviewWindow};

use crate::calls::Answer;
use crate::desk::{over, to_json, REST};
use crate::far::Own;
use crate::proof::{self, Ask, Card, Done, KeyFor, Keys, Standing, Whose};
use crate::secret::Door;
use crate::shell::{held, Shell};
use crate::{mac, windows};

/// Whether a person can have pressed something in this window.
fn is_looked_at(app: &AppHandle, window: &WebviewWindow) -> bool {
    // A test build is tried in the background, where it takes the screen from nobody. Its played person then says that they look.
    #[cfg(feature = "played-person")]
    if mac::person::played::looks() {
        return true;
    }
    window.is_focused().unwrap_or(false) && windows::in_front(app)
}

/// Shows what would be done, has macOS find out who sits there, and gives the page the proof. The page hears nothing else.
pub fn ask(app: &AppHandle, window: &WebviewWindow, ask: Ask, answer: Answer) {
    let shell = app.state::<Shell>();
    let text = match ask.read() {
        Ok(text) => text,
        Err(why) => return answer(Err(why)),
    };
    if !is_looked_at(app, window) {
        return answer(Err("The window for your yes opens only while you look at the page that asks.".into()));
    }
    let rests = held(&shell.panel_closed).is_some_and(|closed| closed.elapsed() < REST);
    if rests || mac::a_panel_is_open() {
        return answer(Err("A window of the app is open, or was closed just now.".into()));
    }
    let Ok(home) = shell.home.clone() else { return answer(Err("The state folder is not known.".into())) };
    let (app, window) = (app.clone(), window.clone());
    // Reading the key asks the enclave, which can take a moment.
    thread::spawn(move || {
        let whose = Whose { factory: text.factory.clone(), person: text.person.clone() };
        let Some(key) = Keys::new(&home).find(&whose) else { return answer(to_json(Done::Unknown)) };
        let (words, message) = (text.words(), ask.message());
        let why = words.why.clone();
        let sign: mac::yes_window::Sign = Arc::new(move |question| question.sign(&key.block, &why, &message));
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            let (mtm, over) = match over(&window) {
                Ok(over) => over,
                Err(why) => return answer(Err(why)),
            };
            if mac::a_panel_is_open() {
                return answer(Err("A window of the app is open already.".into()));
            }
            *held(&handle.state::<Shell>().panel_over) = Some(window.label().into());
            let later = handle.clone();
            let later: mac::secret_window::Later = Arc::new(move |what| {
                let _ = later.run_on_main_thread(what);
            });
            let done = Box::new(move |signature: Option<Vec<u8>>| {
                let shell = handle.state::<Shell>();
                *held(&shell.panel_closed) = Some(Instant::now());
                held(&shell.panel_over).take();
                shell.say(if signature.is_some() { "a yes was signed" } else { "a yes was not given" });
                answer(to_json(signature.map_or(Done::Closed, |signature| Done::Signed { answer: proof::base64url(&signature) })));
            });
            mac::yes_window::open(mtm, Some(over), words, text.ends, sign, later, done);
            mac::yes_window::front();
        });
    });
}

/// The public half of this app's key at one of its factories. The app makes itself known there first, if it can.
pub fn key(app: &AppHandle, window: &WebviewWindow, wanted: KeyFor, answer: Answer) {
    let shell = app.state::<Shell>();
    let Ok(home) = shell.home.clone() else { return answer(Err("The state folder is not known.".into())) };
    let there = (wanted.at != proof::HERE).then(|| ConnectionId::from(wanted.at.as_str()));
    let name = match &there {
        Some(id) => shell.far.name_of(id),
        None => held(&shell.status).factories.iter().find(|factory| factory.here).map(|factory| factory.name.clone()),
    };
    let handle = app.clone();
    let look = move |lost: bool, answer: Answer| {
        thread::spawn(move || answer(known(&handle, &home, there, lost).and_then(to_json)));
    };
    if !wanted.lost {
        return look(false, answer);
    }
    // No page says this for the person: it takes all their other ways away.
    let sure = Sure {
        title: format!("Are all your other ways to say yes at {} lost?", name.as_deref().unwrap_or("this factory")),
        more: "This app takes their place after one day. The factory tells everybody, and until then whoever still has one of the others can stop it.".into(),
        stay: "Not Now",
        go: "They Are Lost",
    };
    sure.ask(app, window, answer, look);
}

fn known(app: &AppHandle, home: &Path, there: Option<ConnectionId>, lost: bool) -> Result<Card, String> {
    let shell = app.state::<Shell>();
    let name = proof::name_of_this_mac();
    let (whose, standing) = match there {
        // Two at once would both ask to be let in.
        None => {
            let _one = held(&shell.enrols);
            proof::make_known(&Door::find(home)?, home, &name, lost)?
        }
        Some(id) => proof::make_known(&Own(&shell.far, id), home, &name, lost)?,
    };
    told(&shell, &standing);
    match standing {
        // The person said it and waits for it. Otherwise the page still needs the key, to let this app in another way.
        Err(why) if lost => Err(why),
        _ => proof::card(home, &whose),
    }
}

/// The factory of this computer gave the app its private door and its first sign-in. Over them the app says once, in silence, which key is its own, so
/// that the first yes is already one press. It works only as long as the person has no other way to say yes.
pub fn make_known(app: &AppHandle, home: &Path) {
    if let Err(why) = known(app, home, None, false) {
        app.state::<Shell>().say(&format!("the factory does not know the key of this app: {why}"));
    }
}

fn told(shell: &Shell, standing: &Result<Standing, String>) {
    match standing {
        Ok(Standing::Now) => shell.say("this app can take a yes now: the factory knows its key"),
        Ok(Standing::Late) => shell.say("this app said that all other ways to say yes are lost: its own counts in a day"),
        Ok(Standing::Known | Standing::Stranger) => {}
        Err(why) => shell.say(&format!("the factory does not know the key of this app: {why}")),
    }
}

/// A question of the app itself, on the window whose page wants something that no page may do alone.
pub struct Sure {
    pub title: String,
    pub more: String,
    /// Return presses this one.
    pub stay: &'static str,
    pub go: &'static str,
}

impl Sure {
    /// `then` hears whether the person pressed `go`. It does not run when the question could not be put.
    pub fn ask(self, app: &AppHandle, window: &WebviewWindow, answer: Answer, then: impl FnOnce(bool, Answer) + Send + 'static) {
        let shell = app.state::<Shell>();
        if let Err(why) = looked_at(app, window) {
            return answer(Err(why));
        }
        let (mtm, over) = match over(window) {
            Ok(over) => over,
            Err(why) => return answer(Err(why)),
        };
        // A page that puts it again and again would be a trap.
        let rests = held(&shell.panel_closed).is_some_and(|closed| closed.elapsed() < REST);
        if rests || mac::a_panel_is_open() || over.attachedSheet().is_some() {
            return answer(Err("A window of the app is open, or was closed just now.".into()));
        }
        #[cfg(feature = "played-person")]
        if let Some(yes) = mac::person::played::hand() {
            return then(yes, answer);
        }
        let (handle, once) = (app.clone(), Mutex::new(Some((answer, then))));
        mac::dialogs::ask(mtm, &over, &self.title, &self.more, self.stay, self.go, move |yes| {
            *held(&handle.state::<Shell>().panel_closed) = Some(Instant::now());
            if let Some((answer, then)) = held(&once).take() {
                then(yes, answer);
            }
        });
    }
}

/// What reaches out of this computer, or changes which factories the app knows, is done for somebody who looks at the page. One in the
/// background gets nothing.
pub fn looked_at(app: &AppHandle, window: &WebviewWindow) -> Result<(), String> {
    if is_looked_at(app, window) { Ok(()) } else { Err("The app does this only while you look at the page that asks.".into()) }
}
