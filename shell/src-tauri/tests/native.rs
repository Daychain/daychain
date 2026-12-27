//! The parts that need the main thread of a Mac: the windows for a secret and for a yes, the menus, the sign in the menu bar.
//!
//! cargo runs other tests on threads of their own, so this one brings its own `main`. The program is of the kind that has no icon
//! and never comes to the front, and no window is shown. Pictures are drawn by the windows themselves into the folder that
//! DAYCHAIN_PICTURES names, to be looked at.

use std::cell::RefCell;
use std::path::PathBuf;
use std::rc::Rc;
use std::sync::mpsc::{channel, Receiver};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use daychain_shell::mac::person::No;
#[cfg(not(feature = "played-person"))]
use daychain_shell::mac::person::{self, Question};
use daychain_shell::mac::secret_window::{self, hand, Keep, Later};
use daychain_shell::mac::yes_window::{self, hand as finger, Sign};
use daychain_shell::mac::{badge, menu_bar, trash};
use daychain_shell::menu::{build, check, compose, PageMenu};
use daychain_shell::proof;
use daychain_shell::secret::{Ask, Done, Place, Value};
use daychain_shell::status::Status;
use objc2::MainThreadMarker;
use objc2_app_kit::{NSApplication, NSApplicationActivationPolicy, NSApplicationDelegate, NSMenu, NSMenuItem};
use objc2_foundation::{NSObject, NSObjectProtocol};

type Test = fn(MainThreadMarker);

fn main() {
    let mtm = MainThreadMarker::new().expect("the main thread");
    let app = NSApplication::sharedApplication(mtm);
    app.setActivationPolicy(NSApplicationActivationPolicy::Prohibited);
    let tests: [(&str, Test); 22] = [
        ("a secret goes to its place and nowhere else", a_secret_goes_to_its_place),
        ("a closed window gives nothing", a_closed_window_gives_nothing),
        ("the window goes with the page that asked", the_window_goes_with_its_page),
        ("what is being saved is saved first", what_is_being_saved_is_saved_first),
        ("a refusal is shown and the value can be sent again", a_refusal_is_shown),
        ("an app of one's own has two fields", an_app_has_two_fields),
        ("a key can come from a file", a_key_from_a_file),
        ("an ordinary yes is one step", an_ordinary_yes_is_one_step),
        ("what cannot be taken back needs a press first", what_cannot_be_taken_back_needs_a_press),
        ("Return is a yes only where a yes is one step", return_is_no_yes_for_ever),
        ("the text of the page and that of the window are as large", the_text_is_as_large_as_in_the_page),
        ("only a signature is a yes", only_a_signature_is_a_yes),
        ("a long text is read to its end first", a_long_text_is_read_to_its_end),
        ("a real key gives nothing without the person", a_real_key_gives_nothing_without_the_person),
        ("the application menu is built as it was composed", the_menu_is_built),
        ("the sign in the menu bar says what waits", the_sign_says_what_waits),
        ("two presses on the bar at the top are the app's", two_presses_on_the_bar),
        ("the bar makes the window large and small again", the_bar_makes_the_window_large),
        ("a window behind others can be taken by its bar", a_window_behind_is_taken_by_its_bar),
        ("a window hears when it has a screen of its own", a_window_hears_of_full_screen),
        ("the Dock asks before the app ends", the_dock_asks_first),
        ("what is taken off this Mac is in the Trash", what_goes_is_in_the_trash),
    ];
    for (name, test) in tests {
        test(mtm);
        println!("test {name} ... ok");
    }
    assert!(!app.isActive(), "a test came to the front");
}

fn ask(text: &str) -> Ask {
    let ask: Ask = serde_json::from_str(text).expect("a form");
    ask.check().expect("a good ask");
    ask
}

const KEY: &str = r#"{"do":"add","factory":"this","name":"ACME_MODELS","kind":"key","about":"Models of Acme for the garden shop","hosts":["models.example.com","files.example.com"],"to":"service"}"#;
const CLIENT: &str = r#"{"do":"replace","factory":"this","name":"ACME_SIGN_IN","kind":"client","about":"Signing in with Acme","hosts":["acme.example.com"],"to":"keychain"}"#;

type Kept = Arc<Mutex<Vec<String>>>;

/// The window with a vault that writes down what it got, and answers with `answers` in turn.
struct Open {
    kept: Kept,
    done: Rc<RefCell<Option<Done>>>,
    tasks: Receiver<Box<dyn FnOnce() + Send>>,
}

fn open(mtm: MainThreadMarker, text: &str, answers: Vec<Result<Option<Place>, String>>) -> Open {
    let kept = Kept::default();
    let (book, answers) = (kept.clone(), Mutex::new(answers.into_iter()));
    let keep: Keep = Arc::new(move |_, value: &Value| {
        book.lock().expect("book").push(String::from_utf8(value.bytes().to_vec()).expect("text"));
        answers.lock().expect("answers").next().expect("one more answer")
    });
    let (give, tasks) = channel();
    let give = Mutex::new(give);
    let later: Later = Arc::new(move |what| give.lock().expect("tasks").send(what).expect("the main thread listens"));
    let done = Rc::new(RefCell::new(None));
    let heard = done.clone();
    let on_done = Box::new(move |what| assert!(heard.borrow_mut().replace(what).is_none(), "answered twice"));
    assert!(secret_window::open(mtm, None, ask(text), "Garden shop", keep, later, on_done));
    Open { kept, done, tasks }
}

impl Open {
    /// Does on this thread what the thread that saves handed over.
    fn go_on(&self) {
        self.tasks.recv_timeout(Duration::from_secs(5)).expect("saving ends")();
    }

    fn kept(&self) -> Vec<String> {
        self.kept.lock().expect("book").clone()
    }
}

fn picture(name: &str, png: Vec<u8>) {
    assert!(png.starts_with(b"\x89PNG"));
    if let Some(folder) = std::env::var_os("DAYCHAIN_PICTURES") {
        std::fs::write(PathBuf::from(folder).join(format!("{name}.png")), png).expect("write");
    }
}

fn a_secret_goes_to_its_place(mtm: MainThreadMarker) {
    let open = open(mtm, KEY, vec![Ok(None)]);
    assert!(hand::is_hidden_from_pictures());
    assert!(!secret_window::has_keyboard(), "a test never takes the keyboard");
    // One at a time.
    let nobody: Keep = Arc::new(|_, _| panic!("not this one"));
    let never: Later = Arc::new(|_| {});
    assert!(!secret_window::open(mtm, None, ask(CLIENT), "Garden shop", nobody, never, Box::new(|_| panic!("not this one"))));

    assert!(!hand::can_save());
    hand::type_secret("short");
    assert!(!hand::can_save());
    hand::press(0);
    assert!(open.kept().is_empty(), "a button that is off does nothing");
    hand::type_secret("made-up-value-one");
    assert!(hand::can_save());
    picture("secret-key", hand::picture());

    hand::press(0);
    assert_eq!(hand::says(), "Saving…");
    assert!(!hand::can_save());
    // Neither a second press nor closing does anything while it is saved.
    hand::press(0);
    secret_window::close();
    assert!(secret_window::is_open());
    open.go_on();
    assert_eq!(open.kept(), ["made-up-value-one"]);
    assert_eq!(*open.done.borrow(), Some(Done::Saved { place: None }));
    assert!(!secret_window::is_open());
}

fn a_closed_window_gives_nothing(mtm: MainThreadMarker) {
    let open = open(mtm, KEY, vec![]);
    hand::type_secret("made-up-value-two");
    hand::press(1);
    assert_eq!(*open.done.borrow(), Some(Done::Closed));
    assert!(open.kept().is_empty());
    assert!(!secret_window::is_open());
}

fn the_window_goes_with_its_page(mtm: MainThreadMarker) {
    let asked = open(mtm, KEY, vec![]);
    hand::type_secret("made-up-value-five");
    secret_window::leave();
    assert_eq!(*asked.done.borrow(), Some(Done::Closed));
    assert!(!secret_window::is_open());
    // The next one can ask, and finds an empty field.
    let _next = open(mtm, KEY, vec![]);
    assert!(!hand::can_save());
    secret_window::leave();
    // Without a window this does nothing.
    secret_window::leave();
}

fn what_is_being_saved_is_saved_first(mtm: MainThreadMarker) {
    let good = open(mtm, KEY, vec![Ok(None)]);
    hand::type_secret("made-up-value-six");
    hand::press(0);
    secret_window::leave();
    assert!(secret_window::is_open(), "it is not known yet whether it was taken");
    good.go_on();
    assert_eq!(*good.done.borrow(), Some(Done::Saved { place: None }));
    assert!(!secret_window::is_open());

    let refused = open(mtm, KEY, vec![Err("The vault is closed.".into())]);
    hand::type_secret("made-up-value-seven");
    hand::press(0);
    secret_window::leave();
    refused.go_on();
    // Nobody is there any more to try again.
    assert_eq!(*refused.done.borrow(), Some(Done::Closed));
    assert!(!secret_window::is_open());
}

fn a_refusal_is_shown(mtm: MainThreadMarker) {
    let open = open(mtm, KEY, vec![Err("The factory did not take it: The vault is closed.".into()), Ok(None)]);
    hand::type_secret("made-up-value-three");
    hand::press(0);
    open.go_on();
    assert_eq!(hand::says(), "The factory did not take it: The vault is closed.");
    picture("secret-refused", hand::picture());
    assert!(open.done.borrow().is_none());
    assert!(hand::can_save());
    hand::press(0);
    open.go_on();
    assert_eq!(*open.done.borrow(), Some(Done::Saved { place: None }));
    assert_eq!(open.kept().len(), 2);
}

fn an_app_has_two_fields(mtm: MainThreadMarker) {
    let place = || Place { within: "keychain", service: "Daychain".into(), account: "this/ACME_SIGN_IN".into() };
    let open = open(mtm, CLIENT, vec![Ok(Some(place()))]);
    hand::type_secret("made-up-value-four");
    assert!(!hand::can_save(), "the name is missing");
    hand::type_name("garden-shop");
    assert!(hand::can_save());
    picture("secret-client", hand::picture());
    hand::press(0);
    open.go_on();
    assert_eq!(open.kept(), ["garden-shop\nmade-up-value-four"]);
    assert_eq!(*open.done.borrow(), Some(Done::Saved { place: Some(place()) }));
}

fn a_key_from_a_file(mtm: MainThreadMarker) {
    let dir = tempfile::tempdir().expect("temp dir");
    let (good, long) = (dir.path().join("made-up.pem"), dir.path().join("long.pem"));
    std::fs::write(&good, "-----BEGIN MADE UP-----\nline\n-----END MADE UP-----\n").expect("write");
    std::fs::write(&long, "a".repeat(100_000)).expect("write");
    let open = open(mtm, KEY, vec![Ok(None)]);
    hand::give_file(dir.path().join("none.pem"));
    assert!(hand::says().contains("none.pem cannot be read"));
    hand::give_file(long);
    assert!(hand::says().contains("longer than a secret can be") && !hand::can_save());
    hand::give_file(good);
    assert!(hand::can_save());
    picture("secret-file", hand::picture());
    hand::press(0);
    open.go_on();
    assert_eq!(open.kept(), ["-----BEGIN MADE UP-----\nline\n-----END MADE UP-----"]);
}

fn items(menu: &NSMenu) -> Vec<objc2::rc::Retained<NSMenuItem>> {
    (0..menu.numberOfItems()).filter_map(|at| menu.itemAtIndex(at)).collect()
}

fn titles(menu: &NSMenu) -> Vec<String> {
    items(menu).iter().map(|item| if item.isSeparatorItem() { "-".into() } else { item.title().to_string() }).collect()
}

/// The text of a request, as the service writes it.
fn agreement(change: impl Fn(&mut serde_json::Value)) -> proof::Text {
    let mut text = serde_json::json!({
        "v": 2, "factory": "f_7", "name": "Garden shop", "ask": "ask_7", "code": "K7QM", "operation": "questions.answer", "input": "abc", "if": null, "program": "", "person": "olive",
        "by": { "kind": "person", "id": "olive", "name": "Olive", "for": null, "through": "app" },
        "does": ["Answers this question: “May we promise delivery before the weekend?”", "With: “Yes, but only for the city.”"],
        "costs": null, "always": null, "ends": proof::now() + 60_000,
    });
    change(&mut text);
    proof::Ask { text: text.to_string() }.read().expect("a text")
}

struct Agreed {
    /// How often macOS was asked.
    asked: Arc<Mutex<u32>>,
    done: Rc<RefCell<Option<Option<Vec<u8>>>>>,
    tasks: Receiver<Box<dyn FnOnce() + Send>>,
}

/// The window with a macOS that gives `answers` in turn, as soon as it is let.
fn agree(mtm: MainThreadMarker, text: &proof::Text, answers: Vec<Result<Vec<u8>, No>>) -> Agreed {
    let asked = Arc::new(Mutex::new(0));
    let (count, answers) = (asked.clone(), Mutex::new(answers.into_iter()));
    let sign: Sign = Arc::new(move |_| {
        *count.lock().expect("count") += 1;
        answers.lock().expect("answers").next().expect("one more answer")
    });
    agree_by(mtm, text, sign, asked)
}

fn agree_by(mtm: MainThreadMarker, text: &proof::Text, sign: Sign, asked: Arc<Mutex<u32>>) -> Agreed {
    let (give, tasks) = channel();
    let give = Mutex::new(give);
    let later: Later = Arc::new(move |what| give.lock().expect("tasks").send(what).expect("the main thread listens"));
    let done = Rc::new(RefCell::new(None));
    let heard = done.clone();
    let on_done = Box::new(move |what| assert!(heard.borrow_mut().replace(what).is_none(), "answered twice"));
    assert!(yes_window::open(mtm, None, text.words(), text.ends, sign, later, on_done));
    assert!(finger::is_hidden_from_pictures());
    Agreed { asked, done, tasks }
}

impl Agreed {
    fn next(&self) {
        self.tasks.recv_timeout(Duration::from_secs(5)).expect("something for the main thread")();
    }

    fn times(&self) -> u32 {
        *self.asked.lock().expect("count")
    }
}

fn an_ordinary_yes_is_one_step(mtm: MainThreadMarker) {
    let text = agreement(|_| {});
    let open = agree(mtm, &text, vec![Ok(vec![7])]);
    assert_eq!(finger::does(), "Answers this question: “May we promise delivery before the weekend?”\nWith: “Yes, but only for the city.”");
    finger::at_once();
    assert!(finger::is_asking() && finger::says().starts_with("macOS asks you now"));
    picture("yes-ordinary", finger::picture());
    // Another page finds the place taken, also that for a secret.
    let (nobody, never): (Sign, Later) = (Arc::new(|_| Err(No::Closed)), Arc::new(|_| {}));
    assert!(!yes_window::open(mtm, None, text.words(), text.ends, nobody, never, Box::new(|_| panic!("not this one"))));
    assert!(daychain_shell::mac::a_panel_is_open());
    open.next();
    assert_eq!((open.done.take(), open.times(), yes_window::is_open()), (Some(Some(vec![7])), 1, false));

    // Closed at macOS: both windows go, and it is a no.
    let open = agree(mtm, &text, vec![Err(No::Closed)]);
    finger::at_once();
    open.next();
    assert_eq!((open.done.take(), yes_window::is_open()), (Some(None), false));
}

fn what_cannot_be_taken_back_needs_a_press(mtm: MainThreadMarker) {
    let text = agreement(|text| {
        text["does"] = serde_json::json!(["Puts version 14 of “Garden shop” live for everybody.", "The change: “Delivery before the weekend, only in the city”. Its tests passed."]);
        text["always"] = "It leaves the factory.".into();
        text["costs"] = "About 2 dollars a month.".into();
        text["by"] = serde_json::json!({ "kind": "program", "id": "claude", "name": "Claude Code", "for": "Olive", "through": "agent" });
    });
    let open = agree(mtm, &text, vec![Err(No::Closed), Err(No::Because("macOS did not recognize you. Try again.".into())), Ok(vec![9])]);
    finger::at_once();
    assert!(!finger::is_asking() && open.times() == 0, "it asked without a press");
    picture("yes-always", finger::picture());
    finger::press(0);
    open.next();
    assert!(yes_window::is_open() && finger::says().starts_with("Nothing was agreed to"));
    finger::press(0);
    open.next();
    assert_eq!(finger::says(), "macOS did not recognize you. Try again.");
    picture("yes-not-recognized", finger::picture());
    finger::press(0);
    open.next();
    assert_eq!((open.done.take(), open.times()), (Some(Some(vec![9])), 3));
}

fn return_is_no_yes_for_ever(mtm: MainThreadMarker) {
    let (ordinary, always) = (agreement(|_| {}), agreement(|text| text["always"] = "It cannot be taken back.".into()));
    for (text, keys) in [(ordinary, ["\r", "\u{1b}"]), (always, ["", "\u{1b}"])] {
        let open = agree(mtm, &text, vec![]);
        assert_eq!(finger::keys(), keys);
        finger::press(1);
        assert_eq!(open.done.take(), Some(None));
    }
}

fn the_text_is_as_large_as_in_the_page(mtm: MainThreadMarker) {
    use daychain_shell::mac::sizes;
    let text = agreement(|_| {});
    let look = |times: f64, name: &str| {
        sizes::set(times);
        let open = agree(mtm, &text, vec![]);
        let seen = finger::sizes();
        picture(name, finger::picture());
        finger::press(1);
        assert_eq!(open.done.take(), Some(None));
        seen
    };
    assert_eq!(look(1.0, "yes-usual"), (480.0, 15.0));
    assert_eq!(look(1.25, "yes-larger"), (600.0, 18.75));
    // Twice the size: the letters grow whole, the window only as far as a small screen has room.
    assert_eq!(look(2.0, "yes-double"), (768.0, 30.0));
    let open = open(mtm, KEY, vec![]);
    picture("secret-double", hand::picture());
    secret_window::close();
    assert_eq!(open.done.take(), Some(Done::Closed));
    // Smaller than the smallest letters of the system it never is.
    assert_eq!(look(0.9, "yes-small"), (480.0, 15.0));
    sizes::set(1.0);
}

fn only_a_signature_is_a_yes(mtm: MainThreadMarker) {
    let always = agreement(|text| text["always"] = "It cannot be taken back.".into());
    let open = agree(mtm, &always, vec![]);
    finger::press(1);
    assert_eq!((open.done.take(), open.times(), yes_window::is_open()), (Some(None), 0, false));

    // It ended while the window stood there.
    let late = agreement(|text| text["ends"] = (proof::now() - 1).into());
    let open = agree(mtm, &late, vec![]);
    finger::at_once();
    finger::press(0);
    assert!(!finger::is_asking() && finger::says().starts_with("This request has ended"));
    yes_window::close();
    assert_eq!((open.done.take(), open.times()), (Some(None), 0));

    // The page goes while macOS asks, and a new window is open when the old answer comes: it counts for neither.
    let (give, wait) = channel::<()>();
    let wait = Mutex::new(wait);
    let slow: Sign = Arc::new(move |_| {
        wait.lock().expect("wait").recv_timeout(Duration::from_secs(5)).expect("let");
        Ok(vec![1])
    });
    let old = agree_by(mtm, &agreement(|_| {}), slow, Arc::default());
    finger::at_once();
    yes_window::close();
    assert_eq!(old.done.take(), Some(None));
    let new = agree(mtm, &always, vec![]);
    give.send(()).expect("still waiting");
    old.next();
    assert!(yes_window::is_open() && old.done.take().is_none() && new.done.take().is_none());
    yes_window::close();
}

fn a_long_text_is_read_to_its_end(mtm: MainThreadMarker) {
    let lines: Vec<String> = (1..=60).map(|line| format!("Step {line}: does one thing after the other, and each of them is named here so that somebody can read it.")).collect();
    let text = agreement(|text| text["does"] = lines.clone().into());
    let open = agree(mtm, &text, vec![Ok(vec![3])]);
    finger::at_once();
    assert!(finger::has_more() && !finger::is_asking(), "it asked before anybody could read it");
    picture("yes-long", finger::picture());
    let mut presses = 0;
    while !finger::is_asking() {
        finger::press(0);
        presses += 1;
        assert!(presses < 100, "it never came to the end");
        assert!(finger::is_asking() || finger::says().starts_with("There is more to read"));
    }
    assert!(presses > 5, "{presses}");
    picture("yes-long-end", finger::picture());
    open.next();
    assert_eq!(open.done.take(), Some(Some(vec![3])));
}

/// The key as it is in the real app, with a macOS that may show nothing.
#[cfg(not(feature = "played-person"))]
fn a_real_key_gives_nothing_without_the_person(mtm: MainThreadMarker) {
    if !person::can() {
        return;
    }
    let key = person::make().expect("a key");
    let sign: Sign = Arc::new(move |_| Question::new(true).sign(&key.blob, "get your yes: a test", b"text"));
    let open = agree_by(mtm, &agreement(|_| {}), sign, Arc::default());
    finger::at_once();
    open.next();
    assert_eq!((finger::says().as_str(), open.done.take()), ("macOS may not ask you now.", None));
    yes_window::close();
}

#[cfg(feature = "played-person")]
fn a_real_key_gives_nothing_without_the_person(_: MainThreadMarker) {}

fn the_menu_is_built(mtm: MainThreadMarker) {
    let menus: Vec<PageMenu> = serde_json::from_str(
        r#"[{"name":"file","items":[{"id":"chat.new","title":"New Chat","key":"mod+n"},{"line":true},{"id":"tab.close","title":"Close Tab","key":"mod+w"}]},
            {"name":"view","items":[{"title":"Show","items":[{"id":"rail","title":"Sidebar","ticked":true},{"id":"team","title":"Team","off":true}]}]},
            {"name":"Go","items":[{"id":"home","title":"Home"}]},
            {"name":"help","items":[{"id":"keys","title":"All Keys","key":"mod+/"}]}]"#,
    )
    .expect("menus");
    check(&menus).expect("good menus");
    // A Tauri app with a stand-in for windows. The menus are those of the system.
    let app = tauri::test::mock_builder().build(daychain_shell::context()).expect("app");
    let menu = build(app.handle(), &compose("Daychain", &menus, &[])).expect("menu");
    app.set_menu(menu).expect("set");
    let shown = NSApplication::sharedApplication(mtm).mainMenu();
    let Some(shown) = shown else {
        println!("     the stand-in does not hang the menu into the app; only building it was tried");
        return;
    };
    assert_eq!(titles(&shown), ["Daychain", "File", "Edit", "View", "Go", "Window", "Help"]);
    let file = items(&shown)[1].submenu().expect("a menu");
    assert_eq!(titles(&file), ["New Chat", "-", "Close Tab", "-", "Close Window"]);
    let keys: Vec<String> = items(&file).iter().map(|item| item.keyEquivalent().to_string()).collect();
    assert_eq!(keys, ["n", "", "w", "", "w"]);
}

fn the_sign_says_what_waits(mtm: MainThreadMarker) {
    let status: Status = serde_json::from_str(
        r#"{"factories":[{"id":"this","name":"Garden & shop","state":"running","waiting":2,"working":3,"here":true,"may":"pause"},
                         {"id":"c_1","name":"Other","state":"away","waiting":0,"working":0,"here":false,"may":null}]}"#,
    )
    .expect("status");
    menu_bar::show(mtm, &status).expect("shown");
    assert_eq!(menu_bar::title(mtm).as_deref(), Some("2"));
    menu_bar::show(mtm, &Status::default()).expect("shown");
    assert_eq!(menu_bar::title(mtm).as_deref(), Some(""));
    menu_bar::take_away();
    assert_eq!(menu_bar::title(mtm), None);
    let label = || NSApplication::sharedApplication(mtm).dockTile().badgeLabel().map(|text| text.to_string());
    badge(mtm, 12);
    assert_eq!(label().as_deref(), Some("12"));
    badge(mtm, 0);
    assert_eq!(label(), None);
}

/// A page as Tauri makes one: our script first, then a stand-in for Tauri's own, which writes down what reaches it.
const PAGE: &str = r#"<!doctype html><style>*{margin:0}header{height:44px;display:flex;background:#ddd}header button,header i,header b{width:100px;height:44px}main{height:400px}</style>
<header data-tauri-drag-region="deep"><b>name</b><button>press</button><i role="tab">tab</i><span data-tauri-drag-region="false" style="width:100px">no</span></header><main>text</main>"#;
const STAND_IN: &str = r#"window.seen=[];window.__TAURI_INTERNALS__={invoke:(name)=>{seen.push(name);return Promise.resolve()}};
document.addEventListener("mouseup",(e)=>{if(e.detail===2)seen.push("tauri "+e.clientX)});document.addEventListener("mousedown",(e)=>{if(e.detail===1)seen.push("one "+e.clientX)});"#;

struct Page {
    window: objc2::rc::Retained<objc2_app_kit::NSWindow>,
    view: objc2::rc::Retained<objc2_web_kit::WKWebView>,
}

fn turn(until: impl Fn() -> bool) -> bool {
    use objc2_foundation::{NSDate, NSDefaultRunLoopMode, NSRunLoop};
    for _ in 0..400 {
        if until() {
            return true;
        }
        // SAFETY: the mode is a constant of the system.
        unsafe { NSRunLoop::currentRunLoop().runMode_beforeDate(NSDefaultRunLoopMode, &NSDate::dateWithTimeIntervalSinceNow(0.02)) };
    }
    false
}

/// A window with the bar in its page. It is never shown.
fn page(mtm: MainThreadMarker) -> Page {
    use objc2::MainThreadOnly;
    use objc2_app_kit::{NSBackingStoreType, NSWindow, NSWindowStyleMask};
    use objc2_foundation::{NSPoint, NSRect, NSSize, NSString};
    use objc2_web_kit::{WKUserScript, WKUserScriptInjectionTime, WKWebView, WKWebViewConfiguration};
    let area = NSRect::new(NSPoint::new(200.0, 200.0), NSSize::new(800.0, 500.0));
    let style = NSWindowStyleMask::Titled | NSWindowStyleMask::Closable | NSWindowStyleMask::Miniaturizable | NSWindowStyleMask::Resizable | NSWindowStyleMask::FullSizeContentView;
    // SAFETY: made on the main thread, and held for as long as the test runs, so it is not given back when it closes.
    unsafe {
        let window = NSWindow::initWithContentRect_styleMask_backing_defer(NSWindow::alloc(mtm), area, style, NSBackingStoreType::Buffered, false);
        window.setReleasedWhenClosed(false);
        window.setTitlebarAppearsTransparent(true);
        let config = WKWebViewConfiguration::new(mtm);
        for script in [STAND_IN, include_str!("../../ui/bar.js")] {
            let script = WKUserScript::initWithSource_injectionTime_forMainFrameOnly(WKUserScript::alloc(mtm), &NSString::from_str(script), WKUserScriptInjectionTime::AtDocumentStart, true);
            config.userContentController().addUserScript(&script);
        }
        let view = WKWebView::initWithFrame_configuration(WKWebView::alloc(mtm), NSRect::new(NSPoint::new(0.0, 0.0), area.size), &config);
        window.setContentView(Some(&view));
        view.loadHTMLString_baseURL(&NSString::from_str(PAGE), None);
        let page = Page { window, view };
        assert!(turn(|| page.says("document.readyState + document.querySelectorAll('header').length") == "complete1"), "the page loads");
        page
    }
}

impl Page {
    /// What a script gives, as text.
    fn says(&self, script: &str) -> String {
        use objc2_foundation::{NSError, NSString};
        let heard: Rc<RefCell<Option<String>>> = Rc::default();
        let book = heard.clone();
        let block = block2::RcBlock::new(move |what: *mut objc2::runtime::AnyObject, _: *mut NSError| {
            // SAFETY: the system hands over an object that lives through this call, or nothing.
            let text = unsafe { what.as_ref() }.and_then(|what| what.downcast_ref::<NSString>()).map(|text| text.to_string());
            *book.borrow_mut() = Some(text.unwrap_or_default());
        });
        // SAFETY: a script of this test, and a block that takes what is written there.
        unsafe { self.view.evaluateJavaScript_completionHandler(&NSString::from_str(&format!("String({script})")), Some(&block)) };
        assert!(turn(|| heard.borrow().is_some()), "the page answers");
        let said = heard.borrow_mut().take();
        said.unwrap_or_default()
    }

    /// A press of the mouse, as the page gets one from the system. `x` and `y` from the top left. A window that is not shown hands no
    /// event on, so the view gets it as the window would give it.
    fn press(&self, x: f64, y: f64, count: isize) {
        self.view.mouseDown(&self.event(objc2_app_kit::NSEventType::LeftMouseDown, x, y, count));
        self.view.mouseUp(&self.event(objc2_app_kit::NSEventType::LeftMouseUp, x, y, count));
    }

    fn event(&self, kind: objc2_app_kit::NSEventType, x: f64, y: f64, count: isize) -> objc2::rc::Retained<objc2_app_kit::NSEvent> {
        use objc2_app_kit::{NSEvent, NSEventModifierFlags};
        let at = objc2_foundation::NSPoint::new(x, self.window.frame().size.height - y);
        let time = objc2_foundation::NSProcessInfo::processInfo().systemUptime();
        NSEvent::mouseEventWithType_location_modifierFlags_timestamp_windowNumber_context_eventNumber_clickCount_pressure(
            kind, at, NSEventModifierFlags::empty(), time, self.window.windowNumber(), None, 0, count, 1.0,
        )
        .expect("an event")
    }
}

fn two_presses_on_the_bar(mtm: MainThreadMarker) {
    let page = page(mtm);
    let seen = |x, y| {
        page.says("seen.length = 0");
        page.press(x, y, 1);
        page.press(x, y, 2);
        let second = "seen.some((one) => one === 'bar_twice' || one.startsWith('tauri'))";
        assert!(turn(|| page.says(second) == "true"), "the page hears the mouse at {x}, {y}");
        page.says("seen.join()")
    };
    // On a word in the bar, and where nothing stands.
    assert_eq!(seen(50.0, 20.0), "one 50,bar_twice");
    assert_eq!(seen(700.0, 20.0), "one 700,bar_twice");
    // On what can be pressed, on what was taken out, and below the bar it is an ordinary double click of the page.
    for (x, y) in [(150.0, 20.0), (250.0, 20.0), (350.0, 20.0), (50.0, 200.0)] {
        assert_eq!(seen(x, y), format!("one {x},tauri {x}"));
    }
    page.window.close();
}

fn the_bar_makes_the_window_large(mtm: MainThreadMarker) {
    use daychain_shell::mac::title_bar::{twice, Twice};
    let page = page(mtm);
    let frame = || {
        let now = page.window.frame();
        [now.origin.x, now.origin.y, now.size.width, now.size.height].map(f64::round)
    };
    let before = frame();
    for how in [Twice::Fill, Twice::Zoom] {
        twice(mtm, &page.window, how);
        assert!(turn(|| frame()[2] > before[2] && frame()[3] > before[3]), "{how:?} makes it large");
        twice(mtm, &page.window, how);
        assert!(turn(|| frame() == before), "{how:?} brings it back: {:?}", frame());
    }
    twice(mtm, &page.window, Twice::Nothing);
    assert_eq!(frame(), before);
    page.window.close();
}

fn a_window_behind_is_taken_by_its_bar(mtm: MainThreadMarker) {
    use daychain_shell::mac::title_bar::takes;
    let page = page(mtm);
    let at = |x, y| takes(&page.window, &page.event(objc2_app_kit::NSEventType::LeftMouseDown, x, y, 1), 44.0);
    assert!(!page.window.isKeyWindow());
    assert!(at(400.0, 5.0) && at(150.0, 40.0), "the whole bar, also where something could be pressed: that press only brings the window here");
    assert!(!at(400.0, 60.0), "below the bar it is the page");
    // The three buttons of the window stay what they are.
    let close = page.window.standardWindowButton(objc2_app_kit::NSWindowButton::CloseButton).expect("a button");
    let area = close.convertRect_toView(close.bounds(), None);
    assert!(!at(area.origin.x + 5.0, page.window.frame().size.height - area.origin.y - 5.0));
    page.window.close();
}

/// Full screen needs a window that is shown, so the messages of macOS are played.
fn a_window_hears_of_full_screen(mtm: MainThreadMarker) {
    use objc2_app_kit::{NSWindow, NSWindowDidEnterFullScreenNotification, NSWindowDidExitFullScreenNotification, NSWindowDidResizeNotification};
    use objc2_foundation::{NSNotificationCenter, NSNotificationName};
    let (one, other) = (page(mtm), page(mtm));
    let heard: Rc<RefCell<Vec<(isize, bool)>>> = Rc::default();
    let book = heard.clone();
    daychain_shell::mac::full_screen::watch(move |window, on| book.borrow_mut().push((window.windowNumber(), on)));
    // SAFETY: the sender is a window, as for these messages of the system.
    let send = |name: &NSNotificationName, window: &NSWindow| unsafe { NSNotificationCenter::defaultCenter().postNotificationName_object(name, Some(window)) };
    // SAFETY: constants of the framework.
    let (size, enter, exit) = unsafe { (NSWindowDidResizeNotification, NSWindowDidEnterFullScreenNotification, NSWindowDidExitFullScreenNotification) };
    send(enter, &one.window);
    // While the movement runs its size changes, and another window can leave too.
    send(size, &one.window);
    send(exit, &other.window);
    send(exit, &one.window);
    let (one_is, other_is) = (one.window.windowNumber(), other.window.windowNumber());
    assert_eq!(*heard.borrow(), [(one_is, true), (other_is, false), (one_is, false)]);
    one.window.close();
    other.window.close();
}

objc2::define_class!(
    /// The delegate of the window library: it hears that the app ends, and is not asked whether it may.
    #[unsafe(super(NSObject))]
    #[thread_kind = objc2::MainThreadOnly]
    struct Library;

    unsafe impl NSObjectProtocol for Library {}
    unsafe impl NSApplicationDelegate for Library {}
);

/// What macOS does for Quit in the Dock, up to the point where the app would really end.
fn the_dock_asks_first(mtm: MainThreadMarker) {
    use daychain_shell::mac::ending::ask_first;
    use objc2::{msg_send, MainThreadOnly};

    let app = NSApplication::sharedApplication(mtm);
    assert!(ask_first(mtm, |_| true).is_err(), "there is nobody to ask yet");
    // SAFETY: a plain object without anything to set up.
    let library: objc2::rc::Retained<Library> = unsafe { msg_send![Library::alloc(mtm), init] };
    app.setDelegate(Some(objc2::runtime::ProtocolObject::from_ref(&*library)));
    let (may, asked) = (Rc::new(RefCell::new(false)), Rc::new(RefCell::new(Vec::new())));
    let (answer, heard) = (may.clone(), asked.clone());
    ask_first(mtm, move |day| {
        heard.borrow_mut().push(day);
        *answer.borrow()
    })
    .expect("the method is new");
    // SAFETY: the form is that of the header: it takes the app and gives a number.
    let ends = || -> usize { unsafe { msg_send![&library, applicationShouldTerminate: &*app] } };
    assert_eq!(ends(), 0, "work is under way");
    *may.borrow_mut() = true;
    assert_eq!(ends(), 1);
    assert_eq!(*asked.borrow(), [false, false]);
    assert!(ask_first(mtm, |_| true).is_err(), "a library with an answer of its own is not talked over");
    app.setDelegate(None);
}

/// Nothing is erased. Only what was made here for the test is moved, and taken out of the Trash again by its own name.
fn what_goes_is_in_the_trash(_: MainThreadMarker) {
    let place = tempfile::tempdir().expect("temp dir");
    let name = format!("daychain-trial-{}", std::process::id());
    let folder = place.path().join(&name);
    std::fs::create_dir(&folder).expect("folder");
    std::fs::write(folder.join("record"), "still there").expect("file");
    trash::put(&folder).expect("the Trash takes it");
    assert!(!folder.exists());
    let there = PathBuf::from(std::env::var_os("HOME").expect("a home")).join(".Trash").join(&name);
    assert_eq!(std::fs::read_to_string(there.join("record")).expect("in the Trash"), "still there");
    std::fs::remove_dir_all(&there).expect("tidy up");
    let why = trash::put(&folder).expect_err("nothing there");
    assert!(why.contains(&name), "{why}");
}
