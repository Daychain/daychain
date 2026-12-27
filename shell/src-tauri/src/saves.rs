//! Files that a page saves. The person chose the place in the system's window; the page gives the content piece by piece, so that
//! a long recording never stands in memory. Nothing is at the place before all of it is there.

use std::collections::HashMap;
use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::os::unix::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};

/// Of one piece, before it is packed as text.
pub const PIECE: usize = 1024 * 1024;
const AT_ONCE: usize = 8;

struct Save {
    window: String,
    file: File,
    beside: PathBuf,
    place: PathBuf,
    /// The same for every way to write this place.
    same: PathBuf,
}

impl Drop for Save {
    fn drop(&mut self) {
        // After `finish` it is gone from here already.
        let _ = fs::remove_file(&self.beside);
    }
}

#[derive(Default)]
struct Open {
    last: u32,
    saves: HashMap<u32, Arc<Mutex<Save>>>,
}

#[derive(Default)]
pub struct Saves(Mutex<Open>);

const GONE: &str = "This file is no longer open.";

/// One name for a place, however it is written: through a link, or with other capitals, which a Mac does not tell apart.
fn same(place: &Path, name: &str) -> PathBuf {
    let folder = place.parent().and_then(|folder| fs::canonicalize(folder).ok()).unwrap_or_default();
    folder.join(name.to_lowercase())
}

fn failed(place: &Path, e: std::io::Error) -> String {
    format!("{} could not be written: {e}.", place.display())
}

impl Saves {
    fn open(&self) -> std::sync::MutexGuard<'_, Open> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Begins a file at the place that the person chose. The number names it for the calls that follow.
    pub fn begin(&self, window: &str, place: &Path) -> Result<u32, String> {
        let mut open = self.open();
        if open.saves.len() >= AT_ONCE {
            return Err("Too many files are being saved at once.".into());
        }
        let name = place.file_name().ok_or("This place has no name.")?.to_string_lossy().into_owned();
        let same = same(place, &name);
        if open.saves.values().any(|save| save.lock().unwrap_or_else(PoisonError::into_inner).same == same) {
            return Err(format!("{name} is being saved already. Choose another name, or wait until it is there."));
        }
        // A name that nobody can know before, and a file that was not there: nothing of somebody else is written into, nor a link followed.
        let new = crate::health::nonce().ok_or("The system gives no random numbers.")?;
        let beside = place.with_file_name(format!(".daychain-{}.part", &new[..16]));
        let file = OpenOptions::new().write(true).create_new(true).custom_flags(libc::O_NOFOLLOW).open(&beside).map_err(|e| failed(place, e))?;
        open.last += 1;
        let number = open.last;
        open.saves.insert(number, Arc::new(Mutex::new(Save { window: window.into(), file, beside, place: place.into(), same })));
        Ok(number)
    }

    /// Only the window that began a file can go on with it.
    fn find(&self, window: &str, number: u32) -> Result<Arc<Mutex<Save>>, String> {
        let open = self.open();
        let save = open.saves.get(&number).ok_or(GONE)?;
        let own = save.lock().unwrap_or_else(PoisonError::into_inner).window == window;
        if own { Ok(save.clone()) } else { Err(GONE.into()) }
    }

    pub fn write(&self, window: &str, number: u32, piece: &[u8]) -> Result<(), String> {
        let save = self.find(window, number)?;
        let mut save = save.lock().unwrap_or_else(PoisonError::into_inner);
        let place = save.place.clone();
        save.file.write_all(piece).map_err(|e| failed(&place, e))
    }

    /// Puts the file in its place, or throws away what was written.
    pub fn finish(&self, window: &str, number: u32, keep: bool) -> Result<(), String> {
        self.find(window, number)?;
        let Some(save) = self.open().saves.remove(&number) else { return Err(GONE.into()) };
        if !keep {
            return Ok(());
        }
        let save = save.lock().unwrap_or_else(PoisonError::into_inner);
        save.file.sync_all().and_then(|()| fs::rename(&save.beside, &save.place)).map_err(|e| failed(&save.place, e))
    }

    /// The window is gone or shows another page: what it had begun is thrown away.
    pub fn forget(&self, window: &str) {
        self.open().saves.retain(|_, save| save.lock().unwrap_or_else(PoisonError::into_inner).window != window);
    }
}

/// The name that stands in the window of the system: the last part of what the page gave, without what a path or a hidden file has.
pub fn suggested(name: &str) -> String {
    let last = name.rsplit(['/', '\\', ':']).next().unwrap_or_default();
    let plain = crate::words::one_line(last, 120);
    let plain = plain.trim_start_matches('.').trim();
    if plain.is_empty() { "Untitled".into() } else { plain.into() }
}

/// Reads base64 as `btoa` writes it.
pub fn unpack(text: &str) -> Option<Vec<u8>> {
    let bytes = text.as_bytes();
    if !bytes.len().is_multiple_of(4) || bytes.len() / 4 * 3 > PIECE + 2 {
        return None;
    }
    let body = text.trim_end_matches('=');
    if bytes.len() - body.len() > 2 {
        return None;
    }
    let mut out = Vec::with_capacity(body.len() * 3 / 4);
    let (mut held, mut bits) = (0u32, 0u32);
    for b in body.bytes() {
        let six = match b {
            b'A'..=b'Z' => b - b'A',
            b'a'..=b'z' => b - b'a' + 26,
            b'0'..=b'9' => b - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            _ => return None,
        };
        held = (held << 6) | u32::from(six);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((held >> bits) as u8);
            held &= (1 << bits) - 1;
        }
    }
    (held == 0).then_some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_is_at_its_place_only_when_it_is_whole() {
        let dir = tempfile::tempdir().expect("temp dir");
        let place = dir.path().join("report.txt");
        fs::write(&place, "the older one").expect("write");
        let saves = Saves::default();
        let number = saves.begin("main", &place).expect("begin");
        saves.write("main", number, b"one ").expect("write");
        saves.write("main", number, b"two").expect("write");
        assert_eq!(fs::read_to_string(&place).expect("read"), "the older one");
        saves.finish("main", number, true).expect("finish");
        assert_eq!(fs::read_to_string(&place).expect("read"), "one two");
        assert_eq!(fs::read_dir(dir.path()).expect("list").count(), 1);
        assert!(saves.write("main", number, b"more").is_err());
    }

    #[test]
    fn what_is_given_up_leaves_nothing() {
        let dir = tempfile::tempdir().expect("temp dir");
        let saves = Saves::default();
        let one = saves.begin("main", &dir.path().join("a")).expect("begin");
        saves.finish("main", one, false).expect("finish");
        let two = saves.begin("main-2", &dir.path().join("b")).expect("begin");
        saves.write("main-2", two, b"half").expect("write");
        saves.forget("main-2");
        assert_eq!(fs::read_dir(dir.path()).expect("list").count(), 0);
        assert!(saves.finish("main-2", two, true).is_err());
    }

    #[test]
    fn two_saves_never_mix() {
        let dir = tempfile::tempdir().expect("temp dir");
        std::os::unix::fs::symlink(dir.path(), dir.path().join("link")).expect("link");
        let saves = Saves::default();
        let one = saves.begin("main", &dir.path().join("Report.txt")).expect("begin");
        // The same place, from another window and written in other ways.
        for name in ["Report.txt", "report.TXT", "link/Report.txt"] {
            assert!(saves.begin("main-2", &dir.path().join(name)).expect_err(name).contains("being saved already"));
        }
        let two = saves.begin("main-2", &dir.path().join("Other.txt")).expect("another place");
        saves.write("main", one, b"one").expect("write");
        saves.write("main-2", two, b"two").expect("write");
        saves.finish("main", one, true).expect("finish");
        saves.finish("main-2", two, true).expect("finish");
        assert_eq!(fs::read_to_string(dir.path().join("Report.txt")).expect("read"), "one");
        assert_eq!(fs::read_to_string(dir.path().join("Other.txt")).expect("read"), "two");
        // When it is there, it can be saved again.
        saves.begin("main-2", &dir.path().join("Report.txt")).expect("again");
    }

    #[test]
    fn the_file_beside_it_is_new_and_its_name_is_not_known_before() {
        let dir = tempfile::tempdir().expect("temp dir");
        let mine = dir.path().join("mine.txt");
        fs::write(&mine, "mine").expect("write");
        // The name that an earlier version used, laid out as a trap.
        std::os::unix::fs::symlink(&mine, dir.path().join(format!(".a.{}.part", std::process::id()))).expect("link");
        let saves = Saves::default();
        let number = saves.begin("main", &dir.path().join("a")).expect("begin");
        saves.write("main", number, b"other").expect("write");
        assert_eq!(fs::read_to_string(&mine).expect("read"), "mine");
    }

    #[test]
    fn a_window_cannot_write_into_the_file_of_another() {
        let dir = tempfile::tempdir().expect("temp dir");
        let saves = Saves::default();
        let number = saves.begin("main", &dir.path().join("a")).expect("begin");
        assert!(saves.write("main-2", number, b"x").is_err());
        assert!(saves.finish("main-2", number, true).is_err());
        assert!(saves.write("main", number + 1, b"x").is_err());
        for n in 1..AT_ONCE {
            saves.begin("main", &dir.path().join(format!("f{n}"))).expect("begin");
        }
        assert!(saves.begin("main", &dir.path().join("one too many")).is_err());
    }

    #[test]
    fn a_suggested_name_is_no_path() {
        assert_eq!(suggested("report.html"), "report.html");
        assert_eq!(suggested("../../.ssh/authorized_keys"), "authorized_keys");
        assert_eq!(suggested(".zshrc"), "zshrc");
        assert_eq!(suggested("a\nb\u{202e}.txt"), "a b.txt");
        assert_eq!(suggested("/"), "Untitled");
        assert_eq!(suggested(".."), "Untitled");
    }

    #[test]
    fn base64_is_read_strictly() {
        for (text, bytes) in [("", ""), ("Zg==", "f"), ("Zm8=", "fo"), ("Zm9v", "foo"), ("Zm9vYmFy", "foobar")] {
            assert_eq!(unpack(text), Some(bytes.as_bytes().to_vec()));
        }
        assert_eq!(unpack("//79"), Some(vec![0xff, 0xfe, 0xfd]));
        for bad in ["Zg", "Zg=", "Zh==", "Z===", "====", "Zm9v\n", "Zm-_", "Zm=v"] {
            assert_eq!(unpack(bad), None, "{bad}");
        }
        assert!(unpack(&"AAAA".repeat(PIECE / 3 + 2)).is_none());
    }
}
