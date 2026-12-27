//! The number on the icon, the sign in the menu bar, showing one thing in the app, and quitting.

use objc2::MainThreadMarker;
use tauri::{AppHandle, Manager};

use crate::items::Item;
use crate::shell::{held, Shell};
use crate::status::{Click, Do};
use crate::tell::{Event, From};
use crate::update::{self, Found};
use crate::words::count;
use crate::{mac, service, windows};

/// Draws both anew. Works from any thread.
pub fn draw(app: &AppHandle) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let Some(mtm) = MainThreadMarker::new() else { return };
        let shell = handle.state::<Shell>();
        let status = held(&shell.status).clone();
        mac::badge(mtm, status.waiting());
        if !held(&shell.choices).menu_bar {
            return mac::menu_bar::take_away();
        }
        if let Err(e) = mac::menu_bar::show(mtm, &status) {
            shell.say(&format!("the sign in the menu bar could not be drawn: {e}"));
        }
    });
}

pub fn clicked(app: &AppHandle, id: &str) {
    let shell = app.state::<Shell>();
    let click = held(&shell.status).click(id);
    match click {
        Some(Click::Open(item)) => show(app, item, From::MenuBar),
        Some(Click::Tell { factory, does }) => {
            held(&shell.status).pressed(&factory);
            draw(app);
            if does == Do::Continue {
                // Letting work go on asks first what held it. The question is in the page, so it has to be seen.
                windows::show(app, app.get_webview_window("main"));
            }
            // The page asks the factory, as the person who is signed in. The app has no right of its own.
            shell.ears.tell("main", Event::Factory { factory, does });
        }
        Some(Click::Show) => windows::show(app, windows::front(app)),
        Some(Click::Quit) => quit(app),
        None => {}
    }
}

/// Brings the app to the front and has the page show this. It only shows.
pub fn show(app: &AppHandle, item: Item, from: From) {
    let window = windows::front(app);
    let label = window.as_ref().map_or("main".to_string(), |window| window.label().to_string());
    windows::show(app, window);
    app.state::<Shell>().ears.tell(&label, Event::Open { item, from });
}

/// Quits, once nothing speaks against it.
pub fn quit(app: &AppHandle) {
    if may_quit(app) {
        app.exit(0);
    }
}

/// Whether the app can end now. When agents work in a factory that stops with it, the person is asked, and that ends it or not.
pub fn may_quit(app: &AppHandle) -> bool {
    let shell = app.state::<Shell>();
    let working = held(&shell.status).working_here();
    if working == 0 || !service::is_ours(&shell.ours) {
        return true;
    }
    let window = windows::front(app);
    let over = MainThreadMarker::new().and_then(|mtm| windows::native(mtm, window.as_ref()?).map(|over| (mtm, over)));
    let Some((mtm, over)) = over else { return true };
    windows::show(app, window);
    // It is asked already.
    if over.attachedSheet().is_some() {
        return false;
    }
    let title = format!("{} at work", count(working, "agent is", "agents are"));
    let more = "The factory on this computer stops when Daychain quits. You can close the window instead: then it goes on.";
    let app = app.clone();
    mac::dialogs::ask(mtm, &over, &title, more, "Keep Working", "Quit", move |go| {
        if go {
            app.exit(0);
        }
    });
    false
}

/// From the menu. It is there only when there is an address to ask.
pub fn look_for_updates(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        let found = update::check(update::SOURCE, &app.package_info().version.to_string(), &update::Curl, mac::signature::is_signed);
        let (title, more) = match found {
            Ok(Found::Newer { version, notes }) => (format!("Daychain {version} is here"), notes),
            Ok(Found::Newest) => ("You have the newest version".into(), String::new()),
            Ok(Found::Off) => return,
            Err(why) => ("The check did not work".into(), why),
        };
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            let window = windows::front(&handle);
            let over = MainThreadMarker::new().and_then(|mtm| windows::native(mtm, &window?).map(|over| (mtm, over)));
            if let Some((mtm, over)) = over {
                mac::dialogs::tell(mtm, &over, &title, &more, || {});
            }
        });
    });
}
