//! Sign-ins in the login keychain, one item per connection.

use security_framework::{
    base::Error,
    os::macos::code_signing::{Flags, SecCode, SecRequirement},
    passwords,
};

const NOT_FOUND: i32 = -25300;

/// Whether this program is signed with a certificate from Apple, which stays the same over updates.
pub(crate) fn signed_with_a_certificate() -> bool {
    let check = || {
        let wanted: SecRequirement = "anchor apple generic".parse()?;
        SecCode::for_self(Flags::NONE)?.check_validity(Flags::NONE, &wanted)
    };
    check().is_ok()
}

pub(crate) struct Keychain {
    service: String,
}

fn wrong(e: Error) -> String {
    format!("The keychain could not be used for this computer's sign-in: {e}.")
}

impl Keychain {
    pub fn new(service: &str) -> Self {
        Self {
            service: service.to_string(),
        }
    }

    pub fn get(&self, account: &str) -> Result<Option<String>, String> {
        match passwords::get_generic_password(&self.service, account) {
            Ok(bytes) => Ok(String::from_utf8(bytes).ok()),
            Err(e) if e.code() == NOT_FOUND => Ok(None),
            Err(e) => Err(wrong(e)),
        }
    }

    pub fn put(&self, account: &str, secret: &str) -> Result<(), String> {
        passwords::set_generic_password(&self.service, account, secret.as_bytes()).map_err(wrong)
    }

    pub fn forget(&self, account: &str) -> Result<(), String> {
        match passwords::delete_generic_password(&self.service, account) {
            Err(e) if e.code() != NOT_FOUND => Err(wrong(e)),
            _ => Ok(()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use security_framework::os::macos::keychain::SecKeychain;

    /// Uses the real login keychain, with an item of its own that is gone afterwards. Never asks a question on the screen.
    #[test]
    #[ignore = "uses the login keychain: cargo test -- --ignored keychain"]
    fn an_item_is_kept_changed_and_forgotten() {
        let _quiet = SecKeychain::disable_user_interaction().unwrap();
        let (keychain, account) = (Keychain::new("daychain-spike"), "made-up-connection");
        keychain.forget(account).unwrap();
        assert_eq!(keychain.get(account), Ok(None));
        keychain.put(account, "made-up-sign-in").unwrap();
        keychain.put(account, "made-up-sign-in-2").unwrap();
        let kept = keychain.get(account);
        keychain.forget(account).unwrap();
        assert_eq!(kept, Ok(Some("made-up-sign-in-2".into())));
        assert_eq!(keychain.get(account), Ok(None));
    }
}
