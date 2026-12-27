//! The words for the time before there are pages: what the app waits for, and when it cannot start, why and what to do about it.
//! They are for somebody who never saw a terminal. What a program printed stands below them, for whoever helps.

use std::ffi::CString;
use std::fs;
use std::io;
use std::os::unix::ffi::OsStrExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::mpsc::channel;
use std::thread;
use std::time::Duration;

use serde::Serialize;

use crate::service::{Fault, Wait};
use crate::{keep, words};

/// The buttons of the small window. The first one is the way on.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Press {
    /// Start, or start anew.
    Again,
    /// Opens the settings of macOS where a program is allowed to read files.
    Privacy,
    /// Opens the settings of macOS that say what fills the disk.
    Storage,
    /// Takes another port, and writes it into the settings of the service.
    OtherPort,
    /// Shows the log in the Finder.
    Log,
    /// Closes the small window. The pages are behind it.
    GoOn,
    Quit,
}

impl Press {
    pub const ALL: [Press; 7] = [Press::Again, Press::Privacy, Press::Storage, Press::OtherPort, Press::Log, Press::GoOn, Press::Quit];

    /// The word for it in the address that the page goes to.
    pub fn named(name: &str) -> Option<Press> {
        Press::ALL.into_iter().find(|press| serde_json::to_value(press).is_ok_and(|word| word == name))
    }
}

/// What the small window shows.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Word {
    /// It goes on by itself as soon as it can.
    pub waits: bool,
    pub title: String,
    pub what: String,
    /// What a person can do, one step each.
    pub todo: Vec<String>,
    pub presses: Vec<Press>,
    /// What a program printed or the system said.
    pub said: String,
}

/// What stands between the app and its folder.
#[derive(Clone, Debug, PartialEq)]
pub enum Shut {
    /// The disk is not connected.
    NoDisk(String),
    /// The system does not answer when the folder is used. It asks the person at this moment, or the disk sleeps.
    Silent(PathBuf),
    Refused(PathBuf),
    /// Nothing more fits on the disk.
    Full(String),
}

/// Less than this is no room for a factory: the store alone takes more when it is put in order.
const ROOM: u64 = 60 * 1024 * 1024;
const LOOKS: Duration = Duration::from_secs(2);
/// Less than this is said while everything still works, and only once until there is four times as much again.
const TIGHT: u64 = 500 * 1024 * 1024;

/// The name of an outer disk that a path is on. None: it is the disk of this Mac.
fn disk(path: &Path) -> Option<String> {
    let mut parts = path.strip_prefix("/Volumes").ok()?.components();
    Some(parts.next()?.as_os_str().to_string_lossy().into_owned())
}

/// How many bytes this user can still write there.
fn room(path: &Path) -> Option<u64> {
    space(path).map(|(left, _)| left)
}

/// What is left, and how much there is in all.
fn space(path: &Path) -> Option<(u64, u64)> {
    let path = CString::new(path.as_os_str().as_bytes()).ok()?;
    let mut info = std::mem::MaybeUninit::<libc::statvfs>::zeroed();
    // SAFETY: the path ends in a zero, and the buffer is the one that the call fills.
    let info = unsafe { (libc::statvfs(path.as_ptr(), info.as_mut_ptr()) == 0).then(|| info.assume_init())? };
    Some((info.f_bavail as u64 * info.f_frsize as u64, info.f_blocks as u64 * info.f_frsize as u64))
}

/// Whether it was said that the disk is nearly full.
#[derive(Default)]
pub struct Tight(bool);

impl Tight {
    /// What to say now, when there is something new to say. A small disk is only tight when little of it is left.
    pub fn looks(&mut self, home: &Path) -> Option<Word> {
        let (say, heard) = channel();
        let folder = home.to_path_buf();
        // As above: a disk that says nothing must not hold up the one that watches.
        thread::spawn(move || say.send(space(&folder)));
        let (left, all) = heard.recv_timeout(LOOKS).ok()??;
        self.hears(left, all).then(|| tight(left, disk(home).as_deref()))
    }

    fn hears(&mut self, left: u64, all: u64) -> bool {
        let least = TIGHT.min(all / 20);
        let tells = left < least && !self.0;
        self.0 = left < least || (self.0 && left < least * 4);
        tells
    }
}

fn tight(left: u64, disk: Option<&str>) -> Word {
    let place = disk.map_or("on this Mac".into(), |disk| format!("on the disk “{disk}”"));
    let what = format!("There are {} MB left {place}. When nothing is left, Daychain cannot write down what it does, and work stops.", left / (1024 * 1024));
    word("The disk is nearly full", what, &["Make some room: one gigabyte is enough to go on, ten are better."], &[Press::Storage, Press::GoOn])
}

/// The disk that is not there, by its name. Whoever connects it again has nothing to press.
pub fn is_back(name: &str) -> bool {
    Path::new("/Volumes").join(name).exists()
}

fn is_full(code: Option<i32>) -> bool {
    matches!(code, Some(libc::ENOSPC | libc::EDQUOT))
}

/// Reads and writes in the state folder as the service would, and says what is in the way. It never waits longer than two seconds.
pub fn in_the_way(home: &Path) -> Option<Shut> {
    let name = disk(home);
    if let Some(name) = name.as_ref().filter(|name| !Path::new("/Volumes").join(name).exists()) {
        return Some(Shut::NoDisk(name.clone()));
    }
    let (say, heard) = channel();
    let folder = home.to_path_buf();
    // A read that the system holds back cannot be ended. Then this thread stays until the system answers.
    thread::spawn(move || {
        let tried = keep::folder(&folder).and_then(|own| {
            let file = own.join("try");
            fs::write(&file, [0u8; 4096])?;
            fs::remove_file(&file)
        });
        let _ = say.send((tried.and_then(|()| fs::read_dir(&folder).map(drop)), room(&folder)));
    });
    let name = name.unwrap_or_else(|| "this Mac".into());
    match heard.recv_timeout(LOOKS) {
        Err(_) => Some(Shut::Silent(home.into())),
        Ok((Err(e), _)) if is_full(e.raw_os_error()) => Some(Shut::Full(name)),
        Ok((Err(e), _)) if matches!(e.kind(), io::ErrorKind::PermissionDenied | io::ErrorKind::ReadOnlyFilesystem) => Some(Shut::Refused(home.into())),
        Ok((_, Some(room))) if room < ROOM => Some(Shut::Full(name)),
        Ok(_) => None,
    }
}

/// The program that listens on a port, as the system names it.
pub fn who_has(port: u16) -> Option<String> {
    let out = Command::new("/usr/sbin/lsof").args(["-nP", &format!("-iTCP:{port}"), "-sTCP:LISTEN", "-Fc"]).output().ok()?;
    let text = String::from_utf8_lossy(&out.stdout).into_owned();
    let name = text.lines().find_map(|line| line.strip_prefix('c'))?;
    // It writes a space and other odd signs in names as "\x20".
    Some(words::one_line(&name.replace("\\x20", " "), 40)).filter(|name| !name.is_empty())
}

fn word(title: &str, what: String, todo: &[&str], presses: &[Press]) -> Word {
    Word { waits: false, title: title.into(), what, todo: todo.iter().map(|step| step.to_string()).collect(), presses: presses.to_vec(), said: String::new() }
}

const NO_START: &str = "Daychain could not start";

fn shut(shut: &Shut) -> Word {
    match shut {
        Shut::NoDisk(disk) => word(
            "A disk is missing",
            format!("Daychain keeps its work on the disk “{disk}”, and that disk is not connected."),
            &["Connect the disk. Daychain goes on by itself as soon as it is there."],
            &[Press::Again, Press::Quit],
        ),
        Shut::Silent(place) => word(
            "macOS holds something back",
            match disk(place) {
                Some(disk) => format!("Daychain asked for its folder on the disk “{disk}” and gets no answer. macOS may be asking you whether that is allowed, or the disk is only waking up."),
                None => "Daychain asked for its folder and gets no answer. macOS may be asking you whether that is allowed.".into(),
            },
            &["Look for a small window of macOS, also behind other windows, and press Allow.", "There is none? Open the privacy settings, choose Files and Folders, and switch Daychain on."],
            &[Press::Again, Press::Privacy, Press::Quit],
        ),
        Shut::Refused(place) => word(
            "macOS does not let Daychain in",
            match disk(place) {
                Some(disk) => format!("Daychain may not use its folder on the disk “{disk}”."),
                None => "Daychain may not use its own folder on this Mac.".into(),
            },
            &["Open the privacy settings, choose Files and Folders, and switch Daychain on.", "It stands there with everything on? Then the folder belongs to another user of this Mac, or its disk can only be read."],
            &[Press::Again, Press::Privacy, Press::Quit],
        ),
        Shut::Full(disk) => word(
            "The disk is full",
            if disk == "this Mac" { "There is no room left on this Mac, and Daychain cannot write down what it does.".into() } else { format!("There is no room left on the disk “{disk}”, and Daychain cannot write down what it does.") },
            &["Make some room: one gigabyte is enough to go on, ten are better.", "Then press Try again. Nothing of your work is lost."],
            &[Press::Again, Press::Storage, Press::Quit],
        ),
    }
}

/// The start did not come to a service. `way` is what `in_the_way` found, and `holder` who sits on the port.
pub fn stopped(fault: &Fault, way: Option<&Shut>, holder: Option<&str>) -> Word {
    let full = matches!(fault, Fault::System { code, .. } if is_full(*code));
    let mut word = match (fault, way) {
        (Fault::Taken(_), _) => {
            let own = holder.is_some_and(|name| name.to_ascii_lowercase().starts_with("daychain"));
            let what = match holder {
                Some(_) if own => "Another Daychain runs on this Mac, with a folder of its own, and has the port that this one needs.".into(),
                Some(name) => format!("“{name}” has the port that Daychain needs on this Mac. Daychain sends nothing to it."),
                None => "Another program has the port that Daychain needs on this Mac. Daychain sends nothing to it.".into(),
            };
            let other = "Or let Daychain take another port. Everything stays as it is.";
            word(NO_START, what, &[if own { "Quit the other Daychain and press Try again." } else { "Quit that program and press Try again." }, other], &[Press::Again, Press::OtherPort, Press::Quit])
        }
        (Fault::NoProgram(_) | Fault::NoPages(_), _) => word(
            "Daychain is not complete",
            "A part of the app is missing. Copying it did not come to its end, or something took a file away.".into(),
            &["Put a fresh copy of Daychain into your Applications folder. Your work is kept somewhere else and stays."],
            &[Press::Again, Press::Quit],
        ),
        (_, Some(way)) => shut(way),
        (_, None) if full => shut(&Shut::Full("this Mac".into())),
        (Fault::Before(why), None) => word(NO_START, why.clone(), &[], &[Press::Again, Press::Log, Press::Quit]),
        _ => word(NO_START, "The part of Daychain that does the work stopped right after its start.".into(), &["Press Try again.", "It happens again? What it said last stands below. Give that to whoever helps you."], &[Press::Again, Press::Log, Press::Quit]),
    };
    word.said = match fault {
        Fault::Before(_) if word.title == NO_START => String::new(),
        Fault::Ended { said, .. } if !said.is_empty() => said.clone(),
        fault => fault.to_string(),
    };
    word
}

/// How long a start may take before it is odd that it does nothing.
pub const ODD: Duration = Duration::from_secs(10);

/// The service was started and does not answer yet. `first`: there was none here before.
pub fn waiting(wait: Wait, first: bool, way: Option<&Shut>) -> Word {
    if let Some(way) = way {
        return Word { waits: true, ..shut(way) };
    }
    let mut word = if wait.since < ODD {
        let what = if first { "It is the first time on this Mac. macOS looks at the app first, and Daychain makes its folder. That can take a minute." } else { "The part that does the work is starting." };
        word("Daychain is starting", what.into(), &[], &[])
    } else if wait.busy {
        word("Daychain is starting", "This takes longer than usual. It is working: after an update it puts its store in order, and that can take some minutes.".into(), &[], &[Press::Quit])
    } else {
        word(
            "Daychain waits for something",
            "It was started and does not go on. Most often macOS is asking you something: whether Daychain may read a disk or a folder.".into(),
            &[
                "Look for a small window of macOS, also behind other windows, and press Allow.",
                "There is none? Open the privacy settings, choose Files and Folders, and switch Daychain on.",
                "One of your projects is on another disk? Connect that disk.",
            ],
            &[Press::Again, Press::Privacy, Press::Log, Press::Quit],
        )
    };
    word.waits = true;
    word
}

/// The service ran, and does not answer any more. `soon`: how long until it is started again without anybody.
pub fn silent(busy: bool, soon: Duration, way: Option<&Shut>) -> Word {
    if let Some(way) = way {
        return Word { waits: true, ..shut(way) };
    }
    let why = if busy { "It is computing, so it may only be busy." } else { "It does nothing, so it waits for something: a disk, or an answer of yours to macOS." };
    let minutes = words::count((soon.as_secs().div_ceil(60)) as u32, "minute", "minutes");
    let what = format!("Daychain runs and does not answer. {why} In {minutes} it is started again by itself.");
    Word { waits: true, ..word("Daychain does not answer", what, &["Look for a small window of macOS, also behind other windows.", "Or start it again now. Work that was going on is taken up again."], &[Press::Again, Press::Log, Press::Quit]) }
}

/// It stopped again and again.
pub fn gave_up(fault: &Fault, way: Option<&Shut>, holder: Option<&str>) -> Word {
    let mut word = stopped(fault, way, holder);
    if word.title == NO_START {
        word.title = "Daychain stopped".into();
        word.what = format!("It stopped by itself, and starting it again did not help. {}", word.what);
    }
    word
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    #[test]
    fn a_folder_that_can_be_used_has_nothing_in_its_way() {
        let dir = tempfile::tempdir().expect("temp dir");
        assert_eq!(in_the_way(&dir.path().join("not/there/yet")), None);
        assert!(!dir.path().join("not/there/yet/desktop/try").exists());
    }

    #[test]
    fn it_finds_what_is_in_the_way() {
        let gone = in_the_way(Path::new("/Volumes/No Disk Has This Name/daychain"));
        assert_eq!(gone, Some(Shut::NoDisk("No Disk Has This Name".into())));
        let dir = tempfile::tempdir().expect("temp dir");
        fs::set_permissions(dir.path(), fs::Permissions::from_mode(0o500)).expect("mode");
        assert_eq!(in_the_way(dir.path()), Some(Shut::Refused(dir.path().into())));
        fs::set_permissions(dir.path(), fs::Permissions::from_mode(0o700)).expect("mode");
    }

    #[test]
    fn a_disk_is_named_as_the_finder_names_it() {
        assert_eq!(disk(Path::new("/Volumes/Big One/a/b")).as_deref(), Some("Big One"));
        assert_eq!(disk(Path::new("/Users/someone/a")), None);
        assert!(room(Path::new("/")).is_some_and(|room| room > 0));
    }

    #[test]
    fn who_sits_on_the_port_is_named() {
        let listener = std::net::TcpListener::bind(("127.0.0.1", 0)).expect("bind");
        let port = listener.local_addr().expect("address").port();
        let name = who_has(port).expect("this program");
        assert!(name.starts_with("daychain"), "{name}");
        drop(listener);
        assert_eq!(who_has(port), None);
    }

    fn every() -> Vec<Word> {
        let ways = [Shut::NoDisk("Big One".into()), Shut::Silent("/Volumes/Big One/a".into()), Shut::Silent("/Users/a".into()), Shut::Refused("/Volumes/Big One/a".into()), Shut::Refused("/Users/a".into()), Shut::Full("this Mac".into()), Shut::Full("Big One".into())];
        let faults = [
            Fault::Taken(4180),
            Fault::NoProgram("/a/daychaind".into()),
            Fault::NoPages("/a/app".into()),
            Fault::System { what: "The log could not be opened".into(), why: "No space left on device".into(), code: Some(libc::ENOSPC) },
            Fault::System { what: "The service could not be started".into(), why: "Bad CPU type".into(), code: Some(libc::EBADARCH) },
            Fault::Ended { how: "exit status: 1".into(), said: "It said this.".into() },
            Fault::Ended { how: "exit status: 1".into(), said: String::new() },
            Fault::Before("The settings file cannot be used.".into()),
        ];
        let mut all = vec![];
        for way in ways.iter().map(Some).chain([None]) {
            for fault in &faults {
                for holder in [None, Some("node"), Some("daychaind")] {
                    all.extend([stopped(fault, way, holder), gave_up(fault, way, holder)]);
                }
            }
            for (secs, busy, first) in [(1, true, true), (1, false, false), (11, true, false), (11, false, false)] {
                all.push(waiting(Wait { since: Duration::from_secs(secs), busy }, first, way));
                all.push(silent(busy, Duration::from_secs(150), way));
            }
        }
        all
    }

    #[test]
    fn every_text_is_whole_and_leads_on() {
        for word in every() {
            assert!(!word.title.is_empty() && word.what.ends_with(['.', '?']), "{word:?}");
            assert!(word.waits || word.presses.first() == Some(&Press::Again), "{word:?}");
            assert!(word.presses.is_empty() || word.presses.last() == Some(&Press::Quit), "{word:?}");
            let shown = format!("{} {} {}", word.title, word.what, word.todo.join(" ")).to_lowercase();
            // Words that somebody has to look up first.
            for odd in ["config.json", "daychaind", "process", "terminal", "stderr", "tcc", "loopback", "exit status"] {
                assert!(!shown.contains(odd) || word.what.contains("settings file"), "{odd}: {shown}");
            }
        }
    }

    #[test]
    fn the_reason_decides_what_is_said() {
        let ended = Fault::Ended { how: "exit status: 1".into(), said: "database or disk is full".into() };
        let full = stopped(&ended, Some(&Shut::Full("this Mac".into())), None);
        assert_eq!((full.title.as_str(), full.presses[1]), ("The disk is full", Press::Storage));
        assert_eq!(full.said, "database or disk is full");
        // A port that is taken is that, whatever else is odd.
        let taken = stopped(&Fault::Taken(4180), Some(&Shut::Refused("/a".into())), Some("node"));
        assert!(taken.what.starts_with("“node” has the port") && taken.presses.contains(&Press::OtherPort));
        // The hang of 27 December: started, and stands at a file that macOS does not hand over.
        let hangs = waiting(Wait { since: Duration::from_secs(11), busy: false }, false, None);
        assert!(hangs.waits && hangs.title == "Daychain waits for something" && hangs.presses.contains(&Press::Privacy));
        let works = waiting(Wait { since: Duration::from_secs(11), busy: true }, false, None);
        assert!(works.waits && works.title == "Daychain is starting" && !works.presses.contains(&Press::Again));
    }

    #[test]
    fn little_room_is_said_once() {
        let (mb, big) = (1024 * 1024, 460 * 1024 * 1024 * 1024);
        let mut tight = Tight::default();
        let said: Vec<bool> = [900, 499, 300, 700, 400, 2_100, 499].map(|left| tight.hears(left * mb, big)).to_vec();
        assert_eq!(said, [false, true, false, false, false, false, true]);
        assert!(!Tight::default().hears(60 * mb, 1000 * mb), "a small disk with a good part of it left");
        assert_eq!(Tight::default().looks(Path::new("/not/there")), None);
        let word = super::tight(300 * mb, Some("Big One"));
        assert!(word.what.contains("300 MB left on the disk “Big One”") && !word.waits);
    }

    #[test]
    fn a_press_is_known_by_its_word_alone() {
        assert_eq!(Press::named("other-port"), Some(Press::OtherPort));
        assert_eq!(Press::named("again"), Some(Press::Again));
        for wrong in ["", "Again", "delete", "again/quit", "\"again\""] {
            assert_eq!(Press::named(wrong), None);
        }
    }
}
