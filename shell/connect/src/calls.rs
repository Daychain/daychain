//! The fixed list of calls that the screens may ask of a factory. Anything else is refused before it leaves this computer.

use std::sync::OnceLock;

/// Written by the contract's own check, so the screens and this library have one list.
const LIST: &str = include_str!("../contract/calls.json");

fn list() -> &'static [String] {
    static READ: OnceLock<Vec<String>> = OnceLock::new();
    READ.get_or_init(|| serde_json::from_str(LIST).expect("calls.json is a list of texts"))
}

/// The entry of the list that a request fits. `path` is as it goes on the line, with its query.
pub fn screen_call(method: &str, path: &str) -> Option<&'static str> {
    if path.len() > 4096 {
        return None;
    }
    let (road, query) = path.split_once('?').unwrap_or((path, ""));
    let parts: Vec<&str> = road.strip_prefix('/')?.split('/').collect();
    if !clean(query, b"._~!$&'()*+,;=:@/?-", false) || !parts.iter().all(|p| is_part(p)) {
        return None;
    }
    // It fits "/api/devices/*", but it signs this device out: only the library itself does that.
    if method == "DELETE" && road == "/api/devices/me" {
        return None;
    }
    list().iter().map(String::as_str).find(|call| {
        let (verb, route) = call.split_once(" /").unwrap_or(("", ""));
        let wanted: Vec<&str> = route.split('/').collect();
        verb == method
            && wanted.len() == parts.len()
            && wanted.iter().zip(&parts).all(|(w, p)| *w == "*" || w == p)
    })
}

/// Whether this can stand for one "*".
pub(crate) fn is_part(part: &str) -> bool {
    !part.is_empty() && part != "." && part != ".." && clean(part, b"._~!'()*:@-", true)
}

/// Letters, digits, `marks` and whole encodings. `strict`: no encoding that the service would read as a way to another call. That is a
/// slash, a backslash or a control character, and every character that nobody has to encode.
pub(crate) fn clean(text: &str, marks: &[u8], strict: bool) -> bool {
    let bytes = text.as_bytes();
    let mut at = 0;
    while at < bytes.len() {
        let b = bytes[at];
        if b == b'%' {
            let digit = |i: usize| match bytes.get(i) {
                Some(d @ b'0'..=b'9') => Some(d - b'0'),
                Some(d @ b'A'..=b'F') => Some(d - b'A' + 10),
                _ => None,
            };
            let (Some(high), Some(low)) = (digit(at + 1), digit(at + 2)) else {
                return false;
            };
            let hidden = high * 16 + low;
            let way_out = hidden.is_ascii_control()
                || hidden.is_ascii_alphanumeric()
                || b"/\\-._~".contains(&hidden);
            if strict && way_out {
                return false;
            }
            at += 3;
        } else if b.is_ascii_alphanumeric() || marks.contains(&b) {
            at += 1;
        } else {
            return false;
        }
    }
    true
}
