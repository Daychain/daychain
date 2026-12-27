//! What the app knows while it runs, and the small files that it keeps in `desktop/` in the state folder.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::mpsc::{Receiver, Sender};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::Instant;

use serde::{Deserialize, Serialize};

use crate::far::Far;
use crate::health::{probe, Health};
use crate::menu::PageMenu;
use crate::notices::{Caller, Kept};
use crate::places::{self, Window, Windows};
use crate::saves::Saves;
use crate::status::Status;
use crate::take_off::Leaves;
use crate::tell::Ears;
use crate::trouble::Word;
use crate::{keep, log, service};

/// In the state folder. Holds this app's own lines and the output of a service it starts.
pub const LOG: &str = "desktop.log";
const WINDOWS: &str = "windows.json";
const CHOICES: &str = "choices.json";
const NOTICES: &str = "notices.json";

/// Choices of the person about the app itself. Everything else is a setting of the factory.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(default)]
pub struct Choices {
    #[serde(deserialize_with = "shown")]
    pub menu_bar: bool,
    #[serde(deserialize_with = "keep::or_usual")]
    pub key: Option<String>,
    /// Said once: closing the window does not stop the factory.
    #[serde(deserialize_with = "keep::or_usual")]
    pub told_it_goes_on: bool,
}

/// The sign in the menu bar is there unless somebody took it away.
fn shown<'de, D: serde::Deserializer<'de>>(from: D) -> Result<bool, D::Error> {
    Ok(serde_json::Value::deserialize(from)?.as_bool().unwrap_or(true))
}

impl Default for Choices {
    fn default() -> Self {
        Choices { menu_bar: true, key: None, told_it_goes_on: false }
    }
}

/// Where the service answers, once it has proven itself.
#[derive(Clone)]
pub struct Service {
    pub port: u16,
    pub token: String,
}

/// The windows that show the service.
#[derive(Default)]
pub struct Book {
    pub open: HashMap<String, Window>,
    /// Remembered from last time and not opened yet: the app was started by the system at sign-in.
    pub later: Vec<Window>,
    /// The one that was in front last.
    pub front: Option<String>,
    /// Leaves full screen first, and is then hidden.
    pub hiding: Option<String>,
    last: u32,
}

impl Book {
    /// "main", then "main-2" and so on. A number is not used twice, so nothing meant for a closed window reaches a new one.
    pub fn next_label(&mut self) -> String {
        self.last = self.last.max(1) + 1;
        format!("main-{}", self.last)
    }

    /// The name under which the page of this window finds its arrangement again, and whether it had one.
    pub fn name(&self, label: &str, had: &str) -> (String, bool) {
        let others = self.open.iter().filter(|(other, _)| other.as_str() != label).map(|(_, window)| window);
        let taken: Vec<&str> = others.chain(&self.later).map(|window| window.name.as_str()).collect();
        places::name_for(label == places::MAIN, had, &taken)
    }

    /// Whether the first window stays out of sight at a start: the person closed it, and others were open. It is made all the same, because its
    /// page tells the number. An app without any window would look broken, so alone it is shown.
    pub fn first_stays_closed(&self) -> bool {
        let first = self.open.get(places::MAIN).or(self.later.first());
        let others = self.later.len() + self.open.len();
        first.is_some_and(|first| first.closed) && others > 1
    }

    /// For the file. The main window is the first.
    pub fn remembered(&self) -> Windows {
        let number = |label: &str| label.strip_prefix("main-").and_then(|n| n.parse::<u32>().ok()).unwrap_or(1);
        let mut open: Vec<_> = self.open.iter().collect();
        open.sort_by_key(|(label, _)| number(label));
        Windows { windows: open.into_iter().map(|(_, window)| window.clone()).chain(self.later.iter().cloned()).collect() }
    }
}

pub struct Shell {
    /// The state folder, or why it is not known.
    pub home: Result<PathBuf, String>,
    pub ours: service::Ours,
    pub service: Mutex<Option<Service>>,
    /// Whether what answers there showed a moment ago that it is the service. While this is false, no page may call anything.
    pub proven: AtomicBool,
    /// True while a start is under way, so that no two run at once.
    pub starting: AtomicBool,
    /// Whoever waits for the service wants another one instead.
    pub again: AtomicBool,
    /// What the small window says now, and how often it said something: each time is a new address, so that the page shows the latest.
    pub word: Mutex<Option<Word>>,
    pub words: AtomicU32,
    pub ears: Ears,
    /// Factories on other computers.
    pub far: Far,
    pub saves: Saves,
    pub status: Mutex<Status>,
    pub caller: Mutex<Caller>,
    pub choices: Mutex<Choices>,
    /// The page's items for the menu, by window.
    pub menus: Mutex<HashMap<String, Vec<PageMenu>>>,
    pub book: Mutex<Book>,
    /// When the window for a secret or for a yes was closed last.
    pub panel_closed: Mutex<Option<Instant>>,
    /// The window whose page asks for a secret or a yes now.
    pub panel_over: Mutex<Option<String>>,
    /// Held while the app makes its key known.
    pub enrols: Mutex<()>,
    /// The person takes the app off this Mac. What is a file goes when everything else has ended.
    pub leaves: Mutex<Option<Leaves>>,
    /// Started by the system at sign-in, so no window is shown until somebody asks for one.
    pub quietly: AtomicBool,
    /// Wakes the clock (`clock.rs`), which writes files and sends messages when it is time.
    tick: Mutex<Option<Sender<()>>>,
    windows_changed: AtomicBool,
}

/// A thread that failed while it held the lock has not broken what is inside: each change is one step.
pub fn held<T>(lock: &Mutex<T>) -> MutexGuard<'_, T> {
    lock.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Shell {
    pub fn new(home: Result<PathBuf, String>) -> Shell {
        let folder = home.as_ref().ok().map(|home| home.join("desktop"));
        fn read<T: serde::de::DeserializeOwned + Default>(folder: &Option<PathBuf>, name: &str) -> T {
            folder.as_ref().map(|folder| keep::read(&folder.join(name))).unwrap_or_default()
        }
        let windows: Windows = read(&folder, WINDOWS);
        Shell {
            home,
            ours: service::Ours::default(),
            service: Mutex::default(),
            proven: AtomicBool::default(),
            starting: AtomicBool::default(),
            again: AtomicBool::default(),
            word: Mutex::default(),
            words: AtomicU32::default(),
            ears: Ears::default(),
            far: Far::default(),
            saves: Saves::default(),
            status: Mutex::default(),
            caller: Mutex::new(Caller::new(read::<Kept>(&folder, NOTICES))),
            choices: Mutex::new(read(&folder, CHOICES)),
            menus: Mutex::default(),
            book: Mutex::new(Book { later: windows.windows, ..Book::default() }),
            panel_closed: Mutex::default(),
            panel_over: Mutex::default(),
            enrols: Mutex::default(),
            leaves: Mutex::default(),
            quietly: AtomicBool::default(),
            tick: Mutex::default(),
            windows_changed: AtomicBool::default(),
        }
    }

    pub fn log_file(&self) -> Option<PathBuf> {
        self.home.as_ref().ok().map(|home| home.join(LOG))
    }

    /// Has the service show again who it is. From then on the pages have their calls, or have none.
    /// A program that took the port in the meantime gets nothing: no page is loaded from it, and no page may call.
    pub fn prove(&self) -> bool {
        let port = held(&self.service).as_ref().map(|service| service.port);
        let good = match (port, &self.home) {
            (Some(port), Ok(home)) => probe(port, &home.join("service.key")) == Health::Up,
            _ => false,
        };
        if self.proven.swap(good, Ordering::SeqCst) && !good {
            self.say("the service is not reached, or did not show that it is the service. No page may call the app until it does");
        }
        good
    }

    pub fn say(&self, text: &str) {
        match self.log_file() {
            Some(file) => log::note(&file, text),
            None => eprintln!("desktop: {text}"),
        }
    }

    /// The clock listens at the end that this gives.
    pub fn clock(&self) -> Receiver<()> {
        let (tick, ticks) = std::sync::mpsc::channel();
        *held(&self.tick) = Some(tick);
        ticks
    }

    pub fn wake_clock(&self) {
        if let Some(tick) = held(&self.tick).as_ref() {
            let _ = tick.send(());
        }
    }

    /// Something about the windows is new. It is written a moment later, not at every point of a drag.
    pub fn windows_changed(&self) {
        if !self.windows_changed.swap(true, Ordering::SeqCst) {
            self.wake_clock();
        }
    }

    pub fn has_changed_windows(&self) -> bool {
        self.windows_changed.load(Ordering::SeqCst)
    }

    fn write<T: Serialize>(&self, name: &str, what: &T) {
        let Ok(home) = &self.home else { return };
        if let Err(e) = keep::folder(home).and_then(|folder| keep::write(&folder.join(name), what)) {
            self.say(&format!("{name} could not be written: {e}"));
        }
    }

    pub fn write_windows(&self) {
        if self.windows_changed.swap(false, Ordering::SeqCst) {
            let windows = held(&self.book).remembered();
            self.write(WINDOWS, &windows);
        }
    }

    pub fn write_choices(&self) {
        let choices = held(&self.choices).clone();
        self.write(CHOICES, &choices);
    }

    pub fn write_notices(&self) {
        // Written while it is held: two that come at once keep their order.
        self.write(NOTICES, &held(&self.caller).kept);
    }
}

/// The app's own lines, the newest last, for a person who wants to report something. They are read from the file that has nothing else
/// (`log::own`): the log also has what the service printed, which can be about a project, and can look like a line of the app. The person's own folder is written as "~".
pub fn own_lines(log_file: &Path, person: Option<&str>, most: usize) -> Vec<String> {
    let text = std::fs::read(log_file).map(|bytes| String::from_utf8_lossy(&bytes).into_owned()).unwrap_or_default();
    // "2026-03-01 14:05:09Z desktop: ", as `log::note` writes it.
    let own = |line: &&str| line.get(19..30) == Some("Z desktop: ") && line.as_bytes()[4] == b'-';
    let lines: Vec<&str> = text.lines().filter(own).collect();
    let from = lines.len().saturating_sub(most);
    let short = |line: &str| match person.filter(|person| person.len() > 1) {
        Some(person) => line.replace(person, "~"),
        None => line.to_string(),
    };
    lines[from..].iter().map(|line| short(line)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::places::Rect;

    fn window(x: f64) -> Window {
        Window { at: Rect { x, y: 0.0, width: 1000.0, height: 700.0 }, full: false, zoom: 1.0, address: String::new(), closed: false, name: String::new() }
    }

    #[test]
    fn the_windows_are_remembered_in_their_order() {
        let mut book = Book::default();
        book.open.insert("main".into(), window(1.0));
        for n in 2..=11 {
            let label = book.next_label();
            assert_eq!(label, format!("main-{n}"));
            book.open.insert(label, window(f64::from(n)));
        }
        book.open.remove("main-3");
        assert_eq!(book.next_label(), "main-12");
        book.later.push(window(99.0));
        let places: Vec<f64> = book.remembered().windows.iter().map(|window| window.at.x).collect();
        assert_eq!(places, [1.0, 2.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0, 10.0, 11.0, 99.0]);
    }

    #[test]
    fn a_first_window_that_was_closed_comes_back_only_when_it_is_alone() {
        let closed = || Window { closed: true, ..window(1.0) };
        let book = |later: Vec<Window>| Book { later, ..Book::default() };
        assert!(book(vec![closed(), window(2.0)]).first_stays_closed());
        assert!(!book(vec![closed()]).first_stays_closed());
        assert!(!book(vec![window(1.0), window(2.0)]).first_stays_closed() && !book(vec![]).first_stays_closed());
        // After a quiet start it is made already, and the others still wait.
        let mut quiet = book(vec![window(2.0)]);
        quiet.open.insert("main".into(), closed());
        assert!(quiet.first_stays_closed());
        // It is written down, and is still the first.
        assert_eq!(quiet.remembered().windows, [closed(), window(2.0)]);
    }

    /// Two windows under one name would each find the arrangement of the other.
    #[test]
    fn every_window_has_a_name_of_its_own_that_lasts() {
        let mut book = Book::default();
        let open = |book: &mut Book, had: &str| {
            let label = if book.open.is_empty() { "main".into() } else { book.next_label() };
            let (name, back) = book.name(&label, had);
            book.open.insert(label.clone(), Window { name: name.clone(), ..window(1.0) });
            (label, name, back)
        };
        assert_eq!(open(&mut book, ""), ("main".into(), "main".into(), false));
        assert_eq!(open(&mut book, ""), ("main-2".into(), "2".into(), false));
        assert_eq!(open(&mut book, "4"), ("main-3".into(), "4".into(), true));
        // Taken, or no name at all: a new one, that begins afresh.
        assert_eq!(open(&mut book, "4"), ("main-4".into(), "3".into(), false));
        assert_eq!(open(&mut book, "main"), ("main-5".into(), "5".into(), false));
        assert_eq!(open(&mut book, "\"),alert(1),(\""), ("main-6".into(), "6".into(), false));
        // A label is never used twice, a name is.
        book.open.remove("main-2");
        assert_eq!(open(&mut book, ""), ("main-7".into(), "2".into(), false));
        assert_eq!(book.name("main", "main"), ("main".into(), true));
        // One that waits until somebody shows the app keeps its name too.
        book.later.push(Window { name: "7".into(), ..window(1.0) });
        assert_eq!(book.name("main-8", "").0, "8");
    }

    #[test]
    fn what_is_kept_comes_back_at_the_next_start() {
        let home = tempfile::tempdir().expect("temp dir");
        let shell = Shell::new(Ok(home.path().into()));
        assert_eq!(*held(&shell.choices), Choices::default());
        held(&shell.book).open.insert("main".into(), window(7.0));
        shell.windows_changed();
        assert!(shell.has_changed_windows());
        shell.write_windows();
        assert!(!shell.has_changed_windows());
        held(&shell.choices).key = Some("ctrl+alt+d".into());
        shell.write_choices();
        held(&shell.caller).kept.rules.sound = true;
        shell.write_notices();
        let again = Shell::new(Ok(home.path().into()));
        assert_eq!(held(&again.book).later, [window(7.0)]);
        assert_eq!(held(&again.choices).key.as_deref(), Some("ctrl+alt+d"));
        assert!(held(&again.caller).kept.rules.sound);
    }

    #[test]
    fn whoever_takes_the_port_gets_nothing() {
        use crate::health::{key_file, proof, stand_in};
        let home = tempfile::tempdir().expect("temp dir");
        const KEY: &str = "a-key-only-the-state-folder-holds-0123456789";
        key_file(home.path(), KEY);
        let listener = std::net::TcpListener::bind(("127.0.0.1", 0)).expect("bind");
        let port = listener.local_addr().expect("address").port();
        let body = |proof: &str| format!(r#"{{"ok":true,"protocol":1,"proof":"{proof}"}}"#);
        let server = stand_in(
            listener,
            vec![Box::new(move |nonce| body(&proof(KEY, nonce))), Box::new(move |_| body(&"0".repeat(64))), Box::new(move |nonce| body(&proof(KEY, nonce)))],
        );
        let shell = Shell::new(Ok(home.path().into()));
        assert!(!shell.prove(), "nothing is known yet");
        *held(&shell.service) = Some(Service { port, token: "t".into() });
        assert!(shell.prove() && shell.proven.load(Ordering::SeqCst));
        // The service is gone and another program sits there.
        assert!(!shell.prove() && !shell.proven.load(Ordering::SeqCst));
        assert!(shell.prove() && shell.proven.load(Ordering::SeqCst));
        server.join().expect("server");
        assert!(!shell.prove() && !shell.proven.load(Ordering::SeqCst));
    }

    #[test]
    fn an_odd_choice_does_not_cost_the_others() {
        let read = |text: &str| serde_json::from_str::<Choices>(text).expect("choices");
        assert_eq!(read(r#"{"menu_bar":"yes","key":7,"told_it_goes_on":true}"#), Choices { menu_bar: true, key: None, told_it_goes_on: true });
        assert_eq!(read(r#"{"menu_bar":false,"key":"ctrl+alt+d"}"#), Choices { menu_bar: false, key: Some("ctrl+alt+d".into()), told_it_goes_on: false });
    }

    #[test]
    fn a_report_has_only_the_lines_of_the_app() {
        let dir = tempfile::tempdir().expect("temp dir");
        let file = dir.path().join("desktop.log");
        let text = "2026-03-01 14:05:09Z desktop: started the service, /Users/someone/x\nsecret project: desktop: hello there, a long line\n\
                    äääääääääääääääääääääääääääääääää\n{\"task\":\"private\"}\n2026-03-01 14:05:10Z desktop: opened the window\n";
        std::fs::write(&file, text).expect("write");
        assert_eq!(
            own_lines(&file, Some("/Users/someone"), 10),
            ["2026-03-01 14:05:09Z desktop: started the service, ~/x", "2026-03-01 14:05:10Z desktop: opened the window"]
        );
        assert_eq!(own_lines(&file, None, 1), ["2026-03-01 14:05:10Z desktop: opened the window"]);
        assert!(own_lines(&dir.path().join("none"), None, 1).is_empty());
    }
}
