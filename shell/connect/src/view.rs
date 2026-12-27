//! What the screens see of all connections. It has no field for a sign-in or for anything secret.

use serde::Serialize;

use crate::{
    connection::Seen,
    factory_says::{FactoryInfo, Role, Summary},
    names::{look_alike, Mark},
    reason::{Millis, State},
    records::{ConnectionId, Record},
};

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Who {
    pub name: String,
    pub role: Role,
}

/// `ConnectionView` of the contract.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct View {
    pub id: ConnectionId,
    pub name: String,
    pub mark: Mark,
    #[serde(rename = "where")]
    pub at: String,
    pub kind: &'static str,
    /// `None`: whatever the person's ssh settings say, or no login at all.
    pub login: Option<String>,
    pub state: State,
    pub factory: Option<FactoryInfo>,
    pub summary: Option<Summary>,
    pub me: Option<Who>,
    pub last_used: Millis,
    pub lookalike: Option<ConnectionId>,
}

pub(crate) fn views(all: Vec<(Record, Seen)>) -> Vec<View> {
    let names: Vec<_> = all
        .iter()
        .map(|(r, _)| (r.id.clone(), r.name.clone()))
        .collect();
    let view = |(record, seen): (Record, Seen)| {
        let twin = names
            .iter()
            .find(|(id, name)| *id != record.id && look_alike(name, &record.name));
        View {
            lookalike: twin.map(|(id, _)| id.clone()),
            at: record.place.shown(),
            kind: record.place.kind(),
            login: record.place.login(),
            id: record.id,
            name: record.name,
            mark: record.mark,
            state: seen.state,
            factory: seen.factory,
            summary: seen.summary,
            me: seen.me.map(|(name, role)| Who { name, role }),
            last_used: record.last_used,
        }
    };
    all.into_iter().map(view).collect()
}
