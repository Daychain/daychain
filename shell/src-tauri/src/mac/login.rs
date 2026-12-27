//! Whether the app starts when the person signs in to this Mac. Off until it is chosen.

use objc2::rc::Retained;
use objc2::runtime::{AnyClass, AnyObject};
use objc2::msg_send;
use objc2_foundation::{NSAppleEventDescriptor, NSAppleEventManager, NSError};
use serde::Serialize;

#[link(name = "ServiceManagement", kind = "framework")]
extern "C" {}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Login {
    On,
    Off,
    /// The person has to allow it in the settings of the system.
    ToAllow,
    /// This macOS (before 13) or this way of starting has no such choice.
    None,
}

fn class() -> Option<&'static AnyClass> {
    AnyClass::get(c"SMAppService").filter(|_| super::in_bundle())
}

fn service() -> Option<Retained<AnyObject>> {
    // SAFETY: a getter of the class.
    class().map(|class| unsafe { msg_send![class, mainAppService] })
}

pub fn is() -> Login {
    let Some(service) = service() else { return Login::None };
    // SAFETY: SMAppService has this getter with this type.
    match unsafe { msg_send![&*service, status] } {
        1isize => Login::On,
        2 => Login::ToAllow,
        _ => Login::Off,
    }
}

pub fn set(on: bool) -> Result<Login, String> {
    let service = service().ok_or("This Mac needs macOS 13 or later for this.")?;
    let now = is();
    if on == matches!(now, Login::On | Login::ToAllow) {
        return Ok(now);
    }
    // SAFETY: both methods take the place for an error as their last word, which `_` stands for.
    let done: Result<(), Retained<NSError>> =
        unsafe { if on { msg_send![&*service, registerAndReturnError: _] } else { msg_send![&*service, unregisterAndReturnError: _] } };
    match (done, is()) {
        // Registering says no and still leaves the entry that the person can allow.
        (Ok(()), now) | (Err(_), now @ Login::ToAllow) => Ok(now),
        (Err(why), _) => Err(format!("macOS did not take this choice: {}", why.localizedDescription())),
    }
}

pub fn open_settings() {
    if let Some(class) = class() {
        // SAFETY: a method of the class without anything to give.
        let _: () = unsafe { msg_send![class, openSystemSettingsLoginItems] };
    }
}

const fn code(name: &[u8; 4]) -> u32 {
    u32::from_be_bytes(*name)
}

/// Whether the system started this program at sign-in, and not a person. True only while the app is starting.
pub fn started_at_login() -> bool {
    let Some(event) = NSAppleEventManager::sharedAppleEventManager().currentAppleEvent() else { return false };
    // SAFETY: getters of NSAppleEventDescriptor, whose codes are four letters in one number.
    let (what, how) = unsafe {
        let what: u32 = msg_send![&*event, eventID];
        let how: Option<Retained<NSAppleEventDescriptor>> = msg_send![&*event, paramDescriptorForKeyword: code(b"prdt")];
        (what, how.map(|how| -> u32 { msg_send![&*how, enumCodeValue] }))
    };
    what == code(b"oapp") && how == Some(code(b"lgit"))
}
