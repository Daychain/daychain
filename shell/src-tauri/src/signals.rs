//! Turns a stop signal into a normal quit, so a service this app started is stopped with it. And hears a second start of the app,
//! which asks this one to show itself.

use std::fs::File;
use std::io::{self, Read};
use std::os::fd::FromRawFd;
use std::sync::atomic::{AtomicI32, Ordering};
use std::thread;

/// What a second start sends. A program that does not listen yet ignores it.
pub const SHOW: libc::c_int = libc::SIGINFO;

static WAKE: AtomicI32 = AtomicI32::new(-1);

// A signal handler may only do very little. This one writes a single byte to a pipe.
extern "C" fn on_signal(signal: libc::c_int) {
    let pipe = WAKE.load(Ordering::Relaxed);
    if pipe >= 0 {
        // SAFETY: write is safe to call from a signal handler; the pipe stays open for the life of the process.
        unsafe { libc::write(pipe, [u8::from(signal == SHOW)].as_ptr().cast(), 1) };
    }
}

/// On a thread of its own: calls `show` each time a second start asks for it, and `quit` once when the process is asked to stop
/// (terminate, interrupt, hang-up).
pub fn listen(show: impl Fn() + Send + 'static, quit: impl FnOnce() + Send + 'static) -> io::Result<()> {
    let mut ends = [0 as libc::c_int; 2];
    // SAFETY: `ends` has room for the two descriptors pipe writes.
    if unsafe { libc::pipe(ends.as_mut_ptr()) } != 0 {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: the read end was just created and is owned by nothing else.
    let mut wake = unsafe { File::from_raw_fd(ends[0]) };
    WAKE.store(ends[1], Ordering::Relaxed);
    let handler = on_signal as extern "C" fn(libc::c_int) as libc::sighandler_t;
    for signal in [libc::SIGTERM, libc::SIGINT, libc::SIGHUP, SHOW] {
        // SAFETY: installs a handler that only calls write.
        unsafe { libc::signal(signal, handler) };
    }
    thread::spawn(move || {
        let mut what = [0u8; 1];
        while wake.read_exact(&mut what).is_ok() {
            if what[0] == 0 {
                return quit();
            }
            show();
        }
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc::channel;
    use std::time::Duration;

    #[test]
    fn a_second_start_shows_the_app_and_a_stop_quits_it() {
        let (say, heard) = channel();
        let quits = say.clone();
        listen(move || say.send("show").expect("heard"), move || quits.send("quit").expect("heard")).expect("listen");
        let next = || heard.recv_timeout(Duration::from_secs(5)).expect("a signal");
        for (signal, what) in [(SHOW, "show"), (SHOW, "show"), (libc::SIGTERM, "quit")] {
            // SAFETY: the handler for it was installed above.
            unsafe { libc::raise(signal) };
            assert_eq!(next(), what);
        }
    }
}
