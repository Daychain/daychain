//! The road on this computer: the factory's private socket, in a folder that only this user can open.

use std::{
    fs,
    io::ErrorKind,
    os::unix::fs::{FileTypeExt, MetadataExt},
    path::{Path, PathBuf},
    sync::OnceLock,
    time::Duration,
};
use tokio::{net::UnixStream, time::timeout};

use crate::{files::me, reason::Reason};

pub(crate) struct Door {
    home: PathBuf,
    /// The process that answered first, and so the one that proved who it is. Another one in its place gets nothing.
    process: OnceLock<Option<i32>>,
    limit: Duration,
}

impl Door {
    pub fn at(home: &Path, limit: Duration) -> Door {
        Door {
            home: home.to_path_buf(),
            process: OnceLock::new(),
            limit,
        }
    }

    pub async fn open(&self) -> Result<UnixStream, Reason> {
        let door = self.home.join("door.sock");
        private(&self.home, &door)?;
        let stream = match timeout(self.limit, UnixStream::connect(&door)).await {
            Ok(Ok(stream)) => stream,
            Ok(Err(e)) if e.kind() == ErrorKind::PermissionDenied => return Err(Reason::NotProven),
            _ => return Err(Reason::FactoryDown),
        };
        let other = stream.peer_cred().map_err(|_| Reason::FactoryDown)?;
        if other.uid() != me() {
            return Err(Reason::NotProven);
        }
        if *self.process.get_or_init(|| other.pid()) != other.pid() {
            return Err(Reason::FactoryDown);
        }
        Ok(stream)
    }
}

/// The folder is this user's and closed to everybody else, and the socket in it is this user's.
fn private(home: &Path, door: &Path) -> Result<(), Reason> {
    let absent = |e: std::io::Error| match e.kind() {
        ErrorKind::NotFound => Reason::FactoryDown,
        _ => Reason::NotProven,
    };
    let folder = fs::metadata(home).map_err(absent)?;
    if !folder.is_dir() || folder.uid() != me() || folder.mode() & 0o077 != 0 {
        return Err(Reason::NotProven);
    }
    let socket = fs::symlink_metadata(door).map_err(absent)?;
    if !socket.file_type().is_socket() || socket.uid() != me() {
        return Err(Reason::NotProven);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::{symlink, PermissionsExt};
    use tokio::net::UnixListener;

    const LIMIT: Duration = Duration::from_secs(1);

    #[tokio::test]
    async fn only_a_private_folder_of_this_user_is_a_road() {
        let folder = tempfile::tempdir().unwrap();
        let home = folder.path().join("home");
        let why = |r: Result<UnixStream, Reason>| r.err();
        assert_eq!(
            why(Door::at(&home, LIMIT).open().await),
            Some(Reason::FactoryDown)
        );

        fs::create_dir(&home).unwrap();
        fs::set_permissions(&home, fs::Permissions::from_mode(0o700)).unwrap();
        assert_eq!(
            why(Door::at(&home, LIMIT).open().await),
            Some(Reason::FactoryDown)
        );

        let listener = UnixListener::bind(home.join("door.sock")).unwrap();
        assert_eq!(why(Door::at(&home, LIMIT).open().await), None);
        for mode in [0o770, 0o722, 0o755, 0o701] {
            fs::set_permissions(&home, fs::Permissions::from_mode(mode)).unwrap();
            let got = why(Door::at(&home, LIMIT).open().await);
            assert_eq!(got, Some(Reason::NotProven), "{mode:o}");
        }

        // Nobody listens any more.
        fs::set_permissions(&home, fs::Permissions::from_mode(0o700)).unwrap();
        drop(listener);
        assert_eq!(
            why(Door::at(&home, LIMIT).open().await),
            Some(Reason::FactoryDown)
        );

        // A link to somewhere else, and a plain file.
        let door = home.join("door.sock");
        fs::remove_file(&door).unwrap();
        let elsewhere = folder.path().join("elsewhere.sock");
        let _other = UnixListener::bind(&elsewhere).unwrap();
        symlink(&elsewhere, &door).unwrap();
        assert_eq!(
            why(Door::at(&home, LIMIT).open().await),
            Some(Reason::NotProven)
        );
        fs::remove_file(&door).unwrap();
        fs::write(&door, "").unwrap();
        assert_eq!(
            why(Door::at(&home, LIMIT).open().await),
            Some(Reason::NotProven)
        );
    }
}
