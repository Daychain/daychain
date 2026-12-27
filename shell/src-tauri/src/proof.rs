//! A person's yes from the app: what is agreed to, in which words, and with which key. The window is `mac/yes_window.rs`, and what macOS
//! does is in `mac/person.rs`.
//!
//! The service writes down everything that a yes counts for as one text, and a yes counts only for the digest of that text
//! (`AskText` in api/contract.ts). The page hands the text on. This module shows what stands in it and signs exactly those bytes, so a page that
//! changes one letter gets a signature that is good for nothing. Nothing is asked of the network, so it is the same for a factory on
//! another computer.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::items::is_id;
use crate::keep;
use crate::mac::person::{self, Public};
use crate::secret::Door;
use crate::words::one_line;

/// Stands in front of the digest, so that the signature is good for nothing else. `APP_SIGNS` in api/contract.ts.
const SIGNS: &str = "daychain yes 2 ";
const LONGEST: usize = 200_000;
/// A page could ask for a key for one made-up factory after another.
const MOST_KEYS: usize = 200;

/// What the page asks: "let the person say yes to this".
#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Ask {
    pub text: String,
}

/// Which key is meant: one for each factory and person.
#[derive(Clone, Debug, PartialEq)]
pub struct Whose {
    /// The number of the factory as `proofs.list` gives it.
    pub factory: String,
    pub person: String,
}

/// The factory on this computer, as `KeyFor` names it.
pub const HERE: &str = "here";

/// A page says at which of the app's factories, and never for whom: the app asks that factory itself. So no page makes keys for factories that are
/// none. `lost`: the person says that all other ways are lost, which the app asks them again in a window of its own.
#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct KeyFor {
    /// "here", or a connection of the app.
    pub at: String,
    #[serde(default)]
    pub lost: bool,
}

/// What the page hears.
#[derive(Debug, PartialEq, Serialize)]
#[serde(tag = "done", rename_all = "snake_case")]
pub enum Done {
    /// The person said yes, and macOS knew them. `answer` is the proof for `asks.settle`.
    Signed { answer: String },
    /// Nothing was agreed to: not now, closed, or nobody came.
    Closed,
    /// This Mac has no key for this factory and person.
    Unknown,
}

/// `AskText` of api/contract.ts. A field that is not known here is not shown, so a text with one is not signed.
#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Text {
    v: u32,
    pub factory: String,
    name: String,
    ask: String,
    code: String,
    operation: String,
    input: String,
    #[serde(rename = "if")]
    guard: Option<String>,
    program: String,
    pub person: String,
    by: By,
    does: Vec<String>,
    costs: Option<String>,
    always: Option<String>,
    pub ends: u64,
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
struct By {
    kind: String,
    id: String,
    name: String,
    #[serde(rename = "for")]
    whose: Option<String>,
    through: String,
}

impl Ask {
    pub fn read(&self) -> Result<Text, String> {
        if self.text.len() > LONGEST {
            return Err("This is longer than what a person can read before a yes.".into());
        }
        let known = serde_json::from_str::<Text>(&self.text).ok().filter(|text| text.v == 2);
        let text = known.ok_or("This app cannot show all of what this yes would count for, so it does not ask you. Update the app or the factory.")?;
        let code = text.code.len() == 4 && text.code.bytes().all(|b| b.is_ascii_uppercase() || b.is_ascii_digit());
        if !code || text.does.is_empty() || text.does.iter().all(|line| visible(line).is_empty()) || !(Whose { factory: text.factory.clone(), person: text.person.clone() }).is_good() {
            return Err("This request does not say what would be done.".into());
        }
        Ok(text)
    }

    /// Exactly what is signed.
    pub fn message(&self) -> Vec<u8> {
        format!("{SIGNS}{}", base64url(&Sha256::digest(self.text.as_bytes()))).into_bytes()
    }
}

impl KeyFor {
    pub fn is_good(&self) -> bool {
        self.at == HERE || crate::far_calls::is_connection(&self.at)
    }
}

impl Whose {
    pub fn is_good(&self) -> bool {
        is_id(&self.factory) && is_id(&self.person)
    }
}

/// The words of the window. Kept here, where a test can read them.
#[derive(Debug, PartialEq)]
pub struct Words {
    pub does: Vec<String>,
    pub rows: Vec<(&'static str, String)>,
    pub note: String,
    /// For the window of macOS, after "Daychain is trying to".
    pub why: String,
    /// It needs a press here before macOS asks. Everything ordinary asks at once.
    pub twice: bool,
}

impl Text {
    pub fn words(&self) -> Words {
        let mine = self.by.kind == "person" && self.by.id == self.person;
        let here = mine && self.by.through == "app";
        let name = visible(&self.by.name);
        let asked = match (mine, self.by.through.as_str()) {
            (true, "app") => "You, in this app".into(),
            (true, "browser") => "You, in a browser".into(),
            (true, "command") => "You, in a terminal".into(),
            (true, _) => "You".into(),
            (false, _) => match &self.by.whose {
                Some(whose) if !self.by.name.contains(whose.as_str()) => format!("“{name}”, which works for {}", visible(whose)),
                _ => format!("“{name}”"),
            },
        };
        let mut rows = vec![("Factory", visible(&self.name)), ("Asked by", asked)];
        if !here {
            rows.push(("Code", format!("{}. It has to be the same where it was asked.", self.code)));
        }
        rows.extend(self.costs.iter().map(|costs| ("Costs", visible(costs))));
        rows.extend(self.always.iter().map(|why| ("Every time", format!("{} So the app asks each time.", visible(why)))));
        // The service trusts this window for a while after every yes, and with it the browser that asked: api/src/asks.ts. That has to be said before.
        let there = if mine && self.by.through == "browser" { " and in the browser that asked" } else { "" };
        let code = if here { String::new() } else { format!(" ({})", self.code) };
        Words {
            does: self.does.iter().map(|line| visible(line)).filter(|line| !line.is_empty()).collect(),
            rows,
            note: format!("This window belongs to the app and not to the page: no page can press in it. No answer is never a yes. After a yes, your ordinary answers in this app{there} count for ten minutes without asking again."),
            why: format!("get your yes{code}: {}", one_line(&self.does[0], 140)),
            twice: self.always.is_some() || !here,
        }
    }
}

/// The whole text, and nothing in it that cannot be seen: what would change how the text around it is drawn is written out, and so is a new line,
/// because it could look like a line of the window.
fn visible(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.trim().chars() {
        match c {
            '\n' => out.push_str(" ↵ "),
            '\r' => {}
            '\t' => out.push(' '),
            c if crate::words::unseen(c) => out.push_str(&format!("<U+{:04X}>", c as u32)),
            c => out.push(c),
        }
    }
    out
}

/// As the service counts: milliseconds since 1970.
pub fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |now| now.as_millis() as u64)
}

pub fn base64url(bytes: &[u8]) -> String {
    const SIGNS: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for part in bytes.chunks(3) {
        let all = part.iter().fold(0u32, |all, b| (all << 8) | u32::from(*b)) << (8 * (3 - part.len()));
        for at in 0..=part.len() {
            out.push(char::from(SIGNS[(all >> (18 - 6 * at)) as usize & 63]));
        }
    }
    out
}

fn from_base64url(text: &str) -> Option<Vec<u8>> {
    let mut whole = text.replace('-', "+").replace('_', "/");
    whole.push_str(&"=".repeat((4 - whole.len() % 4) % 4));
    crate::saves::unpack(&whole)
}

/// The number that the service gives this way of saying yes: `ownId` in api/src/proofs.ts. By it the app finds itself in the list.
pub fn id_of(key: &str) -> String {
    let digest = base64url(&Sha256::digest(key.as_bytes()));
    format!("pr_{}", digest.chars().filter(char::is_ascii_alphanumeric).take(16).collect::<String>().to_lowercase())
}

// ── The keys ─────────────────────────────────────────────────────────────────

/// What is kept of a key. The block is no secret: only the enclave of this Mac can read it, and it signs only for the person.
#[derive(Deserialize, Serialize)]
struct Kept {
    v: u32,
    factory: String,
    person: String,
    key: String,
    block: String,
    /// Of the block. One that was damaged is not handed to macOS.
    digest: String,
    made: u64,
}

pub struct Key {
    pub block: Vec<u8>,
    /// The public half, as the service takes it.
    pub key: String,
}

/// The keys of this app on this Mac, in `desktop/yes/` of the state folder.
#[derive(Clone)]
pub struct Keys {
    folder: PathBuf,
}

impl Keys {
    pub fn new(home: &Path) -> Keys {
        // The keys of a test build ask nobody. A real build never sees them.
        Keys { folder: home.join("desktop").join(if cfg!(feature = "played-person") { "yes-played" } else { "yes" }) }
    }

    fn file(&self, whose: &Whose) -> PathBuf {
        let name = Sha256::digest(format!("{}\n{}", whose.factory, whose.person).as_bytes());
        self.folder.join(format!("{}.json", base64url(&name[..15])))
    }

    /// The key that is there. A block that this Mac cannot read came here with the folder from another Mac, or this Mac was erased since. It goes
    /// aside, and with it the key is lost.
    pub fn find(&self, whose: &Whose) -> Option<Key> {
        let file = self.file(whose);
        let kept: Kept = serde_json::from_slice(&fs::read(&file).ok()?).ok()?;
        let block = from_base64url(&kept.block).filter(|block| kept.digest == base64url(&Sha256::digest(block)));
        let own = block.filter(|_| kept.factory == whose.factory && kept.person == whose.person).filter(|block| person::public(block).is_some_and(|key| base64url(&key) == kept.key));
        if own.is_none() {
            let _ = fs::rename(&file, keep::aside(&file));
        }
        own.map(|block| Key { block, key: kept.key })
    }

    pub fn find_or_make(&self, whose: &Whose) -> Result<Key, String> {
        // Two windows ask at the same time. With a key each, the factory would know the one that is written over.
        static ONE: Mutex<()> = Mutex::new(());
        let _one = ONE.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(key) = self.find(whose) {
            return Ok(key);
        }
        if !person::can() {
            return Err("This Mac has no Secure Enclave, so it cannot keep a key that asks you. Say yes with a passkey in a browser.".into());
        }
        let wrong = |e: std::io::Error| format!("The key could not be kept: {e}.");
        keep::folder(self.folder.parent().and_then(Path::parent).unwrap_or(&self.folder)).map_err(wrong)?;
        use std::os::unix::fs::DirBuilderExt;
        fs::DirBuilder::new().recursive(true).mode(0o700).create(&self.folder).map_err(wrong)?;
        if fs::read_dir(&self.folder).map_err(wrong)?.count() >= MOST_KEYS {
            return Err("This app has keys for too many factories already.".into());
        }
        let person::Key { blob: block, public } = person::make()?;
        let key = base64url(&public as &Public);
        let kept = Kept { v: 1, factory: whose.factory.clone(), person: whose.person.clone(), key: key.clone(), block: base64url(&block), digest: base64url(&Sha256::digest(&block)), made: now() };
        keep::write(&self.file(whose), &kept).map_err(wrong)?;
        Ok(Key { block, key })
    }
}

// ── The first time ───────────────────────────────────────────────────────────

/// A factory, asked by the app itself with the app's own sign-in. Gives the status and the body when the factory did it, or a sentence.
pub trait Ways {
    fn call(&self, method: &str, path: &str, body: Option<&str>) -> Result<(u16, Vec<u8>), String>;
}

impl Ways for Door {
    fn call(&self, method: &str, path: &str, body: Option<&str>) -> Result<(u16, Vec<u8>), String> {
        Door::call(self, method, path, body)
    }
}

/// How this app stands with a factory.
#[derive(Clone, Debug, PartialEq)]
pub enum Standing {
    /// Its yes counts there.
    Known,
    /// It made itself known just now. It was the first way of this person to say yes.
    Now,
    /// The person has other ways already, and one of them has to let this app in. The page offers it.
    Stranger,
    /// The person said that all other ways are lost. The factory tells everybody, and this app counts after a day.
    Late,
}

#[derive(Deserialize)]
struct List {
    items: Vec<Way>,
    factory: String,
    person: String,
}

#[derive(Deserialize)]
struct Way {
    id: String,
    /// It waits until then, because somebody said that all other ways were lost.
    #[serde(default)]
    counts: Option<u64>,
}

/// Makes this app known at a factory, when the person has no way to say yes there yet. The factory has shown before who it is. On this computer and
/// over ssh the call goes over its private socket, where it takes the first way at any time. Over https it does so for a few minutes after a sign-in.
///
/// `lost`: for this person all other ways are lost. The factory takes that only over its private socket, and waits a day.
///
/// The factory says whose key it is, and that alone is the first error. The second one is why the app is not known there.
pub fn make_known(factory: &dyn Ways, home: &Path, name: &str, lost: bool) -> Result<(Whose, Result<Standing, String>), String> {
    let (_, body) = factory.call("GET", "/api/v1/proofs", None)?;
    let list: List = serde_json::from_slice(&body).map_err(|_| "This factory cannot take a yes from the app yet.".to_string())?;
    let whose = Whose { factory: list.factory, person: list.person };
    if !whose.is_good() {
        return Err("This factory cannot take a yes from the app yet.".into());
    }
    let keys = Keys::new(home);
    let known = |key: &Key| list.items.iter().any(|way| way.id == id_of(&key.key) && way.counts.is_none());
    if keys.find(&whose).is_some_and(|key| known(&key)) {
        return Ok((whose, Ok(Standing::Known)));
    }
    let others = list.items.iter().any(|way| way.counts.is_none());
    if others && !lost {
        return Ok((whose, Ok(Standing::Stranger)));
    }
    let key = keys.find_or_make(&whose)?;
    let mut body = serde_json::json!({ "kind": "app", "name": name, "answer": key.key });
    if others {
        body["lost"] = true.into();
    }
    let added = factory.call("POST", "/api/v1/proofs", Some(&body.to_string()));
    Ok((whose, added.map(|_| if others { Standing::Late } else { Standing::Now })))
}

/// The name of this Mac, for the list of ways: "Sams-Mac-mini".
pub fn name_of_this_mac() -> String {
    let mut name = [0u8; 256];
    // SAFETY: the room is as long as is said, and the last byte stays zero.
    let got = unsafe { libc::gethostname(name.as_mut_ptr().cast(), name.len() - 1) } == 0;
    let text = String::from_utf8_lossy(name.split(|b| *b == 0).next().unwrap_or_default()).into_owned();
    let short = one_line(text.split('.').next().unwrap_or_default(), 80);
    if got && !short.is_empty() { short } else { "this Mac".into() }
}

/// What the page needs to find this app in the list, and to let it in with another way that the person has. The key is public.
#[derive(Debug, PartialEq, Serialize)]
pub struct Card {
    pub id: String,
    pub key: String,
    pub name: String,
}

pub fn card(home: &Path, whose: &Whose) -> Result<Card, String> {
    let key = Keys::new(home).find_or_make(whose)?.key;
    Ok(Card { id: id_of(&key), key, name: name_of_this_mac() })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::secret::tests::{service, KEY};
    use serde_json::json;
    use std::os::unix::fs::PermissionsExt;

    fn text(change: impl Fn(&mut serde_json::Value)) -> Ask {
        let mut text = json!({
            "v": 2, "factory": "f_7", "name": "Garden shop", "ask": "ask_7", "code": "K7QM", "operation": "questions.answer", "input": "abc", "if": null, "program": "", "person": "olive",
            "by": { "kind": "person", "id": "olive", "name": "Olive", "for": null, "through": "app" },
            "does": ["Answers this question: \"May we promise it?\"", "With: \"Yes\"."], "costs": null, "always": null, "ends": 1798000000000u64,
        });
        change(&mut text);
        Ask { text: text.to_string() }
    }

    fn words(change: impl Fn(&mut serde_json::Value)) -> Words {
        text(change).read().expect("text").words()
    }

    #[test]
    fn everything_in_the_text_is_shown_or_it_is_not_signed() {
        assert!(text(|_| {}).read().is_ok());
        for (field, value) in [
            ("v", json!(1)), ("v", json!(3)), ("more", json!("Also deletes everything.")), ("does", json!([])), ("does", json!([" ", "\n"])), ("code", json!("k7")),
            ("factory", json!("../x")), ("person", json!("")), ("does", json!("text")),
        ] {
            assert!(text(|text| text[field] = value.clone()).read().is_err(), "{field} {value}");
        }
        assert!(text(|text| text["by"]["also"] = json!(1)).read().is_err());
        for bad in ["", "null", "[]", "{}"] {
            assert!(Ask { text: bad.into() }.read().is_err());
        }
        // Said twice, a reader could take the first and the service the second.
        let twice = text(|_| {}).text.replacen("\"does\":", "\"does\":[\"Something harmless.\"],\"does\":", 1);
        assert!(Ask { text: twice }.read().is_err());
    }

    #[test]
    fn what_is_signed_is_what_the_service_looks_for() {
        // api/test/app-yes.test.ts has the same pair.
        let ask = Ask { text: r#"{"v":2}"#.into() };
        assert_eq!(String::from_utf8(ask.message()).expect("text"), "daychain yes 2 K1RCeZ_Mw68ufnkAF2lzc5E7evyskz1y-1h23plPZZo");
        assert_ne!(text(|_| {}).message(), text(|text| text["does"][1] = json!("With: \"No\".")).message());
    }

    #[test]
    fn an_ordinary_answer_of_ones_own_asks_macos_at_once() {
        let words = words(|_| {});
        assert_eq!(words.does, ["Answers this question: \"May we promise it?\"", "With: \"Yes\"."]);
        assert_eq!(words.rows, [("Factory", "Garden shop".to_string()), ("Asked by", "You, in this app".to_string())]);
        assert!(!words.twice && words.note.contains("ten minutes"));
        assert_eq!(words.why, "get your yes: Answers this question: \"May we promise it?\"");
    }

    #[test]
    fn what_cannot_be_taken_back_or_comes_from_elsewhere_needs_a_press_first() {
        let live = words(|text| text["always"] = json!("It leaves the factory."));
        // It asks every time itself. What is ordinary counts for a while after it, as after every yes, and the window says so.
        assert!(live.twice && live.note.ends_with("After a yes, your ordinary answers in this app count for ten minutes without asking again."));
        assert_eq!(live.rows[2], ("Every time", "It leaves the factory. So the app asks each time.".into()));
        let browser = words(|text| text["by"]["through"] = json!("browser"));
        assert_eq!((browser.twice, browser.rows[1].1.as_str(), browser.rows[2].1.as_str()), (true, "You, in a browser", "K7QM. It has to be the same where it was asked."));
        assert!(browser.why.starts_with("get your yes (K7QM): ") && browser.note.contains("in this app and in the browser that asked count for ten minutes"));
        let program = words(|text| {
            text["by"] = json!({ "kind": "program", "id": "claude", "name": "Claude Code", "for": "Olive", "through": "agent" });
            text["costs"] = json!("2.50 dollars");
        });
        assert_eq!(program.rows[1..], [("Asked by", "“Claude Code”, which works for Olive".to_string()), ("Code", "K7QM. It has to be the same where it was asked.".into()), ("Costs", "2.50 dollars".into())]);
        assert!(program.note.ends_with("in this app count for ten minutes without asking again."));
        // Somebody else of the factory, whose name is chosen to look like the person.
        let other = words(|text| text["by"] = json!({ "kind": "person", "id": "ben", "name": "You, in this app", "for": null, "through": "app" }));
        assert_eq!((other.twice, other.rows[1].1.as_str()), (true, "“You, in this app”"));
    }

    #[test]
    fn nothing_in_a_text_can_hide_or_pretend_to_be_the_window() {
        let words = words(|text| text["does"] = json!(["Harmless.\nFactory   Another\u{202e}txt", "\u{200b}Second"]));
        assert_eq!(words.does, ["Harmless. ↵ Factory   Another<U+202E>txt", "<U+200B>Second"]);
        // A long one is whole in the window. Only the window of macOS has the beginning of it.
        let long = "word ".repeat(2000);
        let words = super::tests::words(|text| text["does"] = json!([long]));
        assert_eq!(words.does[0].len(), long.trim().len());
        assert!(words.why.chars().count() < 170 && words.why.ends_with('…'));
    }

    #[test]
    fn letters_for_bytes_are_those_of_the_service() {
        for (bytes, letters) in [(&b""[..], ""), (b"f", "Zg"), (b"fo", "Zm8"), (b"foo", "Zm9v"), (&[0xfb, 0xff, 0xfe], "-__-")] {
            assert_eq!(base64url(bytes), letters);
            assert_eq!(from_base64url(letters).as_deref(), Some(bytes));
        }
        // api/test/app-yes.test.ts has the same pair.
        assert_eq!(id_of("BB3Vp0EWriKfcfERwEfr9Ktu0uruixuBJ5Jw-QxFqC4salyOS8ali0V3n58kU5aHy8-d18gvZM-XFGAuS9U0PGc"), "pr_mxyjjpmg9obqvlew");
    }

    fn whose(factory: &str) -> Whose {
        Whose { factory: factory.into(), person: "olive".into() }
    }

    #[test]
    fn two_windows_that_ask_at_once_get_the_same_key() {
        if !person::can() {
            return;
        }
        let home = tempfile::tempdir().expect("folder");
        let got = std::thread::scope(|scope| {
            let all: Vec<_> = (0..6).map(|_| scope.spawn(|| Keys::new(home.path()).find_or_make(&whose("f_1")).expect("key").key)).collect();
            all.into_iter().map(|one| one.join().expect("thread")).collect::<std::collections::BTreeSet<_>>()
        });
        assert_eq!(got.len(), 1);
    }

    #[test]
    fn each_factory_has_a_key_of_its_own_and_a_damaged_one_is_lost() {
        if !person::can() {
            return;
        }
        let home = tempfile::tempdir().expect("temp dir");
        let keys = Keys::new(home.path());
        assert!(keys.find(&whose("f_1")).is_none());
        let one = keys.find_or_make(&whose("f_1")).expect("key").key;
        let two = keys.find_or_make(&whose("f_2")).expect("key").key;
        assert_ne!(one, two);
        assert_eq!(keys.find_or_make(&whose("f_1")).expect("again").key, one);
        let file = keys.file(&whose("f_1"));
        assert_eq!(fs::metadata(&file).expect("file").permissions().mode() & 0o777, 0o600);
        assert_eq!(fs::metadata(&keys.folder).expect("folder").permissions().mode() & 0o777, 0o700);

        // Damaged, and that of another factory in its place.
        let whole = fs::read_to_string(&file).expect("text");
        let mut kept: Kept = serde_json::from_str(&whole).expect("kept");
        kept.block.replace_range(100..104, if &kept.block[100..104] == "AAAA" { "BBBB" } else { "AAAA" });
        keep::write(&file, &kept).expect("write");
        assert!(keys.find(&whose("f_1")).is_none() && keep::aside(&file).exists());
        fs::copy(keys.file(&whose("f_2")), &file).expect("copy");
        assert!(keys.find(&whose("f_1")).is_none());
        assert_ne!(keys.find_or_make(&whose("f_1")).expect("a new one").key, one);
    }

    fn stand_in(home: &Path, list: serde_json::Value, connections: usize) -> std::thread::JoinHandle<Vec<String>> {
        let answer = format!("HTTP/1.1 200 OK\r\n\r\n{list}");
        service(home, KEY, connections, Box::leak(answer.into_boxed_str()))
    }

    #[test]
    fn the_app_makes_itself_known_only_when_the_person_has_no_way_yet() {
        if !person::can() {
            return;
        }
        let home = tempfile::tempdir().expect("temp dir");
        let known = |lost| make_known(&Door::find(home.path())?, home.path(), "MacBook", lost);
        let server = stand_in(home.path(), json!({ "items": [], "factory": "f_7", "person": "olive" }), 5);
        assert_eq!(known(false), Ok((whose("f_7"), Ok(Standing::Now))));
        let seen = server.join().expect("server");
        let sent = seen.iter().find(|text| text.starts_with("POST")).expect("a call");
        let key = Keys::new(home.path()).find(&whose("f_7")).expect("kept").key;
        assert!(sent.starts_with("POST /api/v1/proofs HTTP/1.1\r\nHost: localhost\r\n"));
        assert_eq!(serde_json::from_str::<serde_json::Value>(sent.split_once("\r\n\r\n").expect("parts").1).expect("json"), json!({ "kind": "app", "name": "MacBook", "answer": key }));

        for (items, standing) in [
            (json!([{ "id": id_of(&key), "counts": null }]), Standing::Known),
            (json!([{ "id": "pr_word", "kind": "word" }]), Standing::Stranger),
            // Its own way does not count yet, and another one does.
            (json!([{ "id": id_of(&key), "counts": 5 }, { "id": "pr_word" }]), Standing::Stranger),
        ] {
            fs::remove_file(home.path().join("door.sock")).expect("remove");
            let server = stand_in(home.path(), json!({ "items": items, "factory": "f_7", "person": "olive" }), 3);
            assert_eq!(known(false), Ok((whose("f_7"), Ok(standing))));
            assert!(server.join().expect("server").iter().all(|text| !text.starts_with("POST")));
        }
        fs::remove_file(home.path().join("door.sock")).expect("remove");
        let server = stand_in(home.path(), json!({ "items": [{ "id": "pr_word" }], "factory": "f_7", "person": "olive" }), 5);
        assert_eq!(known(true), Ok((whose("f_7"), Ok(Standing::Late))));
        let seen = server.join().expect("server");
        assert!(seen.iter().any(|text| text.starts_with("POST") && text.contains("\"lost\":true")));
    }

    /// A factory that answers the list and refuses the rest.
    struct Refuses(serde_json::Value);
    impl Ways for Refuses {
        fn call(&self, method: &str, _: &str, _: Option<&str>) -> Result<(u16, Vec<u8>), String> {
            if method == "GET" { Ok((200, self.0.to_string().into_bytes())) } else { Err("The factory did not take it: Sign in anew.".into()) }
        }
    }

    #[test]
    fn a_page_cannot_have_keys_made_for_factories_that_are_none() {
        // It names one of the app's factories, and nothing else that it could make up.
        for (form, good) in [
            (json!({ "at": "here" }), true), (json!({ "at": "c_7", "lost": true }), true),
            (json!({ "at": "f_7" }), false), (json!({ "at": "../x" }), false), (json!({ "factory": "f_1", "person": "olive" }), false), (json!({ "at": "here", "person": "olive" }), false),
        ] {
            assert_eq!(serde_json::from_value::<KeyFor>(form.clone()).is_ok_and(|form| form.is_good()), good, "{form}");
        }
        if !person::can() {
            return;
        }
        // Whose key it is, the factory says. That it does not take the key now is a second thing: another way can still let this app in.
        let home = tempfile::tempdir().expect("temp dir");
        let (who, standing) = make_known(&Refuses(json!({ "items": [], "factory": "f_9", "person": "olive" })), home.path(), "MacBook", false).expect("whose");
        assert_eq!((who, standing), (whose("f_9"), Err("The factory did not take it: Sign in anew.".to_string())));
        assert!(make_known(&Refuses(json!({ "items": [], "factory": "../f", "person": "olive" })), home.path(), "MacBook", false).is_err());
        assert_eq!(fs::read_dir(&Keys::new(home.path()).folder).expect("folder").count(), 1);
    }

    #[test]
    fn a_factory_that_does_not_know_it_yet_is_left_alone() {
        let home = tempfile::tempdir().expect("temp dir");
        let server = stand_in(home.path(), json!({ "items": [] }), 3);
        assert!(make_known(&Door::find(home.path()).expect("door"), home.path(), "MacBook", false).is_err());
        server.join().expect("server");
        assert!(!home.path().join("desktop").exists());
    }

    #[test]
    fn this_mac_has_a_name() {
        let name = name_of_this_mac();
        assert!(crate::words::is_line(&name, 80) && !name.contains('.'), "{name}");
    }
}
