//! Whether there is a newer version, and whether it is really ours. Switched off: there is no public address and no release key yet.
//!
//! The app reads one small file. It is signed as a whole and names version, system, size and checksum of the download. An older
//! version, one for another system or a changed file is refused. The app downloads nothing by itself, installs nothing, and tells
//! the address nothing about this computer or its factories.

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

/// Where releases are, and the public half of the key they are signed with. Both come with the first public release.
/// The key is a point on the curve P-256, 65 bytes in hex, beginning with 04.
pub const SOURCE: Option<Source> = None;

#[derive(Clone, Copy, Debug)]
pub struct Source {
    /// `https://…/` with a slash at the end. The file is `latest-<system>.json` in it.
    pub address: &'static str,
    pub key: &'static str,
}

/// Stands before the signed text, so that a signature for something else never fits here.
const FOR: &str = "daychain-app-1\n";
pub const LARGEST: usize = 64 * 1024;

/// `{ "release": "<the statement as text>", "signature": "<hex>" }`. The statement stays a text, so that both sides sign the same bytes.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Envelope {
    release: String,
    signature: String,
}

/// The same fields as the release of the service, linux/src/program/release.ts, and what a person reads.
#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Release {
    pub v: u8,
    pub version: String,
    /// "macos-arm64" or "macos-x64".
    pub system: String,
    /// The name of the download at the same address.
    pub file: String,
    pub bytes: u64,
    pub sha256: String,
    /// What is new, for people.
    pub notes: String,
}

/// What the page shows.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum Found {
    /// There is no address yet.
    Off,
    Newest,
    Newer { version: String, notes: String },
}

/// Reads the small file at an address. A stand-in takes its place in tests.
pub trait Fetch {
    fn get(&self, address: &str) -> Result<Vec<u8>, String>;
}

/// The system's own curl with fixed words: HTTPS only, no redirects, nothing from a settings file, no sign-in.
pub struct Curl;

impl Curl {
    fn words(address: &str) -> [String; 13] {
        ["-q", "--proto", "=https", "--tlsv1.2", "--silent", "--fail", "--max-time", "20", "--max-filesize", &LARGEST.to_string(), "--user-agent", "Daychain", address].map(String::from)
    }
}

impl Fetch for Curl {
    fn get(&self, address: &str) -> Result<Vec<u8>, String> {
        let out = std::process::Command::new("/usr/bin/curl")
            .args(Curl::words(address))
            .stdin(std::process::Stdio::null())
            .output()
            .map_err(|e| format!("The check could not be made: {e}."))?;
        if out.status.success() && out.stdout.len() <= LARGEST { Ok(out.stdout) } else { Err("The address of the releases does not answer now.".into()) }
    }
}

/// A version as three numbers. One with anything behind it is a trial and never offered.
fn numbers(version: &str) -> Option<[u32; 3]> {
    let mut parts = version.split('.').map(|part| {
        let plain = !part.is_empty() && part.len() <= 9 && part.bytes().all(|b| b.is_ascii_digit()) && (part == "0" || !part.starts_with('0'));
        plain.then(|| part.parse::<u32>().ok()).flatten()
    });
    let three = [parts.next()??, parts.next()??, parts.next()??];
    parts.next().is_none().then_some(three)
}

fn unhex(text: &str) -> Option<Vec<u8>> {
    if !text.len().is_multiple_of(2) || text.len() > 512 || !text.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    (0..text.len()).step_by(2).map(|at| u8::from_str_radix(&text[at..at + 2], 16).ok()).collect()
}

const NOT_OURS: &str = "What the address of the releases gave is not signed by Daychain. Nothing was changed.";

/// Opens the envelope. `signed(key, text, signature)` is the system's check of an ECDSA signature.
pub fn open(envelope: &[u8], key: &str, signed: impl Fn(&[u8], &[u8], &[u8]) -> bool) -> Result<Release, String> {
    let envelope: Envelope = serde_json::from_slice(envelope).map_err(|_| NOT_OURS)?;
    let (key, signature) = (unhex(key).ok_or(NOT_OURS)?, unhex(&envelope.signature).ok_or(NOT_OURS)?);
    // Read only after the check: nothing in an unsigned text is worth a look.
    if !signed(&key, format!("{FOR}{}", envelope.release).as_bytes(), &signature) {
        return Err(NOT_OURS.into());
    }
    let release: Release = serde_json::from_str(&envelope.release).map_err(|_| "This release is for a later form of the check. Look at the page of the releases.")?;
    let name = !release.file.is_empty() && release.file.len() <= 100 && !release.file.starts_with('.') && release.file.bytes().all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b));
    let sum = release.sha256.len() == 64 && release.sha256.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b));
    if release.v != 1 || numbers(&release.version).is_none() || !name || !sum || release.bytes == 0 {
        return Err("This release is not complete. Nothing was changed.".into());
    }
    Ok(release)
}

/// Whether a download is the file that the release names.
pub fn is_file_of(release: &Release, file: &mut impl std::io::Read) -> bool {
    let (mut sum, mut bytes, mut piece) = (Sha256::new(), 0u64, [0u8; 64 * 1024]);
    loop {
        match file.read(&mut piece) {
            Ok(0) => break,
            Ok(n) => {
                bytes += n as u64;
                sum.update(&piece[..n]);
            }
            Err(_) => return false,
        }
        if bytes > release.bytes {
            return false;
        }
    }
    let hex: String = sum.finalize().iter().map(|b| format!("{b:02x}")).collect();
    bytes == release.bytes && hex == release.sha256
}

pub fn system() -> &'static str {
    if cfg!(target_arch = "aarch64") { "macos-arm64" } else { "macos-x64" }
}

pub fn check(source: Option<Source>, mine: &str, fetch: &dyn Fetch, signed: impl Fn(&[u8], &[u8], &[u8]) -> bool) -> Result<Found, String> {
    let Some(source) = source else { return Ok(Found::Off) };
    let release = open(&fetch.get(&format!("{}latest-{}.json", source.address, system()))?, source.key, signed)?;
    if release.system != system() {
        return Err("This release is for another kind of computer. Nothing was changed.".into());
    }
    // An address that somebody else took over could offer an old version with a known fault, signed long ago.
    Ok(match (numbers(&release.version), numbers(mine)) {
        (Some(theirs), Some(mine)) if theirs > mine => Found::Newer { version: release.version, notes: release.notes.chars().take(4000).collect() },
        _ => Found::Newest,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    /// Made for these tests with `openssl ecparam -name prime256v1 -genkey`. The private half was thrown away.
    const VECTOR: &str = include_str!("../tests/release.json");

    struct StandIn(Vec<u8>, RefCell<Vec<String>>);

    impl Fetch for StandIn {
        fn get(&self, address: &str) -> Result<Vec<u8>, String> {
            self.1.borrow_mut().push(address.into());
            Ok(self.0.clone())
        }
    }

    fn vector() -> serde_json::Value {
        serde_json::from_str(VECTOR).expect("vector")
    }

    fn envelope(release: &str, signature: &str) -> Vec<u8> {
        serde_json::json!({ "release": release, "signature": signature }).to_string().into_bytes()
    }

    fn statement(change: impl Fn(&mut serde_json::Value)) -> String {
        let mut json = serde_json::json!({
            "v": 1, "version": "0.8.0", "system": system(), "file": "Daychain-0.8.0.zip", "bytes": 3, "sha256": "a".repeat(64), "notes": "Better."
        });
        change(&mut json);
        json.to_string()
    }

    fn look(release: &str, mine: &str) -> Result<Found, String> {
        let source = Source { address: "https://releases.example.com/app/", key: "04aa" };
        check(Some(source), mine, &StandIn(envelope(release, "00"), RefCell::default()), |_, _, _| true)
    }

    #[test]
    fn it_is_off_and_asks_nobody() {
        let nobody = StandIn(Vec::new(), RefCell::default());
        assert!(SOURCE.is_none());
        assert_eq!(check(SOURCE, "0.7.0", &nobody, |_, _, _| true), Ok(Found::Off));
        assert!(nobody.1.borrow().is_empty());
    }

    #[test]
    fn the_app_and_its_service_have_one_number() {
        // They come in one package. With two numbers nobody can say which version they have.
        let service: serde_json::Value = serde_json::from_str(include_str!("../../../server/package.json")).expect("the package of the service");
        let app = crate::context::<tauri::Wry>().package_info().version.to_string();
        assert_eq!(Some(app.as_str()), service["version"].as_str());
    }

    #[test]
    fn a_newer_version_is_found_at_one_address() {
        let source = Source { address: "https://releases.example.com/app/", key: "04aa" };
        let there = StandIn(envelope(&statement(|_| {}), "00"), RefCell::default());
        assert_eq!(check(Some(source), "0.7.0", &there, |_, _, _| true), Ok(Found::Newer { version: "0.8.0".into(), notes: "Better.".into() }));
        // The address says which system it is and nothing else.
        assert_eq!(*there.1.borrow(), [format!("https://releases.example.com/app/latest-{}.json", system())]);
    }

    #[test]
    fn the_same_or_an_older_version_is_not_offered() {
        for mine in ["0.8.0", "0.8.1", "0.10.0", "1.0.0"] {
            assert_eq!(look(&statement(|_| {}), mine), Ok(Found::Newest), "{mine}");
        }
    }

    #[test]
    fn a_release_that_is_not_whole_is_refused() {
        let cases: [fn(&mut serde_json::Value); 9] = [
            |json| json["system"] = "linux-x64".into(),
            |json| json["version"] = "0.8.0-beta.1".into(),
            |json| json["version"] = "0.08.0".into(),
            |json| json["file"] = "../Daychain.zip".into(),
            |json| json["file"] = "https://example.com/x.zip".into(),
            |json| json["sha256"] = "A".repeat(64).into(),
            |json| json["bytes"] = 0.into(),
            |json| json["v"] = 2.into(),
            |json| json["run"] = "a command".into(),
        ];
        for change in cases {
            let text = statement(change);
            assert!(look(&text, "0.7.0").is_err(), "{text}");
        }
    }

    #[test]
    fn an_unsigned_text_is_not_even_read() {
        let error = open(&envelope("not json", "00"), "04aa", |_, _, _| false).expect_err("refused");
        assert_eq!(error, NOT_OURS);
        for bad in ["", "{}", r#"{"release":"x","signature":"zz"}"#, r#"{"release":"x","signature":"00","also":1}"#] {
            assert_eq!(open(bad.as_bytes(), "04aa", |_, _, _| true), Err(NOT_OURS.into()));
        }
    }

    #[test]
    fn the_system_checks_the_signature() {
        let vector = vector();
        let text = |name: &str| vector[name].as_str().expect(name).to_string();
        let signed = crate::mac::signature::is_signed;
        let release = open(&envelope(&text("release"), &text("signature")), &text("key"), signed).expect("signed");
        assert_eq!(release.version, "9.9.9");
        // One letter, another signature, another key, or a signature for something else.
        let changed = text("release").replace("9.9.9", "9.9.8");
        assert!(open(&envelope(&changed, &text("signature")), &text("key"), signed).is_err());
        assert!(open(&envelope(&text("release"), &text("signature_of_something_else")), &text("key"), signed).is_err());
        assert!(open(&envelope(&text("release"), &text("signature")), &text("another_key"), signed).is_err());
        assert!(open(&envelope(&text("release"), ""), &text("key"), signed).is_err());
        assert!(open(&envelope(&text("release"), &text("signature")), "04", signed).is_err());
    }

    #[test]
    fn a_download_is_held_against_its_checksum() {
        let release = |bytes: u64, sha256: &str| Release { v: 1, version: "0.8.0".into(), system: system().into(), file: "a.zip".into(), bytes, sha256: sha256.into(), notes: String::new() };
        let abc = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
        assert!(is_file_of(&release(3, abc), &mut b"abc".as_slice()));
        assert!(!is_file_of(&release(3, abc), &mut b"abd".as_slice()));
        assert!(!is_file_of(&release(4, abc), &mut b"abc".as_slice()));
        assert!(!is_file_of(&release(2, abc), &mut b"abc".as_slice()));
    }

    #[test]
    fn curl_gets_fixed_words() {
        let words = Curl::words("https://releases.example.com/app/latest-macos-arm64.json");
        // "-q" has to be the first word, or a settings file of the user is read.
        assert_eq!(words[..4], ["-q", "--proto", "=https", "--tlsv1.2"]);
        assert!(!words.iter().any(|word| word == "--location" || word == "-L"));
        assert_eq!(words[12], "https://releases.example.com/app/latest-macos-arm64.json");
    }
}
