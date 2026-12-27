//! A place in the app, as a message, a link or the menu bar names it. It only says what to show.
//!
//! `daychain://open/home`
//! `daychain://open/<factory>`
//! `daychain://open/<factory>/<kind>/<id>` and, when an id needs it, `?in=<workstream or project>`
//!
//! Any program and any web page can open such a link. So there is no other word than "open", nothing in a link is passed
//! on as text, and the page that gets it shows the thing and presses nothing.

use serde::{Deserialize, Serialize};
use tauri::Url;

const LONGEST: usize = 1000;

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    Home,
    Factory,
    Goal,
    Task,
    Change,
    Question,
    Agent,
    Message,
}

const WITH_ID: [(&str, Kind); 6] = [
    ("goal", Kind::Goal),
    ("task", Kind::Task),
    ("change", Kind::Change),
    ("question", Kind::Question),
    ("agent", Kind::Agent),
    ("message", Kind::Message),
];

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Item {
    pub kind: Kind,
    /// The page's own id of the factory. Null only for home.
    #[serde(default)]
    pub factory: Option<String>,
    #[serde(default)]
    pub id: Option<String>,
    /// The workstream or project, where ids are only unique in there.
    #[serde(default, rename = "in")]
    pub within: Option<String>,
}

/// An id as services make them. It never holds what would have a meaning in an address or a path.
pub fn is_id(text: &str) -> bool {
    (1..=200).contains(&text.len())
        && text.bytes().all(|b| b.is_ascii_alphanumeric() || b"._:@~+-".contains(&b))
        && !text.bytes().all(|b| b == b'.')
}

impl Item {
    pub const HOME: Item = Item { kind: Kind::Home, factory: None, id: None, within: None };

    pub fn factory(id: &str) -> Item {
        Item { kind: Kind::Factory, factory: Some(id.into()), id: None, within: None }
    }

    /// Whether the parts fit the kind and every id is one.
    pub fn check(&self) -> Result<(), String> {
        let (factory, id) = match self.kind {
            Kind::Home => (false, false),
            Kind::Factory => (true, false),
            _ => (true, true),
        };
        let fits = self.factory.is_some() == factory && self.id.is_some() == id && (id || self.within.is_none());
        let ids = [&self.factory, &self.id, &self.within];
        if fits && ids.into_iter().flatten().all(|text| is_id(text)) {
            Ok(())
        } else {
            Err("This does not name one thing in one factory.".into())
        }
    }
}

/// Reads a link of ours. Anything that is not exactly one of the three forms is nothing.
pub fn from_link(url: &Url) -> Option<Item> {
    let plain = url.as_str().len() <= LONGEST
        && url.scheme() == "daychain"
        && url.host_str() == Some("open")
        && url.username().is_empty()
        && url.password().is_none()
        && url.port().is_none()
        && url.fragment().is_none();
    if !plain {
        return None;
    }
    let within = match url.query() {
        None => None,
        // Ids need no escaping, so one that is escaped was not made by us.
        Some(query) => Some(query.strip_prefix("in=")?.to_string()),
    };
    let parts: Vec<&str> = url.path().strip_prefix('/')?.split('/').collect();
    let item = match parts[..] {
        ["home"] => Item { within, ..Item::HOME },
        [factory] => Item { within, ..Item::factory(factory) },
        [factory, kind, id] => {
            let (_, kind) = WITH_ID.into_iter().find(|(name, _)| *name == kind)?;
            Item { kind, factory: Some(factory.into()), id: Some(id.into()), within }
        }
        _ => return None,
    };
    item.check().ok().map(|()| item)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The page makes links with `linkTo` in ui/calls.ts. Both sides are held to this one file.
    #[test]
    fn links_are_read_as_the_page_writes_them() {
        let vectors: serde_json::Value = serde_json::from_str(include_str!("../../ui/links.json")).expect("links.json");
        let good = vectors["good"].as_array().expect("good");
        assert!(good.len() >= 5);
        for pair in good {
            let item: Item = serde_json::from_value(pair["item"].clone()).expect("item");
            let link = pair["link"].as_str().expect("link");
            assert_eq!(from_link(&Url::parse(link).expect("address")), Some(item), "{link}");
        }
        for link in vectors["bad"].as_array().expect("bad") {
            let link = link.as_str().expect("link");
            assert_eq!(Url::parse(link).ok().and_then(|url| from_link(&url)), None, "{link}");
        }
    }

    #[test]
    fn a_long_link_is_nothing() {
        let link = format!("daychain://open/f/goal/{}", "a".repeat(LONGEST));
        assert_eq!(from_link(&Url::parse(&link).expect("address")), None);
    }

    #[test]
    fn an_item_names_one_thing() {
        let read = |text: &str| serde_json::from_str::<Item>(text).ok().filter(|item| item.check().is_ok());
        assert_eq!(read(r#"{"kind":"home"}"#), Some(Item::HOME));
        assert_eq!(read(r#"{"kind":"factory","factory":"c_1"}"#), Some(Item::factory("c_1")));
        assert!(read(r#"{"kind":"task","factory":"c_1","id":"T1-05.1","in":"demo"}"#).is_some());
        for bad in [
            r#"{"kind":"home","factory":"c_1"}"#,
            r#"{"kind":"factory"}"#,
            r#"{"kind":"task","factory":"c_1"}"#,
            r#"{"kind":"task","id":"T1"}"#,
            r#"{"kind":"factory","factory":"c_1","in":"demo"}"#,
            r#"{"kind":"task","factory":"c_1","id":"../T1"}"#,
            r#"{"kind":"task","factory":"c_1","id":".."}"#,
            r#"{"kind":"approve","factory":"c_1","id":"T1"}"#,
            r#"{"kind":"task","factory":"c_1","id":"T1","answer":"yes"}"#,
        ] {
            assert_eq!(read(bad), None, "{bad}");
        }
    }
}
