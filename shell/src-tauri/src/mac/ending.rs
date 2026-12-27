//! Quit in the Dock, Quit from another program and the end of the working day all come as a question of macOS to the app, and the window
//! library answers it with yes. Here is the place where the app is asked first.

use std::cell::RefCell;
use std::ffi::CStr;

use objc2::ffi;
use objc2::rc::Retained;
use objc2::runtime::{AnyObject, Imp, Sel};
use objc2::{msg_send, sel, MainThreadMarker};
use objc2_foundation::{NSAppleEventDescriptor, NSAppleEventManager};

/// "why?" and "quia" in Apple's four letters.
const REASON: u32 = u32::from_be_bytes(*b"why?");
const ALL_APPS: u32 = u32::from_be_bytes(*b"quia");

type May = Box<dyn Fn(bool) -> bool>;

thread_local! {
    static MAY: RefCell<Option<May>> = const { RefCell::new(None) };
}

/// Whether the person signs out, starts the computer again or switches it off. Without a reason it is only this app that is to end.
fn the_day_ends() -> bool {
    let Some(event) = NSAppleEventManager::sharedAppleEventManager().currentAppleEvent() else { return false };
    // SAFETY: the method takes four letters as a number and gives a descriptor or nothing, as its header says.
    let reason: Option<Retained<NSAppleEventDescriptor>> = unsafe { msg_send![&event, attributeDescriptorForKeyword: REASON] };
    // SAFETY: the same, and a descriptor of another kind answers with 0.
    let code: u32 = reason.map_or(0, |reason| unsafe { msg_send![&reason, enumCodeValue] });
    is_the_day(code)
}

fn is_the_day(code: u32) -> bool {
    code != 0 && code != ALL_APPS
}

/// `applicationShouldTerminate:`. 1 is yes, 0 is no.
extern "C-unwind" fn should_end(_: &AnyObject, _: Sel, _: *mut AnyObject) -> usize {
    MAY.with_borrow(|may| may.as_ref().is_none_or(|may| may(the_day_ends()))).into()
}

/// Asks `may` each time that the app is to end. It hears whether the whole computer ends: then nobody waits for an answer. The delegate of
/// the window library is given the one method that it does not have.
pub fn ask_first(mtm: MainThreadMarker, may: impl Fn(bool) -> bool + 'static) -> Result<(), String> {
    const TYPES: &CStr = c"Q@:@";
    let delegate = super::app(mtm).delegate().ok_or("The app has no delegate.")?;
    let delegate: &AnyObject = (*delegate).as_ref();
    let class = std::ptr::from_ref(delegate.class()).cast_mut();
    MAY.with_borrow_mut(|kept| *kept = Some(Box::new(may)));
    // SAFETY: the class is there for as long as the program, the function has the form that `TYPES` says and that macOS calls, and it is added
    // before the first turn of the main loop on the thread that will call it.
    let added = unsafe {
        let does: Imp = std::mem::transmute::<extern "C-unwind" fn(&AnyObject, Sel, *mut AnyObject) -> usize, Imp>(should_end);
        ffi::class_addMethod(class, sel!(applicationShouldTerminate:), does, TYPES.as_ptr())
    };
    if added.as_bool() { Ok(()) } else { Err("The window library answers this itself now.".into()) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_end_of_the_day_has_a_reason() {
        for word in [b"logo", b"rlgo", b"rrst", b"rsdn", b"rest", b"shut"] {
            assert!(is_the_day(u32::from_be_bytes(*word)));
        }
        assert!(!is_the_day(0) && !is_the_day(ALL_APPS));
        assert!(!the_day_ends(), "nobody asked anything");
    }
}
