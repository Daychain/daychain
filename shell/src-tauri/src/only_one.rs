//! One app for one state folder. A second start brings the first one to the front and ends.

use std::fs::{File, OpenOptions};
use std::io::{Read, Seek, Write};
use std::os::fd::AsRawFd;
use std::os::unix::fs::OpenOptionsExt;
use std::path::Path;

/// Held as long as the app runs. The system lets go of it when the process ends, also after a crash.
pub struct Only(#[allow(dead_code)] File);

pub enum Start {
    First(Only),
    /// The process that was here first, when it is known.
    Second(Option<i32>),
}

pub fn claim(file: &Path) -> std::io::Result<Start> {
    let mut lock = OpenOptions::new().read(true).write(true).create(true).truncate(false).mode(0o600).custom_flags(libc::O_NOFOLLOW).open(file)?;
    // SAFETY: the descriptor belongs to `lock` and is open.
    if unsafe { libc::flock(lock.as_raw_fd(), libc::LOCK_EX | libc::LOCK_NB) } != 0 {
        let mut text = String::new();
        let _ = Read::by_ref(&mut lock).take(20).read_to_string(&mut text);
        return Ok(Start::Second(text.trim().parse().ok().filter(|pid| *pid > 1)));
    }
    lock.set_len(0)?;
    lock.rewind()?;
    writeln!(lock, "{}", std::process::id())?;
    Ok(Start::First(Only(lock)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_second_start_finds_the_first() {
        let dir = tempfile::tempdir().expect("temp dir");
        let file = dir.path().join("app.lock");
        let Start::First(first) = claim(&file).expect("claim") else { panic!("nobody was here") };
        // The lock belongs to the opened file, so a second opening in this process stands for a second process.
        match claim(&file).expect("claim") {
            Start::Second(pid) => assert_eq!(pid, i32::try_from(std::process::id()).ok()),
            Start::First(_) => panic!("two at once"),
        }
        drop(first);
        assert!(matches!(claim(&file).expect("claim"), Start::First(_)));
    }

    #[test]
    fn what_a_crash_left_behind_stops_nobody() {
        let dir = tempfile::tempdir().expect("temp dir");
        let file = dir.path().join("app.lock");
        std::fs::write(&file, "999999 and a longer text than a number\n").expect("write");
        assert!(matches!(claim(&file).expect("claim"), Start::First(_)));
        assert_eq!(std::fs::read_to_string(&file).expect("read"), format!("{}\n", std::process::id()));
    }
}
