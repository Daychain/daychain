//! The small window for the time before there are pages: what the app waits for, or why it cannot start. Its page is part of the app, so it
//! is there when nothing else is. It shows words, and each of its buttons is one of a few fixed things.

use std::path::Path;
use std::process::Command;
use std::sync::atomic::Ordering;
use std::thread;

use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

use crate::shell::{held, Shell};
use crate::trouble::{Press, Word};
use crate::{config, nav, start, windows};

pub const LABEL: &str = "start";

const PRIVACY: &str = "x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?Privacy_FilesAndFolders";
const STORAGE: &str = "x-apple.systempreferences:com.apple.settings.Storage";

/// Shows these words, in the window that is there or in a new one. The same words again change nothing: whoever closed the window has read them.
pub fn say(app: &AppHandle, word: &Word) {
    let shell = app.state::<Shell>();
    if held(&shell.word).replace(word.clone()).as_ref() == Some(word) {
        return;
    }
    if !word.waits {
        shell.say(&format!("a window says: {} {}", word.title, word.said.replace('\n', " / ")));
    }
    if let Err(e) = show(app, &shell, word) {
        shell.say(&format!("the first window could not be shown: {e}"));
    }
}

fn show(app: &AppHandle, shell: &Shell, word: &Word) -> Result<(), String> {
    let count = shell.words.fetch_add(1, Ordering::Relaxed) + 1;
    let fragment = nav::word_fragment(count, word, shell.log_file().as_deref());
    if let Some(window) = app.get_webview_window(LABEL) {
        let mut url = window.url().map_err(|e| e.to_string())?;
        url.set_fragment(Some(&fragment));
        return window.navigate(url).map_err(|e| e.to_string());
    }
    let mut config = windows::window_config(app, LABEL)?;
    config.url = WebviewUrl::App(format!("start.html#{fragment}").into());
    let presses = app.clone();
    WebviewWindowBuilder::from_config(app, &config)
        .map_err(|e| e.to_string())?
        .on_navigation(move |to| match nav::decide_local(to) {
            nav::Local::Allow => true,
            nav::Local::Press(press) => {
                pressed(&presses, press);
                false
            }
            nav::Local::Block => false,
        })
        .on_new_window(|_to, _features| NewWindowResponse::Deny)
        .build()
        .map(drop)
        .map_err(|e| e.to_string())
}

/// There are pages now, or nothing is wrong any more.
pub fn close(app: &AppHandle) {
    held(&app.state::<Shell>().word).take();
    if let Some(window) = app.get_webview_window(LABEL) {
        let _ = window.close();
    }
}

fn pressed(app: &AppHandle, press: Press) {
    let shell = app.state::<Shell>();
    match press {
        Press::Again => {
            // The same trouble has to be said again, or nobody would see that it was tried.
            held(&shell.word).take();
            if shell.starting.load(Ordering::SeqCst) {
                shell.again.store(true, Ordering::SeqCst);
            } else {
                start::begin(app);
            }
        }
        Press::OtherPort => {
            let taken = shell.home.clone().and_then(|home| config::take_other_port(&home));
            match taken {
                Ok(port) => shell.say(&format!("the service has port {port} from now on")),
                Err(e) => shell.say(&format!("another port could not be taken: {e}")),
            }
            pressed(app, Press::Again);
        }
        Press::Privacy => open(app, &["--", PRIVACY]),
        Press::Storage => open(app, &["--", STORAGE]),
        Press::Log => {
            if let Some(file) = shell.log_file().filter(|file| Path::new(file).exists()) {
                open(app, &["-R", &file.to_string_lossy()]);
            }
        }
        // It is only told, and the pages are there.
        Press::GoOn => close(app),
        Press::Quit => app.exit(0),
    }
}

/// `open` of macOS, with a fixed address or our own file. It is waited for on a thread of its own.
fn open(app: &AppHandle, what: &[&str]) {
    let (app, what) = (app.clone(), what.iter().map(|part| part.to_string()).collect::<Vec<_>>());
    thread::spawn(move || match Command::new("/usr/bin/open").args(&what).status() {
        Ok(status) if status.success() => {}
        Ok(status) => app.state::<Shell>().say(&format!("macOS did not open {}: {status}", what[1])),
        Err(e) => app.state::<Shell>().say(&format!("macOS did not open {}: {e}", what[1])),
    });
}
