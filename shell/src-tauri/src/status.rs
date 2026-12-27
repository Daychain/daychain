//! What the icon and the menu bar say. The page hands over the state of its factories; the words are made here.

use serde::{Deserialize, Serialize};

use crate::items::{is_id, Item};
use crate::words::{count, is_line};

const FACTORIES: usize = 50;

#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum State {
    Running,
    Paused,
    Stuck,
    /// Not reached now.
    Away,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Do {
    Pause,
    Continue,
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Factory {
    pub id: String,
    /// The person's own name for it.
    pub name: String,
    pub state: State,
    /// What waits on this person.
    pub waiting: u32,
    /// Agents at work.
    pub working: u32,
    /// It runs on this computer.
    pub here: bool,
    /// The button this person may press now. Null: none.
    #[serde(deserialize_with = "crate::notices::given")]
    pub may: Option<Do>,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Status {
    pub factories: Vec<Factory>,
}

/// One line of the menu that hangs from the menu bar.
#[derive(Clone, Debug, PartialEq)]
pub enum Line {
    /// Words to read.
    Says(String),
    Gap,
    Does { id: String, title: String },
    Under { title: String, lines: Vec<Line> },
}

/// What a click on a line means.
#[derive(Clone, Debug, PartialEq)]
pub enum Click {
    Open(Item),
    Tell { factory: String, does: Do },
    Show,
    Quit,
}

const SIGN: &str = "sign:";

impl Status {
    pub fn check(&self) -> Result<(), String> {
        let mut seen = std::collections::HashSet::new();
        let good = |f: &Factory| is_id(&f.id) && is_line(&f.name, 40) && f.waiting < 100_000 && f.working < 100_000;
        if self.factories.len() <= FACTORIES && self.factories.iter().all(|f| good(f) && seen.insert(&f.id)) {
            Ok(())
        } else {
            Err("Each factory needs its own id, a name of one line, and numbers.".into())
        }
    }

    pub fn name(&self, id: &str) -> Option<String> {
        self.factories.iter().find(|f| f.id == id).map(|f| f.name.clone())
    }

    /// A message carries the person's own name for the factory, so one that was never handed over cannot call anybody.
    pub fn knows(&self, id: &str) -> Result<(), String> {
        self.name(id).map(|_| ()).ok_or_else(|| "The app does not know this factory yet. Hand it over with status_show first.".into())
    }

    /// The number on the icon.
    pub fn waiting(&self) -> u32 {
        self.factories.iter().map(|f| f.waiting).sum()
    }

    /// Agents that stop when the factory on this computer is stopped.
    pub fn working_here(&self) -> u32 {
        self.factories.iter().filter(|f| f.here).map(|f| f.working).sum()
    }

    /// Beside the mark in the menu bar: the number that waits, or the one word that matters more than none.
    pub fn sign(&self) -> String {
        let any = |state: State| self.factories.iter().any(|f| f.state == state);
        match self.waiting() {
            0 if any(State::Stuck) => "Stuck".into(),
            0 if any(State::Paused) && !any(State::Running) => "Paused".into(),
            0 => String::new(),
            n => n.to_string(),
        }
    }

    /// The same as a sentence, for the tooltip and for VoiceOver.
    pub fn says(&self) -> String {
        if self.factories.is_empty() {
            return "Daychain".into();
        }
        let lines: Vec<String> = self.factories.iter().map(|f| format!("{}: {}", f.name, f.says())).collect();
        lines.join("\n")
    }

    pub fn menu(&self) -> Vec<Line> {
        let does = |id: String, title: &str| Line::Does { id, title: title.into() };
        let mut lines = Vec::new();
        for f in &self.factories {
            let mut own = vec![does(format!("{SIGN}open:{}", f.id), "Open")];
            match f.may {
                Some(Do::Pause) => own.push(does(format!("{SIGN}pause:{}", f.id), "Pause")),
                Some(Do::Continue) => own.push(does(format!("{SIGN}continue:{}", f.id), "Continue")),
                None => {}
            }
            if self.factories.len() == 1 {
                lines.push(Line::Says(f.name.clone()));
                lines.push(Line::Says(f.says()));
                lines.extend(own.into_iter().skip(1));
            } else {
                lines.push(Line::Under { title: format!("{}: {}", f.name, f.says()), lines: own });
            }
        }
        if !lines.is_empty() {
            lines.push(Line::Gap);
        }
        if self.waiting() > 0 {
            lines.push(does(format!("{SIGN}home"), "Show What Waits for You"));
        }
        lines.push(does(format!("{SIGN}show"), "Open Daychain"));
        lines.push(Line::Gap);
        lines.push(does(format!("{SIGN}quit"), "Quit Daychain"));
        lines
    }

    /// Reads a click. A factory or a button that is gone since the menu was drawn does nothing.
    pub fn click(&self, id: &str) -> Option<Click> {
        let does = id.strip_prefix(SIGN)?;
        let factory = |id: &str| self.factories.iter().find(|f| f.id == id);
        let tell = |id: &str, does: Do| {
            factory(id).filter(|f| f.may == Some(does)).map(|f| Click::Tell { factory: f.id.clone(), does })
        };
        match does.split_once(':') {
            None if does == "home" => Some(Click::Open(Item::HOME)),
            None if does == "show" => Some(Click::Show),
            None if does == "quit" => Some(Click::Quit),
            Some(("open", id)) => factory(id).map(|f| Click::Open(Item::factory(&f.id))),
            Some(("pause", id)) => tell(id, Do::Pause),
            Some(("continue", id)) => tell(id, Do::Continue),
            _ => None,
        }
    }

    /// After a press of Pause or Continue: the button goes until the page hands over the new state.
    pub fn pressed(&mut self, factory: &str) {
        if let Some(f) = self.factories.iter_mut().find(|f| f.id == factory) {
            f.may = None;
        }
    }
}

impl Factory {
    fn says(&self) -> String {
        let mut parts = vec![match self.state {
            State::Running if self.working > 0 => format!("{} at work", count(self.working, "agent", "agents")),
            State::Running => "Running".into(),
            State::Paused => "Paused".into(),
            State::Stuck => "Stuck".into(),
            State::Away => "Not reached now".into(),
        }];
        if self.waiting > 0 {
            parts.push(count(self.waiting, "waits for you", "wait for you"));
        }
        parts.join(", ")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn factory(id: &str, state: State, waiting: u32, working: u32, may: Option<Do>) -> Factory {
        Factory { id: id.into(), name: format!("Shop {id}"), state, waiting, working, here: id == "a", may }
    }

    #[test]
    fn the_sign_shows_the_number_or_the_word_that_matters() {
        let sign = |factories: Vec<Factory>| Status { factories }.sign();
        assert_eq!(sign(vec![]), "");
        assert_eq!(sign(vec![factory("a", State::Running, 0, 3, None)]), "");
        assert_eq!(sign(vec![factory("a", State::Running, 2, 3, None), factory("b", State::Stuck, 1, 0, None)]), "3");
        assert_eq!(sign(vec![factory("a", State::Running, 0, 3, None), factory("b", State::Stuck, 0, 0, None)]), "Stuck");
        assert_eq!(sign(vec![factory("a", State::Paused, 0, 0, None)]), "Paused");
        // One of two is paused: the other works, so there is nothing to say.
        assert_eq!(sign(vec![factory("a", State::Paused, 0, 0, None), factory("b", State::Running, 0, 1, None)]), "");
    }

    #[test]
    fn a_factory_that_was_not_handed_over_is_not_known() {
        let status = Status { factories: vec![factory("a", State::Running, 0, 0, None)] };
        assert_eq!(status.knows("a"), Ok(()));
        assert!(status.knows("b").is_err());
        assert!(Status::default().knows("a").is_err());
    }

    #[test]
    fn one_factory_has_its_button_at_the_top() {
        let status = Status { factories: vec![factory("a", State::Running, 1, 3, Some(Do::Pause))] };
        assert_eq!(
            status.menu(),
            vec![
                Line::Says("Shop a".into()),
                Line::Says("3 agents at work, 1 waits for you".into()),
                Line::Does { id: "sign:pause:a".into(), title: "Pause".into() },
                Line::Gap,
                Line::Does { id: "sign:home".into(), title: "Show What Waits for You".into() },
                Line::Does { id: "sign:show".into(), title: "Open Daychain".into() },
                Line::Gap,
                Line::Does { id: "sign:quit".into(), title: "Quit Daychain".into() },
            ]
        );
    }

    #[test]
    fn every_line_of_the_menu_means_something() {
        let factories = vec![factory("a", State::Paused, 1, 0, Some(Do::Continue)), factory("b", State::Away, 0, 0, None)];
        let status = Status { factories };
        fn ids(lines: &[Line], into: &mut Vec<String>) {
            for line in lines {
                match line {
                    Line::Does { id, .. } => into.push(id.clone()),
                    Line::Under { lines, .. } => ids(lines, into),
                    _ => {}
                }
            }
        }
        let mut all = Vec::new();
        ids(&status.menu(), &mut all);
        assert_eq!(all, ["sign:open:a", "sign:continue:a", "sign:open:b", "sign:home", "sign:show", "sign:quit"]);
        assert!(all.iter().all(|id| status.click(id).is_some()));
        assert_eq!(status.click("sign:open:b"), Some(Click::Open(Item::factory("b"))));
        assert_eq!(status.click("sign:continue:a"), Some(Click::Tell { factory: "a".into(), does: Do::Continue }));
    }

    #[test]
    fn a_press_that_no_longer_fits_does_nothing() {
        let mut status = Status { factories: vec![factory("a", State::Running, 0, 1, Some(Do::Pause))] };
        for id in ["sign:continue:a", "sign:pause:gone", "sign:open:gone", "sign:answer:a", "pause:a", "sign:", ""] {
            assert_eq!(status.click(id), None, "{id}");
        }
        assert!(status.click("sign:pause:a").is_some());
        // Pressed once: not again before the page says how it is now.
        status.pressed("a");
        assert_eq!(status.click("sign:pause:a"), None);
    }

    #[test]
    fn numbers_are_added_over_all_factories() {
        let status = Status { factories: vec![factory("a", State::Running, 2, 3, None), factory("b", State::Running, 5, 7, None)] };
        assert_eq!((status.waiting(), status.working_here()), (7, 3));
        assert_eq!(status.says(), "Shop a: 3 agents at work, 2 wait for you\nShop b: 7 agents at work, 5 wait for you");
    }

    #[test]
    fn a_status_has_a_fixed_form() {
        let read = |text: &str| serde_json::from_str::<Status>(text).ok().filter(|status| status.check().is_ok());
        let one = r#"{"id":"a","name":"Shop","state":"running","waiting":0,"working":1,"here":true,"may":"pause"}"#;
        assert!(read(&format!(r#"{{"factories":[{one}]}}"#)).is_some());
        for bad in [
            format!(r#"{{"factories":[{one},{one}]}}"#),
            format!(r#"{{"factories":[{}]}}"#, one.replace("Shop", "Shop\\nQuit")),
            format!(r#"{{"factories":[{}]}}"#, one.replace("running", "great")),
            format!(r#"{{"factories":[{}]}}"#, one.replace("\"pause\"", "\"approve\"")),
            format!(r#"{{"factories":[{}]}}"#, one.replace("\"waiting\":0", "\"waiting\":-1")),
            format!(r#"{{"factories":[{one}],"usd":12}}"#),
        ] {
            assert!(read(&bad).is_none(), "{bad}");
        }
    }
}
