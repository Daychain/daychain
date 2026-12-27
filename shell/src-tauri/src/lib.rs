//! Daychain desktop shell: the native half of the app. The pages come from the local service, which this app attaches to or starts.
//!
//! What only a program on the Mac can do is here: calling a person, windows, the menu, the window for a secret. A page reaches it
//! through a short list of calls (`calls.rs`), and none of them decides anything in a factory.

// A build for people never answers "is it you?" by itself.
#[cfg(all(feature = "played-person", not(debug_assertions)))]
compile_error!("The feature played-person is for test builds only. Build without --release, or without the feature.");

pub mod agree;
pub mod bar;
pub mod calls;
pub mod clock;
pub mod closing;
pub mod config;
pub mod desk;
pub mod far;
pub mod far_calls;
pub mod first_window;
pub mod health;
pub mod items;
pub mod keep;
pub mod keys;
pub mod log;
pub mod mac;
pub mod menu;
pub mod nav;
pub mod notices;
pub mod only_one;
pub mod places;
pub mod proof;
pub mod saves;
pub mod secret;
pub mod service;
pub mod shell;
pub mod sign;
pub mod signals;
pub mod start;
pub mod status;
pub mod take_off;
pub mod tell;
pub mod terminal;
pub mod token;
pub mod trouble;
pub mod update;
pub mod windows;
pub mod words;

use std::env;
use std::path::PathBuf;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::thread;

use objc2::MainThreadMarker;
use tauri::{AppHandle, Context, Manager, RunEvent, Runtime};

use keys::Key;
use shell::{held, Shell, LOG};
use tell::From;

/// The configuration, the bundled pages and the permissions of this app. Tests build it with a stand-in for the system.
pub fn context<R: Runtime>() -> Context<R> {
    tauri::generate_context!()
}

/// What the app watches for as long as it runs. On the main thread, before the first window.
fn watch(app: &AppHandle) {
    let Some(mtm) = MainThreadMarker::new() else { return };
    let shell = app.state::<Shell>();
    shell.quietly.store(mac::login::started_at_login(), Ordering::SeqCst);
    clock::run(app.clone(), shell.clock());
    start::look_after(app.clone());

    let clicks = app.clone();
    mac::notify::listen(Box::new(move |item| {
        let app = clicks.clone();
        let _ = clicks.run_on_main_thread(move || sign::show(&app, item, From::Notice));
    }));

    let woken = app.clone();
    mac::power::watch(move |slept| {
        let shell = woken.state::<Shell>();
        held(&shell.caller).woke(clock::now(false));
        shell.wake_clock();
        // Much can have happened while the computer slept, also that something else came to the port.
        let app = woken.clone();
        thread::spawn(move || {
            let shell = app.state::<Shell>();
            shell.prove();
            for window in windows::pages(&app) {
                shell.ears.tell(window.label(), tell::Event::Woke { slept });
            }
        });
    });

    // From the Dock or another program. The end of the day waits for nobody: the service stops as always, and goes on tomorrow.
    let ends = app.clone();
    if let Err(why) = mac::ending::ask_first(mtm, move |day| day || sign::may_quit(&ends)) {
        shell.say(&format!("nobody is asked when the Dock ends the app: {why}"));
    }

    let bars = app.clone();
    mac::title_bar::watch(mtm, move |window| windows::bar_height(&bars, window));
    let screens = app.clone();
    mac::full_screen::watch(move |window, on| windows::full(&screens, window, on));

    let pressed = app.clone();
    mac::everywhere::listen(mtm, move || windows::toggle(&pressed));
    let key = held(&shell.choices).key.clone();
    if let Some(key) = key.and_then(|key| Key::for_everywhere(&key).ok()) {
        if let Err(why) = mac::everywhere::hold(mtm, Some(key)) {
            shell.say(&format!("the key for everywhere is not held: {why}"));
        }
    }
}

/// One app for one state folder. Gives back what has to be held, or nothing when this start is the second.
fn first(shell: &Shell) -> Option<Option<only_one::Only>> {
    // Without a folder there is a problem page to show, and nothing to share.
    let Ok(home) = &shell.home else { return Some(None) };
    if keep::state_folder(home).is_err() {
        return Some(None);
    }
    match keep::folder(home).and_then(|folder| only_one::claim(&folder.join("app.lock"))) {
        Ok(only_one::Start::First(only)) => Some(Some(only)),
        Ok(only_one::Start::Second(pid)) => {
            if let Some(pid) = pid {
                mac::bring_forward(pid);
            }
            None
        }
        Err(e) => {
            shell.say(&format!("whether another app runs is not known: {e}"));
            Some(None)
        }
    }
}

pub fn run() {
    let home = config::state_home(env::var("DAYCHAIN_HOME").ok().as_deref(), env::var_os("HOME").map(PathBuf::from).as_deref());
    if let Ok(home) = &home {
        log::start_fresh_when_large(&home.join(LOG));
    }
    let shell = Shell::new(home);
    let Some(_only) = first(&shell) else { return };

    let built = tauri::Builder::default()
        .manage(shell)
        // A start by the system at sign-in must not take the keyboard from anybody. A double click brings the app forward by itself.
        .activate_ignoring_other_apps(false)
        .invoke_handler(calls::gate)
        .on_menu_event(|app, event| bar::chosen(app, event.id().as_ref()))
        .on_window_event(|window, event| windows::on_event(window.app_handle(), window.label(), event))
        .setup(|app| {
            let app = app.handle();
            let desk: Arc<dyn calls::Desk> = Arc::new(desk::AppDesk(app.clone()));
            app.manage(desk);
            let (shown, stopped) = (app.clone(), app.clone());
            let show = move || windows::show(&shown, windows::front(&shown));
            if let Err(e) = signals::listen(show, move || stopped.exit(0)) {
                app.state::<Shell>().say(&format!("stop signals are not handled: {e}"));
            }
            bar::draw(app);
            watch(app);
            start::begin(app);
            Ok(())
        })
        .build(context());
    match built {
        Ok(app) => app.run(|app, event| match event {
            RunEvent::Opened { urls } => {
                // Any program and any page can open a link of ours. It can say what to show, and nothing else.
                if let Some(item) = urls.iter().find_map(items::from_link) {
                    sign::show(app, item, From::Link);
                }
            }
            RunEvent::Reopen { has_visible_windows, .. } => {
                if !has_visible_windows {
                    windows::show(app, None);
                }
            }
            RunEvent::Exit => {
                windows::note_all(app);
                let shell = app.state::<Shell>();
                shell.write_windows();
                shell.far.close();
                if let Some(log_file) = shell.log_file() {
                    service::shut_down(&shell.ours, &log_file);
                }
                // Nothing writes into the folders any more.
                take_off::finish(app);
            }
            _ => {}
        }),
        Err(e) => {
            eprintln!("Daychain could not start: {e}");
            std::process::exit(1);
        }
    }
}
