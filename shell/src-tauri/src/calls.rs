//! What a page may call: this list, in these forms. Everything else is refused, and a page from elsewhere gets nothing.
//!
//! Three doors stand one behind the other. Tauri refuses a call from another address, from another window, and one that
//! permissions/pages.toml does not name (`allow` opens it for the one port of the service). `read` refuses every form that is not
//! exactly the one below. And no call here decides anything in a factory: the most that one does is to show, to keep or to ask.
//!
//! ui/calls.ts has the same list with types. A test compares the names.

use std::sync::Arc;

use serde::de::DeserializeOwned;
use serde::Deserialize;
use serde_json::Value;
use tauri::ipc::{CapabilityBuilder, Invoke, InvokeBody};
use tauri::{Manager, Runtime};

use crate::far_calls;
use crate::items::is_id;
use crate::mac::sizes;
use crate::menu::PageMenu;
use crate::notices::{Notice, Rules};
use crate::proof;
use crate::secret::Ask;
use crate::status::Status;
use crate::words::one_line;

trait Form: DeserializeOwned {
    /// What the types do not say.
    fn check(&self) -> Result<(), String> {
        Ok(())
    }
}

macro_rules! calls {
    ($($name:literal => $call:ident($form:ty)),* $(,)?) => {
        #[derive(Debug, PartialEq)]
        pub enum Call { $($call($form)),* }

        pub const NAMES: &[&str] = &[$($name),*];

        fn read(name: &str, body: &InvokeBody) -> Result<Call, String> {
            match name {
                $($name => form::<$form>(body).map(Call::$call),)*
                _ => Err("The app has no such call.".into()),
            }
        }
    };
}

calls! {
    "desktop_info" => Info(Nothing),
    "desktop_watch" => Watch(Watch),
    "service_prove" => Prove(Nothing),
    "status_show" => Status(Status),
    "notice_show" => Notice(Notice),
    "notice_take_back" => TakeBack(TakeBack),
    "notice_rules" => Rules(Rules),
    "notice_permission" => Permission(Permission),
    "menu_show" => Menu(Menus),
    "window_open" => OpenWindow(OpenWindow),
    "window_close" => CloseWindow(Nothing),
    "bar_twice" => BarTwice(Nothing),
    "path_choose" => ChoosePath(ChoosePath),
    "file_save" => Save(Save),
    "file_write" => Write(Write),
    "file_done" => Done(Done),
    "find_in_page" => Find(Find),
    "zoom_set" => Zoom(Zoom),
    "text_size" => TextSize(TextSize),
    "secret_put" => Secret(Ask),
    "yes_ask" => Yes(proof::Ask),
    "yes_key" => YesKey(proof::KeyFor),
    "choice_set" => Choice(Choice),
    "settings_open" => Settings(Settings),
    "update_check" => Update(Nothing),
    "problem_facts" => Facts(Nothing),
    "take_off" => TakeOff(Nothing),
    "connections_watch" => Connections(Watch),
    "add_start" => AddStart(far_calls::Add),
    "add_reply" => AddReply(far_calls::Replied),
    "add_cancel" => AddCancel(far_calls::Attempt),
    "connection_change" => ConnectionChange(far_calls::Change),
    "connection_try" => ConnectionTry(far_calls::One),
    "connection_remove" => ConnectionRemove(far_calls::One),
    "factory_ask" => FactoryAsk(far_calls::Asked),
    "factory_stop" => FactoryStop(Watch),
}

/// The one call that a page may make when the service has not shown lately who it is.
const PROVE: &str = "service_prove";

/// Only the main window calls these. It is there as long as the app runs, so nothing is said twice when three windows are open.
const MAIN_ONLY: [&str; 3] = ["status_show", "notice_show", "notice_take_back"];

#[derive(Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Nothing {}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Watch {
    /// How Tauri writes an outlet of a page: "__CHANNEL__:" and a number.
    pub to: String,
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct TakeBack {
    pub factory: String,
    pub ids: Vec<String>,
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Permission {
    /// True: the system asks the person, once in the life of the app. False: only look.
    pub ask: bool,
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Menus {
    pub menus: Vec<PageMenu>,
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct OpenWindow {
    /// The page's own address, from "#/" on.
    pub address: String,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum PathKind {
    File,
    Folder,
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct ChoosePath {
    pub what: PathKind,
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Save {
    /// A name to begin with. The person chooses the name and the place.
    pub name: String,
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Write {
    pub file: u32,
    pub base64: String,
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Done {
    pub file: u32,
    pub keep: bool,
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Find {
    pub text: String,
    pub back: bool,
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Zoom {
    pub to: f64,
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct TextSize {
    /// Against the usual size of a browser.
    pub times: f64,
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(tag = "name", content = "to", rename_all = "snake_case", deny_unknown_fields)]
pub enum Choice {
    Login(bool),
    MenuBar(bool),
    Key(KeyOrNone),
}

/// Null takes the key away. It has to be there: serde fills in a plain `Option` that was left out.
#[derive(Debug, Deserialize, PartialEq)]
#[serde(try_from = "Value")]
pub struct KeyOrNone(pub Option<String>);

impl TryFrom<Value> for KeyOrNone {
    type Error = &'static str;
    fn try_from(value: Value) -> Result<Self, Self::Error> {
        match value {
            Value::Null => Ok(KeyOrNone(None)),
            Value::String(key) => Ok(KeyOrNone(Some(key))),
            _ => Err("a key is a text or null"),
        }
    }
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum SettingsAt {
    Notices,
    Login,
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Settings {
    pub at: SettingsAt,
}

fn says(good: bool, text: &str) -> Result<(), String> {
    if good { Ok(()) } else { Err(text.into()) }
}

impl Form for Nothing {}
impl Form for Permission {}
impl Form for ChoosePath {}
impl Form for Done {}
impl Form for Settings {}
impl Form for Watch {
    fn check(&self) -> Result<(), String> {
        far_calls::number(&self.to).map(drop)
    }
}
impl Form for Status {
    fn check(&self) -> Result<(), String> {
        self.check()
    }
}
impl Form for Notice {
    fn check(&self) -> Result<(), String> {
        self.check()
    }
}
impl Form for Rules {
    fn check(&self) -> Result<(), String> {
        self.check()
    }
}
impl Form for TakeBack {
    fn check(&self) -> Result<(), String> {
        says(is_id(&self.factory) && self.ids.len() <= 1000 && self.ids.iter().all(|id| is_id(id)), "Give the ids of notices of one factory.")
    }
}
impl Form for Menus {
    fn check(&self) -> Result<(), String> {
        crate::menu::check(&self.menus)
    }
}
impl Form for OpenWindow {
    fn check(&self) -> Result<(), String> {
        says(crate::places::is_address(&self.address), "A window opens at an address of the app, from \"#/\" on.")
    }
}
impl Form for proof::Ask {
    fn check(&self) -> Result<(), String> {
        self.read().map(drop)
    }
}
impl Form for proof::KeyFor {
    fn check(&self) -> Result<(), String> {
        says(self.is_good(), "This is not a factory of the app.")
    }
}
impl Form for Save {
    fn check(&self) -> Result<(), String> {
        says(self.name.len() <= 1000, "This name is too long.")
    }
}
impl Form for Write {
    fn check(&self) -> Result<(), String> {
        says(self.base64.len() <= crate::saves::PIECE / 3 * 4 + 4, "One piece has at most 1 MB.")
    }
}
impl Form for Find {
    fn check(&self) -> Result<(), String> {
        says(self.text.len() <= 1000, "This text is too long to look for.")
    }
}
impl Form for TextSize {
    fn check(&self) -> Result<(), String> {
        says((sizes::LEAST..=sizes::MOST).contains(&self.times), "Text can be half to four times the usual size.")
    }
}
impl Form for Zoom {
    fn check(&self) -> Result<(), String> {
        says((0.5..=3.0).contains(&self.to), "Text can be half to three times its size.")
    }
}
impl Form for Ask {
    fn check(&self) -> Result<(), String> {
        self.check()
    }
}
impl Form for far_calls::Replied {
    fn check(&self) -> Result<(), String> {
        self.check()
    }
}
impl Form for far_calls::Attempt {}
impl Form for far_calls::Add {
    fn check(&self) -> Result<(), String> {
        self.check()
    }
}
impl Form for far_calls::Change {
    fn check(&self) -> Result<(), String> {
        self.check()
    }
}
impl Form for far_calls::One {
    fn check(&self) -> Result<(), String> {
        self.check()
    }
}
impl Form for far_calls::Asked {
    fn check(&self) -> Result<(), String> {
        self.check()
    }
}
impl Form for Choice {
    fn check(&self) -> Result<(), String> {
        match self {
            Choice::Key(KeyOrNone(Some(key))) => crate::keys::Key::for_everywhere(key).map(|_| ()),
            _ => Ok(()),
        }
    }
}

fn form<T: Form>(body: &InvokeBody) -> Result<T, String> {
    let InvokeBody::Json(json @ Value::Object(_)) = body else { return Err("A call is one JSON object.".into()) };
    // The reason can hold a word of the page, for example the name of a field. It goes back to that page only.
    let form = T::deserialize(json).map_err(|e| format!("This call has another form: {}.", one_line(&e.to_string(), 200)))?;
    form.check()?;
    Ok(form)
}

/// Runs once, from any thread, with the answer or with a sentence that says why not.
pub type Answer = Box<dyn FnOnce(Result<Value, String>) + Send>;

/// Whoever does the work. In the app this is `desk.rs`, in tests something that writes down what came through.
pub trait Desk: Send + Sync + 'static {
    /// Whether the service that the pages came from has shown who it is, and is still there as far as the app knows.
    fn is_open(&self) -> bool;
    fn does(&self, window: &str, call: Call, answer: Answer);
}

/// Takes the calls that Tauri has let through.
pub fn gate<R: Runtime>(invoke: Invoke<R>) -> bool {
    let Invoke { message, resolver, .. } = invoke;
    let (window, name) = (message.webview_ref().label().to_string(), message.command());
    let desk = message.webview_ref().state::<Arc<dyn Desk>>().inner().clone();
    let call = if MAIN_ONLY.contains(&name) && window != "main" {
        Err("Only the main window makes this call.".into())
    } else if name != PROVE && !desk.is_open() {
        Err("The service has to show first who it is.".into())
    } else {
        read(name, message.payload())
    };
    match call {
        Ok(call) => desk.does(&window, call, Box::new(move |answer| resolver.respond(answer.map_err(Into::into)))),
        Err(why) => resolver.reject(why),
    }
    true
}

/// Opens the list for the pages of the service on this one port, in the main window and those like it. Before this, no page gets anything.
pub fn allow<R: Runtime>(app: &impl Manager<R>, port: u16) -> tauri::Result<()> {
    app.add_capability(
        CapabilityBuilder::new("pages")
            .local(false)
            .remote(format!("http://127.0.0.1:{port}"))
            .windows(["main", "main-*"])
            .permission("pages")
            // The bar at the top. Its double click is a call of ours, `bar_twice`.
            .permission("core:window:allow-start-dragging"),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;
    use tauri::ipc::{CallbackFn, InvokeResponseBody};
    use tauri::test::{get_ipc_response, mock_builder, MockRuntime, INVOKE_KEY};
    use tauri::webview::InvokeRequest;
    use tauri::{App, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

    #[derive(Default)]
    struct Book(Mutex<Vec<(String, Call)>>, std::sync::atomic::AtomicBool);

    impl Desk for Book {
        fn is_open(&self) -> bool {
            !self.1.load(std::sync::atomic::Ordering::SeqCst)
        }

        fn does(&self, window: &str, call: Call, answer: Answer) {
            self.0.lock().expect("book").push((window.into(), call));
            answer(Ok(serde_json::json!("done")));
        }
    }

    struct World {
        app: App<MockRuntime>,
        book: Arc<Book>,
    }

    /// The app as it is built, with its own configuration and permissions, and with a book in place of the desk.
    fn world() -> World {
        let book = Arc::new(Book::default());
        let desk: Arc<dyn Desk> = book.clone();
        let app = mock_builder().manage(desk).invoke_handler(gate).build(crate::context()).expect("app");
        allow(&app, 4180).expect("allow");
        World { app, book }
    }

    impl World {
        fn window(&self, label: &str) -> WebviewWindow<MockRuntime> {
            self.app.get_webview_window(label).unwrap_or_else(|| WebviewWindowBuilder::new(&self.app, label, WebviewUrl::default()).build().expect("window"))
        }

        fn call(&self, from: &str, window: &str, name: &str, body: impl Into<InvokeBody>) -> Result<Value, String> {
            let request = InvokeRequest {
                cmd: name.into(),
                callback: CallbackFn(0),
                error: CallbackFn(1),
                url: from.parse().expect("address"),
                body: body.into(),
                headers: Default::default(),
                invoke_key: INVOKE_KEY.into(),
            };
            match get_ipc_response(&self.window(window), request) {
                Ok(InvokeResponseBody::Json(text)) => Ok(serde_json::from_str(&text).expect("json")),
                Ok(InvokeResponseBody::Raw(_)) => panic!("no call answers with bytes"),
                Err(why) => Err(why.as_str().unwrap_or("?").to_string()),
            }
        }

        fn seen(&self) -> usize {
            self.book.0.lock().expect("book").len()
        }
    }

    const HOME: &str = "http://127.0.0.1:4180/";

    /// One good call of each kind. ui/calls.ts writes these forms.
    fn good() -> Vec<(&'static str, Value)> {
        let text = include_str!("../../ui/calls.json");
        let all: serde_json::Map<String, Value> = serde_json::from_str(text).expect("calls.json");
        NAMES.iter().map(|name| (*name, all.get(*name).unwrap_or_else(|| panic!("calls.json has no {name}")).clone())).collect()
    }

    #[test]
    fn every_call_comes_through_in_its_form() {
        let world = world();
        for (name, body) in good() {
            assert_eq!(world.call(HOME, "main", name, body.clone()), Ok("done".into()), "{name} {body}");
        }
        assert_eq!(world.seen(), NAMES.len());
        // Also with the address of a page inside the app.
        assert!(world.call("http://127.0.0.1:4180/#/w/demo", "main", "desktop_info", serde_json::json!({})).is_ok());
    }

    #[test]
    fn a_page_from_elsewhere_gets_nothing() {
        let world = world();
        for from in [
            "http://127.0.0.1:4181/",
            "http://127.0.0.1/",
            "https://127.0.0.1:4180/",
            "http://localhost:4180/",
            "http://[::1]:4180/",
            "http://127.0.0.1.example.com:4180/",
            "http://example.com:4180/",
            "https://example.com/",
            "tauri://localhost/start.html",
            "data:text/html,x",
        ] {
            for (name, body) in good() {
                assert!(world.call(from, "main", name, body).is_err(), "{from} {name}");
            }
        }
        assert_eq!(world.seen(), 0);
    }

    #[test]
    fn before_the_service_is_known_nobody_gets_anything() {
        let book = Arc::new(Book::default());
        let desk: Arc<dyn Desk> = book.clone();
        let world = World { app: mock_builder().manage(desk).invoke_handler(gate).build(crate::context()).expect("app"), book };
        assert!(world.call(HOME, "main", "desktop_info", serde_json::json!({})).is_err());
        assert_eq!(world.seen(), 0);
    }

    #[test]
    fn a_page_has_no_call_while_the_service_has_not_shown_who_it_is() {
        let world = world();
        world.book.1.store(true, std::sync::atomic::Ordering::SeqCst);
        for (name, body) in good() {
            assert_eq!(world.call(HOME, "main", name, body).is_ok(), name == PROVE, "{name}");
        }
        assert_eq!(world.seen(), 1);
        world.book.1.store(false, std::sync::atomic::Ordering::SeqCst);
        assert!(world.call(HOME, "main", "desktop_info", serde_json::json!({})).is_ok());
    }

    #[test]
    fn another_window_gets_nothing() {
        let world = world();
        for (name, body) in good() {
            assert!(world.call(HOME, "problem", name, body.clone()).is_err(), "{name}");
            assert_eq!(world.call(HOME, "main-2", name, body).is_err(), MAIN_ONLY.contains(&name), "{name}");
        }
        assert_eq!(world.seen(), NAMES.len() - MAIN_ONLY.len());
    }

    #[test]
    fn a_call_that_is_not_on_the_list_is_refused() {
        let world = world();
        for name in [
            "", "desktop", "Desktop_info", "decision_answer", "secret_get", "secret_read", "quit", "plugin:window|close", "plugin:window|create",
            "plugin:window|set_title", "plugin:webview|create_webview", "plugin:app|name", "plugin:event|listen", "plugin:shell|open", "plugin:fs|read",
            "plugin:path|resolve", "plugin:resources|close", "plugin:menu|new", "plugin:tray|new", "plugin:image|new",
        ] {
            assert!(world.call(HOME, "main", name, serde_json::json!({})).is_err(), "{name}");
        }
        assert_eq!(world.seen(), 0);
        // The bar at the top can be taken. A double click on it is our own call, which asks the system what it should do.
        let bar = |name| world.call(HOME, "main", name, serde_json::json!({ "label": "main" }));
        assert!(bar("plugin:window|start_dragging").is_ok() && bar("plugin:window|internal_toggle_maximize").is_err());
    }

    #[test]
    fn a_call_in_another_form_is_refused() {
        let world = world();
        for (name, body) in good() {
            let mut more = body.clone();
            more["and"] = "more".into();
            assert!(world.call(HOME, "main", name, more).is_err(), "{name} with a field more");
            for field in body.as_object().expect("object").keys() {
                let mut other = body.clone();
                other[field] = serde_json::json!({ "not": ["this"] });
                assert!(world.call(HOME, "main", name, other).is_err(), "{name} with another {field}");
                let mut less = body.clone();
                less.as_object_mut().expect("object").remove(field);
                assert!(world.call(HOME, "main", name, less).is_err(), "{name} without {field}");
            }
            for other in [Value::Null, serde_json::json!([]), serde_json::json!("text"), serde_json::json!(1)] {
                assert!(world.call(HOME, "main", name, other).is_err(), "{name} as something else");
            }
            assert!(world.call(HOME, "main", name, InvokeBody::Raw(vec![1, 2, 3])).is_err(), "{name} as bytes");
        }
        assert_eq!(world.seen(), 0);
    }

    #[test]
    fn values_outside_their_limits_are_refused() {
        let world = world();
        for (name, body) in [
            ("desktop_watch", serde_json::json!({ "to": "__CHANNEL__:x" })),
            ("zoom_set", serde_json::json!({ "to": 40 })),
            ("text_size", serde_json::json!({ "times": 0 })),
            ("text_size", serde_json::json!({ "times": 40 })),
            ("window_open", serde_json::json!({ "address": "https://example.com/" })),
            ("window_open", serde_json::json!({ "address": "#/w/demo&token=abc" })),
            ("find_in_page", serde_json::json!({ "text": "a".repeat(1001), "back": false })),
            ("notice_take_back", serde_json::json!({ "factory": "this", "ids": ["a b"] })),
            ("choice_set", serde_json::json!({ "name": "key", "to": "mod+c" })),
            ("choice_set", serde_json::json!({ "name": "login", "to": "yes" })),
            ("file_write", serde_json::json!({ "file": 1, "base64": "A".repeat(2 * 1024 * 1024) })),
            ("file_write", serde_json::json!({ "file": -1, "base64": "" })),
        ] {
            assert!(world.call(HOME, "main", name, body).is_err(), "{name}");
        }
        assert_eq!(world.seen(), 0);
    }

    /// The list stands in three places, because three readers need it: this program, Tauri and the page builder.
    #[test]
    fn the_three_lists_are_one() {
        let between = |text: &'static str, start: &str, end: &str| {
            let from = text.find(start).expect("start") + start.len();
            &text[from..from + text[from..].find(end).expect("end")]
        };
        let quoted = |text: &str| text.split('"').skip(1).step_by(2).map(String::from).collect::<Vec<_>>();
        let permission = quoted(between(include_str!("../permissions/pages.toml"), "commands.allow = [", "]"));
        assert_eq!(permission, NAMES);
        let types = between(include_str!("../../ui/calls.ts"), "export type Calls = {", "\n}");
        let names: Vec<&str> = types.lines().filter_map(|line| line.strip_prefix("  ")?.split_once(": {")).map(|(name, _)| name).filter(|name| name.bytes().all(|b| b.is_ascii_lowercase() || b == b'_')).collect();
        assert_eq!(names, NAMES);
    }

    /// Neither a permission file nor a configuration opens more than `allow` does.
    #[test]
    fn nothing_else_is_opened_beside_the_list() {
        let config: Value = serde_json::from_str(include_str!("../tauri.conf.json")).expect("configuration");
        assert_eq!(config["app"]["security"]["capabilities"], serde_json::json!([]));
        assert!(!std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("capabilities").exists());
        assert_eq!(config["app"]["withGlobalTauri"], Value::Null);
        // Of the folder ui/ only the problem page is in the app. The rest is for whoever builds pages.
        let context = crate::context::<MockRuntime>();
        let mut inside: Vec<String> = context.assets().iter().map(|(name, _)| name.trim_start_matches('/').to_string()).collect();
        inside.sort();
        assert_eq!(inside, ["start.css", "start.html", "start.js"]);
    }
}
