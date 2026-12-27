//! How a factory proves who it is, and which protocol both sides speak.

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use ring::{
    rand::{SecureRandom, SystemRandom},
    signature::{UnparsedPublicKey, ED25519},
};
use serde::{Deserialize, Serialize};

use crate::{reason::Reason, typed::base64url};

/// The protocols this app speaks.
pub const PROTOCOLS: Range = Range { from: 2, to: 2 };

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Range {
    pub from: u32,
    pub to: u32,
}

/// The highest that both speak, or which side is too old.
pub fn agree(app: Range, factory: Range) -> Result<u32, Reason> {
    let both = app.to.min(factory.to);
    if both >= app.from && both >= factory.from {
        Ok(both)
    } else if app.to < factory.from {
        Err(Reason::AppTooOld)
    } else {
        Err(Reason::FactoryTooOld)
    }
}

/// A public Ed25519 key in base64url. It is compared as text, so the two spare bits of the last letter must be zero.
pub fn is_factory_key(key: &str) -> bool {
    key.len() == 43
        && key.bytes().all(base64url)
        && b"AEIMQUYcgkosw048".contains(&key.as_bytes()[42])
}

/// `bytes` random bytes in base64url.
pub(crate) fn random(bytes: usize) -> String {
    let mut made = vec![0; bytes];
    SystemRandom::new()
        .fill(&mut made)
        .expect("the system gives random bytes");
    URL_SAFE_NO_PAD.encode(made)
}

/// What a factory answers to `POST /api/identity`.
#[derive(Clone, Debug, Deserialize)]
pub struct Identity {
    pub key: String,
    pub protocol: Range,
    // Without this a missing field would count as null.
    #[serde(deserialize_with = "Option::deserialize")]
    pub tls: Option<String>,
    pub moved: bool,
    signature: String,
}

impl Identity {
    /// The answer to `nonce`, if it has the right form and is signed by the key that it names.
    pub fn read(nonce: &str, answer: &str) -> Option<Identity> {
        let said: Identity = serde_json::from_str(answer).ok()?;
        let whole = said.protocol.from >= 1 && said.protocol.from <= said.protocol.to;
        if !is_factory_key(&said.key) || !whole {
            return None;
        }
        let key = URL_SAFE_NO_PAD.decode(&said.key).ok()?;
        let signature = URL_SAFE_NO_PAD.decode(&said.signature).ok()?;
        UnparsedPublicKey::new(&ED25519, key)
            .verify(said.text(nonce).as_bytes(), &signature)
            .ok()?;
        Some(said)
    }

    fn text(&self, nonce: &str) -> String {
        [
            "daychain-identity-1",
            &self.key,
            nonce,
            self.tls.as_deref().unwrap_or("-"),
            &self.protocol.from.to_string(),
            &self.protocol.to.to_string(),
            if self.moved { "moved" } else { "here" },
        ]
        .join("\n")
    }
}
