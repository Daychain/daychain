//! The app's own list of connections, `connections.json`. It never holds a sign-in.

use serde::{Deserialize, Serialize};
use std::{
    fs,
    io::ErrorKind,
    path::{Path, PathBuf},
    sync::Mutex,
};

use crate::{
    files::{plainly, read_own, write_private},
    identity::{is_factory_key, random},
    names::{Mark, NAME},
    reason::{now, Engine, Millis},
    tls::{is_host, spelled},
    typed::{is_factory_name, Target},
};

/// Made by the app from 16 random bytes. A factory never chooses it.
#[derive(Clone, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(transparent)]
pub struct ConnectionId(String);

impl ConnectionId {
    pub(crate) fn make() -> Self {
        Self(format!("c_{}", random(16)))
    }
    pub fn as_str(&self) -> &str {
        &self.0
    }
    fn fits(&self) -> bool {
        self.0.len() == 24
            && self.0.starts_with("c_")
            && self.0.bytes().all(crate::typed::base64url)
    }
}

impl From<&str> for ConnectionId {
    fn from(id: &str) -> Self {
        Self(id.to_string())
    }
}

/// Where a factory is.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Place {
    Here {
        home: PathBuf,
    },
    Ssh {
        #[serde(flatten)]
        to: Target,
        factory: String,
    },
    /// Behind an address on the web.
    Https {
        host: String,
        port: u16,
    },
}

impl Place {
    pub fn kind(&self) -> &'static str {
        match self {
            Place::Here { .. } => "here",
            Place::Ssh { .. } => "ssh",
            Place::Https { .. } => "https",
        }
    }
    /// What the screens show.
    pub fn shown(&self) -> String {
        match self {
            Place::Here { .. } => "This Mac".into(),
            Place::Ssh { to, .. } => to.spelled(),
            Place::Https { host, port } => spelled(host, *port),
        }
    }
    /// The login that the person typed.
    pub(crate) fn login(&self) -> Option<String> {
        match self {
            Place::Ssh { to, .. } => to.user().map(String::from),
            _ => None,
        }
    }
    /// The server's name in the app's file of server keys.
    pub(crate) fn server(&self) -> Option<String> {
        match self {
            Place::Ssh { to, .. } => Some(to.server()),
            _ => None,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct LastSeen {
    pub at: Millis,
    pub engine: Engine,
}

/// `ConnectionRecord` of the contract.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Record {
    pub id: ConnectionId,
    pub name: String,
    pub mark: Mark,
    pub place: Place,
    pub factory: String,
    pub person: Option<String>,
    pub added: Millis,
    pub last_used: Millis,
    pub off: bool,
    pub last_seen: Option<LastSeen>,
}

impl Record {
    fn fits(&self) -> bool {
        let place = match &self.place {
            Place::Here { home } => home.is_absolute(),
            Place::Ssh { factory, .. } => is_factory_name(factory),
            Place::Https { host, port } => is_host(host) && *port > 0,
        };
        place
            && self.id.fits()
            && is_factory_key(&self.factory)
            && self.name.chars().count() <= NAME
    }
}

#[derive(Serialize, Deserialize)]
struct Written {
    v: u32,
    connections: Vec<Record>,
}

/// How the list was found when the app started.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ListWas {
    Good,
    /// It was damaged or gone. The last good one is used, so a change of the last days may be missing.
    Restored,
    /// It was damaged or gone, and so was the last good one.
    Lost,
}

enum Read {
    List(Vec<Record>),
    /// It may hold what this version does not understand.
    Newer,
    Damaged,
}

fn read(text: &str) -> Read {
    #[derive(Deserialize)]
    struct Version {
        v: u32,
    }
    if serde_json::from_str::<Version>(text).is_ok_and(|version| version.v > 1) {
        return Read::Newer;
    }
    match serde_json::from_str::<Written>(text) {
        Ok(list) if list.v == 1 && list.connections.iter().all(Record::fits) => {
            Read::List(list.connections)
        }
        _ => Read::Damaged,
    }
}

pub(crate) struct Records {
    file: PathBuf,
    /// A second copy, from when the app last started or a factory came or went.
    last: PathBuf,
    list: Mutex<Vec<Record>>,
    pub was: ListWas,
}

const MOST: u64 = 4 * 1024 * 1024;

impl Records {
    /// A damaged list is set aside and never written over. Only a list that this version must not touch is an error.
    pub fn open(file: PathBuf) -> Result<Self, String> {
        let place = file.display();
        let unreadable = |e| {
            let why = plainly(&e);
            format!("The list of your factories could not be read: {why}. It is {place}. Daychain did not change it.")
        };
        let last = file.with_file_name("connections.last.json");
        let copy = || match read_own(&last, MOST).map(|text| read(&text)) {
            Ok(Read::List(list)) => (list, ListWas::Restored),
            _ => (vec![], ListWas::Lost),
        };
        let (list, was) = match read_own(&file, MOST).map(|text| read(&text)) {
            Ok(Read::List(list)) => (list, ListWas::Good),
            Ok(Read::Newer) => {
                return Err(format!("A newer version of Daychain made the list of your factories. Open that version. The list is {place}, and this version did not change it."))
            }
            Ok(Read::Damaged) => {
                let aside = format!("connections.damaged-{}.json", now());
                fs::rename(&file, file.with_file_name(aside)).map_err(unreadable)?;
                copy()
            }
            // It was set aside, and the disk took no new one. A list that lost its last factory is an empty list, not a missing one.
            Err(e) if e.kind() == ErrorKind::NotFound && last.exists() => copy(),
            Err(e) if e.kind() == ErrorKind::NotFound => (vec![], ListWas::Good),
            Err(e) => return Err(unreadable(e)),
        };
        let records = Self {
            file,
            last,
            list: Mutex::new(list),
            was,
        };
        let list = records.all();
        // On a full disk the app works all the same.
        if was == ListWas::Restored {
            let _ = records.save(&records.file, &list);
        }
        if !list.is_empty() {
            let _ = records.save(&records.last, &list);
        }
        Ok(records)
    }

    pub fn all(&self) -> Vec<Record> {
        self.list.lock().unwrap().clone()
    }

    pub fn get(&self, id: &ConnectionId) -> Option<Record> {
        let list = self.list.lock().unwrap();
        list.iter().find(|r| r.id == *id).cloned()
    }

    pub fn add(&self, record: Record) -> Result<(), String> {
        let mut list = self.list.lock().unwrap();
        let mut new = list.clone();
        new.push(record);
        self.save(&self.file, &new)?;
        let _ = self.save(&self.last, &new);
        *list = new;
        Ok(())
    }

    /// Changes the list on disk first. When that fails the list in memory stays as it was.
    pub fn change(&self, id: &ConnectionId, how: impl FnOnce(&mut Record)) -> Result<(), String> {
        let mut list = self.list.lock().unwrap();
        let mut new = list.clone();
        if let Some(record) = new.iter_mut().find(|r| r.id == *id) {
            how(record);
        }
        if new != *list {
            self.save(&self.file, &new)?;
            *list = new;
        }
        Ok(())
    }

    /// Until the app ends it is gone in any case. `Err`: it is still on the disk, and comes back at the next start unless the list can be
    /// saved before that.
    pub fn remove(&self, id: &ConnectionId) -> Result<(), String> {
        let mut list = self.list.lock().unwrap();
        list.retain(|r| r.id != *id);
        self.save(&self.file, &list)?;
        self.save(&self.last, &list)
    }

    fn save(&self, to: &Path, list: &[Record]) -> Result<(), String> {
        let written = Written {
            v: 1,
            connections: list.to_vec(),
        };
        let text = serde_json::to_string_pretty(&written).expect("a record is plain data");
        write_private(to, &text).map_err(|e| {
            let (file, why) = (to.display(), plainly(&e));
            format!("The list of your factories could not be saved in {file}: {why}.")
        })
    }
}
