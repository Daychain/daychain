//! Reads the owner token the service wrote for this app.
//! The file is refused unless it is a plain file of this user that nobody else can read.

use std::fs::OpenOptions;
use std::io::{ErrorKind, Read};
use std::os::unix::fs::{MetadataExt, OpenOptionsExt};
use std::path::Path;

const LONGEST: usize = 512;

#[derive(Debug, PartialEq)]
pub enum Refusal {
    Missing,
    NotAFile,
    OtherOwner,
    OpenToOthers,
    Malformed,
    Unreadable(String),
}

impl Refusal {
    /// One sentence for the person, naming the file.
    pub fn explain(&self, file: &Path) -> String {
        let file = file.display();
        match self {
            Refusal::Missing => format!(
                "The service is running, but its access file is missing. It should be at {file}."
            ),
            Refusal::NotAFile => {
                format!("The access file {file} is not a plain file, so Daychain will not use it.")
            }
            Refusal::OtherOwner => format!(
                "The access file {file} belongs to another user, so Daychain will not use it."
            ),
            Refusal::OpenToOthers => {
                format!("The access file {file} can be read by other users, so Daychain will not use it. To fix it, run: chmod 600 \"{file}\"")
            }
            Refusal::Malformed => format!("The access file {file} does not hold a token."),
            Refusal::Unreadable(why) => format!("The access file {file} could not be read: {why}."),
        }
    }
}

/// The rule itself: a plain file, owned by `me`, with no access for group or others.
pub fn permitted(is_file: bool, owner: u32, mode: u32, me: u32) -> Result<(), Refusal> {
    if !is_file {
        Err(Refusal::NotAFile)
    } else if owner != me {
        Err(Refusal::OtherOwner)
    } else if mode & 0o077 != 0 {
        Err(Refusal::OpenToOthers)
    } else {
        Ok(())
    }
}

/// A token goes into a web address unchanged, so only characters that need no escaping are accepted.
pub fn well_formed(token: &str) -> bool {
    (16..=LONGEST).contains(&token.len())
        && token
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~'))
}

pub fn read(file: &Path) -> Result<String, Refusal> {
    // Checks run on the open file, not the path, so the file cannot be swapped between check and read.
    // O_NOFOLLOW refuses a link in its place; O_NONBLOCK keeps a pipe in its place from hanging the open.
    let opened = OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
        .open(file);
    let handle = match opened {
        Ok(handle) => handle,
        Err(e) if e.kind() == ErrorKind::NotFound => return Err(Refusal::Missing),
        Err(e) if e.raw_os_error() == Some(libc::ELOOP) => return Err(Refusal::NotAFile),
        Err(e) => return Err(Refusal::Unreadable(e.to_string())),
    };
    let meta = handle
        .metadata()
        .map_err(|e| Refusal::Unreadable(e.to_string()))?;
    // SAFETY: getuid has no preconditions and cannot fail.
    let me = unsafe { libc::getuid() };
    permitted(meta.is_file(), meta.uid(), meta.mode(), me)?;

    let mut text = String::new();
    handle
        .take(LONGEST as u64 + 2)
        .read_to_string(&mut text)
        .map_err(|e| Refusal::Unreadable(e.to_string()))?;
    let token = text.trim();
    if well_formed(token) {
        Ok(token.to_string())
    } else {
        Err(Refusal::Malformed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::os::unix::fs::PermissionsExt;

    const TOKEN: &str = "Zm9vYmFyLWZvb2Jhci1mb29iYXItZm9vYmFyLWZvb2Jhcg";

    fn file_with(dir: &Path, text: &str, mode: u32) -> std::path::PathBuf {
        let file = dir.join("desktop.token");
        fs::write(&file, text).expect("write token");
        fs::set_permissions(&file, fs::Permissions::from_mode(mode)).expect("set mode");
        file
    }

    #[test]
    fn rule_accepts_only_a_private_file_of_this_user() {
        assert_eq!(permitted(true, 501, 0o100600, 501), Ok(()));
        assert_eq!(permitted(true, 501, 0o100400, 501), Ok(()));
        assert_eq!(permitted(false, 501, 0o040700, 501), Err(Refusal::NotAFile));
        assert_eq!(permitted(true, 0, 0o100600, 501), Err(Refusal::OtherOwner));
        assert_eq!(
            permitted(true, 501, 0o100640, 501),
            Err(Refusal::OpenToOthers)
        );
        assert_eq!(
            permitted(true, 501, 0o100604, 501),
            Err(Refusal::OpenToOthers)
        );
        assert_eq!(
            permitted(true, 501, 0o100620, 501),
            Err(Refusal::OpenToOthers)
        );
    }

    #[test]
    fn token_shape() {
        assert!(well_formed(TOKEN));
        assert!(!well_formed(""));
        assert!(!well_formed("short"));
        assert!(!well_formed("has space in the middle of it"));
        assert!(!well_formed("abcdefghijklmnop&shell=0"));
        assert!(!well_formed("abcdefghijklmnop#x"));
        assert!(!well_formed(&"a".repeat(LONGEST + 1)));
    }

    #[test]
    fn reads_a_private_file() {
        let dir = tempfile::tempdir().expect("temp dir");
        let file = file_with(dir.path(), &format!("{TOKEN}\n"), 0o600);
        assert_eq!(read(&file), Ok(TOKEN.to_string()));
    }

    #[test]
    fn refuses_a_file_others_can_read() {
        let dir = tempfile::tempdir().expect("temp dir");
        assert_eq!(
            read(&file_with(dir.path(), TOKEN, 0o644)),
            Err(Refusal::OpenToOthers)
        );
        assert_eq!(
            read(&file_with(dir.path(), TOKEN, 0o640)),
            Err(Refusal::OpenToOthers)
        );
    }

    #[test]
    fn refuses_a_link_a_folder_and_a_missing_file() {
        let dir = tempfile::tempdir().expect("temp dir");
        assert_eq!(
            read(&dir.path().join("desktop.token")),
            Err(Refusal::Missing)
        );

        let real = dir.path().join("real");
        fs::write(&real, TOKEN).expect("write token");
        fs::set_permissions(&real, fs::Permissions::from_mode(0o600)).expect("set mode");
        let link = dir.path().join("desktop.token");
        std::os::unix::fs::symlink(&real, &link).expect("link");
        assert_eq!(read(&link), Err(Refusal::NotAFile));

        let folder = dir.path().join("folder");
        fs::create_dir(&folder).expect("folder");
        fs::set_permissions(&folder, fs::Permissions::from_mode(0o700)).expect("set mode");
        assert_eq!(read(&folder), Err(Refusal::NotAFile));
    }

    #[test]
    fn refuses_content_that_is_not_a_token() {
        let dir = tempfile::tempdir().expect("temp dir");
        assert_eq!(
            read(&file_with(dir.path(), "", 0o600)),
            Err(Refusal::Malformed)
        );
        assert_eq!(
            read(&file_with(
                dir.path(),
                "two words that are long enough",
                0o600
            )),
            Err(Refusal::Malformed)
        );
        assert_eq!(
            read(&file_with(dir.path(), &"a".repeat(LONGEST + 40), 0o600)),
            Err(Refusal::Malformed)
        );
    }

    #[test]
    fn explanations_name_the_file_and_never_the_token() {
        let file = Path::new("/state/desktop.token");
        for refusal in [
            Refusal::Missing,
            Refusal::NotAFile,
            Refusal::OtherOwner,
            Refusal::OpenToOthers,
            Refusal::Malformed,
        ] {
            let text = refusal.explain(file);
            assert!(text.contains("/state/desktop.token"), "{text}");
            assert!(!text.contains(TOKEN));
        }
    }
}
