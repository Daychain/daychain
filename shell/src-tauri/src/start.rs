//! From the start of the app to its pages: gets the service answering, watches it for as long as the app runs, and brings it back.
//! Whatever takes longer than a moment is said on the small window, with what it waits for.

use std::path::Path;
use std::sync::atomic::Ordering;
use std::thread;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager};

use crate::health::{probe, Health};
use crate::service::{self, Fault, Then, Wait};
use crate::shell::{held, Service, Shell, LOG};
use crate::trouble::{self, Shut, Tight};
use crate::{agree, calls, config, first_window, keep, log, sign, tell, token, windows};

const TOKEN_WAIT: Duration = Duration::from_secs(2);
/// Whoever opened the app sees something by then.
const SOON: Duration = Duration::from_millis(1200);
/// The pages are open and say themselves that the factory is away. The small window comes when it takes long.
const LATER: Duration = Duration::from_secs(10);
/// A start that does nothing for so long is given up for a new one, for a factory that nobody sits at.
const TOO_LONG: Duration = Duration::from_secs(5 * 60);
/// How often the service is asked whether it still answers, and how often once it did not.
const LOOK: Duration = Duration::from_secs(60);
const LOOK_CLOSER: Duration = Duration::from_secs(3);
/// So often in a row, before anybody hears of it.
const MISSES: u32 = 4;
/// A service that says nothing for so long is started again.
const SILENT: Duration = Duration::from_secs(3 * 60);
/// How often it is looked whether a missing disk is there.
const DISK: Duration = Duration::from_secs(2);

/// Tells whoever sits there how a start goes.
struct Teller<'a> {
    app: &'a AppHandle,
    shell: &'a Shell,
    home: &'a Path,
    /// There was no store before.
    first: bool,
    way: Option<Shut>,
    looked: Option<Instant>,
}

impl Teller<'_> {
    fn hears(&mut self, wait: Wait) -> Then {
        if self.shell.again.swap(false, Ordering::SeqCst) {
            return Then::Again;
        }
        if !wait.busy && wait.since > TOO_LONG {
            return Then::Again;
        }
        let patience = if self.shell.quietly.load(Ordering::SeqCst) || self.app.get_webview_window("main").is_some() { LATER } else { SOON };
        if wait.since < patience {
            return Then::Wait;
        }
        let odd = wait.since >= trouble::ODD && !wait.busy;
        if odd && self.looked.is_none_or(|looked| looked.elapsed() > LOOK_CLOSER * 2) {
            self.way = trouble::in_the_way(self.home);
            self.looked = Some(Instant::now());
        }
        let way = self.way.as_ref().filter(|_| odd);
        first_window::say(self.app, &trouble::waiting(wait, self.first, way));
        Then::Wait
    }
}

/// Gets the service answering and returns its port and the token. Blocks for as long as the service lives and does not answer.
fn bring_up(app: &AppHandle, shell: &Shell) -> Result<Service, Fault> {
    let home = shell.home.as_deref().map_err(|why| Fault::Before(why.clone()))?;
    keep::state_folder(home).map_err(|e| Fault::system(format!("The state folder {} could not be created", home.display()), &e))?;
    let log_file = home.join(LOG);
    let port = config::read_port(home).map_err(Fault::Before)?;
    // The windows and their calls are bound to one address for as long as the app runs.
    if held(&shell.service).as_ref().is_some_and(|service| service.port != port) {
        return Err(Fault::Before("The service has another port now than when the app was opened. Quit Daychain and open it again.".into()));
    }

    // The bundle puts the service beside this program and the pages in the resource folder.
    let lost = |e: &dyn std::fmt::Display| Fault::Before(format!("This app could not find its own files: {e}."));
    let program = tauri::process::current_binary(&app.env()).map_err(|e| lost(&e))?.with_file_name("daychaind");
    let pages = app.path().resource_dir().map_err(|e| lost(&e))?.join("app");

    // The token below goes only to a service that proves itself with the key in this state folder.
    let key_file = home.join("service.key");
    let at = service::At { port, key_file: &key_file, program: &program, pages: &pages, log_file: &log_file };
    let mut teller = Teller { app, shell, home, first: !home.join("control.db").exists(), way: None, looked: None };
    if service::ensure(&at, &shell.ours, &mut |wait| teller.hears(wait))? == service::Running::Attached {
        log::note(&log_file, &format!("using the service that already runs on port {port}"));
    }
    Ok(Service { port, token: read_token(&home.join("desktop.token")).map_err(Fault::Before)? })
}

/// The service writes the file while it starts, so a missing or half-written file gets a short wait.
fn read_token(file: &Path) -> Result<String, String> {
    let deadline = Instant::now() + TOKEN_WAIT;
    loop {
        match token::read(file) {
            Ok(token) => return Ok(token),
            Err(token::Refusal::Missing | token::Refusal::Malformed) if Instant::now() < deadline => thread::sleep(Duration::from_millis(100)),
            Err(refusal) => return Err(refusal.explain(file)),
        }
    }
}

/// Attaches or starts, gives the pages of that one address their calls, and opens the windows.
fn open(app: &AppHandle, shell: &Shell) -> Result<(), Fault> {
    let service = bring_up(app, shell)?;
    let (port, before) = (service.port, held(&shell.service).clone());
    if before.is_none() {
        calls::allow(app, port).map_err(|e| Fault::Before(format!("The pages could not be given their calls: {e}.")))?;
    }
    let other_token = before.is_some_and(|before| before.token != service.token);
    *held(&shell.service) = Some(service);
    shell.proven.store(true, Ordering::SeqCst);
    if app.get_webview_window("main").is_none() {
        windows::open_all(app).map_err(Fault::Before)?;
        shell.say(&format!("opened the window on port {port}"));
    } else if other_token {
        windows::load_again(app);
    } else {
        // The pages are still there and hold what was typed. They connect again by themselves, and need not wait for their next try.
        for window in windows::pages(app) {
            shell.ears.tell(window.label(), tell::Event::Woke { slept: 0 });
        }
    }
    sign::draw(app);
    first_window::close(app);
    if let Ok(home) = shell.home.clone() {
        // Beside the start: nobody has to wait for it.
        let app = app.clone();
        thread::spawn(move || agree::make_known(&app, &home));
    }
    Ok(())
}

/// What is in the way, and who sits on the port when that is the matter.
fn around(shell: &Shell, fault: &Fault) -> (Option<Shut>, Option<String>) {
    let way = shell.home.as_deref().ok().and_then(trouble::in_the_way);
    let holder = if let Fault::Taken(port) = fault { trouble::who_has(*port) } else { None };
    (way, holder)
}

/// When a disk is missing, everything goes on as soon as it is there.
fn goes_on_with_the_disk(app: &AppHandle, way: Option<Shut>) {
    let Some(Shut::NoDisk(name)) = way else { return };
    let app = app.clone();
    thread::spawn(move || {
        while !trouble::is_back(&name) {
            thread::sleep(DISK);
            // Somebody pressed a button, and that start looks for itself.
            if app.state::<Shell>().starting.load(Ordering::SeqCst) {
                return;
            }
        }
        app.state::<Shell>().say(&format!("the disk {name} is there again"));
        begin(&app);
    });
}

/// Starts or attaches in the background, then opens the windows or says what is wrong.
pub fn begin(app: &AppHandle) {
    let shell = app.state::<Shell>();
    if shell.starting.swap(true, Ordering::SeqCst) {
        return;
    }
    shell.again.store(false, Ordering::SeqCst);
    let app = app.clone();
    thread::spawn(move || {
        let shell = app.state::<Shell>();
        match open(&app, &shell) {
            Ok(()) | Err(Fault::Closing) => {}
            Err(fault) => {
                shell.say(&format!("could not start: {fault}"));
                let (way, holder) = around(&shell, &fault);
                first_window::say(&app, &trouble::stopped(&fault, way.as_ref(), holder.as_deref()));
                goes_on_with_the_disk(&app, way);
            }
        }
        shell.starting.store(false, Ordering::SeqCst);
    });
}

/// Brings back a service that ended. When that does not help, a person is told.
fn bring_back(app: &AppHandle, shell: &Shell, tries: &mut service::Tries, mut why: Fault) {
    loop {
        let Some(pause) = tries.next(Instant::now()) else {
            shell.say(&format!("the service is not started again: {why}"));
            let (way, holder) = around(shell, &why);
            first_window::say(app, &trouble::gave_up(&why, way.as_ref(), holder.as_deref()));
            return goes_on_with_the_disk(app, way);
        };
        thread::sleep(pause);
        match open(app, shell) {
            Ok(()) | Err(Fault::Closing) => return,
            Err(fault) => why = fault,
        }
        shell.say(&format!("the service could not be started again: {why}"));
    }
}

/// Whether the service answers. Once it does not, it is asked again and again until it does, until it ended, or until it was silent for too
/// long: then it is ended here. Gives how it was ended.
fn listens(app: &AppHandle, shell: &Shell) -> Option<Fault> {
    let (port, home) = (held(&shell.service).as_ref()?.port, shell.home.as_deref().ok()?);
    let (key_file, log_file) = (home.join("service.key"), home.join(LOG));
    let (since, mut misses) = (Instant::now(), 0);
    let mut pulse = service::Pulse::of(service::process(&shell.ours)?);
    while probe(port, &key_file) != Health::Up {
        misses += 1;
        if service::process(&shell.ours).is_none() || !service::lives(&shell.ours) {
            return None;
        }
        let busy = pulse.beats();
        if misses >= MISSES {
            if misses == MISSES {
                shell.say("the service lives and does not answer");
            }
            shell.proven.store(false, Ordering::SeqCst);
            let left = SILENT.saturating_sub(since.elapsed());
            if left.is_zero() || shell.again.swap(false, Ordering::SeqCst) {
                service::end_silent(&shell.ours, &log_file);
                return Some(Fault::Ended { how: "it did not answer any more".into(), said: String::new() });
            }
            first_window::say(app, &trouble::silent(busy, left, trouble::in_the_way(home).as_ref()));
        }
        service::rest(&shell.ours, LOOK_CLOSER);
    }
    if misses >= MISSES {
        shell.say(&format!("the service answers again, after {} seconds", since.elapsed().as_secs()));
        shell.prove();
        first_window::close(app);
        for window in windows::pages(app) {
            shell.ears.tell(window.label(), tell::Event::Woke { slept: 0 });
        }
    }
    None
}

/// For as long as the app runs: notices when the service of this app ended or fell silent, and brings it back.
pub fn look_after(app: AppHandle) {
    thread::spawn(move || {
        let shell = app.state::<Shell>();
        let mut tries = service::Tries::default();
        let mut tight = Tight::default();
        loop {
            service::rest(&shell.ours, LOOK);
            if shell.starting.swap(true, Ordering::SeqCst) {
                // Somebody waits for the service already.
                thread::sleep(Duration::from_secs(1));
                continue;
            }
            let why = match service::ended(&shell.ours) {
                Some(how) => {
                    shell.say(&format!("the service ended by itself: {how}"));
                    Some(Fault::Ended { how, said: String::new() })
                }
                None => listens(&app, &shell),
            };
            if let Some(why) = why {
                // From here on another program could sit on the port.
                shell.proven.store(false, Ordering::SeqCst);
                bring_back(&app, &shell, &mut tries, why);
            } else if let Some(word) = shell.home.as_deref().ok().and_then(|home| tight.looks(home)) {
                first_window::say(&app, &word);
            }
            shell.starting.store(false, Ordering::SeqCst);
        }
    });
}
