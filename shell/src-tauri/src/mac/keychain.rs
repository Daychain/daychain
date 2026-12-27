//! Writes one item into the Keychain of the user who is signed in. There is no call here that reads one.

use core_foundation::base::{kCFAllocatorDefault, kCFAllocatorNull, CFType, CFTypeRef, OSStatus, TCFType};
use core_foundation::data::{CFData, CFDataCreateWithBytesNoCopy};
use core_foundation::dictionary::{CFDictionary, CFDictionaryRef};
use core_foundation::string::{CFString, CFStringRef};

#[link(name = "Security", kind = "framework")]
extern "C" {
    static kSecClass: CFStringRef;
    static kSecClassGenericPassword: CFStringRef;
    static kSecAttrService: CFStringRef;
    static kSecAttrAccount: CFStringRef;
    static kSecAttrDescription: CFStringRef;
    static kSecValueData: CFStringRef;
    fn SecItemAdd(attributes: CFDictionaryRef, result: *mut CFTypeRef) -> OSStatus;
    fn SecItemUpdate(query: CFDictionaryRef, attributes: CFDictionaryRef) -> OSStatus;
    fn SecItemDelete(query: CFDictionaryRef) -> OSStatus;
    fn SecCopyErrorMessageString(status: OSStatus, reserved: CFTypeRef) -> CFStringRef;
}

const THERE_ALREADY: OSStatus = -25299;

fn query(service: &str, account: &str) -> Vec<(CFString, CFType)> {
    // SAFETY: constants of the framework, which live as long as the program.
    let name = |text: CFStringRef| unsafe { CFString::wrap_under_get_rule(text) };
    unsafe {
        vec![
            (name(kSecClass), name(kSecClassGenericPassword).as_CFType()),
            (name(kSecAttrService), CFString::new(service).as_CFType()),
            (name(kSecAttrAccount), CFString::new(account).as_CFType()),
        ]
    }
}

fn explain(status: OSStatus) -> String {
    // SAFETY: the text is ours to release, and may be missing.
    let text = unsafe {
        let text = SecCopyErrorMessageString(status, std::ptr::null());
        (!text.is_null()).then(|| CFString::wrap_under_create_rule(text).to_string())
    };
    format!("The Keychain did not take it: {}", text.unwrap_or_else(|| format!("error {status}.")))
}

/// Adds the item, or puts the new value in place of the old. Only this app can read it without the person being asked by macOS.
pub fn put(service: &str, account: &str, value: &[u8]) -> Result<(), String> {
    let length = value.len().try_into().map_err(|_| "This is longer than a secret can be.")?;
    // SAFETY: the data object looks at `value` instead of copying it, frees nothing, and is gone before `value` is.
    let data = unsafe { CFData::wrap_under_create_rule(CFDataCreateWithBytesNoCopy(kCFAllocatorDefault, value.as_ptr(), length, kCFAllocatorNull)) };
    // SAFETY: constants of the framework, and dictionaries that live until the calls are over.
    let status = unsafe {
        let name = |text: CFStringRef| CFString::wrap_under_get_rule(text);
        let value = (name(kSecValueData), data.as_CFType());
        let mut whole = query(service, account);
        whole.push((name(kSecAttrDescription), CFString::new("Secret of a Daychain factory").as_CFType()));
        whole.push(value.clone());
        match SecItemAdd(CFDictionary::from_CFType_pairs(&whole).as_concrete_TypeRef(), std::ptr::null_mut()) {
            THERE_ALREADY => SecItemUpdate(
                CFDictionary::from_CFType_pairs(&query(service, account)).as_concrete_TypeRef(),
                CFDictionary::from_CFType_pairs(&[value]).as_concrete_TypeRef(),
            ),
            status => status,
        }
    };
    if status == 0 { Ok(()) } else { Err(explain(status)) }
}

/// For the test, which leaves nothing behind.
pub fn remove(service: &str, account: &str) -> Result<(), String> {
    // SAFETY: the dictionary lives until the call is over.
    let status = unsafe { SecItemDelete(CFDictionary::from_CFType_pairs(&query(service, account)).as_concrete_TypeRef()) };
    if status == 0 { Ok(()) } else { Err(explain(status)) }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Writes into the Keychain of whoever runs it, so it runs only when it is asked for: `cargo test -- --ignored keychain`.
    #[test]
    #[ignore = "writes a made-up item into your Keychain and removes it again"]
    fn an_item_is_added_replaced_and_removed() {
        let (service, account) = ("Daychain test, may be deleted", format!("made-up-{}", std::process::id()));
        put(service, &account, b"made-up-value-one").expect("add");
        // The second time there is one already.
        put(service, &account, b"made-up-value-two").expect("replace");
        remove(service, &account).expect("remove");
        assert!(remove(service, &account).expect_err("gone").starts_with("The Keychain did not take it: "));
    }
}
