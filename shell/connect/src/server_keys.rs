//! The app's own list of server keys, in the form that ssh reads. Each line ends with the name by which the person calls the server,
//! so its key goes when the last connection to that server goes.

use base64::{
    engine::general_purpose::{STANDARD, STANDARD_NO_PAD},
    Engine,
};
use ring::digest::{digest, SHA256};
use std::{
    fs, io,
    path::{Path, PathBuf},
    sync::Mutex,
};

use crate::{
    files::{plainly, read_own, write_private, COPY},
    identity::random,
};

/// A server's key as a person compares it. The server's own commands print the same two words.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ServerKey {
    pub kind: String,
    pub fingerprint: String,
}

impl ServerKey {
    /// From "ssh-ed25519 AAAA...", the form of a .pub file.
    pub fn read(line: &str) -> Option<ServerKey> {
        let mut words = line.split(' ');
        let kind = words.next()?;
        let bytes = STANDARD.decode(words.next()?).ok()?;
        // The bytes begin with the same name, after its length.
        let length = u32::from_be_bytes(bytes.get(..4)?.try_into().ok()?) as usize;
        if bytes.get(4..4 + length)? != kind.as_bytes() {
            return None;
        }
        let hash = STANDARD_NO_PAD.encode(digest(&SHA256, &bytes));
        Some(ServerKey {
            kind: kind.to_string(),
            fingerprint: format!("SHA256:{hash}"),
        })
    }
}

/// A key that ssh saw and nobody has said yes to. Only `trust` puts it in the app's list.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct NewKey {
    /// As ssh wrote it: the server's address, the kind and the key.
    line: String,
    pub key: ServerKey,
}

pub(crate) struct ServerKeys {
    file: PathBuf,
    turn: Mutex<()>,
}

const MOST: u64 = 4 * 1024 * 1024;

fn wrong(e: io::Error) -> String {
    format!(
        "The app's list of server keys cannot be used: {}.",
        plainly(&e)
    )
}

impl ServerKeys {
    pub fn new(file: PathBuf) -> Self {
        Self {
            file,
            turn: Mutex::new(()),
        }
    }

    pub fn file(&self) -> &Path {
        &self.file
    }

    fn read(&self) -> Result<String, String> {
        let mut text = match read_own(&self.file, MOST) {
            Err(e) if e.kind() == io::ErrorKind::NotFound => String::new(),
            read => read.map_err(wrong)?,
        };
        // A last line that was cut short must not swallow the next key.
        if !text.is_empty() && !text.ends_with('\n') {
            text.push('\n');
        }
        Ok(text)
    }

    /// A copy for one attempt to add a factory. ssh may write in the copy, never in the list itself.
    pub fn copy(&self) -> Result<KeyCopy, String> {
        let text = self.read()?;
        let file = self.file.with_file_name(format!("{COPY}{}", random(9)));
        write_private(&file, &text).map_err(wrong)?;
        Ok(KeyCopy { file, text })
    }

    /// The person said that this key is right.
    pub fn trust(&self, server: &str, new: &NewKey) -> Result<(), String> {
        let _turn = self.turn.lock().unwrap();
        let line = format!("{} {server}\n", new.line);
        let before = self.read()?;
        if before.lines().any(|l| l == line.trim_end()) {
            return Ok(());
        }
        write_private(&self.file, &(before + &line)).map_err(wrong)
    }

    /// The person calls a server that is known by a second name. Its keys then stay as long as either name is used.
    pub fn also(&self, server: &str, known_as: &str) -> Result<(), String> {
        let _turn = self.turn.lock().unwrap();
        let mut text = self.read()?;
        let mut more: Vec<String> = vec![];
        for line in text.lines() {
            let words: Vec<_> = line.split(' ').collect();
            if let [address, kind, key, _] = words[..] {
                let named = format!("{address} {kind} {key} {server}");
                if is_of(line, known_as) && !more.contains(&named) {
                    more.push(named);
                }
            }
        }
        more.retain(|named| !text.lines().any(|l| l == named));
        if more.is_empty() {
            return Ok(());
        }
        text.extend(more.iter().map(|named| format!("{named}\n")));
        write_private(&self.file, &text).map_err(wrong)
    }

    /// The person uses this name for a server no more.
    pub fn forget(&self, server: &str) -> Result<(), String> {
        self.keep(|line| line.split(' ').nth(3) != Some(server))
    }

    /// Every key of this server goes, by whatever names the person calls it. The next look at it begins with comparing.
    pub fn forget_all_of(&self, known_as: &str) -> Result<(), String> {
        self.keep(|line| !is_of(line, known_as))
    }

    fn keep(&self, stays: impl Fn(&str) -> bool) -> Result<(), String> {
        let _turn = self.turn.lock().unwrap();
        let before = self.read()?;
        let kept = before.lines().filter(|line| stays(line));
        let after: String = kept.map(|line| format!("{line}\n")).collect();
        if after == before {
            return Ok(());
        }
        write_private(&self.file, &after).map_err(wrong)
    }
}

/// Whether ssh compares the key in this line for a server that it calls `known_as`.
fn is_of(line: &str, known_as: &str) -> bool {
    let address = line.split(' ').next().unwrap_or_default();
    address.eq_ignore_ascii_case(known_as)
}

/// Goes away with the attempt that it was made for.
pub(crate) struct KeyCopy {
    file: PathBuf,
    text: String,
}

impl KeyCopy {
    pub fn file(&self) -> &Path {
        &self.file
    }

    /// Whether there was a key for this server when the copy was made.
    pub fn knows(&self, known_as: &str) -> bool {
        self.text.lines().any(|line| is_of(line, known_as))
    }

    /// The key that ssh added, if there is one. `Err` when what it wrote cannot be read as one key.
    pub fn added(&self) -> Result<Option<NewKey>, String> {
        let now = read_own(&self.file, MOST).map_err(wrong)?;
        let Some(new) = now.strip_prefix(&self.text) else {
            return Err("ssh changed the app's copy of the server keys.".into());
        };
        let Some(line) = new.lines().next() else {
            return Ok(None);
        };
        let key = line
            .split_once(' ')
            .and_then(|(_, key)| ServerKey::read(key));
        match key {
            Some(key) if new.lines().count() == 1 && line.split(' ').count() == 3 => {
                Ok(Some(NewKey {
                    line: line.to_string(),
                    key,
                }))
            }
            _ => Err("The key of this server cannot be read.".into()),
        }
    }
}

impl Drop for KeyCopy {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.file);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn key(letter: u8) -> String {
        let mut bytes = vec![0, 0, 0, 11];
        bytes.extend(b"ssh-ed25519");
        bytes.extend([0, 0, 0, 32]);
        bytes.extend([letter; 32]);
        format!("ssh-ed25519 {}", STANDARD.encode(bytes))
    }

    #[test]
    fn a_key_is_kept_only_after_a_yes_and_goes_with_its_server() {
        let folder = tempfile::tempdir().unwrap();
        let keys = ServerKeys::new(folder.path().join("servers"));
        let copy = keys.copy().unwrap();
        assert_eq!(copy.added(), Ok(None));
        fs::write(copy.file(), format!("203.0.113.7 {}\n", key(1))).unwrap();
        let new = copy.added().unwrap().unwrap();
        assert_eq!(new.key, ServerKey::read(&key(1)).unwrap());
        assert!(!keys.file().exists());

        keys.trust("build-01", &new).unwrap();
        keys.trust("build-01", &new).unwrap();
        keys.trust("other", &new).unwrap();
        let text = fs::read_to_string(keys.file()).unwrap();
        assert_eq!(text.lines().count(), 2);
        assert!(text.starts_with(&format!("203.0.113.7 {} build-01\n", key(1))));
        keys.forget("build-01").unwrap();
        keys.forget("nobody").unwrap();
        let text = fs::read_to_string(keys.file()).unwrap();
        assert_eq!(text, format!("203.0.113.7 {} other\n", key(1)));

        // Two names for one server: the key goes with the last of them.
        keys.also("second", "203.0.113.7").unwrap();
        keys.also("second", "203.0.113.7").unwrap();
        keys.also("third", "203.0.113.8").unwrap();
        keys.forget("other").unwrap();
        let text = fs::read_to_string(keys.file()).unwrap();
        assert_eq!(text, format!("203.0.113.7 {} second\n", key(1)));

        // A key that changed goes with all the names of its server.
        keys.trust("build-01", &new).unwrap();
        let copy = keys.copy().unwrap();
        assert!(copy.knows("203.0.113.7") && !copy.knows("203.0.113.8"));
        keys.forget_all_of("203.0.113.7").unwrap();
        assert_eq!(fs::read_to_string(keys.file()).unwrap(), "");

        // What was cut short stays a line of its own.
        fs::write(keys.file(), "203.0.113.9 ssh-ed").unwrap();
        keys.trust("build-01", &new).unwrap();
        let text = fs::read_to_string(keys.file()).unwrap();
        assert_eq!(
            text.lines().last(),
            Some(&*format!("{} build-01", new.line))
        );

        let left = copy.file().to_path_buf();
        drop(copy);
        assert!(!left.exists());
    }

    #[test]
    fn what_ssh_wrote_has_to_be_one_whole_key() {
        let folder = tempfile::tempdir().unwrap();
        let keys = ServerKeys::new(folder.path().join("servers"));
        let two = format!("a {}\na {}\n", key(1), key(2));
        for text in [
            "a ssh-ed25519\n",
            "a ssh-rsa AAAA\n",
            "nonsense\n",
            two.as_str(),
        ] {
            let copy = keys.copy().unwrap();
            fs::write(copy.file(), text).unwrap();
            assert!(copy.added().is_err(), "{text}");
        }
    }
}
