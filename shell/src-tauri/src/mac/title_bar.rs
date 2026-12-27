//! The bar at the top of our windows is a part of the page, so macOS does not know it for one. What a hand expects of every bar is done here:
//! a double click does what the person chose in the system settings, and a window behind others can be taken by its bar at once.
//!
//! In a window that is in front the page itself says where nothing is pressed (`ui/bar.js`, and the marks in the page).

use std::cell::RefCell;
use std::collections::HashMap;
use std::ptr::NonNull;

use objc2::rc::Retained;
use objc2::MainThreadMarker;
use objc2_app_kit::{NSEvent, NSEventMask, NSEventModifierFlags, NSWindow, NSWindowButton, NSWindowStyleMask};
use objc2_foundation::{NSPoint, NSProcessInfo, NSRect, NSSize, NSString, NSUserDefaults};

/// System Settings, Desktop & Dock, "Double-click a window's title bar to".
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Twice {
    /// The whole free part of the screen, and back.
    Fill,
    /// As large as the window has use for, and back. Ours has use for everything.
    Zoom,
    Minimize,
    Nothing,
}

impl Twice {
    /// `said` is what the settings hold, nothing when nobody ever changed it.
    fn read(said: Option<&str>, system: isize) -> Twice {
        match said {
            Some("Fill") => Twice::Fill,
            Some("Maximize") => Twice::Zoom,
            Some("Minimize") => Twice::Minimize,
            Some("None") => Twice::Nothing,
            // macOS 15 brought the word and made it the usual one.
            _ if system >= 15 => Twice::Fill,
            _ => Twice::Zoom,
        }
    }

    /// Read each time: somebody can change it while the app runs.
    pub fn chosen() -> Twice {
        let said = NSUserDefaults::standardUserDefaults().stringForKey(&NSString::from_str("AppleActionOnDoubleClick"));
        Twice::read(said.map(|said| said.to_string()).as_deref(), NSProcessInfo::processInfo().operatingSystemVersion().majorVersion)
    }
}

thread_local! {
    /// Where a window was before it filled the screen, by its number. The system gives a number once for as long as the app runs.
    static BEFORE: RefCell<HashMap<isize, NSRect>> = RefCell::default();
}

fn near(a: NSRect, b: NSRect) -> bool {
    let close = |a: f64, b: f64| (a - b).abs() < 2.0;
    close(a.origin.x, b.origin.x) && close(a.origin.y, b.origin.y) && close(a.size.width, b.size.width) && close(a.size.height, b.size.height)
}

/// Fills the free part of the screen that the window is on. A second time it goes back to where it was.
fn fill(window: &NSWindow) {
    let Some(free) = window.screen().map(|screen| screen.visibleFrame()) else { return };
    let (now, number) = (window.frame(), window.windowNumber());
    let to = if near(now, free) {
        // It opened like that: then half of it in the middle is what "back" can mean.
        let half = NSRect::new(NSPoint::new(free.origin.x + free.size.width / 6.0, free.origin.y + free.size.height / 6.0), NSSize::new(free.size.width / 1.5, free.size.height / 1.5));
        BEFORE.with_borrow_mut(|before| before.remove(&number)).unwrap_or(half)
    } else {
        BEFORE.with_borrow_mut(|before| before.insert(number, now));
        free
    };
    window.setFrame_display_animate(to, true, window.isVisible());
}

/// What a double click on the bar does to this window.
pub fn twice(_mtm: MainThreadMarker, window: &NSWindow, does: Twice) {
    let full = window.styleMask().contains(NSWindowStyleMask::FullScreen);
    match does {
        // A window with a screen of its own has no other size.
        _ if full => {}
        Twice::Fill => fill(window),
        Twice::Zoom => window.zoom(None),
        Twice::Minimize => window.miniaturize(None),
        Twice::Nothing => {}
    }
}

fn on_a_button(window: &NSWindow, at: NSPoint) -> bool {
    [NSWindowButton::CloseButton, NSWindowButton::MiniaturizeButton, NSWindowButton::ZoomButton].into_iter().any(|kind| {
        window.standardWindowButton(kind).is_some_and(|button| {
            let area = button.convertRect_toView(button.bounds(), None);
            let (x, y) = (at.x - area.origin.x, at.y - area.origin.y);
            x >= 0.0 && y >= 0.0 && x <= area.size.width && y <= area.size.height
        })
    })
}

/// Whether a press belongs to the bar of a window that is not in front. `high` is the height of the bar.
pub fn takes(window: &NSWindow, event: &NSEvent, high: f64) -> bool {
    let (at, top) = (event.locationInWindow(), window.frame().size.height);
    let full = window.styleMask().contains(NSWindowStyleMask::FullScreen);
    !window.isKeyWindow() && window.attachedSheet().is_none() && !full && at.y <= top && at.y > top - high && !on_a_button(window, at)
}

/// In every program a window behind others can be taken by its bar at once. The page hears nothing of that first press, because it only
/// brings the window to the front, so the bar is taken here. `high` gives the height of the bar for a window of ours.
pub fn watch(mtm: MainThreadMarker, high: impl Fn(&NSWindow) -> Option<f64> + 'static) {
    let block = block2::RcBlock::new(move |event: NonNull<NSEvent>| -> *mut NSEvent {
        // SAFETY: the system hands over an event that lives through this call.
        let event_now = unsafe { event.as_ref() };
        let window: Option<Retained<NSWindow>> = event_now.window(mtm);
        if let Some(window) = window.filter(|window| high(window).is_some_and(|high| takes(window, event_now, high))) {
            // With ⌘ a window is moved and stays behind.
            if !event_now.modifierFlags().contains(NSEventModifierFlags::Command) {
                window.makeKeyAndOrderFront(None);
                super::app(mtm).activate();
            }
            window.performWindowDragWithEvent(event_now);
            return std::ptr::null_mut();
        }
        event.as_ptr()
    });
    // SAFETY: the block gives back the event it got, or nothing.
    let held = unsafe { NSEvent::addLocalMonitorForEventsMatchingMask_handler(NSEventMask::LeftMouseDown, &block) };
    // For as long as the app runs.
    std::mem::forget(held);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_choice_in_the_settings_counts() {
        for (said, does) in [("Fill", Twice::Fill), ("Maximize", Twice::Zoom), ("Minimize", Twice::Minimize), ("None", Twice::Nothing)] {
            assert_eq!(Twice::read(Some(said), 14), does);
            assert_eq!(Twice::read(Some(said), 27), does);
        }
        // Nobody changed it, or a later macOS has a word that this app does not know.
        assert_eq!((Twice::read(None, 14), Twice::read(None, 15), Twice::read(Some("Other"), 27)), (Twice::Zoom, Twice::Fill, Twice::Fill));
    }
}
