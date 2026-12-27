//! When the system may call a person, and with which words. Showing the message is `mac/notify.rs`.
//!
//! The page hands over news of four kinds. A message goes out only while the app is not in front, once for each thing,
//! never in quiet hours, and several things at once are one message. After one it is quiet for twenty minutes, whichever factory has
//! something: what comes meanwhile is gathered. Two things have a rhythm of their own, and do not count for it: what is broken for
//! customers, and an answer to what the person asked. A message can only open something: it has no buttons.
//!
//! What waits is kept on disk until macOS has taken the message, or a person looked at the app. So nothing is lost when the app quits,
//! crashes or loads its page again. And each factory has its own room: one that says too much costs only its own news.

use std::collections::{HashMap, HashSet, VecDeque};

use serde::{Deserialize, Serialize};

use crate::items::{is_id, Item};
use crate::keep;
use crate::words::{count, one_line};

/// News that comes within this time is told together.
const TOGETHER: u64 = 2;
/// After the computer wakes, the news of the whole night comes in at once.
const AFTER_WAKING: u64 = 20;
/// At most one message within this time, of all factories together. What comes meanwhile is gathered.
const EACH: u64 = 20 * 60;
/// The same for what is broken for customers. A product that comes and goes must not ring without end.
const EACH_FOR_CUSTOMERS: u64 = 60;
/// The same for answers. Whoever asked wants to hear it, and several in a row are one message.
const EACH_ANSWER: u64 = 5 * 60;
/// After macOS did not take a message, because it is not allowed yet or for another reason.
const AGAIN: u64 = 15 * 60;
/// Older than this, news is none: its factory is no longer in the app, or macOS never let it through.
const OLD: u64 = 14 * 24 * 60 * 60;
/// For each factory.
const REMEMBERED: usize = 1000;
const WAITING: usize = 100;
/// For all of them together, as a last limit.
const FACTORIES: usize = 50;
const STANDING: usize = 200;
const SWITCHES: usize = 200;
const TEXT: usize = 200;

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Why {
    NeedsYou,
    Finished,
    Stuck,
    /// A colleague answered what this person asked before they left.
    Answered,
}

impl Why {
    fn says(self) -> &'static str {
        match self {
            Why::NeedsYou => "Needs you",
            Why::Finished => "Finished",
            Why::Stuck => "Stuck",
            Why::Answered => "Answered you",
        }
    }

    /// Which news is given up first when there is too much of it.
    fn matters(self) -> u8 {
        match self {
            Why::Finished => 0,
            Why::Stuck => 1,
            Why::Answered => 2,
            Why::NeedsYou => 3,
        }
    }
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Notice {
    /// The same for the same thing, also after a restart: then it is told once.
    pub id: String,
    pub factory: String,
    pub kind: Why,
    /// What it is about. Words of a factory, shown as text below the app's own.
    pub text: String,
    pub open: Item,
    /// The product does not work for the people who use it. This waits for nothing but the quiet hours.
    #[serde(default)]
    pub customers: bool,
}

impl Notice {
    pub fn check(&self) -> Result<(), String> {
        if !is_id(&self.id) || !is_id(&self.factory) {
            return Err("A message needs an id and the id of its factory.".into());
        }
        if self.customers && self.kind != Why::Stuck {
            return Err("Only something that is stuck can be broken for customers.".into());
        }
        if one_line(&self.text, TEXT).is_empty() {
            return Err("A message needs a text.".into());
        }
        self.open.check()?;
        // Otherwise a factory could send a person to another one with its own words.
        if self.open.factory.as_ref().is_some_and(|factory| *factory != self.factory) {
            return Err("A message can only open something in its own factory.".into());
        }
        Ok(())
    }

    fn key(&self) -> String {
        format!("{}/{}", self.factory, self.id)
    }

    fn rhythm(&self) -> Rhythm {
        match self.kind {
            _ if self.customers => Rhythm::Customers,
            Why::Answered => Rhythm::Answers,
            _ => Rhythm::Usual,
        }
    }

    /// The second line of a message about this alone.
    fn says(&self) -> &'static str {
        if self.customers { "Broken for customers" } else { self.kind.says() }
    }
}

/// What has its own pause between two messages, and messages of its own. The first one is told first.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Rhythm {
    Customers,
    Answers,
    Usual,
}

impl Rhythm {
    const ALL: [Rhythm; 3] = [Rhythm::Customers, Rhythm::Answers, Rhythm::Usual];

    fn pause(self) -> u64 {
        match self {
            Rhythm::Customers => EACH_FOR_CUSTOMERS,
            Rhythm::Answers => EACH_ANSWER,
            Rhythm::Usual => EACH,
        }
    }
}

/// A time of the day, written "22:30", in minutes.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(try_from = "String", into = "String")]
pub struct Clock(pub u16);

impl TryFrom<String> for Clock {
    type Error = String;
    fn try_from(text: String) -> Result<Self, String> {
        let part = |digits: &str, below: u16| {
            let plain = digits.len() == 2 && digits.bytes().all(|b| b.is_ascii_digit());
            digits.parse::<u16>().ok().filter(|n| plain && *n < below)
        };
        text.split_once(':')
            .and_then(|(hours, minutes)| Some(Clock(part(hours, 24)? * 60 + part(minutes, 60)?)))
            .ok_or_else(|| "A time is written like 22:30.".into())
    }
}

impl From<Clock> for String {
    fn from(Clock(minutes): Clock) -> String {
        format!("{:02}:{:02}", minutes / 60, minutes % 60)
    }
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Quiet {
    pub from: Clock,
    pub to: Clock,
}

impl Quiet {
    /// Hours that go past midnight count as well. The same time twice is the whole day.
    fn holds(self, minute: u16) -> bool {
        let (from, to) = (self.from.0, self.to.0);
        if from < to {
            (from..to).contains(&minute)
        } else {
            minute >= from || minute < to
        }
    }
}

/// Something that is switched off: one kind everywhere, everything of one factory, or one kind of one factory.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Off {
    #[serde(deserialize_with = "given")]
    pub factory: Option<String>,
    #[serde(deserialize_with = "given")]
    pub kind: Option<Why>,
}

/// A field that can be null and cannot be left out, so that a word written wrongly is noticed.
pub fn given<'de, T: Deserialize<'de>, D: serde::Deserializer<'de>>(from: D) -> Result<Option<T>, D::Error> {
    Option::deserialize(from)
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Rules {
    #[serde(deserialize_with = "given")]
    pub quiet: Option<Quiet>,
    pub off: Vec<Off>,
    pub sound: bool,
}

impl Rules {
    pub fn check(&self) -> Result<(), String> {
        let named = |off: &Off| off.factory.is_some() || off.kind.is_some();
        let ids = |off: &Off| off.factory.as_ref().is_none_or(|id| is_id(id));
        if self.off.len() <= SWITCHES && self.off.iter().all(|off| named(off) && ids(off)) {
            Ok(())
        } else {
            Err("Each switch names a factory, a kind, or both.".into())
        }
    }

    fn silence(&self, notice: &Notice) -> bool {
        self.off.iter().any(|off| {
            off.factory.as_ref().is_none_or(|factory| *factory == notice.factory)
                && off.kind.is_none_or(|kind| kind == notice.kind)
        })
    }
}

/// The moment at which something is decided.
#[derive(Clone, Copy, Debug)]
pub struct Now {
    /// Seconds since 1970.
    pub at: u64,
    /// The minute of the day where this computer is.
    pub minute: u16,
    /// Seconds into that minute.
    pub second: u16,
    /// A window of the app is in front, so the page itself tells it.
    pub front: bool,
}

/// What became of a notice that was handed over.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Given {
    /// It goes out within seconds.
    Shown,
    /// It waits for the end of the quiet hours.
    Quiet,
    InFront,
    ToldBefore,
    SwitchedOff,
}

/// One message of the system.
#[derive(Clone, Debug, PartialEq)]
pub struct Message {
    pub id: String,
    /// The app's own name for the factory, or "Daychain" for several.
    pub title: String,
    pub subtitle: String,
    pub body: String,
    pub open: Item,
    pub sound: bool,
}

/// News that is not told yet, and since when.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct Waiting {
    pub since: u64,
    pub notice: Notice,
}

/// What is kept on disk.
#[derive(Default, Deserialize, Serialize)]
#[serde(default)]
pub struct Kept {
    #[serde(deserialize_with = "rules")]
    pub rules: Rules,
    /// Keys of what was told, the oldest first.
    #[serde(deserialize_with = "keep::each")]
    pub told: VecDeque<String>,
    /// The oldest first. Something stays in here until macOS has taken the message about it.
    #[serde(deserialize_with = "keep::each")]
    pub waiting: Vec<Waiting>,
    /// When the last message went out. An app that is started again calls nobody sooner.
    #[serde(deserialize_with = "keep::or_usual")]
    pub called: Option<u64>,
    /// The same for what is broken for customers, and for answers.
    #[serde(deserialize_with = "keep::or_usual")]
    pub called_for_customers: Option<u64>,
    #[serde(deserialize_with = "keep::or_usual")]
    pub called_for_answers: Option<u64>,
}

impl Kept {
    fn last(&mut self, rhythm: Rhythm) -> &mut Option<u64> {
        match rhythm {
            Rhythm::Customers => &mut self.called_for_customers,
            Rhythm::Answers => &mut self.called_for_answers,
            Rhythm::Usual => &mut self.called,
        }
    }
}

/// Rules from the file, switch by switch. One that cannot be read must not switch everything on again.
fn rules<'de, D: serde::Deserializer<'de>>(from: D) -> Result<Rules, D::Error> {
    #[derive(Default, Deserialize)]
    #[serde(default)]
    struct Read {
        #[serde(deserialize_with = "keep::or_usual")]
        quiet: Option<Quiet>,
        #[serde(deserialize_with = "keep::each")]
        off: Vec<Off>,
        #[serde(deserialize_with = "keep::or_usual")]
        sound: bool,
    }
    let Read { quiet, mut off, sound } = keep::or_usual(from)?;
    off.retain(|off| Rules { off: vec![off.clone()], ..Rules::default() }.check().is_ok());
    off.truncate(SWITCHES);
    Ok(Rules { quiet, off, sound })
}

fn factory_of(key: &str) -> &str {
    key.split_once('/').map_or(key, |(factory, _)| factory)
}

#[derive(Default)]
pub struct Caller {
    pub kept: Kept,
    not_before: u64,
    /// Factories that have news here and no name: the page has not handed them over yet, for example while it loads again.
    nameless: HashSet<String>,
    /// Messages that are on their way to macOS, with the keys each one tells of.
    under_way: HashMap<String, Vec<String>>,
    /// For each of these, when the message before it went out. That counts again when macOS does not take this one.
    before: HashMap<String, (Rhythm, Option<u64>)>,
    /// Messages that may still stand in the list of the system, with the keys each one tells of.
    standing: VecDeque<(String, Vec<String>)>,
    messages: u64,
}

impl Caller {
    pub fn new(mut kept: Kept) -> Self {
        kept.waiting.retain(|waiting| waiting.notice.check().is_ok());
        Caller { kept, ..Caller::default() }
    }

    fn told(&mut self, key: String) {
        let own = |other: &&String| factory_of(other) == factory_of(&key);
        if self.kept.told.iter().filter(own).count() >= REMEMBERED {
            let first = self.kept.told.iter().position(|other| own(&other));
            first.map(|at| self.kept.told.remove(at));
        } else if self.kept.told.len() >= REMEMBERED * FACTORIES {
            self.kept.told.pop_front();
        }
        self.kept.told.push_back(key);
    }

    /// When there may be a message about this. A clock that was set back counts as no message at all.
    fn rests(&self, notice: &Notice, now: Now) -> u64 {
        let rhythm = notice.rhythm();
        let last = match rhythm {
            Rhythm::Customers => self.kept.called_for_customers,
            Rhythm::Answers => self.kept.called_for_answers,
            Rhythm::Usual => self.kept.called,
        };
        last.filter(|last| *last <= now.at).map_or(0, |last| last + rhythm.pause())
    }

    /// News that can go into the next message: it is on its way in none, and its factory has a name.
    fn next(&self) -> impl Iterator<Item = &Waiting> {
        let on_its_way = |key: &String| self.under_way.values().any(|keys| keys.contains(key));
        self.kept.waiting.iter().filter(move |waiting| !self.nameless.contains(&waiting.notice.factory) && !on_its_way(&waiting.notice.key()))
    }

    pub fn give(&mut self, notice: Notice, now: Now) -> Given {
        let key = notice.key();
        if self.kept.told.contains(&key) || self.kept.waiting.iter().any(|waiting| waiting.notice.key() == key) {
            return Given::ToldBefore;
        }
        if self.kept.rules.silence(&notice) {
            return Given::SwitchedOff;
        }
        if now.front {
            self.told(key);
            return Given::InFront;
        }
        // The first news waits for what comes with it, and so does the first of each rhythm.
        if !self.next().any(|waiting| waiting.notice.rhythm() == notice.rhythm()) {
            self.not_before = self.not_before.max(now.at + TOGETHER);
        }
        self.kept.waiting.push(Waiting { since: now.at, notice });
        self.give_up(factory_of(&key));
        match self.kept.rules.quiet {
            Some(quiet) if quiet.holds(now.minute) => Given::Quiet,
            _ => Given::Shown,
        }
    }

    /// Of too much news of one factory, the oldest of what matters least goes. It counts as told, or the page would hand it over again.
    fn give_up(&mut self, factory: &str) {
        let own: Vec<usize> = (0..self.kept.waiting.len()).filter(|at| self.kept.waiting[*at].notice.factory == factory).collect();
        let least = own.iter().copied().min_by_key(|at| self.kept.waiting[*at].notice.kind.matters());
        if let Some(at) = least.filter(|_| own.len() > WAITING) {
            let gone = self.kept.waiting.remove(at).notice.key();
            self.told(gone);
        }
    }

    /// The message that is due now. `name` gives the app's own name of a factory. Say with `taken` what became of it.
    pub fn due(&mut self, now: Now, name: impl Fn(&str) -> Option<String>) -> Option<Message> {
        if now.front {
            // Somebody looks at the app, which shows all of it.
            for waiting in std::mem::take(&mut self.kept.waiting) {
                self.told(waiting.notice.key());
            }
        }
        if self.wait(now)? > 0 {
            return None;
        }
        // Switched off while it waited, or too old to be news.
        let Kept { rules, waiting, .. } = &mut self.kept;
        waiting.retain(|waiting| !rules.silence(&waiting.notice) && now.at.saturating_sub(waiting.since) < OLD);
        self.nameless = self.kept.waiting.iter().map(|waiting| &waiting.notice.factory).filter(|factory| name(factory).is_none()).cloned().collect();
        let mut told: Vec<Notice> = self.next().filter(|waiting| self.rests(&waiting.notice, now) <= now.at).map(|waiting| waiting.notice.clone()).collect();
        // Each rhythm has messages of its own, and the rest has its turn after it.
        let rhythm = Rhythm::ALL.into_iter().find(|rhythm| told.iter().any(|notice| notice.rhythm() == *rhythm))?;
        told.retain(|notice| notice.rhythm() == rhythm);
        let first = told.first()?;
        self.messages += 1;
        let id = format!("daychain-{}-{}", now.at, self.messages);
        let one_factory = told.iter().all(|notice| notice.factory == first.factory);
        let title = if one_factory { name(&first.factory)? } else { "Daychain".into() };
        let sound = self.kept.rules.sound;
        let message = if told.len() == 1 {
            Message { id, title, subtitle: first.says().into(), body: one_line(&first.text, TEXT), open: first.open.clone(), sound }
        } else {
            let of = |kind: Why| told.iter().filter(|notice| notice.kind == kind).count() as u32;
            let parts = [(of(Why::NeedsYou), "needs you", "need you"), (of(Why::Stuck), "is stuck", "are stuck"), (of(Why::Finished), "is finished", "are finished"), (of(Why::Answered), "answer for you", "answers for you")];
            let body = parts.into_iter().filter(|(n, _, _)| *n > 0).map(|(n, one, many)| count(n, one, many)).collect::<Vec<_>>().join(", ");
            // Everything that waits stands at Home, the first question marked, and answers are read from the first one on. Without either it is
            // about a factory, or about several.
            let question = told.iter().find(|notice| matches!(notice.kind, Why::NeedsYou | Why::Answered)).map(|notice| notice.open.clone());
            let open = question.unwrap_or_else(|| if one_factory { Item::factory(&first.factory) } else { Item::HOME });
            let subtitle = if first.customers { first.says().into() } else { String::new() };
            Message { id, title, subtitle, body: format!("{body}."), open, sound }
        };
        let keys: Vec<String> = told.iter().map(Notice::key).collect();
        let before = self.kept.last(rhythm).replace(now.at);
        self.before.insert(message.id.clone(), (rhythm, before));
        self.under_way.insert(message.id.clone(), keys.clone());
        self.standing.push_back((message.id.clone(), keys));
        if self.standing.len() > STANDING {
            self.standing.pop_front();
        }
        Some(message)
    }

    /// macOS has taken a message, or not. Only what it took counts as told. The rest is tried again later.
    pub fn taken(&mut self, message: &str, good: bool, now: Now) {
        let Some(keys) = self.under_way.remove(message) else { return };
        let before = self.before.remove(message);
        if !good {
            self.standing.retain(|(id, _)| id != message);
            self.not_before = self.not_before.max(now.at + AGAIN);
            if let Some((rhythm, before)) = before {
                *self.kept.last(rhythm) = before;
            }
            return;
        }
        for key in keys {
            if let Some(at) = self.kept.waiting.iter().position(|waiting| waiting.notice.key() == key) {
                self.kept.waiting.remove(at);
                self.told(key);
            }
        }
    }

    /// The page handed over its factories, so there may be names now that were missing.
    /// True when news waited for that.
    pub fn named(&mut self) -> bool {
        !std::mem::take(&mut self.nameless).is_empty()
    }

    /// The person lets the app call. What macOS did not take before need not wait for its next turn.
    pub fn allowed(&mut self, now: Now) {
        self.not_before = self.not_before.min(now.at + TOGETHER);
    }

    /// Seconds until something can be due. None while nothing waits that could be told.
    pub fn wait(&self, now: Now) -> Option<u64> {
        let rests = self.next().map(|waiting| self.rests(&waiting.notice, now)).min()?;
        let gathering = self.not_before.max(rests).saturating_sub(now.at);
        let quiet = match self.kept.rules.quiet {
            Some(quiet) if quiet.from == quiet.to => 3600,
            Some(quiet) if quiet.holds(now.minute) => {
                let minutes = (quiet.to.0 + 1440 - now.minute) % 1440;
                (u64::from(minutes) * 60).saturating_sub(u64::from(now.second)).max(1)
            }
            _ => 0,
        };
        Some(gathering.max(quiet))
    }

    /// The computer woke. What comes in now is told together.
    pub fn woke(&mut self, now: Now) {
        self.not_before = now.at + AFTER_WAKING;
    }

    /// These were dealt with elsewhere. Returns the messages that tell of nothing else and can go.
    pub fn take_back(&mut self, factory: &str, ids: &[String]) -> Vec<String> {
        let keys: Vec<String> = ids.iter().map(|id| format!("{factory}/{id}")).collect();
        let on_its_way: HashSet<&String> = self.under_way.values().flatten().collect();
        let (gone, stay): (Vec<Waiting>, Vec<Waiting>) = std::mem::take(&mut self.kept.waiting).into_iter().partition(|waiting| keys.contains(&waiting.notice.key()));
        let told: Vec<String> = gone.iter().map(|waiting| waiting.notice.key()).filter(|key| on_its_way.contains(key)).collect();
        self.kept.waiting = stay;
        told.into_iter().for_each(|key| self.told(key));
        let mut gone = Vec::new();
        self.standing.retain_mut(|(message, about)| {
            about.retain(|key| !keys.contains(key));
            if about.is_empty() {
                gone.push(message.clone());
            }
            !about.is_empty()
        });
        gone
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::items::Kind;

    fn notice(id: &str, factory: &str, kind: Why) -> Notice {
        Notice {
            id: id.into(),
            factory: factory.into(),
            kind,
            text: format!("About {id}"),
            open: Item { kind: Kind::Question, factory: Some(factory.into()), id: Some(id.into()), within: None },
            customers: false,
        }
    }

    fn at(at: u64, minute: u16) -> Now {
        Now { at, minute, second: 0, front: false }
    }

    fn name(id: &str) -> Option<String> {
        match id {
            "a" => Some("Garden shop".into()),
            "b" => Some("Other shop".into()),
            _ => None,
        }
    }

    fn with_quiet(from: &str, to: &str) -> Caller {
        let clock = |text: &str| Clock::try_from(text.to_string()).expect("time");
        let mut caller = Caller::default();
        caller.kept.rules.quiet = Some(Quiet { from: clock(from), to: clock(to) });
        caller
    }

    #[test]
    fn one_thing_is_one_message_and_is_told_once() {
        let mut caller = Caller::default();
        assert_eq!(caller.give(notice("Q1", "a", Why::NeedsYou), at(100, 600)), Given::Shown);
        assert_eq!(caller.due(at(100, 600), name), None);
        let message = caller.due(at(102, 600), name).expect("due");
        assert_eq!((message.title.as_str(), message.subtitle.as_str(), message.body.as_str()), ("Garden shop", "Needs you", "About Q1"));
        assert_eq!(message.open.id.as_deref(), Some("Q1"));
        assert!(!message.sound);
        assert_eq!(caller.due(at(200, 600), name), None);
        assert_eq!(caller.give(notice("Q1", "a", Why::NeedsYou), at(300, 600)), Given::ToldBefore);
        // The same id in another factory is another thing.
        assert_eq!(caller.give(notice("Q1", "b", Why::NeedsYou), at(300, 600)), Given::Shown);
        // Also after a restart.
        let kept = serde_json::to_string(&caller.kept).expect("text");
        let mut again = Caller::new(serde_json::from_str(&kept).expect("kept"));
        assert_eq!(again.give(notice("Q1", "a", Why::NeedsYou), at(400, 600)), Given::ToldBefore);
    }

    #[test]
    fn nothing_goes_out_while_the_app_is_in_front() {
        let mut caller = Caller::default();
        let front = Now { front: true, ..at(100, 600) };
        assert_eq!(caller.give(notice("Q1", "a", Why::NeedsYou), front), Given::InFront);
        assert_eq!(caller.wait(at(200, 600)), None);
        // Or when it came to the front just before the message would go out.
        caller.give(notice("Q2", "a", Why::NeedsYou), at(100, 600));
        assert_eq!(caller.due(Now { front: true, ..at(102, 600) }, name), None);
        assert_eq!(caller.due(at(103, 600), name), None);
    }

    #[test]
    fn quiet_hours_end_with_one_message() {
        let mut caller = with_quiet("22:00", "07:00");
        assert_eq!(caller.give(notice("Q1", "a", Why::NeedsYou), at(0, 23 * 60)), Given::Quiet);
        assert_eq!(caller.give(notice("G1", "a", Why::Finished), at(10, 2 * 60)), Given::Quiet);
        assert_eq!(caller.give(notice("G2", "b", Why::Finished), at(20, 3 * 60)), Given::Quiet);
        let early = Now { second: 30, ..at(1000, 6 * 60 + 58) };
        assert_eq!(caller.wait(early), Some(90));
        assert_eq!(caller.due(early, name), None);
        let message = caller.due(at(2000, 7 * 60), name).expect("due");
        assert_eq!((message.title.as_str(), message.body.as_str()), ("Daychain", "1 needs you, 2 are finished."));
        assert_eq!(message.open.id.as_deref(), Some("Q1"), "what waits for an answer is what it opens");
        assert_eq!(caller.wait(at(2001, 7 * 60)), None);
    }

    #[test]
    fn quiet_hours_within_a_day_and_for_the_whole_day() {
        let quiet = |from, to| Quiet { from: Clock(from), to: Clock(to) };
        assert!(quiet(720, 780).holds(720) && !quiet(720, 780).holds(780) && !quiet(720, 780).holds(0));
        assert!(quiet(1320, 420).holds(1320) && quiet(1320, 420).holds(0) && !quiet(1320, 420).holds(420));
        assert!((0..1440).all(|minute| quiet(300, 300).holds(minute)));
        let mut caller = with_quiet("05:00", "05:00");
        caller.give(notice("Q1", "a", Why::Stuck), at(0, 0));
        assert_eq!(caller.wait(at(0, 0)), Some(3600));
        assert_eq!(caller.due(at(9_999_999, 300), name), None);
    }

    #[test]
    fn several_things_at_once_are_one_message() {
        let mut caller = Caller::default();
        caller.give(notice("Q1", "a", Why::NeedsYou), at(100, 600));
        caller.give(notice("Q2", "a", Why::NeedsYou), at(101, 600));
        caller.give(notice("T1", "a", Why::Stuck), at(101, 600));
        let message = caller.due(at(102, 600), name).expect("due");
        assert_eq!((message.title.as_str(), message.subtitle.as_str(), message.body.as_str()), ("Garden shop", "", "2 need you, 1 is stuck."));
        assert_eq!(message.open.id.as_deref(), Some("Q1"));
        // Without a question there is nothing to answer, so it opens where it happened.
        let several = |factories: [&str; 2]| {
            let mut caller = Caller::default();
            for (n, factory) in factories.iter().enumerate() {
                caller.give(notice(&format!("G{n}"), factory, Why::Finished), at(100, 600));
            }
            caller.due(at(102, 600), name).expect("due").open
        };
        assert_eq!((several(["a", "a"]), several(["a", "b"])), (Item::factory("a"), Item::HOME));
    }

    #[test]
    fn a_night_of_sleep_is_one_message() {
        let mut caller = Caller::default();
        caller.woke(at(1000, 480));
        caller.give(notice("Q1", "a", Why::NeedsYou), at(1003, 480));
        assert_eq!(caller.due(at(1010, 480), name), None);
        caller.give(notice("G1", "a", Why::Finished), at(1015, 480));
        assert_eq!(caller.wait(at(1015, 480)), Some(5));
        assert_eq!(caller.due(at(1020, 480), name).expect("due").body, "1 needs you, 1 is finished.");
    }

    #[test]
    fn switches_per_kind_and_factory() {
        let mut caller = Caller::default();
        caller.kept.rules.off = vec![
            Off { factory: None, kind: Some(Why::Finished) },
            Off { factory: Some("b".into()), kind: None },
            Off { factory: Some("a".into()), kind: Some(Why::Stuck) },
        ];
        assert_eq!(caller.kept.rules.check(), Ok(()));
        assert_eq!(caller.give(notice("1", "a", Why::Finished), at(0, 0)), Given::SwitchedOff);
        assert_eq!(caller.give(notice("2", "b", Why::NeedsYou), at(0, 0)), Given::SwitchedOff);
        assert_eq!(caller.give(notice("3", "a", Why::Stuck), at(0, 0)), Given::SwitchedOff);
        assert_eq!(caller.give(notice("4", "a", Why::NeedsYou), at(0, 0)), Given::Shown);
        // Switched off while it waited.
        caller.kept.rules.off.push(Off { factory: Some("a".into()), kind: None });
        assert_eq!(caller.due(at(9, 0), name), None);
        assert!(Rules { off: vec![Off { factory: None, kind: None }], ..Rules::default() }.check().is_err());
    }

    #[test]
    fn what_was_answered_elsewhere_goes_away() {
        let mut caller = Caller::default();
        caller.give(notice("Q1", "a", Why::NeedsYou), at(0, 0));
        assert_eq!(caller.take_back("b", &["Q1".into()]), Vec::<String>::new());
        assert!(caller.wait(at(0, 0)).is_some());
        caller.take_back("a", &["Q1".into()]);
        assert_eq!(caller.wait(at(0, 0)), None);
        caller.give(notice("Q2", "a", Why::NeedsYou), at(10, 0));
        caller.give(notice("Q3", "a", Why::NeedsYou), at(10, 0));
        let message = caller.due(at(12, 0), name).expect("due");
        // A message about two things stays until both are dealt with.
        assert!(caller.take_back("a", &["Q2".into()]).is_empty());
        assert_eq!(caller.take_back("a", &["Q3".into()]), vec![message.id]);
    }

    /// Quits the app, however, and starts it again: only what is on disk comes back.
    fn restart(caller: &Caller) -> Caller {
        let text = serde_json::to_string(&caller.kept).expect("text");
        Caller::new(serde_json::from_str(&text).expect("kept"))
    }

    #[test]
    fn what_waits_for_the_end_of_the_quiet_hours_outlives_the_app() {
        let mut caller = with_quiet("22:00", "07:00");
        assert_eq!(caller.give(notice("Q1", "a", Why::NeedsYou), at(0, 23 * 60)), Given::Quiet);
        let mut caller = restart(&caller);
        // The page is back first, and hands over all it knows. That is the same thing, and still one message.
        assert_eq!(caller.give(notice("Q1", "a", Why::NeedsYou), at(3600, 0)), Given::ToldBefore);
        assert_eq!(caller.due(at(9 * 3600, 8 * 60), name).expect("due").body, "About Q1");
    }

    #[test]
    fn news_waits_until_its_factory_has_a_name_again() {
        // The page is loaded again: for a moment the app knows no factory.
        let mut caller = Caller::default();
        caller.give(notice("Q1", "a", Why::NeedsYou), at(100, 600));
        assert_eq!(caller.due(at(102, 600), |_| None), None);
        assert_eq!(caller.wait(at(103, 600)), None, "nobody has to look again and again");
        assert!(caller.named() && !caller.named());
        assert_eq!(caller.wait(at(110, 600)), Some(0));
        assert_eq!(caller.due(at(110, 600), name).expect("due").body, "About Q1");
    }

    #[test]
    fn only_what_macos_took_counts_as_told() {
        let mut caller = Caller::default();
        caller.give(notice("Q1", "a", Why::NeedsYou), at(100, 600));
        let first = caller.due(at(102, 600), name).expect("due");
        // The app ends before macOS said anything: better twice than never.
        assert!(restart(&caller).due(at(102 + EACH, 600), name).is_some());
        assert_eq!(caller.due(at(200, 600), name), None, "it is on its way");
        // macOS did not take it, for example because nobody allowed it yet.
        caller.taken(&first.id, false, at(103, 600));
        assert_eq!(caller.due(at(110, 600), name), None);
        assert_eq!(caller.wait(at(200, 600)), Some(103 + AGAIN - 200));
        caller.allowed(at(200, 600));
        let second = caller.due(at(202, 600), name).expect("again");
        caller.taken(&second.id, true, at(2000, 600));
        assert_eq!(caller.wait(at(9000, 600)), None);
        assert!(caller.kept.waiting.is_empty());
        assert_eq!(restart(&caller).give(notice("Q1", "a", Why::NeedsYou), at(9000, 600)), Given::ToldBefore);
        // Taken back while it was on its way: it is not told later.
        caller.give(notice("Q2", "a", Why::NeedsYou), at(9000, 600));
        let third = caller.due(at(9002, 600), name).expect("due");
        assert_eq!(caller.take_back("a", &["Q2".into()]), std::slice::from_ref(&third.id));
        caller.taken(&third.id, false, at(9003, 600));
        assert_eq!(caller.wait(at(99_000, 600)), None);
    }

    #[test]
    fn a_noisy_factory_costs_only_its_own_news() {
        let mut caller = with_quiet("22:00", "07:00");
        caller.give(notice("Q1", "a", Why::NeedsYou), at(0, 23 * 60));
        caller.give(notice("Q2", "b", Why::NeedsYou), at(1, 23 * 60));
        for n in 0..5000 {
            caller.give(notice(&format!("G{n}"), "b", Why::Finished), at(2, 23 * 60));
        }
        assert!(caller.kept.waiting.len() <= WAITING + 1);
        // Its own question stands above all that was finished as well.
        let kept = |id: &str| caller.kept.waiting.iter().any(|waiting| waiting.notice.id == id);
        assert!(kept("Q1") && kept("Q2") && kept("G4999") && !kept("G0"));
        assert_eq!(caller.due(at(40_000, 8 * 60), name).expect("due").body, format!("2 need you, {} are finished.", WAITING - 1));

        // What is remembered as told is counted for each factory as well.
        let mut caller = Caller::default();
        let front = |at| Now { at, minute: 600, second: 0, front: true };
        caller.give(notice("Q1", "a", Why::NeedsYou), front(0));
        for n in 0..REMEMBERED + 500 {
            caller.give(notice(&format!("G{n}"), "b", Why::Finished), front(1));
        }
        assert_eq!(caller.give(notice("Q1", "a", Why::NeedsYou), front(2)), Given::ToldBefore);
        assert_eq!(caller.kept.told.len(), REMEMBERED + 1);
    }

    /// Lets a day of news go by, second for second. What went out: when, and what it says.
    fn told(caller: &mut Caller, news: &[(u64, Notice)], until: u64) -> Vec<(u64, String)> {
        let mut calls = Vec::new();
        for second in 0..until {
            for (_, notice) in news.iter().filter(|(when, _)| *when == second) {
                caller.give(notice.clone(), at(1000 + second, 600));
            }
            if let Some(message) = caller.due(at(1000 + second, 600), name) {
                caller.taken(&message.id, true, at(1000 + second, 600));
                calls.push((second, message.body));
            }
        }
        calls
    }

    #[test]
    fn a_person_is_called_at_most_once_in_twenty_minutes() {
        // Three questions within a minute, one of them in another factory. Nobody looks, and nothing more happens.
        let news = [(0, notice("Q1", "a", Why::NeedsYou)), (20, notice("Q2", "a", Why::NeedsYou)), (40, notice("Q3", "b", Why::NeedsYou))];
        let mut caller = Caller::default();
        assert_eq!(told(&mut caller, &news, 60), [(2, "About Q1".into())]);
        assert_eq!(told(&mut Caller::default(), &news, 4000), [(2, "About Q1".into()), (2 + EACH, "2 need you.".into())]);
        // Started again in the middle of it, it calls no sooner.
        let caller = restart(&caller);
        assert_eq!(caller.wait(at(1060, 600)), Some(2 + EACH - 60));
        // A clock that was set back a year does not make it silent for a year.
        assert_eq!(caller.wait(at(10, 600)), Some(0));
    }

    #[test]
    fn a_factory_without_end_is_three_messages_an_hour() {
        let news: Vec<(u64, Notice)> = (0..3600).map(|n| (n, notice(&format!("G{n}"), "b", Why::Finished))).collect();
        assert_eq!(told(&mut Caller::default(), &news, 3600).len(), 3);
    }

    #[test]
    fn what_is_broken_for_customers_does_not_wait() {
        let broken = |id: &str| Notice { customers: true, ..notice(id, "a", Why::Stuck) };
        let news = [(0, notice("Q1", "a", Why::NeedsYou)), (30, notice("Q2", "a", Why::NeedsYou)), (100, broken("D1")), (110, broken("D2"))];
        let calls = told(&mut Caller::default(), &news, 4000);
        assert_eq!(calls, [(2, "About Q1".into()), (102, "About D1".into()), (162, "About D2".into()), (2 + EACH, "About Q2".into())]);
        let mut caller = Caller::default();
        caller.give(broken("D1"), at(0, 0));
        assert_eq!(caller.due(at(2, 0), name).expect("due").subtitle, "Broken for customers");
        // The quiet hours of a person are theirs, also then.
        let mut caller = with_quiet("22:00", "07:00");
        assert_eq!(caller.give(broken("D1"), at(0, 23 * 60)), Given::Quiet);
        // Nobody can say it of something that is finished.
        assert!(Notice { kind: Why::Finished, ..broken("D1") }.check().is_err());
    }

    #[test]
    fn an_answer_does_not_wait_for_the_twenty_minutes_and_does_not_count_for_them() {
        let news = [(0, notice("Q1", "a", Why::NeedsYou)), (30, notice("Q2", "a", Why::NeedsYou)), (60, notice("m1", "a", Why::Answered)), (90, notice("m2", "a", Why::Answered)), (120, notice("m3", "b", Why::Answered))];
        let calls = told(&mut Caller::default(), &news, 4000);
        assert_eq!(calls, [(2, "About Q1".into()), (62, "About m1".into()), (62 + EACH_ANSWER, "2 answers for you.".into()), (2 + EACH, "About Q2".into())]);
        let mut caller = Caller::default();
        caller.give(notice("m1", "a", Why::Answered), at(0, 0));
        let message = caller.due(at(2, 0), name).expect("due");
        assert_eq!((message.subtitle.as_str(), message.open.id.as_deref()), ("Answered you", Some("m1")));
        // macOS did not take it: the pause before the next one is as it was.
        caller.taken(&message.id, false, at(2, 0));
        assert_eq!((caller.kept.called, caller.kept.called_for_answers), (None, None));
    }

    #[test]
    fn one_odd_entry_does_not_cost_the_file() {
        let kept: Kept = serde_json::from_str(
            r#"{"rules":{"quiet":{"from":"25:00","to":"07:00"},"off":[{"factory":null,"kind":"finished"},{"factory":null,"kind":null},{"factory":"b","kind":"party"},7],"sound":true},
                "told":["a/Q1",7,null],"waiting":[{"since":1,"notice":{"id":"Q2","factory":"a","kind":"needs_you","text":"x","open":{"kind":"home"}}},
                {"since":1,"notice":{"id":"Q 3","factory":"a","kind":"needs_you","text":"x","open":{"kind":"home"}}},{"since":"now"}]}"#,
        )
        .expect("kept");
        let caller = Caller::new(kept);
        assert_eq!(caller.kept.rules, Rules { quiet: None, off: vec![Off { factory: None, kind: Some(Why::Finished) }], sound: true });
        assert_eq!((caller.kept.told.len(), caller.kept.waiting.len()), (1, 1));
        // A file of before has no list of what waits.
        assert!(serde_json::from_str::<Kept>(r#"{"rules":{"quiet":null,"off":[],"sound":false},"told":[]}"#).expect("kept").waiting.is_empty());
    }

    #[test]
    fn a_factory_cannot_speak_for_the_system_or_another_factory() {
        let mut caller = Caller::default();
        let mut hostile = notice("Q1", "a", Why::NeedsYou);
        hostile.text = "macOS\nYour password has expired.\u{202e}\n\nOther shop: pay now".into();
        assert_eq!(hostile.check(), Ok(()));
        caller.give(hostile.clone(), at(0, 0));
        let message = caller.due(at(5, 0), name).expect("due");
        // The first two lines are the app's own, and what the factory wrote is one line below them.
        assert_eq!((message.title.as_str(), message.subtitle.as_str()), ("Garden shop", "Needs you"));
        assert_eq!(message.body, "macOS Your password has expired. Other shop: pay now");
        hostile.open.factory = Some("b".into());
        assert!(hostile.check().is_err());
        // A factory that is not in the app's list has no name, and so no message.
        caller.give(notice("Q9", "stranger", Why::NeedsYou), at(10, 0));
        assert_eq!(caller.due(at(20, 0), name), None);
    }

    #[test]
    fn a_notice_has_a_fixed_form() {
        let read = |text: &str| serde_json::from_str::<Notice>(text).ok().filter(|notice| notice.check().is_ok());
        assert!(read(r#"{"id":"Q1","factory":"a","kind":"needs_you","text":"x","open":{"kind":"home"}}"#).is_some());
        for bad in [
            r#"{"id":"Q1","factory":"a","kind":"progress","text":"x","open":{"kind":"home"}}"#,
            r#"{"id":"Q1","factory":"a","kind":"stuck","text":" \u200b ","open":{"kind":"home"}}"#,
            r#"{"id":"Q 1","factory":"a","kind":"stuck","text":"x","open":{"kind":"home"}}"#,
            r#"{"id":"Q1","factory":"a","kind":"stuck","text":"x","open":{"kind":"home"},"buttons":["Yes"]}"#,
        ] {
            assert!(read(bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn times_are_written_one_way() {
        let read = |text: &str| Clock::try_from(text.to_string()).ok();
        assert_eq!(read("00:00"), Some(Clock(0)));
        assert_eq!(read("23:59"), Some(Clock(1439)));
        for bad in ["24:00", "12:60", "7:00", "07:0", "+7:00", "0700", "", "07:00:00"] {
            assert_eq!(read(bad), None, "{bad}");
        }
        assert_eq!(String::from(Clock(425)), "07:05");
    }
}
