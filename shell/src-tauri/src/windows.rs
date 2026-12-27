//! The windows: opening, finding their places again, closing without stopping anything, and coming to the front.
//!
//! The main window is made once and only hidden when it is closed. Its page goes on, so that it can say when a person is needed.

use std::path::Path;
use std::process::Command;
use std::sync::atomic::Ordering;
use std::thread;

use objc2::MainThreadMarker;
use tauri::utils::config::{BackgroundThrottlingPolicy, WindowConfig};
use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};

use crate::places::{self, Rect, Window};
use crate::shell::{held, Service, Shell};
use crate::tell::Event;
use crate::{bar, clock, closing, first_window, log, mac, nav, sign};

/// A window that shows the service.
pub fn is_page(label: &str) -> bool {
    label == "main" || label.starts_with("main-")
}

pub fn window_config(app: &AppHandle, label: &str) -> Result<WindowConfig, String> {
    let found = app.config().app.windows.iter().find(|window| window.label == label);
    found.cloned().ok_or(format!("This app has no window named \"{label}\"."))
}

/// The free part of each screen, the first screen first.
fn screens(app: &AppHandle) -> Vec<Rect> {
    let part = |monitor: &tauri::Monitor| {
        let (area, scale) = (monitor.work_area(), monitor.scale_factor());
        let (at, size) = (area.position.to_logical::<f64>(scale), area.size.to_logical::<f64>(scale));
        Rect { x: at.x, y: at.y, width: size.width, height: size.height }
    };
    let first = app.primary_monitor().ok().flatten();
    let all = app.available_monitors().unwrap_or_default();
    let others = all.iter().filter(|monitor| first.as_ref().is_none_or(|first| first.position() != monitor.position()));
    first.iter().chain(others).map(part).collect()
}

fn place(window: &WebviewWindow) -> Option<Rect> {
    let scale = window.scale_factor().ok()?;
    let at = window.outer_position().ok()?.to_logical::<f64>(scale);
    let size = window.inner_size().ok()?.to_logical::<f64>(scale);
    Some(Rect { x: at.x, y: at.y, width: size.width, height: size.height })
}

/// The page's own address, without anything that signs in.
fn address(window: &WebviewWindow) -> Option<String> {
    let url = window.url().ok()?;
    let address = format!("#{}", url.fragment()?);
    places::is_address(&address).then_some(address)
}

/// Writes down where a window is now.
fn note(shell: &Shell, window: &WebviewWindow) {
    let full = window.is_fullscreen().unwrap_or(false);
    let away = window.is_minimized().unwrap_or(false) || !window.is_visible().unwrap_or(true);
    let (now, address) = (place(window), address(window));
    let mut book = held(&shell.book);
    let Some(kept) = book.open.get_mut(window.label()) else { return };
    let mut new = Window { full: full || (away && kept.full), ..kept.clone() };
    if let Some(now) = now.filter(|_| !full && !away) {
        new.at = now;
    }
    if let Some(address) = address {
        new.address = address;
    }
    if new != *kept {
        *kept = new;
        drop(book);
        shell.windows_changed();
    }
}

pub fn note_all(app: &AppHandle) {
    let shell = app.state::<Shell>();
    for window in pages(app) {
        note(&shell, &window);
    }
}

pub fn pages(app: &AppHandle) -> Vec<WebviewWindow> {
    app.webview_windows().into_iter().filter(|(label, _)| is_page(label)).map(|(_, window)| window).collect()
}

/// The window that a person looks at, or looked at last.
pub fn front(app: &AppHandle) -> Option<WebviewWindow> {
    let last = held(&app.state::<Shell>().book).front.clone();
    let looked = last.and_then(|label| app.get_webview_window(&label)).filter(|window| window.is_visible().unwrap_or(false));
    let another = || pages(app).into_iter().find(|window| window.is_visible().unwrap_or(false));
    looked.or_else(another).or_else(|| app.get_webview_window("main"))
}

/// Whether a page is in view, so that it can tell news itself. On the main thread.
pub fn in_front(app: &AppHandle) -> bool {
    let active = MainThreadMarker::new().is_some_and(|mtm| mac::app(mtm).isActive());
    active && pages(app).iter().any(|window| window.is_visible().unwrap_or(false) && !window.is_minimized().unwrap_or(false))
}

/// A frame or a script can ask for this without a click. A person can only have clicked in an app that is in front.
fn open_in_browser(app: &AppHandle, url: &Url, log_file: &Path) {
    if !in_front(app) {
        return log::note(log_file, &format!("did not open {}: nobody looks at the app", nav::place(url)));
    }
    let (address, place, log_file) = (url.to_string(), nav::place(url), log_file.to_path_buf());
    // The address is one argument to a fixed program, never part of a command line.
    thread::spawn(move || match Command::new("/usr/bin/open").arg(address).status() {
        Ok(status) if status.success() => log::note(&log_file, &format!("opened a link to {place} in the browser")),
        Ok(status) => log::note(&log_file, &format!("the browser did not open a link to {place} ({status})")),
        Err(e) => log::note(&log_file, &format!("the browser could not be started for a link to {place}: {e}")),
    });
}

/// Opens one window on the service. It may load the service's own address and nothing else.
fn open(app: &AppHandle, label: &str, at: Option<Window>, show: bool) -> Result<WebviewWindow, String> {
    let shell = app.state::<Shell>();
    let Service { port, token } = held(&shell.service).clone().ok_or("The service is not reached yet.")?;
    let log_file = shell.log_file().ok_or("The state folder is not known.")?;
    if !shell.prove() {
        return Err("The service does not answer now.".into());
    }
    let mut config = window_config(app, "main")?;
    config.label = label.into();
    if label != "main" {
        // The first window tells the number and what is new, also when nobody sees it. The others may rest then.
        config.background_throttling = Some(BackgroundThrottlingPolicy::Throttle);
    }
    let usual = Rect { x: f64::NAN, y: 0.0, width: config.width, height: config.height };
    let mut at = at.unwrap_or(Window { at: usual, full: false, zoom: 1.0, address: String::new(), closed: false, name: String::new() });
    at.closed &= !show;
    at.at = places::fit(at.at, &screens(app)).unwrap_or(Rect { x: 0.0, ..at.at });
    if !places::is_address(&at.address) {
        at.address.clear();
    }
    config.url = WebviewUrl::External(nav::service_url(port, &token, &at.address)?);
    let (moves_log, windows_log) = (log_file.clone(), log_file.clone());
    let (moves, windows) = (app.clone(), app.clone());
    let back = {
        let mut book = held(&shell.book);
        let (name, back) = book.name(label, &at.name);
        at.name = name;
        book.open.insert(label.into(), at.clone());
        back
    };
    // Both are the app's own words: a name that `places::name_for` made, and yes or no.
    let which = format!("{}({:?}, {back})", include_str!("../../ui/window.js").trim_end(), at.name);
    let built = WebviewWindowBuilder::from_config(app, &config)
        .map_err(|e| format!("The window could not be prepared: {e}."))?
        .position(at.at.x, at.at.y)
        .inner_size(at.at.width, at.at.height)
        .fullscreen(at.full && show)
        .initialization_script(include_str!("../../ui/bar.js"))
        .initialization_script(which)
        .visible(show)
        .on_navigation(move |to| match nav::decide(to, port) {
            // The page holds what signs in. Whoever sits on the port now has to be the service, each time that something loads.
            nav::Nav::Allow => to.scheme() == "about" || moves.state::<Shell>().prove(),
            nav::Nav::External => {
                open_in_browser(&moves, to, &moves_log);
                false
            }
            nav::Nav::Block => {
                log::note(&moves_log, &format!("blocked a move to {}", nav::place(to)));
                false
            }
        })
        .on_new_window(move |to, _features| {
            if nav::decide(&to, port) == nav::Nav::External {
                open_in_browser(&windows, &to, &windows_log);
            } else {
                log::note(&windows_log, &format!("blocked a new window for {}", nav::place(&to)));
            }
            NewWindowResponse::Deny
        })
        .on_page_load(|window, load| {
            if load.event() == PageLoadEvent::Started {
                begins_again(&window);
            }
        })
        // The title is in no title bar. The Window menu and Mission Control show it.
        .on_document_title_changed(|window, title| {
            let _ = window.set_title(&crate::words::one_line(&title, 80));
        })
        .build();
    let window = built.map_err(|e| {
        held(&shell.book).open.remove(label);
        format!("The window could not be opened: {e}.")
    })?;
    if at.zoom != 1.0 {
        let _ = window.set_zoom(at.zoom);
    }
    shell.windows_changed();
    Ok(window)
}

/// A page that loads anew has forgotten what it asked for.
fn begins_again(window: &WebviewWindow) {
    let shell = window.state::<Shell>();
    leave_panels(window.app_handle(), window.label());
    shell.ears.deaf(window.label());
    shell.far.leave(window.label());
    shell.saves.forget(window.label());
    if window.label() == "main" {
        *held(&shell.status) = Default::default();
        sign::draw(window.app_handle());
    }
}

/// The page that asked for a secret or a yes goes, or cannot be seen any more. So does the window for it, or it would keep what was typed
/// where nobody sees it, and no other page could ask.
fn leave_panels(app: &AppHandle, label: &str) {
    if held(&app.state::<Shell>().panel_over).as_deref() == Some(label) {
        let _ = app.run_on_main_thread(|| {
            mac::secret_window::leave();
            mac::yes_window::close();
        });
    }
}

/// Loads the page anew in every window, at its place, with the token as it is now.
pub fn load_again(app: &AppHandle) {
    let shell = app.state::<Shell>();
    let Some(Service { port, token }) = held(&shell.service).clone() else { return };
    for window in pages(app) {
        let place = held(&shell.book).open.get(window.label()).map(|window| window.address.clone()).unwrap_or_default();
        let loaded = nav::service_url(port, &token, &place).and_then(|mut url| {
            // Only another part behind the "#" would not load anything.
            url.set_query(Some(&format!("again={}", clock::now(false).at)));
            window.navigate(url).map_err(|e| e.to_string())
        });
        if let Err(e) = loaded {
            shell.say(&format!("a page could not be loaded again: {e}"));
        }
    }
}

/// Opens the main window, and those that were open last time. After a start at sign-in only the main one, and hidden.
pub fn open_all(app: &AppHandle) -> Result<(), String> {
    let shell = app.state::<Shell>();
    if let Some(main) = app.get_webview_window("main") {
        // A second start can land while the first is finishing. One is enough.
        let _ = main.set_focus();
        return Ok(());
    }
    let quietly = shell.quietly.load(Ordering::SeqCst);
    let (first, stays) = {
        let mut book = held(&shell.book);
        let stays = book.first_stays_closed();
        ((!book.later.is_empty()).then(|| book.later.remove(0)), stays)
    };
    open(app, "main", first, !quietly && !stays)?;
    if !quietly {
        open_later(app);
    }
    Ok(())
}

fn open_later(app: &AppHandle) {
    let shell = app.state::<Shell>();
    let later = std::mem::take(&mut held(&shell.book).later);
    for window in later.into_iter().take(places::MOST_WINDOWS - 1) {
        let label = held(&shell.book).next_label();
        if let Err(e) = open(app, &label, Some(window), true) {
            shell.say(&e);
        }
    }
}

/// One more window, beside the one that asked.
pub fn open_more(app: &AppHandle, from: &str, address: &str) -> Result<(), String> {
    let shell = app.state::<Shell>();
    if pages(app).len() >= places::MOST_WINDOWS {
        return Err(format!("There are {} windows already.", places::MOST_WINDOWS));
    }
    let front = app.get_webview_window(from).and_then(|window| place(&window));
    let zoom = held(&shell.book).open.get(from).map_or(1.0, |window| window.zoom);
    let at = front.and_then(|front| places::beside(front, &screens(app))).map(|at| Window { at, full: false, zoom, address: address.into(), closed: false, name: String::new() });
    let label = held(&shell.book).next_label();
    open(app, &label, at, true)?.set_focus().map_err(|e| e.to_string())
}

/// Brings a window to the front, the main one when no other is named. Works from any thread.
pub fn show(app: &AppHandle, window: Option<WebviewWindow>) {
    let shell = app.state::<Shell>();
    let quietly = shell.quietly.swap(false, Ordering::SeqCst);
    // Those that waited come now. The first one only when it was not closed the last time.
    let others = quietly && window.is_none() && held(&shell.book).first_stays_closed();
    let window = window.or_else(|| app.get_webview_window("main")).or_else(|| app.get_webview_window(first_window::LABEL));
    if let Some(window) = window.filter(|_| !others) {
        opened_again(app, window.label());
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
    if quietly {
        let app = app.clone();
        thread::spawn(move || open_later(&app));
    }
}

/// The person sees this window again, so it is not a closed one any more, also when it was just about to go.
fn opened_again(app: &AppHandle, label: &str) {
    let shell = app.state::<Shell>();
    let was = {
        let mut book = held(&shell.book);
        if book.hiding.as_deref() == Some(label) {
            book.hiding = None;
        }
        book.open.get_mut(label).is_some_and(|window| std::mem::take(&mut window.closed))
    };
    if was {
        shell.windows_changed();
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || bar::draw(&handle));
    }
}

/// The one key for everywhere: hides the app when it is in front, and shows it otherwise. On the main thread.
pub fn toggle(app: &AppHandle) {
    if in_front(app) {
        let _ = app.hide();
    } else {
        let _ = app.show();
        show(app, front(app));
    }
}

pub fn set_zoom(app: &AppHandle, window: &WebviewWindow, to: f64) {
    let shell = app.state::<Shell>();
    let to = places::zoom_within(to);
    if window.set_zoom(to).is_ok() {
        if let Some(kept) = held(&shell.book).open.get_mut(window.label()) {
            kept.zoom = to;
        }
        shell.windows_changed();
    }
}

/// From the menu: a step, or back to the usual size.
pub fn step_zoom(app: &AppHandle, larger: Option<bool>) {
    let Some(window) = front(app) else { return };
    let shell = app.state::<Shell>();
    let now = held(&shell.book).open.get(window.label()).map_or(1.0, |window| window.zoom);
    let to = larger.map_or(1.0, |larger| places::zoom_step(now, larger));
    set_zoom(app, &window, to);
    shell.ears.tell(window.label(), Event::Zoom { to });
}

/// The page window that this window of the system is.
fn ours(app: &AppHandle, native: &objc2_app_kit::NSWindow) -> Option<WebviewWindow> {
    pages(app).into_iter().find(|window| window.ns_window().is_ok_and(|other| std::ptr::eq(other.cast(), native)))
}

/// How high the bar at the top of a window of ours is, or nothing for any other window. On the main thread.
pub fn bar_height(app: &AppHandle, native: &objc2_app_kit::NSWindow) -> Option<f64> {
    // The first row of the page at its usual size. It grows with the text of the page, which has its own size (`text_size`).
    const BAR: f64 = 44.0;
    let window = ours(app, native)?;
    let zoom = held(&app.state::<Shell>().book).open.get(window.label()).map_or(1.0, |window| window.zoom);
    Some(BAR * zoom * mac::sizes::times())
}

/// The window behind it, for a sheet of the system. On the main thread.
pub fn native(mtm: MainThreadMarker, window: &WebviewWindow) -> Option<objc2::rc::Retained<objc2_app_kit::NSWindow>> {
    let native = window.ns_window().ok()?;
    // SAFETY: Tauri still holds the window, and this runs on the thread that would close it.
    unsafe { mac::window(mtm, native) }
}

/// Hides the main window. The factory and the page go on. On the main thread.
pub fn hide(app: &AppHandle, window: &WebviewWindow) {
    let shell = app.state::<Shell>();
    leave_panels(app, window.label());
    if let Some(kept) = held(&shell.book).open.get_mut(window.label()) {
        kept.closed = true;
    }
    shell.windows_changed();
    bar::draw(app);
    if window.is_fullscreen().unwrap_or(false) {
        // Hidden in full screen, it would leave an empty screen behind. `full` hears when it has left that.
        held(&shell.book).hiding = Some(window.label().into());
        let _ = window.set_fullscreen(false);
    } else {
        let _ = window.hide();
    }
}

/// A window has a screen of its own from now on, or has it no more. On the main thread.
pub fn full(app: &AppHandle, native: &objc2_app_kit::NSWindow, on: bool) {
    let Some(window) = ours(app, native) else { return };
    let shell = app.state::<Shell>();
    note(&shell, &window);
    shell.ears.tell(window.label(), Event::Full { on });
    if !on && held(&shell.book).hiding.take_if(|label| label == window.label()).is_some() {
        let _ = window.hide();
    }
}

pub fn on_event(app: &AppHandle, label: &str, event: &WindowEvent) {
    if !is_page(label) {
        return;
    }
    let shell = app.state::<Shell>();
    let Some(window) = app.get_webview_window(label) else {
        if let WindowEvent::Destroyed = event {
            forget(app, label);
        }
        return;
    };
    match event {
        WindowEvent::CloseRequested { api, .. } => {
            note(&shell, &window);
            if !closing::asked(app, &window) {
                api.prevent_close();
            }
        }
        WindowEvent::Moved(_) | WindowEvent::Resized(_) => note(&shell, &window),
        WindowEvent::Focused(true) => {
            let before = held(&shell.book).front.replace(label.into());
            if before.as_deref() != Some(label) {
                bar::draw(app);
            }
            // What waited to call has been seen, also what waits for the end of the quiet hours.
            clock::send(app);
            shell.wake_clock();
        }
        WindowEvent::Focused(false) => note(&shell, &window),
        WindowEvent::Destroyed => forget(app, label),
        _ => {}
    }
}

fn forget(app: &AppHandle, label: &str) {
    let shell = app.state::<Shell>();
    leave_panels(app, label);
    shell.ears.gone(label);
    shell.far.leave(label);
    shell.saves.forget(label);
    held(&shell.menus).remove(label);
    {
        let mut book = held(&shell.book);
        book.open.remove(label);
        if book.front.as_deref() == Some(label) {
            book.front = None;
        }
    }
    shell.windows_changed();
    bar::draw(app);
}
