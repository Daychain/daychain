//! What all connections share: the settings from the shell, the lists on disk and the sign-ins.

use std::{
    fs::File,
    future::Future,
    io::ErrorKind,
    path::{Path, PathBuf},
    pin::Pin,
    sync::{Arc, Mutex},
};
use tokio::sync::Notify;

use crate::{
    bridge::Way,
    files::{can_write, hold, plainly, private_folder, read_private, sweep},
    limits::Limits,
    reason::Reason,
    records::{ListWas, Place, Record, Records},
    server_keys::ServerKeys,
    sign_ins::{Secret, SignIns},
    tls::Checks,
    wake,
};

/// What the shell decides.
pub struct Settings {
    /// The app's own folder. The list, the server keys and, without a certificate, the sign-ins are kept there.
    pub folder: PathBuf,
    /// The state folder of the factory on this computer.
    pub home: PathBuf,
    pub version: String,
    /// How this computer is called in a factory's list of devices: "MacBook of Anna".
    pub device: String,
    /// The name of the app's items in the keychain.
    pub keychain: String,
    pub local: Arc<dyn LocalFactory>,
    pub ssh: PathBuf,
    pub limits: Limits,
    /// Whether this computer has a network. A failure is then not the server's.
    pub online: fn() -> bool,
    /// Certificates (DER) that count beside those that this computer trusts. The app gives none; a test has its own.
    pub certificates: Vec<Vec<u8>>,
}

impl Settings {
    pub fn new(folder: PathBuf, home: PathBuf, version: &str, device: &str) -> Self {
        Self {
            folder,
            home,
            version: version.to_string(),
            device: device.to_string(),
            keychain: "dev.daychain.app".into(),
            local: Arc::new(NotLookedAfter),
            ssh: "/usr/bin/ssh".into(),
            limits: Limits::default(),
            online: wake::online,
            certificates: vec![],
        }
    }
}

/// Why the factory on this computer has to be started.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Need {
    /// Nobody answers at its door.
    NotRunning,
    /// It refuses the sign-in that it wrote for this app. It writes a new one when it starts.
    SignInRefused,
    /// It is an older version than the one in the app.
    TooOld,
}

pub type Started = Pin<Box<dyn Future<Output = bool> + Send>>;

/// The shell starts and stops the service on this computer. This library only asks for it, once each time that the connection was lost
/// or a person pressed "Try now".
pub trait LocalFactory: Send + Sync {
    /// True once the service answers. False when it did not start, or a person has stopped it.
    fn start(&self, home: &Path, need: Need) -> Started;
}

struct NotLookedAfter;
impl LocalFactory for NotLookedAfter {
    fn start(&self, _: &Path, _: Need) -> Started {
        Box::pin(async { false })
    }
}

pub(crate) struct Core {
    pub settings: Settings,
    pub way: Way,
    pub records: Records,
    pub keys: ServerKeys,
    pub sign_ins: SignIns,
    /// Rings when the list on the screens is no longer right.
    pub changed: Arc<Notify>,
    /// Keeps a second app out of the folder.
    held: Mutex<Option<File>>,
}

impl Core {
    pub fn open(settings: Settings) -> Result<Core, String> {
        let folder = &settings.folder;
        let place = folder.display();
        let held = private_folder(folder).and_then(|()| hold(folder));
        let held = held.map_err(|e| match e.kind() {
            ErrorKind::WouldBlock => format!("Daychain is already open and uses its folder {place}. Use the window that is there, or quit that one first."),
            _ => format!("Daychain cannot use its folder {place}: {}.", plainly(&e)),
        })?;
        sweep(folder);
        let keys = ServerKeys::new(folder.join("servers"));
        let records = Records::open(folder.join("connections.json"))?;
        let sign_ins = SignIns::choose(&settings.keychain, folder.join("sign-ins.json"));
        // Not when factories may be missing in the list: somebody can still put them back.
        if records.was == ListWas::Good {
            let ids: Vec<_> = records.all().into_iter().map(|r| r.id).collect();
            let _ = sign_ins.keep_only(&ids);
        }
        Ok(Core {
            way: Way {
                ssh: settings.ssh.clone(),
                known: keys.file().to_path_buf(),
                online: settings.online,
                checks: Checks::new(&settings.certificates),
                waits: false,
                limits: settings.limits.clone(),
            },
            records,
            sign_ins,
            keys,
            changed: Arc::default(),
            held: Mutex::new(Some(held)),
            settings,
        })
    }

    /// From now on another app may use the folder.
    pub fn let_go(&self) {
        if let Some(held) = self.held.lock().unwrap().take() {
            // Closing the file is not enough: an ssh that is just being started has it open as well for a moment.
            let _ = held.unlock();
        }
    }

    /// Whether what a code brings can be kept. The code itself works only once.
    pub fn can_keep(&self) -> Result<(), String> {
        can_write(&self.settings.folder).map_err(|e| plainly(&e))?;
        self.sign_ins.can_keep()
    }

    /// This device's sign-in at a factory. The one on this computer writes it to a file for this app, anew when it has to.
    pub fn sign_in(&self, record: &Record) -> Result<Secret, Reason> {
        match &record.place {
            Place::Here { home } => here_sign_in(home),
            _ => {
                let found = self.sign_ins.get(&record.id);
                found.map_err(|_| Reason::SignInLocked)?
            }
        }
        .ok_or(Reason::SignedOut)
    }
}

pub(crate) fn here_sign_in(home: &Path) -> Option<Secret> {
    let text = read_private(&home.join("desktop.token"), 1024).ok()?;
    Secret::read(text.trim())
}
