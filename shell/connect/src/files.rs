//! Files that only this user may read, written whole or not at all.

use std::{
    fs::{self, DirBuilder, File, OpenOptions, Permissions},
    io::{self, ErrorKind, Read, Write},
    os::unix::fs::{DirBuilderExt, MetadataExt, OpenOptionsExt, PermissionsExt},
    path::Path,
};

use crate::identity::random;

const UNFINISHED: &str = ".new-";
/// Begins the name of a copy of the server keys that belongs to one attempt.
pub(crate) const COPY: &str = ".servers-";

pub(crate) fn me() -> u32 {
    // SAFETY: getuid has no preconditions and cannot fail.
    unsafe { libc::getuid() }
}

/// Makes the app's own folder, or takes back what others may do in it.
pub(crate) fn private_folder(folder: &Path) -> io::Result<()> {
    DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(folder)?;
    let found = fs::symlink_metadata(folder)?;
    if !found.is_dir() || found.uid() != me() {
        return refused("it is not a folder of this user");
    }
    fs::set_permissions(folder, Permissions::from_mode(0o700))
}

/// The app's folder belongs to one running app: two would write over each other's lists. The system lets go of it when the process ends,
/// also after a crash.
pub(crate) fn hold(folder: &Path) -> io::Result<File> {
    let file = OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(false)
        .mode(0o600)
        .custom_flags(libc::O_NOFOLLOW)
        .open(folder.join("in-use"))?;
    file.try_lock()?;
    Ok(file)
}

/// What went wrong with a file, for somebody who does not program.
pub(crate) fn plainly(e: &io::Error) -> String {
    match e.kind() {
        ErrorKind::StorageFull | ErrorKind::QuotaExceeded => "the disk is full".into(),
        ErrorKind::ReadOnlyFilesystem => "the disk can only be read".into(),
        // One of this library's own sentences has no number of the system.
        ErrorKind::PermissionDenied if e.raw_os_error().is_some() => {
            "Daychain is not allowed to use it".into()
        }
        _ => e.to_string(),
    }
}

/// Reads a file that another program made for this user, and that nobody else may read.
pub(crate) fn read_private(file: &Path, most: u64) -> io::Result<String> {
    read(file, most, |_| refused("others can read it"))
}

/// Reads one of the app's own files. Nobody else gets into its folder, so a file that came back readable, as from a backup, is only made
/// private again.
pub(crate) fn read_own(file: &Path, most: u64) -> io::Result<String> {
    read(file, most, |open| {
        open.set_permissions(Permissions::from_mode(0o600))
    })
}

fn refused<T>(why: &str) -> io::Result<T> {
    Err(io::Error::new(ErrorKind::PermissionDenied, why))
}

/// The checks are on the open file, so it cannot be swapped in between.
fn read(
    file: &Path,
    most: u64,
    not_private: impl FnOnce(&File) -> io::Result<()>,
) -> io::Result<String> {
    // A link is not followed, and a pipe in its place does not hold us up.
    let open = OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
        .open(file)?;
    let found = open.metadata()?;
    if !found.is_file() || found.uid() != me() {
        return refused("it is not a plain file of this user");
    }
    if found.mode() & 0o077 != 0 {
        not_private(&open)?;
    }
    let mut bytes = vec![];
    open.take(most + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > most {
        return refused("it is too large");
    }
    // Damage is found by whoever knows what should be in it.
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

/// Writes a new file beside the old one and then takes its place, so a power cut leaves one of the two.
pub(crate) fn write_private(file: &Path, text: &str) -> io::Result<()> {
    let folder = file.parent().unwrap_or(Path::new("."));
    let made = folder.join(format!("{UNFINISHED}{}", random(9)));
    let write = || {
        let mut out = OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(&made)?;
        out.write_all(text.as_bytes())?;
        out.sync_all()?;
        fs::rename(&made, file)?;
        File::open(folder)?.sync_all()
    };
    write().inspect_err(|_| {
        let _ = fs::remove_file(&made);
    })
}

/// Whether a file can be written in this folder now. Nothing of the trial stays.
pub(crate) fn can_write(folder: &Path) -> io::Result<()> {
    let trial = folder.join(format!("{UNFINISHED}{}", random(9)));
    write_private(&trial, "trial")?;
    fs::remove_file(trial)
}

/// Removes what a crash left behind: files that were not finished, and copies of attempts. Only for whoever holds the folder.
pub(crate) fn sweep(folder: &Path) {
    for file in fs::read_dir(folder).into_iter().flatten().flatten() {
        let name = file.file_name();
        let ours = [UNFINISHED, COPY]
            .iter()
            .any(|begin| name.to_string_lossy().starts_with(begin));
        if ours {
            let _ = fs::remove_file(file.path());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_is_private_and_whole() {
        let folder = tempfile::tempdir().unwrap();
        let (home, file) = (folder.path().join("app"), folder.path().join("app/list"));
        private_folder(&home).unwrap();
        write_private(&file, "one").unwrap();
        write_private(&file, "two").unwrap();
        assert_eq!(read_private(&file, 3).unwrap(), "two");
        assert_eq!(fs::metadata(&file).unwrap().mode() & 0o777, 0o600);
        assert_eq!(fs::metadata(&home).unwrap().mode() & 0o777, 0o700);
        can_write(&home).unwrap();
        assert_eq!(fs::read_dir(&home).unwrap().count(), 1);
        assert!(read_private(&file, 2).is_err());
    }

    #[test]
    fn a_file_that_others_can_read_is_refused_or_made_private_and_a_link_is_refused() {
        let folder = tempfile::tempdir().unwrap();
        let (file, link) = (folder.path().join("file"), folder.path().join("link"));
        write_private(&file, "x").unwrap();
        std::os::unix::fs::symlink(&file, &link).unwrap();
        assert!(read_private(&link, 9).is_err() && read_own(&link, 9).is_err());
        for mode in [0o644, 0o640, 0o604, 0o620] {
            fs::set_permissions(&file, Permissions::from_mode(mode)).unwrap();
            assert!(read_private(&file, 9).is_err(), "{mode:o}");
            assert_eq!(read_own(&file, 9).unwrap(), "x", "{mode:o}");
            assert_eq!(read_private(&file, 9).unwrap(), "x", "{mode:o}");
        }
        assert!(read_private(folder.path(), 9).is_err());
    }

    #[test]
    fn what_a_crash_left_is_removed_and_nothing_else() {
        let folder = tempfile::tempdir().unwrap();
        for name in [".new-a", ".servers-a", "servers", "in-use"] {
            File::create(folder.path().join(name)).unwrap();
        }
        sweep(folder.path());
        let left = |name| folder.path().join(name).exists();
        assert!(!left(".new-a") && !left(".servers-a") && left("servers") && left("in-use"));
    }
}
