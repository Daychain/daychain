//! Asks the service on loopback whether it is up, and has it prove that it is the service of this
//! state folder. Plain HTTP over one short connection.
//!
//! The app holds the owner token. A program that merely took the port would get it with the first
//! page, so the app first sends a nonce and checks the answer against a secret that only a file in the
//! state folder holds. The service writes that file new at every start, readable by this user alone.

use std::fs::File;
use std::io::{Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpStream};
use std::path::Path;
use std::time::Duration;

use sha2::{Digest, Sha256};

use crate::token;

const CONNECT: Duration = Duration::from_millis(500);
const ANSWER: Duration = Duration::from_secs(2);
const LARGEST: u64 = 64 * 1024;
const BLOCK: usize = 64;

#[derive(Debug, PartialEq)]
pub enum Health {
    /// The Daychain service of this state folder answered.
    Up,
    /// Nothing listens on the port.
    Down,
    /// Something listens, but it did not show that it is that service.
    Other,
}

/// `key_file` is the file the running service wrote its secret to.
pub fn probe(port: u16, key_file: &Path) -> Health {
    let address = SocketAddr::from((Ipv4Addr::LOCALHOST, port));
    let Ok(stream) = TcpStream::connect_timeout(&address, CONNECT) else {
        return Health::Down;
    };
    let limited = stream.set_read_timeout(Some(ANSWER)).and_then(|()| stream.set_write_timeout(Some(ANSWER)));
    match limited {
        Ok(()) => prove(stream, &format!("127.0.0.1:{port}"), key_file),
        Err(_) => Health::Other,
    }
}

/// Asks whoever is at the other end of `stream`, which has its time limits already.
pub fn prove(mut stream: impl Read + Write, host: &str, key_file: &Path) -> Health {
    let Some(nonce) = nonce() else {
        return Health::Other;
    };
    let request = format!("GET /api/health?nonce={nonce} HTTP/1.1\r\nHost: {host}\r\nAccept: application/json\r\nConnection: close\r\n\r\n");
    let mut answer = Vec::new();
    let exchanged = stream.write_all(request.as_bytes()).and_then(|()| stream.take(LARGEST).read_to_end(&mut answer));
    if exchanged.is_err() {
        return Health::Other;
    }
    // Read after the answer: a service that is just starting has written its key by the time it answers.
    // The same rules as for the token file hold: this user's own plain file that nobody else can read.
    match token::read(key_file) {
        Ok(key) => judge(&answer, &proof(&key, &nonce)),
        Err(_) => Health::Other,
    }
}

/// Twenty random bytes as text that needs no escaping in a web address. `None` when the system gives none.
pub fn nonce() -> Option<String> {
    let mut bytes = [0u8; 20];
    File::open("/dev/urandom")
        .and_then(|mut source| source.read_exact(&mut bytes))
        .ok()?;
    Some(hex(&bytes))
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// What the service must answer to `nonce`: HMAC-SHA-256 with the key, in hex (RFC 2104).
pub fn proof(key: &str, nonce: &str) -> String {
    let mut block = [0u8; BLOCK];
    if key.len() > BLOCK {
        block[..32].copy_from_slice(&Sha256::digest(key.as_bytes()));
    } else {
        block[..key.len()].copy_from_slice(key.as_bytes());
    }
    let inner = Sha256::new()
        .chain_update(block.map(|b| b ^ 0x36))
        .chain_update(nonce.as_bytes())
        .finalize();
    let outer = Sha256::new()
        .chain_update(block.map(|b| b ^ 0x5c))
        .chain_update(inner)
        .finalize();
    hex(&outer)
}

/// Compares every byte, so the time it takes says nothing about where two texts differ.
fn same(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0, |all, (x, y)| all | (x ^ y)) == 0
}

/// Reads a whole HTTP answer. `Up` only for status 200 with a JSON body
/// `{ "ok": true, "protocol": <number>, "proof": <expected>, ... }`.
pub fn judge(answer: &[u8], expected: &str) -> Health {
    let proven = read_answer(answer)
        .filter(|(status, _)| *status == 200)
        .and_then(|(_, body)| serde_json::from_slice::<serde_json::Value>(&body).ok())
        .is_some_and(|json| {
            json["ok"] == true
                && json["protocol"].is_number()
                && json["proof"].as_str().is_some_and(|given| same(given, expected))
        });
    if proven {
        Health::Up
    } else {
        Health::Other
    }
}

/// Status and body of a whole HTTP answer, or `None` when it is no such thing.
pub fn read_answer(answer: &[u8]) -> Option<(u16, Vec<u8>)> {
    let split = answer.windows(4).position(|w| w == b"\r\n\r\n")?;
    let head = std::str::from_utf8(&answer[..split]).ok()?;
    let mut lines = head.split("\r\n");
    let status = lines.next().filter(|line| line.starts_with("HTTP/1."))?.split(' ').nth(1)?.parse().ok()?;
    let chunked = lines.any(|line| {
        line.split_once(':').is_some_and(|(name, value)| {
            name.eq_ignore_ascii_case("transfer-encoding")
                && value.to_ascii_lowercase().contains("chunked")
        })
    });
    let body = &answer[split + 4..];
    Some((status, if chunked { unchunk(body)? } else { body.to_vec() }))
}

/// Joins the pieces of a chunked body. `None` when it is cut short or malformed.
fn unchunk(mut rest: &[u8]) -> Option<Vec<u8>> {
    let mut body = Vec::new();
    loop {
        let line_end = rest.windows(2).position(|w| w == b"\r\n")?;
        let size_text = std::str::from_utf8(&rest[..line_end]).ok()?;
        let size = usize::from_str_radix(size_text.split(';').next()?.trim(), 16).ok()?;
        rest = &rest[line_end + 2..];
        if size == 0 {
            return Some(body);
        }
        let chunk_end = size.checked_add(2).filter(|end| *end <= rest.len())?;
        body.extend_from_slice(&rest[..size]);
        rest = &rest[chunk_end..];
    }
}

#[cfg(test)]
type Reply = Box<dyn Fn(&str) -> String + Send>;

/// A stand-in service for tests: answers each connection in turn with what `reply` makes of the nonce it was sent.
#[cfg(test)]
pub fn stand_in(
    listener: std::net::TcpListener,
    replies: Vec<Reply>,
) -> std::thread::JoinHandle<Vec<String>> {
    std::thread::spawn(move || {
        let mut requests = Vec::new();
        for reply in replies {
            let (mut stream, _) = listener.accept().expect("accept");
            let mut seen = Vec::new();
            let mut buffer = [0u8; 512];
            while !seen.windows(4).any(|w| w == b"\r\n\r\n") {
                let n = stream.read(&mut buffer).expect("read");
                seen.extend_from_slice(&buffer[..n]);
            }
            let request = String::from_utf8(seen).expect("text");
            let nonce = request
                .split_once("?nonce=")
                .and_then(|(_, rest)| rest.split(' ').next())
                .unwrap_or("")
                .to_string();
            let body = reply(&nonce);
            stream
                .write_all(format!("HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n{body}").as_bytes())
                .expect("write");
            requests.push(request);
        }
        requests
    })
}

/// Writes a service key the way the service does: this user's own file, closed to everyone else.
#[cfg(test)]
pub fn key_file(dir: &Path, key: &str) -> std::path::PathBuf {
    use std::os::unix::fs::PermissionsExt;
    let file = dir.join("service.key");
    std::fs::write(&file, format!("{key}\n")).expect("write key");
    std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o600)).expect("set mode");
    file
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;
    use std::os::unix::fs::PermissionsExt;

    const KEY: &str = "kkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkk";
    const NONCE: &str = "0123456789abcdefghij";
    const PROOF: &str = "ffd04fce69d92c9b823bd3a12c36f25b3059cf584407a089a81a125b61de9106";

    fn body(proof: &str) -> String {
        format!(r#"{{"ok":true,"version":"0.1.0","protocol":1,"proof":"{proof}"}}"#)
    }

    fn answer(status: &str, headers: &str, body: &str) -> Vec<u8> {
        format!("HTTP/1.1 {status}\r\n{headers}\r\n{body}").into_bytes()
    }

    #[test]
    fn the_proof_is_hmac_sha256_as_the_service_computes_it() {
        // RFC 4231, test case 2.
        assert_eq!(
            proof("Jefe", "what do ya want for nothing?"),
            "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"
        );
        // The same two values are in the service's own test, so both sides are held to one answer.
        assert_eq!(proof(KEY, NONCE), PROOF);
        // A key longer than one block is hashed first.
        assert_eq!(proof(&"K".repeat(100), NONCE), "ff3a1fb4588441060b13474180437a5de18d6275e1b1d77eb968e20181efd992");
    }

    #[test]
    fn a_proven_answer_is_up() {
        let headers = format!(
            "Content-Type: application/json\r\nContent-Length: {}\r\n",
            body(PROOF).len()
        );
        assert_eq!(judge(&answer("200 OK", &headers, &body(PROOF)), PROOF), Health::Up);
    }

    #[test]
    fn a_chunked_proven_answer_is_up() {
        let whole = body(PROOF);
        let (first, second) = whole.split_at(10);
        let chunks = format!(
            "{:x}\r\n{first}\r\n{:x};note=1\r\n{second}\r\n0\r\n\r\n",
            first.len(),
            second.len()
        );
        assert_eq!(
            judge(&answer("200 OK", "transfer-encoding: Chunked\r\n", &chunks), PROOF),
            Health::Up
        );
    }

    #[test]
    fn anything_else_is_not_daychain() {
        assert_eq!(judge(b"", PROOF), Health::Other);
        assert_eq!(judge(b"SSH-2.0-OpenSSH\r\n", PROOF), Health::Other);
        assert_eq!(judge(&answer("404 Not Found", "", &body(PROOF)), PROOF), Health::Other);
        for wrong in [
            "<html>hello</html>".to_string(),
            format!(r#"{{"ok":false,"protocol":1,"proof":"{PROOF}"}}"#),
            format!(r#"{{"ok":true,"proof":"{PROOF}"}}"#),
            format!(r#"{{"ok":"true","protocol":1,"proof":"{PROOF}"}}"#),
        ] {
            assert_eq!(judge(&answer("200 OK", "", &wrong), PROOF), Health::Other, "{wrong}");
        }
        assert_eq!(
            judge(&answer("200 OK", "Transfer-Encoding: chunked\r\n", "ff\r\ncut short"), PROOF),
            Health::Other
        );
    }

    #[test]
    fn a_healthy_answer_without_the_right_proof_is_not_ours() {
        // What any program can copy from the real service: everything but the proof.
        for copied in [
            r#"{"ok":true,"version":"0.1.0","protocol":1}"#.to_string(),
            body(""),
            body(&"0".repeat(64)),
            body(&PROOF[..63]),
            body(&PROOF.to_uppercase()),
            r#"{"ok":true,"protocol":1,"proof":7}"#.to_string(),
        ] {
            assert_eq!(judge(&answer("200 OK", "", &copied), PROOF), Health::Other, "{copied}");
        }
    }

    #[test]
    fn a_closed_port_is_down() {
        let dir = tempfile::tempdir().expect("temp dir");
        let port = {
            let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).expect("bind");
            listener.local_addr().expect("address").port()
        };
        assert_eq!(probe(port, &key_file(dir.path(), KEY)), Health::Down);
    }

    #[test]
    fn a_live_port_is_asked_for_proof_with_a_new_nonce_each_time() {
        let dir = tempfile::tempdir().expect("temp dir");
        let key = key_file(dir.path(), KEY);
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).expect("bind");
        let port = listener.local_addr().expect("address").port();
        let server = stand_in(
            listener,
            vec![
                Box::new(|nonce| body(&proof(KEY, nonce))),
                // An answer recorded from the real service earlier does not fit a new nonce.
                Box::new(|_| body(PROOF)),
                // A program without the key.
                Box::new(|nonce| body(&proof("another-key-another-key", nonce))),
                Box::new(|_| "nope".to_string()),
            ],
        );
        assert_eq!(probe(port, &key), Health::Up);
        assert_eq!(probe(port, &key), Health::Other);
        assert_eq!(probe(port, &key), Health::Other);
        assert_eq!(probe(port, &key), Health::Other);
        let requests = server.join().expect("server thread");
        let nonces: Vec<&str> = requests
            .iter()
            .map(|request| {
                assert!(request.starts_with("GET /api/health?nonce="), "{request}");
                assert!(request.contains(&format!("Host: 127.0.0.1:{port}\r\n")), "{request}");
                // Nothing that opens the service is sent along.
                assert!(!request.to_ascii_lowercase().contains("authorization"), "{request}");
                request["GET /api/health?nonce=".len()..].split(' ').next().expect("nonce")
            })
            .collect();
        assert!(nonces.iter().all(|n| n.len() == 40 && n.bytes().all(|b| b.is_ascii_hexdigit())));
        assert_ne!(nonces[0], nonces[1]);
    }

    #[test]
    fn a_key_that_is_missing_or_open_to_others_proves_nothing() {
        let dir = tempfile::tempdir().expect("temp dir");
        let key = key_file(dir.path(), KEY);
        std::fs::set_permissions(&key, std::fs::Permissions::from_mode(0o644)).expect("set mode");
        for file in [key, dir.path().join("absent.key")] {
            let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).expect("bind");
            let port = listener.local_addr().expect("address").port();
            let server = stand_in(listener, vec![Box::new(|nonce| body(&proof(KEY, nonce)))]);
            assert_eq!(probe(port, &file), Health::Other);
            server.join().expect("server thread");
        }
    }
}
