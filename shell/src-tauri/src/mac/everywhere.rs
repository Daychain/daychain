//! One key that works in every program. Carbon still has the only call for it that needs no permission to watch the keyboard.

use std::cell::Cell;
use std::ffi::c_void;
use std::sync::OnceLock;

use objc2::MainThreadMarker;

use crate::keys::Key;

#[repr(C)]
struct EventTypeSpec {
    class: u32,
    kind: u32,
}

#[repr(C)]
#[derive(Clone, Copy)]
struct HotKeyId {
    signature: u32,
    id: u32,
}

type Handler = extern "C" fn(*mut c_void, *mut c_void, *mut c_void) -> i32;

#[link(name = "Carbon", kind = "framework")]
extern "C" {
    fn GetApplicationEventTarget() -> *mut c_void;
    fn InstallEventHandler(target: *mut c_void, handler: Handler, count: usize, kinds: *const EventTypeSpec, data: *mut c_void, installed: *mut *mut c_void) -> i32;
    fn RegisterEventHotKey(key: u32, held: u32, id: HotKeyId, target: *mut c_void, options: u32, registered: *mut *mut c_void) -> i32;
    fn UnregisterEventHotKey(registered: *mut c_void) -> i32;
}

const KEYBOARD: u32 = u32::from_be_bytes(*b"keyb");
const PRESSED: u32 = 5;
const OURS: HotKeyId = HotKeyId { signature: u32::from_be_bytes(*b"Dych"), id: 1 };

static ON_PRESS: OnceLock<Box<dyn Fn() + Send + Sync>> = OnceLock::new();

thread_local! {
    /// The key that is held now. Null when there is none.
    static HELD: Cell<*mut c_void> = const { Cell::new(std::ptr::null_mut()) };
}

extern "C" fn pressed(_call: *mut c_void, _event: *mut c_void, _data: *mut c_void) -> i32 {
    // There is one such key, so there is nothing to look up.
    if let Some(on_press) = ON_PRESS.get() {
        on_press();
    }
    0
}

/// Once, before `hold`.
pub fn listen(_mtm: MainThreadMarker, on_press: impl Fn() + Send + Sync + 'static) {
    if ON_PRESS.set(Box::new(on_press)).is_ok() {
        let kinds = EventTypeSpec { class: KEYBOARD, kind: PRESSED };
        // SAFETY: called on the main thread. The handler is a plain function that lives as long as the program.
        unsafe { InstallEventHandler(GetApplicationEventTarget(), pressed, 1, &kinds, std::ptr::null_mut(), std::ptr::null_mut()) };
    }
}

/// Takes this key and lets go of the one before. Fails when another program has it.
pub fn hold(_mtm: MainThreadMarker, key: Option<Key>) -> Result<(), String> {
    let mut registered = std::ptr::null_mut();
    if let Some(key) = key {
        let (number, held) = key.carbon();
        // SAFETY: called on the main thread, with room for one reference.
        let status = unsafe { RegisterEventHotKey(number, held, OURS, GetApplicationEventTarget(), 0, &mut registered) };
        if status != 0 {
            return Err("Another program has this key already.".into());
        }
    }
    let before = HELD.replace(registered);
    if !before.is_null() {
        // SAFETY: it came from RegisterEventHotKey and is given back once.
        unsafe { UnregisterEventHotKey(before) };
    }
    Ok(())
}
