//! What it means that a person closes a window. The factory goes on, and so does the page of the first window, which tells the number and calls.
//! So the first window is only hidden. Whoever closes the last one in view hears once that the app is still there, whichever window that was.

use objc2::MainThreadMarker;
use tauri::{AppHandle, Manager, WebviewWindow};

use crate::mac::dialogs;
use crate::mac::notify::{self, Permission};
use crate::shell::{held, Shell};
use crate::{bar, clock, places, windows};

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Closing {
    /// It closes as any window does.
    Goes,
    /// The first one: it goes out of sight, and its page goes on.
    Hides,
    /// The last one in view: a sheet says first that the app goes on.
    Tells,
}

/// `others` is whether another window can be seen, or lies in the Dock.
pub fn closing(label: &str, others: bool, told: bool) -> Closing {
    match label {
        _ if !others && !told => Closing::Tells,
        places::MAIN => Closing::Hides,
        _ => Closing::Goes,
    }
}

/// What the sheet says. Only who is allowed to call promises it.
pub fn says(may: Permission, menu_bar: bool) -> String {
    let way = if menu_bar { "the sign in the menu bar or the icon in the Dock" } else { "the icon in the Dock" };
    let hears = match may {
        Permission::Allowed => "Your factory goes on working, and this Mac calls you when it needs you.",
        Permission::NotAsked => "Your factory goes on working. The number on the icon in the Dock shows what waits for you. This Mac can also call you, when you let it.",
        Permission::Refused | Permission::None => "Your factory goes on working. This Mac may not call you, so look at the number on the icon in the Dock: it shows what waits for you.",
    };
    format!("{hears}\n\nTo see it again, click {way}. To stop, choose Quit Daychain.")
}

/// A person pressed the red button, or chose Close Window. Gives back whether macOS may close it now.
pub fn asked(app: &AppHandle, window: &WebviewWindow) -> bool {
    let shell = app.state::<Shell>();
    let seen = |window: &WebviewWindow| window.is_visible().unwrap_or(false) || window.is_minimized().unwrap_or(false);
    let others = windows::pages(app).iter().any(|other| other.label() != window.label() && seen(other));
    let told = held(&shell.choices).told_it_goes_on;
    match closing(window.label(), others, told) {
        Closing::Goes => return true,
        Closing::Hides => windows::hide(app, window),
        Closing::Tells => {
            let (app, window) = (app.clone(), window.clone());
            notify::permission(move |may| {
                let (handle, window) = (app.clone(), window.clone());
                let _ = app.run_on_main_thread(move || tell(&handle, &window, may));
            });
        }
    }
    false
}

fn tell(app: &AppHandle, window: &WebviewWindow, may: Permission) {
    let over = MainThreadMarker::new().and_then(|mtm| windows::native(mtm, window).map(|over| (mtm, over)));
    let Some((mtm, over)) = over else { return leave(app, window) };
    if over.attachedSheet().is_some() {
        return;
    }
    const TITLE: &str = "Daychain keeps running";
    let more = says(may, held(&app.state::<Shell>().choices).menu_bar);
    let (handle, window) = (app.clone(), window.clone());
    let goes = move |call: bool| {
        let shell = handle.state::<Shell>();
        held(&shell.choices).told_it_goes_on = true;
        shell.write_choices();
        leave(&handle, &window);
        if call {
            let app = handle.clone();
            notify::ask(move |now| clock::may_call(&app, now));
        }
    };
    match may {
        Permission::NotAsked => dialogs::ask(mtm, &over, TITLE, &more, "OK", "Let It Call Me", goes),
        _ => dialogs::tell(mtm, &over, TITLE, &more, move || goes(false)),
    }
}

fn leave(app: &AppHandle, window: &WebviewWindow) {
    if window.label() == places::MAIN {
        return windows::hide(app, window);
    }
    let _ = window.destroy();
    bar::draw(app);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn whoever_closes_the_last_window_hears_that_the_app_goes_on() {
        assert_eq!(closing("main", false, false), Closing::Tells);
        // The first one was closed before, so this is the last.
        assert_eq!(closing("main-2", false, false), Closing::Tells);
        // Once is enough.
        assert_eq!((closing("main", false, true), closing("main-2", false, true)), (Closing::Hides, Closing::Goes));
        // Others can still be seen, so nothing has to be said.
        assert_eq!((closing("main", true, false), closing("main-2", true, false)), (Closing::Hides, Closing::Goes));
    }

    #[test]
    fn only_who_may_call_promises_it() {
        for menu_bar in [true, false] {
            for (may, calls) in [(Permission::Allowed, true), (Permission::NotAsked, false), (Permission::Refused, false), (Permission::None, false)] {
                let says = says(may, menu_bar);
                assert_eq!(says.contains("calls you when it needs you"), calls, "{may:?}: {says}");
                assert_eq!(says.contains("number on the icon"), !calls, "{may:?}: {says}");
                assert_eq!(says.contains("the sign in the menu bar"), menu_bar);
            }
        }
    }
}
