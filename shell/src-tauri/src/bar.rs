//! The application menu on the screen: which window's items it has, and what a choice does.

use tauri::{AppHandle, Manager};

use crate::menu::{self, Chosen, Usual};
use crate::shell::{held, Shell};
use crate::tell::Event;
use crate::{mac, sign, terminal, update, windows};

/// Draws the menu for the window that is in front.
pub fn draw(app: &AppHandle) {
    let shell = app.state::<Shell>();
    let front = held(&shell.book).front.clone().unwrap_or_else(|| "main".into());
    let menus = {
        let all = held(&shell.menus);
        all.get(&front).or(all.get("main")).cloned().unwrap_or_default()
    };
    let first = held(&shell.book).open.get("main").is_some_and(|main| main.closed);
    let can = [update::SOURCE.map(|_| Usual::Updates), terminal::command(app).map(|_| Usual::Terminal), first.then_some(Usual::First)];
    let tops = menu::compose(&app.package_info().name, &menus, &can.into_iter().flatten().collect::<Vec<_>>());
    let drawn = menu::build(app, &tops).and_then(|menu| app.set_menu(menu));
    if let Err(e) = drawn {
        shell.say(&format!("the menu could not be drawn: {e}"));
    }
}

/// On the main thread, for the application menu and for the one in the menu bar.
pub fn chosen(app: &AppHandle, id: &str) {
    let shell = app.state::<Shell>();
    let Some(chosen) = menu::chosen(id) else { return sign::clicked(app, id) };
    // While the window for a secret or a yes has the keyboard, a key is meant for it and not for the page behind it.
    if mac::secret_window::has_keyboard() || mac::yes_window::has_keyboard() {
        match chosen {
            Chosen::Close => {
                mac::secret_window::close();
                return mac::yes_window::close();
            }
            Chosen::Quit => {}
            _ => return,
        }
    }
    match chosen {
        Chosen::Page(id) => {
            let Some(window) = windows::front(app) else { return };
            if !window.is_visible().unwrap_or(false) {
                windows::show(app, Some(window.clone()));
            }
            shell.ears.tell(window.label(), Event::Menu { id });
        }
        Chosen::Quit => sign::quit(app),
        Chosen::Close => {
            // The problem page has no page window in front.
            let focused = app.webview_windows().into_values().find(|window| window.is_focused().unwrap_or(false));
            if let Some(window) = focused {
                let _ = window.close();
            }
        }
        Chosen::First => windows::show(app, app.get_webview_window("main")),
        Chosen::Zoom(larger) => windows::step_zoom(app, larger),
        Chosen::Updates => sign::look_for_updates(app),
        Chosen::Terminal => terminal::offer(app),
    }
}
