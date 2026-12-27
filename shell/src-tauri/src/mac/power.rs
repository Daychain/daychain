//! When the computer goes to sleep and wakes again.

use std::ptr::NonNull;
use std::sync::Mutex;
use std::time::SystemTime;

use block2::RcBlock;
use objc2_app_kit::{NSWorkspace, NSWorkspaceDidWakeNotification, NSWorkspaceWillSleepNotification};
use objc2_foundation::NSNotification;

/// Calls `woke` on the main thread with the seconds that were slept, as long as the program runs.
pub fn watch(woke: impl Fn(u64) + 'static) {
    // The clock of the day goes on while the computer sleeps. The one for measuring does not.
    static SINCE: Mutex<Option<SystemTime>> = Mutex::new(None);
    let since = || SINCE.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let sleeps = RcBlock::new(move |_: NonNull<NSNotification>| *since() = Some(SystemTime::now()));
    let wakes = RcBlock::new(move |_: NonNull<NSNotification>| {
        let slept = since().take().and_then(|at| at.elapsed().ok()).map_or(0, |slept| slept.as_secs());
        woke(slept);
    });
    let center = NSWorkspace::sharedWorkspace().notificationCenter();
    // SAFETY: the names are constants of the framework, and without a queue the blocks run on the main thread, where they are sent.
    // What is returned is needed only to stop watching.
    unsafe {
        center.addObserverForName_object_queue_usingBlock(Some(NSWorkspaceWillSleepNotification), None, None, &sleeps);
        center.addObserverForName_object_queue_usingBlock(Some(NSWorkspaceDidWakeNotification), None, None, &wakes);
    }
}
