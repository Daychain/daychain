//! Attaches to a running service, or starts the bundled one and remembers that it is ours to stop. It also remembers that on disk: when
//! the app is ended by force the service stays, and the next start takes it back instead of leaving it behind for good.

use std::fmt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Condvar, Mutex, MutexGuard, PoisonError};
use std::thread::sleep;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use crate::health::{probe, Health};
use crate::{keep, log};

const GRACE: Duration = Duration::from_secs(3);
/// How much of what the service printed is worth showing to somebody who helps.
const SAID: usize = 1500;

/// The service this app started, if any. A service that was already running never gets in here. The bell rings when one comes in.
#[derive(Default)]
pub struct Ours(Mutex<Slot>, Condvar);

#[derive(Default)]
struct Slot {
    child: Option<Child>,
    /// One that an earlier run of this app started and could not stop. It is no child of this one.
    found: Option<Mark>,
    /// Set when the app quits. Nothing is started after that, so nothing is left behind.
    closing: bool,
}

impl Slot {
    fn pid(&self) -> Option<u32> {
        self.child.as_ref().map(Child::id).or(self.found.as_ref().map(|mark| mark.pid))
    }
}

/// Where the service of this app is and what it needs.
pub struct At<'a> {
    pub port: u16,
    pub key_file: &'a Path,
    pub program: &'a Path,
    pub pages: &'a Path,
    pub log_file: &'a Path,
}

/// Why there is no service. The words for a person are in `trouble.rs`; these are for the log.
#[derive(Clone, Debug, PartialEq)]
pub enum Fault {
    /// The app is quitting.
    Closing,
    /// Something answers there, and it did not show that it is the service of this state folder.
    Taken(u16),
    NoProgram(PathBuf),
    NoPages(PathBuf),
    /// The system refused something. `code` is its number for the reason.
    System { what: String, why: String, code: Option<i32> },
    /// It ended before it answered. `said` is the last that it printed.
    Ended { how: String, said: String },
    /// Something before the service: the state folder, the settings, the sign-in.
    Before(String),
}

impl Fault {
    pub fn system(what: String, e: &std::io::Error) -> Fault {
        Fault::System { what, why: e.to_string(), code: e.raw_os_error() }
    }
}

impl fmt::Display for Fault {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Fault::Closing => f.write_str("Daychain is closing."),
            Fault::Taken(port) => write!(f, "Something answers on port {port}, but it did not show that it is the Daychain service of this state folder."),
            Fault::NoProgram(at) => write!(f, "The Daychain service is missing from this app. It should be at {}.", at.display()),
            Fault::NoPages(at) => write!(f, "The pages of the app are missing from this app. They should be in {}.", at.display()),
            Fault::System { what, why, .. } => write!(f, "{what}: {why}."),
            Fault::Ended { how, .. } => write!(f, "The Daychain service stopped right after it started ({how}). The log has the reason."),
            Fault::Before(why) => f.write_str(why),
        }
    }
}

/// How a start stands that has not come to its end.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Wait {
    pub since: Duration,
    /// It computes. When it does not, it waits for something itself: an answer of macOS, or a disk.
    pub busy: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Then {
    Wait,
    /// End this one and start another.
    Again,
}

#[derive(Debug, PartialEq)]
pub enum Running {
    Attached,
    Started,
    /// It runs already, and an earlier run of this app started it.
    TakenBack,
}

/// One process and no other: numbers of processes are used again, the moment of the start is not.
#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct Mark {
    pid: u32,
    started: (u64, u64),
    port: u16,
}

impl Mark {
    fn of(pid: u32, port: u16) -> Option<Mark> {
        const ENDED: u32 = 5;
        let mut info = std::mem::MaybeUninit::<libc::proc_bsdinfo>::zeroed();
        let size = std::mem::size_of::<libc::proc_bsdinfo>() as libc::c_int;
        let id = libc::c_int::try_from(pid).ok().filter(|id| *id > 1)?;
        // SAFETY: the buffer is as large as the call is told, and zeros are a good value of the struct.
        let info = unsafe { (libc::proc_pidinfo(id, libc::PROC_PIDTBSDINFO, 0, info.as_mut_ptr().cast(), size) == size).then(|| info.assume_init())? };
        // SAFETY: plain system call.
        let mine = info.pbi_uid == unsafe { libc::getuid() };
        (mine && info.pbi_status != ENDED).then_some(Mark { pid, started: (info.pbi_start_tvsec, info.pbi_start_tvusec), port })
    }

    fn lives(&self) -> bool {
        Mark::of(self.pid, self.port).as_ref() == Some(self)
    }
}

/// How long a process has computed so far, all its threads together.
fn computed(pid: u32) -> Option<Duration> {
    #[repr(C)]
    #[derive(Default)]
    struct Timebase {
        numer: u32,
        denom: u32,
    }
    extern "C" {
        fn mach_timebase_info(info: *mut Timebase) -> libc::c_int;
    }
    let mut info = std::mem::MaybeUninit::<libc::proc_taskinfo>::zeroed();
    let size = std::mem::size_of::<libc::proc_taskinfo>() as libc::c_int;
    let id = libc::c_int::try_from(pid).ok().filter(|id| *id > 1)?;
    // SAFETY: the buffer is as large as the call is told, and zeros are a good value of the struct.
    let info = unsafe { (libc::proc_pidinfo(id, libc::PROC_PIDTASKINFO, 0, info.as_mut_ptr().cast(), size) == size).then(|| info.assume_init())? };
    let mut base = Timebase::default();
    // SAFETY: plain system call that fills the two numbers.
    let good = unsafe { mach_timebase_info(&mut base) } == 0 && base.denom != 0;
    let ticks = u128::from(info.pti_total_user) + u128::from(info.pti_total_system);
    good.then(|| Duration::from_nanos((ticks * u128::from(base.numer) / u128::from(base.denom)).min(u128::from(u64::MAX)) as u64))
}

/// Whether a process does something, looked at every two seconds.
pub struct Pulse {
    pid: u32,
    at: Instant,
    computed: Duration,
    beats: bool,
}

impl Pulse {
    const LOOK: Duration = Duration::from_secs(2);

    pub fn of(pid: u32) -> Pulse {
        Pulse { pid, at: Instant::now(), computed: computed(pid).unwrap_or_default(), beats: true }
    }

    pub fn beats(&mut self) -> bool {
        let passed = self.at.elapsed();
        if passed >= Pulse::LOOK {
            let now = computed(self.pid).unwrap_or_default();
            // One part in fifty of one processor. A program that only waits stays far below.
            self.beats = now.saturating_sub(self.computed) * 50 > passed;
            (self.at, self.computed) = (Instant::now(), now);
        }
        self.beats
    }
}

/// Where the mark of the service that this app started stands, beside the app's other small files.
fn mark_file(log_file: &Path) -> Option<PathBuf> {
    keep::folder(log_file.parent()?).ok().map(|folder| folder.join("service.json"))
}

/// How soon a service that ended by itself is started again, each time later. After the last one a person is told.
const PAUSES: [u64; 5] = [0, 2, 5, 15, 30];
/// A service that ran for so long was well. The next end counts as the first.
const WELL: Duration = Duration::from_secs(10 * 60);

#[derive(Default)]
pub struct Tries(Vec<Instant>);

impl Tries {
    /// How long to wait before the next start, or none when it was tried often enough.
    pub fn next(&mut self, now: Instant) -> Option<Duration> {
        self.0.retain(|before| now.duration_since(*before) < WELL);
        let pause = PAUSES.get(self.0.len())?;
        self.0.push(now);
        Some(Duration::from_secs(*pause))
    }
}

fn held(ours: &Ours) -> MutexGuard<'_, Slot> {
    ours.0.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Whether quitting the app stops the service.
pub fn is_ours(ours: &Ours) -> bool {
    let slot = held(ours);
    slot.child.is_some() || slot.found.is_some()
}

/// The process of the service that this app runs.
pub fn process(ours: &Ours) -> Option<u32> {
    held(ours).pid()
}

/// Whether that process is still there. It changes nothing: `ended` finds out how it went.
pub fn lives(ours: &Ours) -> bool {
    process(ours).is_some_and(|pid| Mark::of(pid, 0).is_some())
}

/// Whether the service of this app ended by itself since the last look, and how. One that we only attached to is not ours to watch.
pub fn ended(ours: &Ours) -> Option<String> {
    let mut slot = held(ours);
    if slot.closing {
        return None;
    }
    if let Some(status) = slot.child.as_mut().and_then(|child| child.try_wait().ok().flatten()) {
        slot.child = None;
        return Some(status.to_string());
    }
    slot.found.take_if(|mark| !mark.lives()).map(|mark| format!("process {} is gone", mark.pid))
}

/// Sleeps until the service of this app ends, but not longer than `most`. As long as there is none, it waits for one to come.
pub fn rest(ours: &Ours, most: Duration) {
    let deadline = Instant::now() + most;
    let left = || deadline.saturating_duration_since(Instant::now());
    let mut slot = held(ours);
    while slot.pid().is_none() && !left().is_zero() {
        slot = ours.1.wait_timeout(slot, left()).unwrap_or_else(PoisonError::into_inner).0;
    }
    let Some(pid) = slot.pid() else { return };
    drop(slot);
    if !wait_for_end(pid, left()) {
        // The system does not watch it for us. Looking now and then does.
        sleep(left().min(Duration::from_secs(1)));
    }
}

/// Has the system wake this thread when the process ends, or when the time is over. False: it cannot watch that process.
fn wait_for_end(pid: u32, most: Duration) -> bool {
    let time = libc::timespec { tv_sec: most.as_secs() as libc::time_t, tv_nsec: most.subsec_nanos() as libc::c_long };
    // SAFETY: the queue is closed again, and both events live through the call.
    unsafe {
        let queue = libc::kqueue();
        if queue < 0 {
            return false;
        }
        let watch = libc::kevent {
            ident: pid as libc::uintptr_t,
            filter: libc::EVFILT_PROC,
            flags: libc::EV_ADD | libc::EV_ONESHOT,
            fflags: libc::NOTE_EXIT,
            data: 0,
            udata: std::ptr::null_mut(),
        };
        let mut heard = std::mem::zeroed::<libc::kevent>();
        let got = libc::kevent(queue, &watch, 1, &mut heard, 1, &time);
        libc::close(queue);
        // It is gone already: that is no fault, the next look finds it.
        got >= 0 && (heard.flags & libc::EV_ERROR == 0 || heard.data == libc::ESRCH as libc::intptr_t)
    }
}

/// Makes sure the service of this state folder answers on `port`: the one that can prove itself with the secret in `key_file`. Starts
/// `program serve --port <port> --app <pages>` when nothing listens.
///
/// A service that lives and does not answer is waited for as long as it lives, because ending it would not help: it may work through
/// a large change of its store, or macOS may be asking the person something. `waits` hears about it each time that was looked, tells
/// the person, and can say that this one should go and another be started.
pub fn ensure(at: &At, ours: &Ours, waits: &mut dyn FnMut(Wait) -> Then) -> Result<Running, Fault> {
    let At { port, key_file, log_file, .. } = *at;
    let mark_file = mark_file(log_file);
    let before = mark_file.as_deref().map(keep::read::<Mark>).filter(|mark| mark.port == port && mark.lives());
    let found = match (probe(port, key_file), before) {
        (Health::Up, before) => {
            let mut slot = held(ours);
            let Some(mark) = before.filter(|_| slot.child.is_none()) else { return Ok(Running::Attached) };
            log::note(log_file, &format!("took back the service on port {port}, process {}, that an earlier run of this app started", mark.pid));
            slot.found = Some(mark);
            ours.1.notify_all();
            return Ok(Running::TakenBack);
        }
        // Its port answers and it does not. It may only be busy.
        (Health::Other, Some(mark)) => Some(mark),
        (Health::Other, None) => return Err(Fault::Taken(port)),
        // It is ours, it holds the state folder, and it does not listen. Two at once would write the same files.
        (Health::Down, Some(mark)) => {
            end_found(&mark, log_file);
            None
        }
        (Health::Down, None) => None,
    };
    let mut running = if found.is_some() { Running::TakenBack } else { Running::Started };
    if let Some(mark) = found {
        let mut slot = held(ours);
        if slot.closing {
            return Err(Fault::Closing);
        }
        if slot.child.is_none() {
            slot.found = Some(mark);
        }
        ours.1.notify_all();
    }
    let mut from = match running {
        Running::Started => begin(at, mark_file.as_deref(), ours)?,
        _ => length(log_file),
    };
    loop {
        match wait(at, ours, from, waits)? {
            Met::Ours => return Ok(running),
            Met::Another => return Ok(Running::Attached),
            Met::Enough => {
                log::note(log_file, "the service does not answer and is started again");
                end_ours(ours, log_file);
                from = begin(at, mark_file.as_deref(), ours)?;
                running = Running::Started;
            }
        }
    }
}

fn length(log_file: &Path) -> u64 {
    std::fs::metadata(log_file).map_or(0, |log| log.len())
}

/// Starts the program and remembers that it is ours. Gives where in the log its own words begin.
fn begin(at: &At, mark_file: Option<&Path>, ours: &Ours) -> Result<u64, Fault> {
    let At { port, program, pages, log_file, .. } = *at;
    if !program.is_file() {
        return Err(Fault::NoProgram(program.into()));
    }
    if !pages.join("index.html").is_file() {
        return Err(Fault::NoPages(pages.into()));
    }
    let unopened = |e| Fault::system(format!("The log {} could not be opened", log_file.display()), &e);
    let output = log::open(log_file).map_err(unopened)?;
    let errors = output.try_clone().map_err(unopened)?;
    // Started and recorded under one lock, so quitting either prevents the start or sees the child.
    let mut slot = held(ours);
    if slot.closing {
        return Err(Fault::Closing);
    }
    let from = length(log_file);
    let child = Command::new(program)
        .args(["serve", "--port", &port.to_string(), "--app"])
        .arg(pages)
        .stdin(Stdio::null())
        .stdout(output)
        .stderr(errors)
        .spawn()
        .map_err(|e| Fault::system("The Daychain service could not be started".into(), &e))?;
    log::note(log_file, &format!("started the service on port {port}, process {}", child.id()));
    let mark = Mark::of(child.id(), port).unwrap_or_default();
    if let Some(Err(e)) = mark_file.map(|file| keep::write(file, &mark)) {
        log::note(log_file, &format!("which service is ours could not be written down: {e}"));
    }
    slot.found = None;
    slot.child = Some(child);
    ours.1.notify_all();
    Ok(from)
}

enum Met {
    Ours,
    /// Ours gave up, yet the port answers: another copy started first. It is used, and left alone at the end.
    Another,
    /// Nobody wants to wait for this one any longer.
    Enough,
}

fn wait(at: &At, ours: &Ours, from: u64, waits: &mut dyn FnMut(Wait) -> Then) -> Result<Met, Fault> {
    let since = Instant::now();
    let pid = process(ours).ok_or(Fault::Closing)?;
    let mut pulse = Pulse::of(pid);
    loop {
        let up = probe(at.port, at.key_file) == Health::Up;
        let ended = {
            let mut slot = held(ours);
            if let Some(child) = slot.child.as_mut() {
                match child.try_wait() {
                    Ok(status) => status.map(|status| status.to_string()),
                    Err(e) => Some(e.to_string()),
                }
            } else if let Some(mark) = &slot.found {
                (!mark.lives()).then(|| format!("process {} is gone", mark.pid))
            } else {
                return Err(Fault::Closing);
            }
        };
        match (up, ended) {
            (true, None) => return Ok(Met::Ours),
            (up, Some(how)) => {
                let mut slot = held(ours);
                (slot.child, slot.found) = (None, None);
                return if up { Ok(Met::Another) } else { Err(Fault::Ended { how, said: said(at.log_file, from) }) };
            }
            (false, None) => {}
        }
        if waits(Wait { since: since.elapsed(), busy: pulse.beats() }) == Then::Again {
            return Ok(Met::Enough);
        }
        // Most starts take less than a second, and every part of it is waited for.
        sleep(Duration::from_millis(if since.elapsed() < Duration::from_secs(3) { 50 } else { 250 }));
    }
}

/// What the service printed into the log since its start: the end of it.
fn said(log_file: &Path, from: u64) -> String {
    let all = std::fs::read(log_file).unwrap_or_default();
    let new = all.get(from as usize..).unwrap_or_default();
    let text = String::from_utf8_lossy(new);
    let lines: Vec<&str> = text.lines().filter(|line| line.get(19..30) != Some("Z desktop: ")).collect();
    let mut from = lines.len();
    let mut length = 0;
    while from > 0 && length + lines[from - 1].len() < SAID {
        from -= 1;
        length += lines[from].len() + 1;
    }
    lines[from..].join("\n").trim().to_string()
}

/// Stops the service of this app, so that another one can be started.
fn end_ours(ours: &Ours, log_file: &Path) {
    let (child, found) = {
        let mut slot = held(ours);
        (slot.child.take(), slot.found.take())
    };
    if let Some(child) = child {
        end(child, log_file);
    }
    if let Some(mark) = found {
        end_found(&mark, log_file);
    }
}

/// The service of this app lives and does not answer any more. It is ended; whoever watches it finds that it is gone and starts it again.
pub fn end_silent(ours: &Ours, log_file: &Path) {
    log::note(log_file, "the service does not answer any more and is started again");
    end_ours(ours, log_file);
}

/// For quitting: stops the service this app started and starts none after this. Does nothing when we only attached.
pub fn shut_down(ours: &Ours, log_file: &Path) {
    held(ours).closing = true;
    end_ours(ours, log_file);
}

/// The same as `end`, for a process that is no child of this one. It is looked at again before each signal, so that nothing else gets one.
fn end_found(mark: &Mark, log_file: &Path) {
    let send = |signal| {
        if mark.lives() {
            // SAFETY: plain system call. The process was ours a moment ago, by its number and the moment of its start.
            unsafe { libc::kill(mark.pid as libc::pid_t, signal) };
        }
    };
    send(libc::SIGTERM);
    let deadline = Instant::now() + GRACE;
    while mark.lives() && Instant::now() < deadline {
        sleep(Duration::from_millis(50));
    }
    if !mark.lives() {
        return log::note(log_file, &format!("stopped the service, process {}", mark.pid));
    }
    send(libc::SIGKILL);
    log::note(log_file, &format!("the service did not stop when asked and was ended, process {}", mark.pid));
}

/// Asks the process to stop and forces it after a short wait.
fn end(mut child: Child, log_file: &Path) {
    // Only signal a process that has not been collected yet, so the number cannot belong to anything else.
    if !matches!(child.try_wait(), Ok(None)) {
        return;
    }
    let Ok(pid) = libc::pid_t::try_from(child.id()) else {
        return;
    };
    // SAFETY: plain system call; `pid` is our own child and still uncollected.
    unsafe { libc::kill(pid, libc::SIGTERM) };
    let deadline = Instant::now() + GRACE;
    while Instant::now() < deadline {
        if !matches!(child.try_wait(), Ok(None)) {
            log::note(log_file, &format!("stopped the service, process {pid}"));
            return;
        }
        sleep(Duration::from_millis(50));
    }
    let _ = child.kill();
    let _ = child.wait();
    log::note(
        log_file,
        &format!("the service did not stop when asked and was ended, process {pid}"),
    );
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::health::{key_file, proof, stand_in};
    use std::fs;
    use std::net::{Ipv4Addr, TcpListener};
    use std::os::unix::fs::PermissionsExt;
    use std::path::PathBuf;

    fn free_port() -> u16 {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).expect("bind");
        listener.local_addr().expect("address").port()
    }

    fn pages(dir: &Path) -> PathBuf {
        let pages = dir.join("app");
        fs::create_dir(&pages).expect("pages folder");
        fs::write(pages.join("index.html"), "<!doctype html>").expect("page");
        pages
    }

    fn script(dir: &Path, body: &str) -> PathBuf {
        let file = dir.join("daychaind");
        fs::write(&file, format!("#!/bin/sh\n{body}\n")).expect("script");
        fs::set_permissions(&file, fs::Permissions::from_mode(0o700)).expect("mode");
        file
    }

    /// Starts, and waits for as long as it takes.
    fn start(port: u16, key_file: &Path, program: &Path, pages: &Path, log_file: &Path, ours: &Ours) -> Result<Running, Fault> {
        ensure(&At { port, key_file, program, pages, log_file }, ours, &mut |_| Then::Wait)
    }

    fn alive(pid: u32) -> bool {
        // SAFETY: signal 0 only asks whether the process exists.
        unsafe { libc::kill(pid as libc::pid_t, 0) == 0 }
    }

    const KEY: &str = "a-key-only-the-state-folder-holds-0123456789";

    fn healthy(proof: &str) -> String {
        format!(r#"{{"ok":true,"version":"0","protocol":1,"proof":"{proof}"}}"#)
    }

    #[test]
    fn attaches_to_a_running_service_and_never_stops_it() {
        let dir = tempfile::tempdir().expect("temp dir");
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).expect("bind");
        let port = listener.local_addr().expect("address").port();
        let server = stand_in(listener, vec![Box::new(|nonce| healthy(&proof(KEY, nonce)))]);
        let ours = Ours::default();
        let log_file = dir.path().join("desktop.log");
        // The program path does not exist: attaching must not need it.
        let running = start(
            port,
            &key_file(dir.path(), KEY),
            &dir.path().join("absent"),
            &dir.path().join("absent"),
            &log_file,
            &ours,
        );
        assert_eq!(running, Ok(Running::Attached));
        assert!(held(&ours).child.is_none());
        shut_down(&ours, &log_file);
        server.join().expect("server thread");
    }

    #[test]
    fn does_not_attach_to_a_program_that_only_holds_the_port() {
        let dir = tempfile::tempdir().expect("temp dir");
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).expect("bind");
        let port = listener.local_addr().expect("address").port();
        // It answers like a healthy service, with a proof it made up. The key of an earlier run is still in the folder.
        let server = stand_in(listener, vec![Box::new(|_| healthy(&"0".repeat(64)))]);
        let ours = Ours::default();
        let started = dir.path().join("started");
        let program = script(dir.path(), &format!("touch '{}'", started.display()));
        let error = start(
            port,
            &key_file(dir.path(), KEY),
            &program,
            &pages(dir.path()),
            &dir.path().join("desktop.log"),
            &ours,
        )
        .expect_err("not our service");
        assert_eq!(error, Fault::Taken(port));
        // Nothing was started on top of it either.
        assert!(!started.exists());
        assert!(held(&ours).child.is_none());
        server.join().expect("server thread");
    }

    #[test]
    fn says_what_is_missing() {
        let dir = tempfile::tempdir().expect("temp dir");
        let ours = Ours::default();
        let log_file = dir.path().join("desktop.log");
        let error = start(
            free_port(),
            &dir.path().join("service.key"),
            &dir.path().join("daychaind"),
            &dir.path().join("app"),
            &log_file,
            &ours,
        )
        .expect_err("no program");
        assert_eq!(error, Fault::NoProgram(dir.path().join("daychaind")));
        let program = script(dir.path(), "exit 0");
        let error = start(
            free_port(),
            &dir.path().join("service.key"),
            &program,
            &dir.path().join("app"),
            &log_file,
            &ours,
        )
        .expect_err("no pages");
        assert_eq!(error, Fault::NoPages(dir.path().join("app")));
        assert!(held(&ours).child.is_none());
    }

    #[test]
    fn reports_a_service_that_stops_at_once_and_keeps_its_output() {
        let dir = tempfile::tempdir().expect("temp dir");
        let ours = Ours::default();
        let log_file = dir.path().join("desktop.log");
        let program = script(dir.path(), "echo \"cannot start: $*\" >&2\nexit 3");
        let port = free_port();
        let key = dir.path().join("service.key");
        let error = start(port, &key, &program, &pages(dir.path()), &log_file, &ours)
            .expect_err("stops at once");
        // What it said last is handed on, without the lines of the app itself.
        let Fault::Ended { how, said } = error else { panic!("{error}") };
        assert!(how.contains('3') && said.starts_with("cannot start: serve") && !said.contains("desktop:"), "{how} {said}");
        assert!(held(&ours).child.is_none());
        let log = fs::read_to_string(&log_file).expect("log");
        assert!(
            log.contains(&format!("cannot start: serve --port {port} --app ")),
            "{log}"
        );
    }

    #[test]
    fn stops_only_a_service_it_started() {
        let dir = tempfile::tempdir().expect("temp dir");
        let ours = Ours::default();
        let log_file = dir.path().join("desktop.log");
        let child = Command::new(script(dir.path(), "exec sleep 60"))
            .spawn()
            .expect("spawn");
        let pid = child.id();
        held(&ours).child = Some(child);
        assert!(alive(pid));
        shut_down(&ours, &log_file);
        assert!(!alive(pid));
        assert!(held(&ours).child.is_none());
        assert!(fs::read_to_string(&log_file)
            .expect("log")
            .contains("stopped the service"));
    }

    /// What the app leaves on disk when it started `child` and was then ended by force.
    fn left_behind(dir: &Path, child: &Child, port: u16) -> Mark {
        let mark = Mark::of(child.id(), port).expect("a process");
        keep::write(&mark_file(&dir.join("desktop.log")).expect("file"), &mark).expect("write");
        mark
    }

    #[test]
    fn takes_back_a_service_that_the_app_had_to_leave_behind() {
        let dir = tempfile::tempdir().expect("temp dir");
        let log_file = dir.path().join("desktop.log");
        let mut child = Command::new(script(dir.path(), "exec sleep 60")).spawn().expect("spawn");
        let key = key_file(dir.path(), KEY);
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).expect("bind");
        let port = listener.local_addr().expect("address").port();
        let proven = || Box::new(|nonce: &str| healthy(&proof(KEY, nonce))) as Box<dyn Fn(&str) -> String + Send>;
        let server = stand_in(listener, vec![proven(), proven()]);
        let absent = dir.path().join("absent");
        let again = |ours: &Ours| start(port, &key, &absent, &absent, &log_file, ours);

        // The same number and another start: that is somebody else's process now, and stays alone.
        let mut other = left_behind(dir.path(), &child, port);
        other.started.0 -= 1;
        keep::write(&mark_file(&log_file).expect("file"), &other).expect("write");
        let ours = Ours::default();
        assert_eq!(again(&ours), Ok(Running::Attached));
        shut_down(&ours, &log_file);
        assert!(!is_ours(&ours) && alive(child.id()) && child.try_wait().expect("wait").is_none());

        left_behind(dir.path(), &child, port);
        let ours = Ours::default();
        assert_eq!(again(&ours), Ok(Running::TakenBack));
        assert!(is_ours(&ours) && ended(&ours).is_none());
        shut_down(&ours, &log_file);
        assert!(child.try_wait().expect("wait").is_some());
        server.join().expect("server thread");
    }

    #[test]
    fn a_service_that_was_left_behind_and_hangs_is_ended_before_the_next_one() {
        let dir = tempfile::tempdir().expect("temp dir");
        let log_file = dir.path().join("desktop.log");
        let mut child = Command::new("/bin/sleep").arg("60").spawn().expect("spawn");
        let port = free_port();
        left_behind(dir.path(), &child, port);
        let ours = Ours::default();
        let error = start(port, &dir.path().join("service.key"), &script(dir.path(), "exit 3"), &pages(dir.path()), &log_file, &ours).expect_err("it stops at once");
        assert!(matches!(error, Fault::Ended { .. }), "{error}");
        assert!(child.try_wait().expect("wait").is_some());
    }

    #[test]
    fn a_service_that_hangs_is_waited_for_and_whoever_waits_can_have_another() {
        let dir = tempfile::tempdir().expect("temp dir");
        let (ours, log_file, key) = (Ours::default(), dir.path().join("desktop.log"), dir.path().join("service.key"));
        // The first one says nothing and does nothing. The second one ends.
        let program = script(dir.path(), "cd \"${0%/*}\"\nif [ -e once ]; then echo done; exit 4; fi\ntouch once\necho 'looking for a disk'\nexec sleep 60");
        let pages = pages(dir.path());
        let at = At { port: free_port(), key_file: &key, program: &program, pages: &pages, log_file: &log_file };
        let (mut heard, mut first) = (Vec::new(), None);
        let error = ensure(&at, &ours, &mut |wait| {
            first.get_or_insert(held(&ours).child.as_ref().map_or(0, Child::id));
            heard.push(wait);
            if wait.since > Duration::from_millis(2600) { Then::Again } else { Then::Wait }
        });
        assert!(matches!(&error, Err(Fault::Ended { said, .. }) if said == "done"), "{error:?}");
        assert!(heard.len() > 10, "it is told again and again");
        let late: Vec<bool> = heard.iter().filter(|wait| wait.since > Duration::from_millis(2300)).map(|wait| wait.busy).collect();
        assert!(!late.is_empty() && !late.contains(&true), "it only waits, and that is seen");
        assert!(first.is_some_and(|first| first > 1 && !alive(first)), "the one that hung is gone");
    }

    #[test]
    fn a_program_that_computes_is_seen_to() {
        let dir = tempfile::tempdir().expect("temp dir");
        let mut child = Command::new(script(dir.path(), "while :; do :; done")).spawn().expect("spawn");
        let mut pulse = Pulse::of(child.id());
        pulse.beats = false;
        sleep(Pulse::LOOK);
        let beats = pulse.beats();
        child.kill().and_then(|()| child.wait()).expect("end");
        assert!(beats);
    }

    #[test]
    fn a_rest_ends_with_the_service_and_not_before_there_is_one() {
        let dir = tempfile::tempdir().expect("temp dir");
        let ours = std::sync::Arc::new(Ours::default());
        let began = Instant::now();
        rest(&ours, Duration::from_millis(300));
        assert!(began.elapsed() >= Duration::from_millis(300), "there is none, so it is the whole time");
        let (resting, began) = (ours.clone(), Instant::now());
        let thread = std::thread::spawn(move || {
            rest(&resting, Duration::from_secs(20));
            began.elapsed()
        });
        sleep(Duration::from_millis(200));
        held(&ours).child = Some(Command::new(script(dir.path(), "sleep 0.5")).spawn().expect("spawn"));
        ours.1.notify_all();
        let took = thread.join().expect("rest");
        assert!(took >= Duration::from_millis(600) && took < Duration::from_secs(5), "{took:?}");
        sleep(Duration::from_millis(100));
        assert!(ended(&ours).is_some());
    }

    #[test]
    fn a_service_that_ends_by_itself_is_noticed_once() {
        let dir = tempfile::tempdir().expect("temp dir");
        let ours = Ours::default();
        assert_eq!(ended(&ours), None);
        held(&ours).child = Some(Command::new(script(dir.path(), "exit 3")).spawn().expect("spawn"));
        let mut how = None;
        for _ in 0..100 {
            how = how.or(ended(&ours));
            sleep(Duration::from_millis(20));
        }
        assert!(how.expect("noticed").contains('3'));
        assert!(!is_ours(&ours));
        // Quitting is no such end.
        held(&ours).child = Some(Command::new(script(dir.path(), "exit 0")).spawn().expect("spawn"));
        held(&ours).closing = true;
        sleep(Duration::from_millis(300));
        assert_eq!(ended(&ours), None);
    }

    #[test]
    fn it_is_started_again_later_and_later_and_then_no_more() {
        let start = Instant::now();
        let mut tries = Tries::default();
        let pauses: Vec<_> = (0..7).map(|n| tries.next(start + Duration::from_secs(n)).map(|pause| pause.as_secs())).collect();
        assert_eq!(pauses, [Some(0), Some(2), Some(5), Some(15), Some(30), None, None]);
        assert_eq!(tries.next(start + WELL * 2), Some(Duration::ZERO));
    }

    #[test]
    fn starts_nothing_once_the_app_is_quitting() {
        let dir = tempfile::tempdir().expect("temp dir");
        let ours = Ours::default();
        let log_file = dir.path().join("desktop.log");
        let started = dir.path().join("started");
        let program = script(
            dir.path(),
            &format!("touch '{}'\nexec sleep 60", started.display()),
        );
        shut_down(&ours, &log_file);
        let key = dir.path().join("service.key");
        let error = start(free_port(), &key, &program, &pages(dir.path()), &log_file, &ours)
            .expect_err("quitting");
        assert_eq!(error, Fault::Closing);
        sleep(Duration::from_millis(200));
        assert!(!started.exists());
    }

    #[test]
    fn forces_a_service_that_ignores_the_request() {
        let dir = tempfile::tempdir().expect("temp dir");
        let ours = Ours::default();
        let log_file = dir.path().join("desktop.log");
        let ready = dir.path().join("ready");
        let program = script(
            dir.path(),
            &format!(
                "trap '' TERM\ntouch '{}'\nwhile :; do sleep 1; done",
                ready.display()
            ),
        );
        let child = Command::new(program).spawn().expect("spawn");
        let pid = child.id();
        held(&ours).child = Some(child);
        while !ready.exists() {
            sleep(Duration::from_millis(20));
        }
        shut_down(&ours, &log_file);
        assert!(!alive(pid));
        assert!(fs::read_to_string(&log_file)
            .expect("log")
            .contains("was ended"));
    }
}
