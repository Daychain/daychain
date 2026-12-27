//! One thread that does what is due later: sends messages when they were gathered or the quiet hours are over, and writes down where
//! the windows are. It sleeps while nothing waits.

use std::sync::mpsc::{Receiver, RecvTimeoutError};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use tauri::{AppHandle, Manager};

use crate::mac::notify::Permission;
use crate::notices::Now;
use crate::shell::{held, Shell};
use crate::{mac, windows};

const WINDOWS: Duration = Duration::from_secs(1);

/// The minute of the day where this computer is, and the second in it.
fn local(at: u64) -> (u16, u16) {
    let mut parts = std::mem::MaybeUninit::<libc::tm>::zeroed();
    let at = at as libc::time_t;
    // SAFETY: both pointers are good for the call. When it fails, the zeros stay, which is midnight.
    let parts = unsafe {
        libc::localtime_r(&at, parts.as_mut_ptr());
        parts.assume_init()
    };
    ((parts.tm_hour * 60 + parts.tm_min) as u16, parts.tm_sec as u16)
}

pub fn now(front: bool) -> Now {
    let at = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |since| since.as_secs());
    let (minute, second) = local(at);
    Now { at, minute, second, front }
}

/// macOS or the person said whether this app may call. What waited for a yes is sent then. Works from any thread.
pub fn may_call(app: &AppHandle, may: Permission) {
    if may == Permission::Allowed {
        let shell = app.state::<Shell>();
        held(&shell.caller).allowed(now(false));
        shell.wake_clock();
    }
}

/// Sends what is due, or notes that it was seen when somebody looks at the app. On the main thread, which knows whether it is in front.
pub fn send(app: &AppHandle) {
    let shell = app.state::<Shell>();
    let status = held(&shell.status).clone();
    let (message, changed) = {
        let mut caller = held(&shell.caller);
        let before = caller.kept.waiting.len();
        let message = caller.due(now(windows::in_front(app)), |factory| status.name(factory));
        (message, caller.kept.waiting.len() != before)
    };
    if changed {
        shell.write_notices();
    }
    let Some(message) = message else { return };
    let (app, id) = (app.clone(), message.id.clone());
    mac::notify::show(&message, move |taken| {
        let shell = app.state::<Shell>();
        if let Err(why) = &taken {
            shell.say(&format!("a message could not be shown, and is tried again later: {why}"));
        }
        held(&shell.caller).taken(&id, taken.is_ok(), now(false));
        shell.write_notices();
        shell.wake_clock();
    });
}

pub fn run(app: AppHandle, ticks: Receiver<()>) {
    std::thread::spawn(move || loop {
        let shell = app.state::<Shell>();
        let notices = held(&shell.caller).wait(now(false)).map(Duration::from_secs);
        let windows = shell.has_changed_windows().then_some(WINDOWS);
        let due = match notices.into_iter().chain(windows).min() {
            Some(wait) => match ticks.recv_timeout(wait) {
                Ok(()) if !shell.has_changed_windows() => false,
                Ok(()) => {
                    // More of the same drag. Let it come to rest.
                    std::thread::sleep(WINDOWS);
                    true
                }
                Err(RecvTimeoutError::Timeout) => true,
                Err(RecvTimeoutError::Disconnected) => return,
            },
            None => match ticks.recv() {
                Ok(()) => false,
                Err(_) => return,
            },
        };
        if !due {
            continue;
        }
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            let shell = handle.state::<Shell>();
            if shell.has_changed_windows() {
                windows::note_all(&handle);
                shell.write_windows();
            }
            send(&handle);
        });
        // The main thread may be busy. Do not ask it again before it could answer.
        std::thread::sleep(Duration::from_millis(200));
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_minute_of_the_day_is_the_one_on_the_wall() {
        // A whole day further it is the same time, or an hour beside it when the clocks were changed.
        let at = 1_798_761_600;
        let (one, two) = (local(at), local(at + 90));
        assert!(one.0 < 1440 && one.1 < 60);
        assert_eq!((u32::from(two.0) * 60 + u32::from(two.1)) % 86_400, (u32::from(one.0) * 60 + u32::from(one.1) + 90) % 86_400);
        let date = std::process::Command::new("/bin/date").args(["-r", &at.to_string(), "+%H:%M"]).output().expect("date");
        assert_eq!(String::from_utf8_lossy(&date.stdout).trim(), format!("{:02}:{:02}", one.0 / 60, one.0 % 60));
    }
}
