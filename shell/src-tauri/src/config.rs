//! Where the service keeps its state and which port it listens on.
//! Mirrors the service's own rules so both sides agree on the same folder and port.

use std::fs;
use std::io::ErrorKind;
use std::net::{Ipv4Addr, TcpListener};
use std::path::{Path, PathBuf};

use serde_json::{Map, Value};

use crate::keep;

pub const DEFAULT_PORT: u16 = 4180;

/// The state folder: `DAYCHAIN_HOME` when set, else `~/.local/state/daychain/control`.
pub fn state_home(given: Option<&str>, user_home: Option<&Path>) -> Result<PathBuf, String> {
    let given = given.map(str::trim).unwrap_or("");
    let user_home = || {
        user_home.ok_or(
            "The home folder of this user is not known, so Daychain cannot find its state folder."
                .to_string(),
        )
    };
    if given.is_empty() {
        return Ok(user_home()?.join(".local/state/daychain/control"));
    }
    let path = match given.strip_prefix('~') {
        Some("") => user_home()?.to_path_buf(),
        Some(rest) if rest.starts_with('/') => user_home()?.join(&rest[1..]),
        _ => PathBuf::from(given),
    };
    if path.is_absolute() {
        Ok(path)
    } else {
        Err(format!(
            "DAYCHAIN_HOME must be an absolute path. It is \"{given}\"."
        ))
    }
}

/// The port named in the text of a config file. A file without "port" means the default.
pub fn parse_port(text: &str) -> Result<u16, String> {
    let value: serde_json::Value =
        serde_json::from_str(text).map_err(|e| format!("it is not valid JSON ({e})."))?;
    let top = value.as_object().ok_or("it must hold one JSON object.")?;
    let Some(port) = top.get("port") else {
        return Ok(DEFAULT_PORT);
    };
    // JSON has one number type, so 4180.0 is a whole number too.
    match port.as_f64() {
        Some(n) if n.fract() == 0.0 && (1.0..=65535.0).contains(&n) => Ok(n as u16),
        _ => Err("\"port\" must be a whole number from 1 to 65535.".into()),
    }
}

/// The port from `<home>/config.json`, or the default when there is no such file.
pub fn read_port(home: &Path) -> Result<u16, String> {
    let file = home.join("config.json");
    match fs::read_to_string(&file) {
        Ok(text) => parse_port(&text)
            .map_err(|why| format!("The settings file {} cannot be used: {why}", file.display())),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(DEFAULT_PORT),
        Err(e) => Err(format!(
            "The settings file {} could not be read: {e}.",
            file.display()
        )),
    }
}

/// Writes a port that nothing uses now into `<home>/config.json`, and leaves everything else there as it stands.
pub fn take_other_port(home: &Path) -> Result<u16, String> {
    let file = home.join("config.json");
    let mut all = match fs::read(&file) {
        Ok(text) => serde_json::from_slice::<Map<String, Value>>(&text).map_err(|e| format!("The settings file cannot be used: {e}."))?,
        Err(e) if e.kind() == ErrorKind::NotFound => Map::new(),
        Err(e) => return Err(format!("The settings file could not be read: {e}.")),
    };
    let free = |port: &u16| TcpListener::bind((Ipv4Addr::LOCALHOST, *port)).is_ok();
    let port = (DEFAULT_PORT + 1..DEFAULT_PORT + 100).find(free).ok_or("No free port was found.")?;
    all.insert("port".into(), port.into());
    keep::write(&file, &all).map_err(|e| format!("The settings file could not be written: {e}."))?;
    Ok(port)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn another_port_is_written_beside_the_other_settings() {
        let home = tempfile::tempdir().expect("temp dir");
        let port = take_other_port(home.path()).expect("a port");
        assert!(port > DEFAULT_PORT && read_port(home.path()) == Ok(port));
        fs::write(home.path().join("config.json"), r#"{"port":4180,"name":"Garden shop","hosts":["a.example.com"]}"#).expect("write");
        let taken = TcpListener::bind((Ipv4Addr::LOCALHOST, port)).expect("bind");
        let next = take_other_port(home.path()).expect("another port");
        assert!(next != port && read_port(home.path()) == Ok(next));
        drop(taken);
        let text = fs::read_to_string(home.path().join("config.json")).expect("file");
        assert!(text.contains("Garden shop") && text.contains("a.example.com"));
        // A file that nobody can read is not written over.
        fs::write(home.path().join("config.json"), "{ broken").expect("write");
        assert!(take_other_port(home.path()).is_err());
        assert_eq!(fs::read_to_string(home.path().join("config.json")).expect("file"), "{ broken");
    }

    const HOME: &str = "/Users/someone";

    fn home(given: Option<&str>) -> Result<PathBuf, String> {
        state_home(given, Some(Path::new(HOME)))
    }

    #[test]
    fn home_defaults_under_the_user_folder() {
        let expected = PathBuf::from("/Users/someone/.local/state/daychain/control");
        assert_eq!(home(None), Ok(expected.clone()));
        assert_eq!(home(Some("   ")), Ok(expected));
    }

    #[test]
    fn home_takes_an_absolute_path_and_expands_the_tilde() {
        assert_eq!(home(Some(" /var/dc ")), Ok(PathBuf::from("/var/dc")));
        assert_eq!(home(Some("~/dc")), Ok(PathBuf::from("/Users/someone/dc")));
        assert_eq!(home(Some("~")), Ok(PathBuf::from(HOME)));
    }

    #[test]
    fn home_refuses_a_relative_path() {
        assert!(home(Some("state/dc")).is_err());
        assert!(home(Some("~other/dc")).is_err());
    }

    #[test]
    fn home_needs_a_user_folder_only_when_it_uses_one() {
        assert_eq!(
            state_home(Some("/var/dc"), None),
            Ok(PathBuf::from("/var/dc"))
        );
        assert!(state_home(None, None).is_err());
        assert!(state_home(Some("~/dc"), None).is_err());
    }

    #[test]
    fn port_is_read_or_defaults() {
        assert_eq!(parse_port("{}"), Ok(DEFAULT_PORT));
        assert_eq!(parse_port(r#"{"bind":"127.0.0.1"}"#), Ok(DEFAULT_PORT));
        assert_eq!(parse_port(r#"{"port":4194}"#), Ok(4194));
        assert_eq!(parse_port(r#"{"port":4194.0}"#), Ok(4194));
        assert_eq!(parse_port(r#"{"port":65535}"#), Ok(65535));
    }

    #[test]
    fn port_refuses_what_the_service_refuses() {
        for text in [
            r#"{"port":0}"#,
            r#"{"port":65536}"#,
            r#"{"port":-1}"#,
            r#"{"port":41.5}"#,
            r#"{"port":"4194"}"#,
            r#"{"port":null}"#,
            "[]",
            "not json",
            "",
        ] {
            assert!(parse_port(text).is_err(), "{text}");
        }
    }

    #[test]
    fn port_file_is_optional() {
        let dir = tempfile::tempdir().expect("temp dir");
        assert_eq!(read_port(dir.path()), Ok(DEFAULT_PORT));
        fs::write(dir.path().join("config.json"), r#"{"port":5001}"#).expect("write config");
        assert_eq!(read_port(dir.path()), Ok(5001));
        fs::write(dir.path().join("config.json"), "{").expect("write config");
        let error = read_port(dir.path()).expect_err("broken file");
        assert!(error.contains("config.json"), "{error}");
    }
}
