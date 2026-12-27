//! The app's own small files, in `desktop/` in the state folder: windows, choices, what was told.
//! They hold no secret and nothing a factory sent, except the ids of things and the names of windows.

use std::fs::{self, DirBuilder, OpenOptions};
use std::io::{self, Write};
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt};
use std::path::{Path, PathBuf};

use serde::de::DeserializeOwned;
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;

/// The folder of the service, closed to everyone else.
pub fn state_folder(home: &Path) -> io::Result<()> {
    DirBuilder::new().recursive(true).mode(0o700).create(home)
}

/// The folder for them, closed to everyone else.
pub fn folder(home: &Path) -> io::Result<PathBuf> {
    let folder = home.join("desktop");
    state_folder(&folder)?;
    Ok(folder)
}

/// What the file holds, or the usual when there is none or it cannot be read. A broken file must not keep the app from starting, and
/// it is not lost either: it goes aside, because the next write would take its place.
pub fn read<T: DeserializeOwned + Default>(file: &Path) -> T {
    let Ok(text) = fs::read(file) else { return T::default() };
    serde_json::from_slice(&text).unwrap_or_else(|_| {
        let _ = fs::rename(file, aside(file));
        T::default()
    })
}

/// Where a file goes that could not be read: `windows.json.broken`.
pub fn aside(file: &Path) -> PathBuf {
    let mut name = file.as_os_str().to_owned();
    name.push(".broken");
    name.into()
}

/// For a list in a file: an entry that cannot be read is left out, and the others stay.
pub fn each<'de, T: DeserializeOwned, L: FromIterator<T>, D: Deserializer<'de>>(from: D) -> Result<L, D::Error> {
    let Value::Array(all) = Value::deserialize(from)? else { return Ok(L::from_iter([])) };
    Ok(all.into_iter().filter_map(|one| serde_json::from_value(one).ok()).collect())
}

/// For a field in a file: the usual, when it holds something else.
pub fn or_usual<'de, T: DeserializeOwned + Default, D: Deserializer<'de>>(from: D) -> Result<T, D::Error> {
    Ok(serde_json::from_value(Value::deserialize(from)?).unwrap_or_default())
}

/// Writes beside the old file and moves it into place, so a crash leaves the old one or the new one.
pub fn write<T: Serialize>(file: &Path, value: &T) -> io::Result<()> {
    let beside = file.with_extension("new");
    let mut out = OpenOptions::new().write(true).create(true).truncate(true).mode(0o600).open(&beside)?;
    out.write_all(&serde_json::to_vec_pretty(value)?)?;
    out.sync_all()?;
    fs::rename(&beside, file)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    #[test]
    fn a_file_comes_back_as_it_was_and_is_private() {
        let home = tempfile::tempdir().expect("temp dir");
        let folder = folder(home.path()).expect("folder");
        let file = folder.join("x.json");
        assert_eq!(read::<Vec<u8>>(&file), Vec::<u8>::new());
        write(&file, &vec![1u8, 2]).expect("write");
        write(&file, &vec![3u8]).expect("write again");
        assert_eq!(read::<Vec<u8>>(&file), vec![3]);
        let mode = |path: &Path| fs::metadata(path).expect("metadata").permissions().mode() & 0o777;
        assert_eq!((mode(&folder), mode(&file)), (0o700, 0o600));
        assert_eq!(fs::read_dir(&folder).expect("list").count(), 1);
    }

    #[test]
    fn a_broken_file_is_the_usual() {
        let home = tempfile::tempdir().expect("temp dir");
        let file = home.path().join("x.json");
        fs::write(&file, "{\"half").expect("write");
        assert_eq!(read::<Vec<u8>>(&file), Vec::<u8>::new());
        // What it held is still there for somebody who wants to look.
        write(&file, &vec![1u8]).expect("write");
        assert_eq!(fs::read_to_string(aside(&file)).expect("aside"), "{\"half");
    }
}
