//! A window that gets a screen of its own, or gives it back. macOS says so with a message once the movement is over. The last change of size comes
//! before that, so it tells nothing.

use std::ptr::NonNull;

use block2::RcBlock;
use objc2_app_kit::{NSWindow, NSWindowDidEnterFullScreenNotification, NSWindowDidExitFullScreenNotification};
use objc2_foundation::{NSNotification, NSNotificationCenter};

/// Calls `now` on the main thread with each window that has a screen of its own from now on, or has none any more, as long as the program runs.
pub fn watch(now: impl Fn(&NSWindow, bool) + Clone + 'static) {
    let center = NSNotificationCenter::defaultCenter();
    let tells = |full: bool| {
        let now = now.clone();
        RcBlock::new(move |note: NonNull<NSNotification>| {
            // SAFETY: the system hands over a message that lives through this call.
            let window = unsafe { note.as_ref() }.object().and_then(|window| window.downcast::<NSWindow>().ok());
            if let Some(window) = window {
                now(&window, full);
            }
        })
    };
    // SAFETY: the names are constants of the framework, and without a queue the blocks run on the main thread, where windows send them.
    // What is returned is needed only to stop watching.
    unsafe {
        center.addObserverForName_object_queue_usingBlock(Some(NSWindowDidEnterFullScreenNotification), None, None, &tells(true));
        center.addObserverForName_object_queue_usingBlock(Some(NSWindowDidExitFullScreenNotification), None, None, &tells(false));
    }
}
