//! A value that a person types for the vault: what may be asked, and where it goes. The window itself is `mac/secret_window.rs`.
//!
//! The page says which secret is meant and hears whether it was saved. The value goes from the window to the service of this
//! state folder over its private socket, or into the Keychain, and is overwritten here. No page, log or file gets it.

use std::fs;
use std::io::{Read, Write};
use std::os::unix::fs::{FileTypeExt, MetadataExt};
use std::os::unix::net::UnixStream;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::health::{nonce, prove, read_answer, Health};
use crate::items::is_id;
use crate::token;
use crate::words::{is_line, one_line};

/// The vault takes no shorter value: it could not cut it out of a text without cutting words.
const SHORTEST: usize = 8;
pub const LONGEST: usize = 64 * 1024;
const ANSWER: Duration = Duration::from_secs(10);
/// The one name in the Keychain under which this app writes. So a page cannot reach the item of another program.
pub const KEYCHAIN: &str = "Daychain";

#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum What {
    Add,
    Replace,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    Key,
    Password,
    /// Name and secret of an app of one's own, for a sign-in: two fields.
    Client,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum To {
    Service,
    Keychain,
}

/// What the page asks for. Everything in it is shown to the person before the value is typed.
#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Ask {
    #[serde(rename = "do")]
    pub what: What,
    /// The factory on this computer. Its name comes from the last `status_show`.
    pub factory: String,
    /// As in the vault: A to Z, digits and "_".
    pub name: String,
    pub kind: Kind,
    /// What it is for. Words of whoever asked, shown in quotation marks.
    pub about: String,
    /// The only addresses it can go to.
    pub hosts: Vec<String>,
    pub to: To,
}

/// What the page hears. Never the value, its length, or where it came from.
#[derive(Debug, PartialEq, Serialize)]
#[serde(tag = "done", rename_all = "snake_case")]
pub enum Done {
    Saved {
        /// For the Keychain: where the vault finds it.
        #[serde(skip_serializing_if = "Option::is_none")]
        place: Option<Place>,
    },
    /// The person closed the window.
    Closed,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct Place {
    #[serde(rename = "in")]
    pub within: &'static str,
    pub service: String,
    pub account: String,
}

fn is_host(host: &str) -> bool {
    let (name, port) = host.split_once(':').unwrap_or((host, "443"));
    let label = |part: &str| {
        !part.is_empty() && !part.starts_with('-') && !part.ends_with('-') && part.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
    };
    host.len() <= 300 && name.split('.').all(label) && port.parse::<u16>().is_ok_and(|n| n > 0)
}

impl Ask {
    pub fn check(&self) -> Result<(), String> {
        let first = |b: u8| b.is_ascii_uppercase();
        let name = self.name.bytes().next().is_some_and(first)
            && self.name.len() <= 100
            && self.name.bytes().all(|b| first(b) || b.is_ascii_digit() || b == b'_');
        if !name || !is_id(&self.factory) {
            return Err("A secret has a name of A to Z, digits and \"_\", and a factory.".into());
        }
        if !is_line(&self.about, 200) {
            return Err("Say in one line what the secret is for.".into());
        }
        // Only a password can be without: it is for something that is not reached by a web address.
        let hosts = self.hosts.len() <= 20 && self.hosts.iter().all(|host| is_host(host));
        if !hosts || (self.hosts.is_empty() && self.kind != Kind::Password) {
            return Err("Name the only addresses the secret can go to, like models.example.com.".into());
        }
        Ok(())
    }

    /// The name of the item in the Keychain. The factory is in it, so that two can use the same name.
    pub fn account(&self) -> String {
        format!("{}/{}", self.factory, self.name)
    }
}

/// Bytes that are overwritten when they are no longer needed.
///
/// This holds for the copies this program makes. What macOS keeps while it draws a password field is out of reach.
pub struct Value(Vec<u8>);

impl Value {
    /// Room for `most` bytes at once: a buffer that grows leaves its older, smaller self behind in memory.
    fn with_room(most: usize) -> Value {
        Value(Vec::with_capacity(most))
    }

    pub fn from(bytes: Vec<u8>) -> Value {
        Value(bytes)
    }

    pub fn bytes(&self) -> &[u8] {
        &self.0
    }

    /// The value of one field, or of two: the name, then the secret.
    pub fn typed(kind: Kind, name: &str, secret: &Value) -> Result<Value, &'static str> {
        let secret = secret.0.trim_ascii();
        if std::str::from_utf8(secret).is_err() || secret.contains(&0) {
            return Err("This is not a text.");
        }
        if secret.len() < SHORTEST {
            return Err("A secret has at least 8 characters.");
        }
        let name = name.trim();
        if secret.len() + name.len() + 1 > LONGEST {
            return Err("This is longer than a secret can be.");
        }
        let mut value = Value::with_room(name.len() + 1 + secret.len());
        if kind == Kind::Client {
            if name.is_empty() || name.contains(char::is_control) {
                return Err("The name is missing.");
            }
            value.0.extend_from_slice(name.as_bytes());
            value.0.push(b'\n');
        }
        value.0.extend_from_slice(secret);
        Ok(value)
    }
}

impl Drop for Value {
    fn drop(&mut self) {
        wipe(&mut self.0);
    }
}

/// Overwrites the whole room of a buffer, also what stood there before it was made shorter.
fn wipe(buffer: &mut Vec<u8>) {
    let start = buffer.as_mut_ptr();
    for at in 0..buffer.capacity() {
        // SAFETY: `at` is inside the buffer. A volatile write is not left out, although nobody reads it.
        unsafe { start.add(at).write_volatile(0) };
    }
}

/// Never in a log, also not by mistake.
impl std::fmt::Debug for Value {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        f.write_str("Value(…)")
    }
}

/// The private socket of the service of one state folder.
pub struct Door {
    home: PathBuf,
}

const NO_DOOR: &str = "The factory on this computer cannot take a secret from this window yet.";

impl Door {
    /// Finds it and has the service prove itself. Nobody is asked for a value that could then not be given.
    pub fn find(home: &Path) -> Result<Door, String> {
        let door = Door { home: home.to_path_buf() };
        door.check()?;
        Ok(door)
    }

    fn open(&self) -> Result<UnixStream, String> {
        let open = || -> std::io::Result<UnixStream> {
            let stream = UnixStream::connect(self.home.join("door.sock"))?;
            stream.set_read_timeout(Some(ANSWER))?;
            stream.set_write_timeout(Some(ANSWER))?;
            Ok(stream)
        };
        open().map_err(|_| NO_DOOR.into())
    }

    fn check(&self) -> Result<(), String> {
        // SAFETY: getuid has no preconditions and cannot fail.
        let me = unsafe { libc::getuid() };
        let folder = fs::metadata(&self.home).map_err(|_| NO_DOOR)?;
        let socket = fs::symlink_metadata(self.home.join("door.sock")).map_err(|_| NO_DOOR)?;
        // Only this user can put a socket there, so what is proven now is what gets the value a moment later.
        if folder.uid() != me || folder.mode() & 0o022 != 0 || socket.uid() != me || !socket.file_type().is_socket() {
            return Err("Other users of this computer can change the state folder of Daychain, so no secret goes there.".into());
        }
        if prove(self.open()?, "localhost", &self.home.join("service.key")) != Health::Up {
            return Err("The factory on this computer could not show that it is yours, so no secret goes to it.".into());
        }
        Ok(())
    }

    /// A plain call with the app's own sign-in, for what is no secret: `proof.rs`. Gives the status and the body when the service did it.
    pub fn call(&self, method: &str, path: &str, body: Option<&str>) -> Result<(u16, Vec<u8>), String> {
        let token_file = self.home.join("desktop.token");
        let token = token::read(&token_file).map_err(|refusal| refusal.explain(&token_file))?;
        let key = nonce().ok_or("The system gives no random numbers.")?;
        let what = body.map(|body| format!("Idempotency-Key: {key}\r\nContent-Type: application/json\r\nContent-Length: {}\r\n", body.len())).unwrap_or_default();
        let request = format!("{method} {path} HTTP/1.1\r\nHost: localhost\r\nAuthorization: Bearer {token}\r\n{what}Connection: close\r\n\r\n{}", body.unwrap_or_default());
        self.check()?;
        let mut stream = self.open()?;
        let mut answer = Vec::new();
        stream.write_all(request.as_bytes()).and_then(|()| stream.take(256 * 1024).read_to_end(&mut answer)).map_err(|_| "The factory did not answer.")?;
        match read_answer(&answer) {
            Some((status @ 200..=299, body)) => Ok((status, body)),
            Some((status, body)) => Err(refused(status, &body)),
            None => Err("The factory gave no readable answer.".into()),
        }
    }

    /// Puts the value into the vault. The error is a sentence for the person, and never holds what was sent.
    pub fn hand(&self, ask: &Ask, value: &Value, key: &str) -> Result<(), String> {
        let token_file = self.home.join("desktop.token");
        let token = token::read(&token_file).map_err(|refusal| refusal.explain(&token_file))?;
        let request = request(ask, value, &token, key);
        self.check()?;
        let mut stream = self.open()?;
        let mut answer = Vec::new();
        stream
            .write_all(request.bytes())
            .and_then(|()| stream.take(64 * 1024).read_to_end(&mut answer))
            .map_err(|_| "The factory did not answer. Look at the list of keys to see whether it was saved.")?;
        match read_answer(&answer) {
            Some((200..=299, _)) => Ok(()),
            Some((404, _)) => Err(NO_DOOR.into()),
            Some((status, body)) => Err(refused(status, &body)),
            None => Err("The factory gave no readable answer. Look at the list of keys to see whether it was saved.".into()),
        }
    }
}

/// The reason as the service gives it: one line, and only when it is one.
pub fn refused(status: u16, body: &[u8]) -> String {
    let json: serde_json::Value = serde_json::from_slice(body).unwrap_or_default();
    let said = [&json["error"]["message"], &json["message"], &json["error"]].into_iter().find_map(|text| text.as_str());
    match said.map(|text| one_line(text, 200)).filter(|text| !text.is_empty()) {
        Some(text) => format!("The factory did not take it: {text}"),
        None => format!("The factory did not take it ({status})."),
    }
}

/// `secrets.set` of api/operations/extensions.ts. Written straight into one buffer that is overwritten afterwards.
fn request(ask: &Ask, value: &Value, token: &str, key: &str) -> Value {
    let mut body = Value::with_room(value.0.len() * 6 + ask.about.len() * 6 + 8 * 1024);
    body.0.extend_from_slice(b"{\"value\":");
    text(&mut body.0, value.bytes());
    body.0.extend_from_slice(b",\"about\":");
    text(&mut body.0, ask.about.as_bytes());
    body.0.extend_from_slice(b",\"hosts\":[");
    for (at, host) in ask.hosts.iter().enumerate() {
        if at > 0 {
            body.0.push(b',');
        }
        text(&mut body.0, host.as_bytes());
    }
    body.0.extend_from_slice(b"]}");
    let head = format!(
        "POST /api/v1/secrets/{} HTTP/1.1\r\nHost: localhost\r\nAuthorization: Bearer {token}\r\nIdempotency-Key: {key}\r\n\
         Content-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        ask.name,
        body.0.len()
    );
    let mut whole = Value::with_room(head.len() + body.0.len());
    whole.0.extend_from_slice(head.as_bytes());
    whole.0.extend_from_slice(&body.0);
    whole
}

/// A JSON text. The bytes are UTF-8 already.
fn text(into: &mut Vec<u8>, bytes: &[u8]) {
    into.push(b'"');
    for b in bytes {
        match b {
            b'"' | b'\\' => into.extend_from_slice(&[b'\\', *b]),
            0..=0x1f => {
                let digit = |n: u8| b"0123456789abcdef"[usize::from(n)];
                into.extend_from_slice(&[b'\\', b'u', b'0', b'0', digit(b >> 4), digit(b & 15)]);
            }
            _ => into.push(*b),
        }
    }
    into.push(b'"');
}

/// The words of the window. Kept here, where a test can read them.
pub struct Words {
    pub title: &'static str,
    pub rows: Vec<(&'static str, String)>,
    pub first_field: Option<&'static str>,
    pub field: &'static str,
    pub note: &'static str,
}

impl Ask {
    pub fn words(&self, factory: &str) -> Words {
        let goes = if self.hosts.is_empty() { "No web address. The program that needs it gets it.".into() } else { self.hosts.join(", ") };
        let kept = match self.to {
            To::Service => "In the vault of this factory. Nobody can read it there again.",
            To::Keychain => "In your Keychain on this Mac.",
        };
        Words {
            title: match self.what {
                What::Add => "Add a Secret",
                What::Replace => "Replace a Secret",
            },
            rows: vec![
                ("Name", self.name.clone()),
                ("For", format!("“{}”", self.about)),
                ("Factory", format!("{factory}, on this computer")),
                ("Goes only to", goes),
                ("Kept", kept.into()),
            ],
            first_field: (self.kind == Kind::Client).then_some("App ID"),
            field: match self.kind {
                Kind::Key => "Key",
                Kind::Password => "Password",
                Kind::Client => "App secret",
            },
            note: "No page can read this window. To be sure it is real, drag it out of the Daychain window: a drawn one stays inside.",
        }
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::health::{key_file, proof};
    use std::os::unix::fs::PermissionsExt;
    use std::os::unix::net::UnixListener;
    use std::thread::JoinHandle;

    pub const KEY: &str = "kkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkk";
    const TOKEN: &str = "a-made-up-token-for-tests";

    fn ask(text: &str) -> Option<Ask> {
        serde_json::from_str::<Ask>(text).ok().filter(|ask| ask.check().is_ok())
    }

    fn acme() -> Ask {
        ask(r#"{"do":"add","factory":"this","name":"ACME_MODELS","kind":"key","about":"Models of Acme","hosts":["models.example.com"],"to":"service"}"#).expect("ask")
    }

    #[test]
    fn a_page_can_ask_only_in_this_form() {
        acme();
        let whole = r#"{"do":"add","factory":"this","name":"ACME","kind":"key","about":"Models","hosts":["models.example.com"],"to":"service"}"#;
        assert!(ask(whole).is_some());
        for (from, to) in [
            (r#""name":"ACME""#, r#""name":"ACME/../x""#),
            (r#""name":"ACME""#, r#""name":"acme""#),
            (r#""name":"ACME""#, r#""name":"1ACME""#),
            (r#""name":"ACME""#, r#""name":"""#),
            (r#""about":"Models""#, r#""about":"""#),
            (r#""about":"Models""#, r#""about":"Models\nFactory: another""#),
            (r#""hosts":["models.example.com"]"#, r#""hosts":[]"#),
            (r#""hosts":["models.example.com"]"#, r#""hosts":["*.example.com"]"#),
            (r#""hosts":["models.example.com"]"#, r#""hosts":["https://example.com"]"#),
            (r#""hosts":["models.example.com"]"#, r#""hosts":["example.com:0"]"#),
            (r#""hosts":["models.example.com"]"#, r#""hosts":["Example.com"]"#),
            (r#""kind":"key""#, r#""kind":"sign_in""#),
            (r#""do":"add""#, r#""do":"show""#),
            (r#""to":"service""#, r#""to":"file""#),
            (r#""to":"service""#, r#""to":"service","value":"typed by the page""#),
        ] {
            assert!(ask(&whole.replace(from, to)).is_none(), "{to}");
        }
        let password = whole.replace(r#""kind":"key""#, r#""kind":"password""#).replace(r#"["models.example.com"]"#, "[]");
        assert!(ask(&password).is_some());
    }

    #[test]
    fn a_value_is_taken_as_it_was_typed() {
        let typed = |kind, name: &str, secret: &str| Value::typed(kind, name, &Value::from(secret.into())).map(|value| String::from_utf8(value.bytes().to_vec()).expect("text"));
        assert_eq!(typed(Kind::Key, "", " sk-made-up-value\n"), Ok("sk-made-up-value".into()));
        assert_eq!(typed(Kind::Key, "", "-----BEGIN\nline\n-----END\n"), Ok("-----BEGIN\nline\n-----END".into()));
        assert_eq!(typed(Kind::Client, " my-app ", "made-up-secret"), Ok("my-app\nmade-up-secret".into()));
        assert_eq!(typed(Kind::Password, "", "äöüß"), Ok("äöüß".into()));
        for (kind, name, secret) in [(Kind::Key, "", "short"), (Kind::Key, "", "a\0bcdefgh"), (Kind::Client, " ", "made-up-secret"), (Kind::Client, "a\nb", "made-up-secret")] {
            assert!(typed(kind, name, secret).is_err(), "{secret:?}");
        }
        assert!(typed(Kind::Key, "", &"a".repeat(LONGEST + 1)).is_err());
        assert!(Value::typed(Kind::Key, "", &Value::from(vec![0xff; 20])).is_err());
    }

    #[test]
    fn a_value_never_reaches_a_log() {
        assert_eq!(format!("{:?}", Value::from(b"made-up-secret".to_vec())), "Value(…)");
    }

    #[test]
    fn a_value_is_overwritten_when_it_goes() {
        let mut buffer = vec![7u8; 64];
        buffer.truncate(10);
        wipe(&mut buffer);
        // SAFETY: every byte of the room was written once, by the first line of this test.
        unsafe { buffer.set_len(64) };
        assert_eq!(buffer, [0u8; 64]);
    }

    #[test]
    fn the_request_is_what_the_service_expects() {
        let sent = request(&acme(), &Value::from("a\"b\\c\nd\u{1}ü".as_bytes().to_vec()), TOKEN, "k-1");
        let sent = std::str::from_utf8(sent.bytes()).expect("text");
        let (head, body) = sent.split_once("\r\n\r\n").expect("parts");
        assert!(head.starts_with("POST /api/v1/secrets/ACME_MODELS HTTP/1.1\r\nHost: localhost\r\nAuthorization: Bearer a-made-up-token-for-tests\r\nIdempotency-Key: k-1\r\n"));
        assert!(head.contains(&format!("Content-Length: {}\r\n", body.len())));
        let json: serde_json::Value = serde_json::from_str(body).expect("json");
        assert_eq!(json, serde_json::json!({ "value": "a\"b\\c\nd\u{1}ü", "about": "Models of Acme", "hosts": ["models.example.com"] }));
    }

    /// A service behind `door.sock`. Proves itself with `key`, and answers what comes after with `answer`.
    pub fn service(home: &Path, key: &'static str, connections: usize, answer: &'static str) -> JoinHandle<Vec<String>> {
        fs::set_permissions(home, fs::Permissions::from_mode(0o700)).expect("mode");
        key_file(home, KEY);
        let token = home.join("desktop.token");
        fs::write(&token, TOKEN).expect("token");
        fs::set_permissions(&token, fs::Permissions::from_mode(0o600)).expect("mode");
        let listener = UnixListener::bind(home.join("door.sock")).expect("bind");
        std::thread::spawn(move || {
            let mut seen = Vec::new();
            for _ in 0..connections {
                let (mut stream, _) = listener.accept().expect("accept");
                let mut got = Vec::new();
                let mut buffer = [0u8; 1024];
                // Whole when the length that was named is there.
                loop {
                    let text = String::from_utf8_lossy(&got).into_owned();
                    let whole = text.split_once("\r\n\r\n").is_some_and(|(head, body)| {
                        let length = head.split("Content-Length: ").nth(1).and_then(|rest| rest.split("\r\n").next()).map_or(0, |n| n.parse().expect("length"));
                        body.len() >= length
                    });
                    let n = if whole { 0 } else { stream.read(&mut buffer).expect("read") };
                    if n == 0 {
                        break;
                    }
                    got.extend_from_slice(&buffer[..n]);
                }
                let text = String::from_utf8(got).expect("text");
                let reply = match text.split_once("?nonce=").and_then(|(_, rest)| rest.split(' ').next()) {
                    Some(nonce) => format!("HTTP/1.1 200 OK\r\n\r\n{{\"ok\":true,\"protocol\":1,\"proof\":\"{}\"}}", proof(key, nonce)),
                    None => answer.to_string(),
                };
                let _ = stream.write_all(reply.as_bytes());
                seen.push(text);
            }
            seen
        })
    }

    #[test]
    fn a_value_goes_to_the_service_that_proved_itself() {
        let home = tempfile::tempdir().expect("temp dir");
        let server = service(home.path(), KEY, 3, "HTTP/1.1 200 OK\r\n\r\n{}");
        let door = Door::find(home.path()).expect("door");
        assert_eq!(door.hand(&acme(), &Value::from(b"made-up-value".to_vec()), "k-1"), Ok(()));
        let seen = server.join().expect("server");
        assert_eq!(seen.iter().filter(|text| text.contains("made-up-value")).count(), 1);
        assert!(seen[2].contains("\"value\":\"made-up-value\""));
        // The proof is asked without anything that opens the service.
        assert!(seen.iter().filter(|text| text.starts_with("GET")).all(|text| !text.contains(TOKEN)));
    }

    #[test]
    fn a_program_without_the_key_gets_nothing() {
        let home = tempfile::tempdir().expect("temp dir");
        let server = service(home.path(), "another-key-another-key", 1, "HTTP/1.1 200 OK\r\n\r\n{}");
        let error = Door::find(home.path()).err().expect("refused");
        assert!(error.contains("could not show that it is yours"), "{error}");
        assert_eq!(server.join().expect("server").len(), 1);
    }

    #[test]
    fn a_folder_that_others_can_change_gets_nothing() {
        let home = tempfile::tempdir().expect("temp dir");
        let _listener = UnixListener::bind(home.path().join("door.sock")).expect("bind");
        fs::set_permissions(home.path(), fs::Permissions::from_mode(0o770)).expect("mode");
        assert!(Door::find(home.path()).err().expect("refused").contains("Other users"));
        fs::set_permissions(home.path(), fs::Permissions::from_mode(0o700)).expect("mode");
        // A plain file in its place.
        fs::remove_file(home.path().join("door.sock")).expect("remove");
        fs::write(home.path().join("door.sock"), "").expect("write");
        assert!(Door::find(home.path()).is_err());
    }

    #[test]
    fn without_a_door_nobody_is_asked_for_a_value() {
        let home = tempfile::tempdir().expect("temp dir");
        assert_eq!(Door::find(home.path()).err().as_deref(), Some(NO_DOOR));
    }

    #[test]
    fn a_refusal_says_why_and_nothing_else() {
        for (answer, says) in [
            ("HTTP/1.1 400 Bad\r\n\r\n{\"error\":{\"message\":\"The name is\\ntaken.\"}}", "The factory did not take it: The name is taken."),
            ("HTTP/1.1 500 Oops\r\n\r\n<html>", "The factory did not take it (500)."),
            ("HTTP/1.1 404 Not Found\r\n\r\n{}", NO_DOOR),
        ] {
            let home = tempfile::tempdir().expect("temp dir");
            let server = service(home.path(), KEY, 3, answer);
            let door = Door::find(home.path()).expect("door");
            assert_eq!(door.hand(&acme(), &Value::from(b"made-up-value".to_vec()), "k-1"), Err(says.to_string()));
            server.join().expect("server");
        }
    }

    #[test]
    fn the_window_says_what_is_asked_before_the_value_is_typed() {
        let words = acme().words("Garden shop");
        assert_eq!(words.title, "Add a Secret");
        let rows: Vec<String> = words.rows.iter().map(|(name, text)| format!("{name}: {text}")).collect();
        assert_eq!(rows[..4], ["Name: ACME_MODELS", "For: “Models of Acme”", "Factory: Garden shop, on this computer", "Goes only to: models.example.com"]);
        assert_eq!(words.first_field, None);
        let client = Ask { kind: Kind::Client, what: What::Replace, ..acme() };
        assert_eq!((client.words("x").title, client.words("x").first_field.is_some()), ("Replace a Secret", true));
    }

    #[test]
    fn the_page_hears_only_that_it_was_saved() {
        let text = |done: Done| serde_json::to_string(&done).expect("text");
        assert_eq!(text(Done::Saved { place: None }), r#"{"done":"saved"}"#);
        assert_eq!(text(Done::Closed), r#"{"done":"closed"}"#);
        let place = Place { within: "keychain", service: KEYCHAIN.into(), account: acme().account() };
        assert_eq!(text(Done::Saved { place: Some(place) }), r#"{"done":"saved","place":{"in":"keychain","service":"Daychain","account":"this/ACME_MODELS"}}"#);
    }
}
