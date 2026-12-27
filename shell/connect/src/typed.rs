//! Takes apart what a person types or pastes. The grammar is the contract's, to the letter; whatever does not fit is refused.

use serde::{Deserialize, Serialize};

use crate::identity::is_factory_key;

/// A login on a server: `anna@build-01`, `build-01:2222`, `[::1]`. It can only be made from text that fits, so it can never
/// hold something that ssh reads as an option.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "Parts")]
pub struct Target {
    user: Option<String>,
    host: String,
    port: Option<u16>,
}

#[derive(Deserialize)]
struct Parts {
    user: Option<String>,
    host: String,
    port: Option<u16>,
}

impl TryFrom<Parts> for Target {
    type Error = &'static str;
    fn try_from(p: Parts) -> Result<Self, Self::Error> {
        let made = Target {
            user: p.user,
            host: p.host,
            port: p.port,
        };
        match Target::read(&made.spelled()) {
            Some(read) if read == made => Ok(made),
            _ => Err("this is not a login on a server"),
        }
    }
}

impl Target {
    pub fn read(typed: &str) -> Option<Target> {
        let (user, rest) = match typed.split_once('@') {
            Some((user, rest)) if word(user, 64) => (Some(user.to_string()), rest),
            Some(_) => return None,
            None => (None, typed),
        };
        let (host, port) = match rest.strip_prefix('[') {
            Some(rest) => {
                let (host, after) = rest.split_once(']')?;
                if !address(host, |b| b.is_ascii_hexdigit()) {
                    return None;
                }
                match after.strip_prefix(':') {
                    Some(port) => (host, Some(port)),
                    None if after.is_empty() => (host, None),
                    None => return None,
                }
            }
            None => match rest.split_once(':') {
                Some((host, port)) if word(host, 253) => (host, Some(port)),
                None if word(rest, 253) => (rest, None),
                _ => return None,
            },
        };
        Some(Target {
            user,
            host: host.to_string(),
            port: port.map(port_number).transpose().ok()?,
        })
    }

    pub fn user(&self) -> Option<&str> {
        self.user.as_deref()
    }
    pub fn host(&self) -> &str {
        &self.host
    }
    pub fn port(&self) -> Option<u16> {
        self.port
    }

    /// As it is shown, and as it can be typed again.
    pub fn spelled(&self) -> String {
        let user = self.user.as_ref().map(|u| format!("{u}@"));
        format!("{}{}", user.unwrap_or_default(), self.server())
    }

    /// The same without the login: which server it is, as this person calls it.
    pub fn server(&self) -> String {
        let host = if self.host.contains(':') {
            format!("[{}]", self.host)
        } else {
            self.host.clone()
        };
        match self.port {
            Some(port) => format!("{host}:{port}"),
            None => host,
        }
    }
}

fn word(text: &str, most: usize) -> bool {
    let first = |b: u8| b.is_ascii_alphanumeric() || b == b'_';
    let bytes = text.as_bytes();
    (1..=most).contains(&bytes.len())
        && first(bytes[0])
        && bytes.iter().all(|&b| first(b) || b == b'.' || b == b'-')
}

fn address(text: &str, digit: fn(u8) -> bool) -> bool {
    (2..=45).contains(&text.len()) && text.bytes().all(|b| digit(b) || b == b':' || b == b'.')
}

fn port_number(text: &str) -> Result<u16, ()> {
    if text.starts_with('0') || !text.bytes().all(|b| b.is_ascii_digit()) {
        return Err(());
    }
    text.parse().map_err(|_| ())
}

/// The short name of a factory on a server.
pub fn is_factory_name(name: &str) -> bool {
    let bytes = name.as_bytes();
    (1..=21).contains(&bytes.len())
        && bytes[0].is_ascii_lowercase()
        && bytes
            .iter()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || *b == b'-')
}

/// Letters and digits that are hard to mix up. No I, O, 0 or 1.
const CODE_LETTERS: &str = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

fn blank(c: char) -> bool {
    matches!(c, ' ' | '\t' | '\r' | '\n')
}

/// Twelve letters: four that name the invite, eight that are its secret. It has no `Debug`, so it cannot end up in a log.
#[derive(Clone, PartialEq, Eq)]
pub struct Code {
    pub invite: String,
    pub secret: String,
}

impl Code {
    pub fn read(typed: &str) -> Option<Code> {
        let letters: String = typed
            .chars()
            .filter(|&c| !blank(c) && c != '-')
            .map(|c| c.to_ascii_uppercase())
            .collect();
        if letters.chars().count() != 12 || !letters.chars().all(|c| CODE_LETTERS.contains(c)) {
            return None;
        }
        Some(Code {
            invite: letters[..4].to_string(),
            secret: letters[4..].to_string(),
        })
    }
}

/// An invite as a web address. Reading it contacts nobody.
#[derive(Clone, PartialEq, Eq)]
pub struct InviteLink {
    pub host: String,
    pub port: u16,
    pub factory: String,
    pub invite: String,
    pub secret: String,
}

impl From<InviteLink> for Code {
    fn from(link: InviteLink) -> Self {
        Code {
            invite: link.invite,
            secret: link.secret,
        }
    }
}

impl InviteLink {
    pub fn read(pasted: &str) -> Option<InviteLink> {
        if pasted.chars().count() > 512 {
            return None;
        }
        let rest = pasted.trim_matches(blank).strip_prefix("https://")?;
        let (server, rest) = rest.split_once("/join#v=1&f=")?;
        let (factory, rest) = rest.split_once("&i=")?;
        let (invite, secret) = rest.split_once("&s=")?;

        let (host, port) = match server.strip_prefix('[') {
            Some(rest) => {
                let (host, after) = rest.split_once(']')?;
                let digit = |b: u8| b.is_ascii_digit() || (b'a'..=b'f').contains(&b);
                if !address(host, digit) || !(after.is_empty() || after.starts_with(':')) {
                    return None;
                }
                (host, after.strip_prefix(':'))
            }
            None => {
                let (host, port) = match server.split_once(':') {
                    Some((host, port)) => (host, Some(port)),
                    None => (server, None),
                };
                if !web_name(host) {
                    return None;
                }
                (host, port)
            }
        };
        let known = is_factory_key(factory)
            && invite.len() == 4
            && invite.chars().all(|c| CODE_LETTERS.contains(c))
            && secret.len() == 22
            && secret.bytes().all(base64url);
        known.then_some(InviteLink {
            host: host.to_string(),
            port: port.map_or(Ok(443), port_number).ok()?,
            factory: factory.to_string(),
            invite: invite.to_string(),
            secret: secret.to_string(),
        })
    }
}

/// The address of a factory without an invite, as somebody copies it from a browser: `https://studio.example.com`. What stands behind the
/// name says which page it was, and is left out. A link of a factory that lost a part is no address.
pub(crate) struct Address {
    pub host: String,
    pub port: u16,
}

impl Address {
    pub fn read(pasted: &str) -> Option<Address> {
        let text = pasted.trim_matches(blank);
        let rest = match text.get(..8) {
            Some(begins) if begins.eq_ignore_ascii_case("https://") => &text[8..],
            _ => return None,
        };
        let (server, page) = rest.split_at(rest.find(['/', '?', '#']).unwrap_or(rest.len()));
        if page.starts_with("/join") || page.contains(blank) {
            return None;
        }
        let server = server.to_ascii_lowercase();
        let (host, port) = match server.strip_prefix('[') {
            Some(rest) => {
                let (host, after) = rest.split_once(']')?;
                (host, after)
            }
            None => server.split_at(server.find(':').unwrap_or(server.len())),
        };
        let port = match port.strip_prefix(':') {
            Some(port) => port_number(port).ok().filter(|port| *port > 0)?,
            None if port.is_empty() => 443,
            None => return None,
        };
        crate::tls::is_host(host).then(|| Address {
            host: host.to_string(),
            port,
        })
    }
}

pub(crate) fn web_name(host: &str) -> bool {
    let end = |b: Option<&u8>| b.is_some_and(|b| b.is_ascii_lowercase() || b.is_ascii_digit());
    let bytes = host.as_bytes();
    bytes.len() <= 253
        && end(bytes.first())
        && end(bytes.last())
        && bytes
            .iter()
            .all(|b| end(Some(b)) || *b == b'.' || *b == b'-')
}

pub(crate) fn base64url(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'-' || b == b'_'
}
