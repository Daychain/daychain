//! What the app tells a page: one outlet for each window, which the page opens with `desktop_watch`.

use std::collections::HashMap;
use std::sync::{Mutex, MutexGuard, PoisonError};

use serde::Serialize;

use crate::items::Item;
use crate::status::Do;

/// What happens while a page is still loading waits for it.
const WAITING: usize = 20;

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum From {
    Notice,
    Link,
    MenuBar,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "event", rename_all = "snake_case")]
pub enum Event {
    /// Show this. A link can come from anywhere, so nothing is pressed for the person.
    Open { item: Item, from: From },
    /// An item of the page's own menu was chosen.
    Menu { id: String },
    /// Pause or Continue was pressed in the menu bar. The page asks the factory, with the person's own rights.
    Factory {
        factory: String,
        #[serde(rename = "do")]
        does: Do,
    },
    /// The computer slept for so many seconds. Everything that was open is worth asking again.
    Woke { slept: u64 },
    /// The size of the text was changed in the menu.
    Zoom { to: f64 },
    /// This window has a screen of its own now, or has it no more. Without one the three buttons of the window lie over the page.
    Full { on: bool },
    /// A choice was changed in another window.
    Choices,
}

pub type Outlet = Box<dyn Fn(&Event) -> bool + Send>;

#[derive(Default)]
struct Ear {
    outlet: Option<Outlet>,
    waiting: Vec<Event>,
}

#[derive(Default)]
pub struct Ears(Mutex<HashMap<String, Ear>>);

impl Ears {
    fn all(&self) -> MutexGuard<'_, HashMap<String, Ear>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// The page of this window listens from now on, and first hears what waited.
    pub fn listen(&self, window: &str, outlet: Outlet) {
        let mut all = self.all();
        let ear = all.entry(window.into()).or_default();
        for event in ear.waiting.drain(..) {
            outlet(&event);
        }
        ear.outlet = Some(outlet);
    }

    /// The page is being loaded again, so its outlet leads nowhere.
    pub fn deaf(&self, window: &str) {
        if let Some(ear) = self.all().get_mut(window) {
            ear.outlet = None;
        }
    }

    pub fn gone(&self, window: &str) {
        self.all().remove(window);
    }

    pub fn tell(&self, window: &str, event: Event) {
        let mut all = self.all();
        let ear = all.entry(window.into()).or_default();
        if ear.outlet.as_ref().is_some_and(|outlet| outlet(&event)) {
            return;
        }
        ear.outlet = None;
        // Only the last thing to show matters. A press on Pause must not take effect minutes later, when the page is back.
        match event {
            Event::Open { .. } => ear.waiting.retain(|waiting| !matches!(waiting, Event::Open { .. })),
            Event::Factory { .. } | Event::Menu { .. } => return,
            _ => {}
        }
        if ear.waiting.len() < WAITING {
            ear.waiting.push(event);
        }
    }

    /// For the other windows that listen now.
    pub fn tell_others(&self, window: &str, event: &Event) {
        for (_, ear) in self.all().iter().filter(|(label, _)| *label != window) {
            if let Some(outlet) = &ear.outlet {
                outlet(event);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;

    fn outlet(good: bool) -> (Outlet, Arc<Mutex<Vec<Event>>>) {
        let heard = Arc::new(Mutex::new(Vec::new()));
        let book = heard.clone();
        (
            Box::new(move |event: &Event| {
                book.lock().expect("book").push(event.clone());
                good
            }),
            heard,
        )
    }

    fn open(factory: &str) -> Event {
        Event::Open { item: Item::factory(factory), from: From::Link }
    }

    #[test]
    fn what_came_too_early_waits_for_the_page() {
        let ears = Ears::default();
        ears.tell("main", open("a"));
        ears.tell("main", open("b"));
        ears.tell("main", Event::Woke { slept: 60 });
        let (outlet, heard) = outlet(true);
        ears.listen("main", outlet);
        ears.tell("main", Event::Menu { id: "x".into() });
        // Of two things to show, the last one counts.
        assert_eq!(*heard.lock().expect("heard"), [open("b"), Event::Woke { slept: 60 }, Event::Menu { id: "x".into() }]);
    }

    #[test]
    fn a_press_never_takes_effect_later() {
        let ears = Ears::default();
        ears.tell("main", Event::Factory { factory: "a".into(), does: Do::Pause });
        let (outlet, heard) = outlet(true);
        ears.listen("main", outlet);
        assert!(heard.lock().expect("heard").is_empty());
    }

    #[test]
    fn a_page_that_loads_again_has_to_ask_again() {
        let ears = Ears::default();
        let (first, heard_first) = outlet(true);
        ears.listen("main", first);
        ears.deaf("main");
        ears.tell("main", open("a"));
        assert!(heard_first.lock().expect("heard").is_empty());
        let (second, heard) = outlet(true);
        ears.listen("main", second);
        assert_eq!(*heard.lock().expect("heard"), [open("a")]);
    }

    #[test]
    fn an_outlet_that_fails_is_given_up_and_the_event_kept() {
        let ears = Ears::default();
        let (broken, _) = outlet(false);
        ears.listen("main", broken);
        ears.tell("main", open("a"));
        let (good, heard) = outlet(true);
        ears.listen("main", good);
        assert_eq!(*heard.lock().expect("heard"), [open("a")]);
    }

    #[test]
    fn each_window_hears_its_own() {
        let ears = Ears::default();
        let ((one, heard_one), (two, heard_two)) = (outlet(true), outlet(true));
        ears.listen("main", one);
        ears.listen("main-2", two);
        ears.tell("main-2", Event::Zoom { to: 1.5 });
        ears.tell_others("main-2", &Event::Choices);
        assert_eq!(*heard_one.lock().expect("heard"), [Event::Choices]);
        assert_eq!(*heard_two.lock().expect("heard"), [Event::Zoom { to: 1.5 }]);
    }

    #[test]
    fn an_event_is_written_as_the_page_reads_it() {
        let text = |event: Event| serde_json::to_value(event).expect("json");
        assert_eq!(text(open("a")), serde_json::json!({ "event": "open", "item": { "kind": "factory", "factory": "a", "id": null, "in": null }, "from": "link" }));
        assert_eq!(text(Event::Factory { factory: "a".into(), does: Do::Continue }), serde_json::json!({ "event": "factory", "factory": "a", "do": "continue" }));
        assert_eq!(text(Event::Full { on: true }), serde_json::json!({ "event": "full", "on": true }));
        assert_eq!(text(Event::Choices), serde_json::json!({ "event": "choices" }));
    }
}
