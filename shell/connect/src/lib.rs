//! How the Daychain app reaches factories: on this computer and over SSH. `Connections` is everything that the shell needs.
//!
//! The types follow shell/connect/contract/client-contract.ts. What goes to the screens is JSON text in exactly those shapes.

mod add;
mod ask;
mod bridge;
mod calls;
mod carry;
mod channels;
mod connection;
mod connections;
mod core;
mod door;
mod events;
mod factory_says;
mod files;
mod follow;
mod frames;
mod http;
mod identity;
mod keep;
#[cfg(target_os = "macos")]
mod keychain;
mod limits;
mod line;
mod names;
mod pen;
mod reason;
mod records;
mod road;
mod server_keys;
mod sign_ins;
mod ssh;
mod ssh_says;
mod steps;
mod streams;
mod target;
mod tls;
mod transfer;
mod typed;
#[cfg(test)]
mod vectors;
mod view;
mod wake;

pub use ask::{Answer, NoAnswer, Request, Sent};
pub use bridge::{Door, Listed};
pub use carry::{Call, Carried, Reply};
pub use connections::{AddStep, AppInfo, Connections, Removed};
pub use core::{LocalFactory, Need, Settings, Started};
pub use factory_says::{FactoryInfo, Fixes, Role, Summary, Trouble, TroubleKind};
pub use identity::Range;
pub use limits::Limits;
pub use names::Mark;
pub use pen::Outlet;
pub use reason::{Engine, Millis, Reason, State, Step};
pub use records::{ConnectionId, ListWas, Place};
pub use sign_ins::Kept;
pub use steps::{AddReply, AddStart, OwnProblem, Problem, Step as Next};
pub use streams::Scope;
pub use transfer::{Fetched, ResultHead};
pub use typed::Target;
pub use view::{View, Who};
