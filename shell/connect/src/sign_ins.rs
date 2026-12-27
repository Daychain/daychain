//! Where this device's sign-ins are kept: in the keychain when the app is signed with an Apple certificate, otherwise in a file that only
//! this user can read. Without a certificate macOS takes every new version of the app for another program, and would lock it out of its own items.

use serde::Serialize;
use std::{collections::BTreeMap, fmt, io::ErrorKind, path::PathBuf, sync::Mutex};

use crate::{
    files::{plainly, read_own, write_private},
    records::ConnectionId,
};

/// A sign-in. Printing it shows nothing.
#[derive(Clone, PartialEq, Eq)]
pub(crate) struct Secret(pub String);

impl fmt::Debug for Secret {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("(secret)")
    }
}

impl Secret {
    /// It becomes part of a header, so only characters that a header takes.
    pub fn read(text: &str) -> Option<Secret> {
        let fits = (16..=512).contains(&text.len())
            && text
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"-_.~+/=".contains(&b));
        fits.then(|| Secret(text.to_string()))
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Kept {
    Keychain,
    File,
}

pub(crate) enum SignIns {
    #[cfg(target_os = "macos")]
    Keychain(crate::keychain::Keychain),
    File(SecretFile),
}

impl SignIns {
    /// `service` names the app's items in the keychain.
    pub fn choose(service: &str, file: PathBuf) -> Self {
        #[cfg(target_os = "macos")]
        if crate::keychain::signed_with_a_certificate() {
            return SignIns::Keychain(crate::keychain::Keychain::new(service));
        }
        let _ = service;
        SignIns::File(SecretFile::new(file))
    }

    pub fn kept(&self) -> Kept {
        match self {
            #[cfg(target_os = "macos")]
            SignIns::Keychain(_) => Kept::Keychain,
            SignIns::File(_) => Kept::File,
        }
    }

    /// `Ok(None)`: there is none. `Err`: that cannot be told now.
    pub fn get(&self, id: &ConnectionId) -> Result<Option<Secret>, String> {
        let found = match self {
            #[cfg(target_os = "macos")]
            SignIns::Keychain(k) => k.get(id.as_str())?,
            SignIns::File(f) => f.read()?.remove(id.as_str()),
        };
        Ok(found.as_deref().and_then(Secret::read))
    }

    pub fn put(&self, id: &ConnectionId, secret: &Secret) -> Result<(), String> {
        match self {
            #[cfg(target_os = "macos")]
            SignIns::Keychain(k) => k.put(id.as_str(), &secret.0),
            SignIns::File(f) => f.change(|all| {
                all.insert(id.as_str().to_string(), secret.0.clone());
            }),
        }
    }

    /// Whether `put` would work now, as far as that can be told without a sign-in.
    pub fn can_keep(&self) -> Result<(), String> {
        match self {
            #[cfg(target_os = "macos")]
            SignIns::Keychain(k) => {
                let trial = ConnectionId::make();
                k.put(trial.as_str(), "trial")?;
                k.forget(trial.as_str())
            }
            SignIns::File(f) => f.read().map(|_| ()),
        }
    }

    /// Erases what belongs to no connection any more, because it could not be erased at the time. The keychain cannot be asked for that.
    pub fn keep_only(&self, ids: &[ConnectionId]) -> Result<(), String> {
        match self {
            #[cfg(target_os = "macos")]
            SignIns::Keychain(_) => Ok(()),
            SignIns::File(f) => {
                f.change(|all| all.retain(|id, _| ids.iter().any(|i| i.as_str() == id)))
            }
        }
    }

    pub fn forget(&self, id: &ConnectionId) -> Result<(), String> {
        match self {
            #[cfg(target_os = "macos")]
            SignIns::Keychain(k) => k.forget(id.as_str()),
            SignIns::File(f) => f.change(|all| {
                all.remove(id.as_str());
            }),
        }
    }
}

pub(crate) struct SecretFile {
    file: PathBuf,
    turn: Mutex<()>,
}

type Pairs = BTreeMap<String, String>;

impl SecretFile {
    pub fn new(file: PathBuf) -> Self {
        Self {
            file,
            turn: Mutex::new(()),
        }
    }

    /// What is damaged holds no sign-in any more. Each factory then asks for a new code, and the next one is kept in a new file.
    fn read(&self) -> Result<Pairs, String> {
        match read_own(&self.file, 1024 * 1024) {
            Ok(text) => Ok(serde_json::from_str(&text).unwrap_or_default()),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(Pairs::new()),
            Err(e) => Err(format!(
                "The file with this computer's sign-ins cannot be used: {}. It is {}.",
                plainly(&e),
                self.file.display()
            )),
        }
    }

    fn change(&self, how: impl FnOnce(&mut Pairs)) -> Result<(), String> {
        let _turn = self.turn.lock().unwrap();
        let before = self.read()?;
        let mut all = before.clone();
        how(&mut all);
        if all == before {
            return Ok(());
        }
        let text = serde_json::to_string_pretty(&all).expect("texts are plain data");
        write_private(&self.file, &text).map_err(|e| {
            format!(
                "This computer's sign-in could not be saved: {}.",
                plainly(&e)
            )
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    #[test]
    fn an_unsigned_program_uses_a_private_file_and_says_so() {
        let folder = tempfile::tempdir().unwrap();
        let file = folder.path().join("sign-ins.json");
        let all = SignIns::choose("daychain-spike", file.clone());
        // Test programs are not signed with a certificate.
        assert_eq!(all.kept(), Kept::File);
        let (one, two) = (ConnectionId::make(), ConnectionId::make());
        assert_eq!(all.get(&one), Ok(None));
        let made_up = Secret::read("made-up-sign-in-one").unwrap();
        all.put(&one, &made_up).unwrap();
        all.put(&two, &Secret("made-up-sign-in-two".into()))
            .unwrap();
        assert_eq!(all.get(&one), Ok(Some(made_up)));
        let mode = std::fs::metadata(&file).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o600);

        all.forget(&one).unwrap();
        assert_eq!(all.get(&one), Ok(None));
        assert!(all.get(&two).unwrap().is_some());

        all.can_keep().unwrap();
        all.put(&one, &Secret("made-up-sign-in-one".into()))
            .unwrap();
        all.keep_only(std::slice::from_ref(&two)).unwrap();
        assert_eq!(all.get(&one), Ok(None));
        assert!(all.get(&two).unwrap().is_some());

        // What is damaged is none. What cannot be read is not called none.
        let whole = std::fs::read_to_string(&file).unwrap();
        std::fs::write(&file, &whole[..whole.len() / 2]).unwrap();
        assert_eq!(all.get(&two), Ok(None));
        std::fs::remove_file(&file).unwrap();
        std::fs::create_dir(&file).unwrap();
        assert!(all.get(&two).is_err() && all.can_keep().is_err());
    }

    #[test]
    fn a_sign_in_is_never_printed_and_fits_a_header() {
        let made_up = Secret::read("made-up-sign-in-one").unwrap();
        assert!(!format!("{made_up:?}").contains("made-up"));
        for bad in [
            "",
            "short",
            "sixteen letters and a space",
            "line-end-in-the-middle\r\nX: y",
        ] {
            assert_eq!(Secret::read(bad), None, "{bad:?}");
        }
    }
}
