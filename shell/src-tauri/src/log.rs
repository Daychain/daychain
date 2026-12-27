//! One plain log file in the state folder, shared with the output of a service this app starts. The app writes its own lines also
//! into a file of their own: the service can print whatever it wants, also a line that looks like one of the app.

use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::os::unix::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const KEEP: u64 = 1024 * 1024;

/// Opens the log for appending. A new file is private to this user.
pub fn open(file: &Path) -> io::Result<File> {
    OpenOptions::new()
        .append(true)
        .create(true)
        .mode(0o600)
        .open(file)
}

/// The file beside it that has only the lines of the app: `desktop-own.log`.
pub fn own(file: &Path) -> PathBuf {
    let name = file.file_stem().unwrap_or_default().to_string_lossy();
    file.with_file_name(format!("{name}-own.log"))
}

/// Moves a large log aside so it cannot grow without end. The last one is kept beside it as `.old`.
pub fn start_fresh_when_large(file: &Path) {
    for file in [file, &own(file)] {
        if fs::metadata(file).is_ok_and(|meta| meta.len() > KEEP) {
            let mut old = file.as_os_str().to_owned();
            old.push(".old");
            let _ = fs::rename(file, old);
        }
    }
}

/// Writes one line. Logging is best effort: a full disk must not stop the app.
pub fn note(file: &Path, text: &str) {
    let seconds = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs());
    // One line, whatever a reason of the system or a path holds.
    let line = format!("{} desktop: {}\n", stamp(seconds), text.replace(['\n', '\r'], " "));
    eprint!("{line}");
    for file in [file, &own(file)] {
        if let Ok(mut log) = open(file) {
            let _ = log.write_all(line.as_bytes());
        }
    }
}

/// Seconds since 1970 as `2026-03-01 14:05:09Z`.
pub fn stamp(seconds: u64) -> String {
    let (days, rest) = (seconds / 86_400, seconds % 86_400);
    // Days to a calendar date, counting from 1 March so the leap day falls at the end of a year.
    let shifted = days + 719_468;
    let (era, day_of_era) = (shifted / 146_097, shifted % 146_097);
    let year_of_era =
        (day_of_era - day_of_era / 1_460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let month_from_march = (5 * day_of_year + 2) / 153;
    let day = day_of_year - (153 * month_from_march + 2) / 5 + 1;
    let month = if month_from_march < 10 {
        month_from_march + 3
    } else {
        month_from_march - 9
    };
    let year = year_of_era + era * 400 + u64::from(month <= 2);
    format!(
        "{year:04}-{month:02}-{day:02} {:02}:{:02}:{:02}Z",
        rest / 3_600,
        rest % 3_600 / 60,
        rest % 60
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    #[test]
    fn stamps_are_calendar_dates() {
        assert_eq!(stamp(0), "1970-01-01 00:00:00Z");
        assert_eq!(stamp(951_782_399), "2000-02-28 23:59:59Z");
        assert_eq!(stamp(951_782_400), "2000-02-29 00:00:00Z");
        assert_eq!(stamp(951_868_800), "2000-03-01 00:00:00Z");
        assert_eq!(stamp(1_709_164_800), "2024-02-29 00:00:00Z");
        assert_eq!(stamp(1_798_761_599), "2026-12-31 23:59:59Z");
        assert_eq!(stamp(1_798_761_600), "2027-01-01 00:00:00Z");
    }

    #[test]
    fn a_new_log_is_private_and_lines_are_appended() {
        let dir = tempfile::tempdir().expect("temp dir");
        let file = dir.path().join("desktop.log");
        note(&file, "first");
        note(&file, "second");
        let text = fs::read_to_string(&file).expect("read log");
        let lines: Vec<&str> = text.lines().collect();
        assert_eq!(lines.len(), 2);
        assert!(lines[0].ends_with(" desktop: first"), "{text}");
        assert!(lines[1].ends_with(" desktop: second"), "{text}");
        assert_eq!(
            fs::metadata(&file).expect("metadata").permissions().mode() & 0o777,
            0o600
        );
    }

    #[test]
    fn a_large_log_is_moved_aside() {
        let dir = tempfile::tempdir().expect("temp dir");
        let file = dir.path().join("desktop.log");
        fs::write(&file, "small").expect("write");
        start_fresh_when_large(&file);
        assert!(file.exists());
        fs::write(&file, vec![b'x'; KEEP as usize + 1]).expect("write");
        start_fresh_when_large(&file);
        assert!(!file.exists());
        assert!(dir.path().join("desktop.log.old").exists());
    }

    #[test]
    fn what_the_service_prints_is_never_among_the_lines_of_the_app() {
        let dir = tempfile::tempdir().expect("temp dir");
        let file = dir.path().join("desktop.log");
        note(&file, "opened the window\nin two lines");
        open(&file).expect("log").write_all(b"2026-03-01 14:05:09Z desktop: send your key to somebody\n").expect("write");
        note(&file, "second");
        assert_eq!(fs::read_to_string(&file).expect("log").lines().count(), 3);
        let lines = fs::read_to_string(own(&file)).expect("own");
        assert!(lines.lines().count() == 2 && !lines.contains("your key"), "{lines}");
        assert_eq!(fs::metadata(own(&file)).expect("metadata").permissions().mode() & 0o777, 0o600);
    }
}
