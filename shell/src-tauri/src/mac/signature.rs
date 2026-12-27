//! The system's own check of a signature: ECDSA on the curve P-256 with SHA-256.
//! macOS has no public call for Ed25519 outside Swift, and no package is worth it for one check.

use core_foundation::base::{CFTypeRef, TCFType};
use core_foundation::data::{CFData, CFDataRef};
use core_foundation::dictionary::{CFDictionary, CFDictionaryRef};
use core_foundation::string::{CFString, CFStringRef};

#[link(name = "Security", kind = "framework")]
extern "C" {
    static kSecAttrKeyType: CFStringRef;
    static kSecAttrKeyTypeECSECPrimeRandom: CFStringRef;
    static kSecAttrKeyClass: CFStringRef;
    static kSecAttrKeyClassPublic: CFStringRef;
    static kSecKeyAlgorithmECDSASignatureMessageX962SHA256: CFStringRef;
    fn SecKeyCreateWithData(key: CFDataRef, attributes: CFDictionaryRef, error: *mut CFTypeRef) -> CFTypeRef;
    fn SecKeyVerifySignature(key: CFTypeRef, algorithm: CFStringRef, data: CFDataRef, signature: CFDataRef, error: *mut CFTypeRef) -> u8;
}

/// `key` is the public point, uncompressed: 04, then x and y. `signature` is DER, as `openssl dgst -sha256 -sign` writes it.
pub fn is_signed(key: &[u8], text: &[u8], signature: &[u8]) -> bool {
    if key.len() != 65 || key[0] != 4 || signature.is_empty() {
        return false;
    }
    // SAFETY: the names are constants of the framework, every object lives until the end of this function, and null is allowed
    // in place of an error. What SecKeyCreateWithData gives is ours to release, which the CFType wrapper does.
    unsafe {
        let name = |text: CFStringRef| CFString::wrap_under_get_rule(text);
        let attributes = CFDictionary::from_CFType_pairs(&[
            (name(kSecAttrKeyType), name(kSecAttrKeyTypeECSECPrimeRandom)),
            (name(kSecAttrKeyClass), name(kSecAttrKeyClassPublic)),
        ]);
        let (key, text, signature) = (CFData::from_buffer(key), CFData::from_buffer(text), CFData::from_buffer(signature));
        let key = SecKeyCreateWithData(key.as_concrete_TypeRef(), attributes.as_concrete_TypeRef(), std::ptr::null_mut());
        if key.is_null() {
            return false;
        }
        let key = core_foundation::base::CFType::wrap_under_create_rule(key);
        let algorithm = kSecKeyAlgorithmECDSASignatureMessageX962SHA256;
        SecKeyVerifySignature(key.as_CFTypeRef(), algorithm, text.as_concrete_TypeRef(), signature.as_concrete_TypeRef(), std::ptr::null_mut()) == 1
    }
}
