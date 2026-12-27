//! Finds out from macOS that the person is there, and signs what they agreed to. `person.swift` has the calls themselves.
//!
//! The key is in the Secure Enclave of this Mac. The enclave signs with it only when macOS has seen a finger or a watch, or has got
//! the login password. That rule is kept by the chip and not by this program, so a changed copy of this program gets no signature
//! either. What is kept in a file is a block that only this enclave can read. A block that was damaged can end this program inside of
//! CryptoKit instead of giving an error, so `proof.rs` gives only one here whose digest is right.
//!
//! With the feature `played-person` a test build plays the answer of macOS. `lib.rs` lets no such build be made for people.

use std::ffi::{c_char, c_void, CStr, CString};
use std::sync::Arc;
use std::time::Duration;

/// How long macOS may wait for the person. Whoever comes back later presses again.
pub const PATIENCE: Duration = Duration::from_secs(120);
/// A public key: the sign for "not shortened", then the two numbers of a point.
pub type Public = [u8; 65];

type Fault = extern "C" fn(*const c_char, isize);
extern "C" {
    fn daychain_person_can() -> bool;
    fn daychain_person_make(blob: *mut u8, room: usize, key: *mut u8, fault: Fault) -> usize;
    fn daychain_person_key(blob: *const u8, length: usize, key: *mut u8) -> bool;
    fn daychain_person_ask(quiet: bool) -> *mut c_void;
    fn daychain_person_stop(ask: *mut c_void);
    fn daychain_person_free(ask: *mut c_void);
    #[allow(clippy::too_many_arguments)]
    fn daychain_person_sign(
        ask: *mut c_void, blob: *const u8, length: usize, why: *const c_char, text: *const u8, size: usize, into: *mut u8, room: usize, fault: Fault,
    ) -> usize;
}

#[derive(Clone, Debug, PartialEq)]
pub enum No {
    /// The person closed the window of macOS, or it was taken back.
    Closed,
    /// A sentence for the person.
    Because(String),
}

thread_local! {
    static FAULT: std::cell::RefCell<Option<(String, isize)>> = const { std::cell::RefCell::new(None) };
}

/// The Swift part calls this on the thread that called it, before it gives back.
extern "C" fn fault(domain: *const c_char, code: isize) {
    // SAFETY: a text that ends with a zero and lives until this function gives back.
    let domain = unsafe { CStr::from_ptr(domain) }.to_string_lossy().into_owned();
    FAULT.set(Some((domain, code)));
}

/// What macOS says in numbers, in words. The numbers are those of LAError, and of the two layers below it.
fn no(domain: &str, code: isize) -> No {
    let because = |text: &str| No::Because(text.into());
    match (domain, code) {
        ("com.apple.LocalAuthentication", -2 | -4 | -9 | -10) | ("CryptoTokenKit", -4) | ("NSOSStatusErrorDomain", -128) => No::Closed,
        ("com.apple.LocalAuthentication", -1) => because("macOS did not recognize you. Try again."),
        ("com.apple.LocalAuthentication", -5) => because("Your account on this Mac has no password, so macOS cannot tell that it is you. Set one in System Settings."),
        ("com.apple.LocalAuthentication", -8) => because("Touch ID is locked after too many tries. Unlock your Mac with the password and try again."),
        ("com.apple.LocalAuthentication", -1004) => because("macOS may not ask you now."),
        _ => No::Because(format!("macOS could not ask you ({domain} {code}). Try again.")),
    }
}

fn last_fault() -> No {
    FAULT.take().map_or_else(|| No::Because("macOS gave no answer. Try again.".into()), |(domain, code)| no(&domain, code))
}

/// Whether this Mac has a Secure Enclave: every one with Apple silicon, and those with a T1 or T2 chip.
pub fn can() -> bool {
    // SAFETY: a plain question.
    unsafe { daychain_person_can() }
}

pub struct Key {
    pub blob: Vec<u8>,
    pub public: Public,
}

/// Makes a new key. Asks nobody: only signing does.
pub fn make() -> Result<Key, String> {
    let (mut blob, mut public) = (vec![0; 4096], [0; 65]);
    // SAFETY: both have the room that is named, and `fault` is called before this gives back.
    let length = unsafe { daychain_person_make(blob.as_mut_ptr(), blob.len(), public.as_mut_ptr(), fault) };
    blob.truncate(length);
    if length > 0 {
        return Ok(Key { blob, public });
    }
    Err(match last_fault() {
        No::Closed => "macOS made no key.".into(),
        No::Because(why) => why,
    })
}

/// The public half of a kept key. None: it was made by another Mac, or by this one before it was erased.
pub fn public(blob: &[u8]) -> Option<Public> {
    let mut public = [0; 65];
    // SAFETY: the block has the length that is named, and the key has room for 65 bytes.
    unsafe { daychain_person_key(blob.as_ptr(), blob.len(), public.as_mut_ptr()) }.then_some(public)
}

struct Context(*mut c_void);
// SAFETY: an LAContext may be used from several threads. Taking it back from another one than the one that waits is what `invalidate` is for.
unsafe impl Send for Context {}
unsafe impl Sync for Context {}
impl Drop for Context {
    fn drop(&mut self) {
        // SAFETY: made by `daychain_person_ask`, and freed once.
        unsafe { daychain_person_free(self.0) }
    }
}

/// One question to the person. A copy of it can take it back from elsewhere.
#[derive(Clone)]
pub struct Question(Arc<Context>);

impl Question {
    /// `quiet`: macOS shows nothing and answers no at once.
    pub fn new(quiet: bool) -> Question {
        // SAFETY: gives back an object that is ours.
        Question(Arc::new(Context(unsafe { daychain_person_ask(quiet) })))
    }

    /// The window of macOS goes away, and whoever waits hears `Closed`.
    pub fn stop(&self) {
        #[cfg(feature = "played-person")]
        played::stop();
        // SAFETY: the object lives as long as this does.
        unsafe { daychain_person_stop(self.0 .0) }
    }

    /// Has macOS ask the person and signs `text` with the key when it is them. Waits for the answer: never on the main thread.
    /// `why` stands in the window of macOS after the name of this app: "Daychain is trying to …".
    pub fn sign(&self, blob: &[u8], why: &str, text: &[u8]) -> Result<Vec<u8>, No> {
        #[cfg(feature = "played-person")]
        played::answer()?;
        let why = CString::new(why.replace('\0', " ")).unwrap_or_default();
        let mut signature = vec![0; 128];
        // SAFETY: every pointer has the length that is named beside it, all of them outlive the call, and `fault` is called before it gives back.
        let length = unsafe {
            daychain_person_sign(self.0 .0, blob.as_ptr(), blob.len(), why.as_ptr(), text.as_ptr(), text.len(), signature.as_mut_ptr(), signature.len(), fault)
        };
        signature.truncate(length);
        if length > 0 { Ok(signature) } else { Err(last_fault()) }
    }
}

/// What macOS would answer, for test builds: the text in the file that `PLAYED_PERSON` names. "yes", "no" (the person closes the window),
/// "stranger" (another finger), or anything else: nobody answers yet.
#[cfg(feature = "played-person")]
pub mod played {
    use super::{no, No, PATIENCE};
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::time::{Duration, Instant};

    pub const FROM: &str = "DAYCHAIN_PLAYED_PERSON";
    static STOPPED: AtomicBool = AtomicBool::new(false);

    pub(super) fn stop() {
        STOPPED.store(true, Ordering::SeqCst);
    }

    fn says(what: &str) -> bool {
        std::fs::read_to_string(std::env::var_os(FROM).unwrap_or_default()).is_ok_and(|text| text.trim() == what)
    }

    /// Which button the played person presses in a window of the app: true for Yes, none as long as they have no answer.
    pub fn hand() -> Option<bool> {
        if says("no") { Some(false) } else { (says("yes") || says("stranger")).then_some(true) }
    }

    /// Somebody who answers looks at the app. "looks" does that and does not answer yet.
    pub fn looks() -> bool {
        hand().is_some() || says("looks")
    }

    pub(super) fn answer() -> Result<(), No> {
        STOPPED.store(false, Ordering::SeqCst);
        let (file, until) = (std::env::var_os(FROM).unwrap_or_default(), Instant::now() + PATIENCE);
        while Instant::now() < until && !STOPPED.load(Ordering::SeqCst) {
            match std::fs::read_to_string(&file).unwrap_or_default().trim() {
                "yes" => return Ok(()),
                "no" => return Err(No::Closed),
                "stranger" => return Err(no("com.apple.LocalAuthentication", -1)),
                _ => std::thread::sleep(Duration::from_millis(50)),
            }
        }
        Err(No::Closed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_macos_says_becomes_a_sentence_or_a_no() {
        for (domain, code) in [("com.apple.LocalAuthentication", -2), ("com.apple.LocalAuthentication", -9), ("com.apple.LocalAuthentication", -4), ("NSOSStatusErrorDomain", -128)] {
            assert_eq!(no(domain, code), No::Closed, "{domain} {code}");
        }
        assert_eq!(no("com.apple.LocalAuthentication", -1), No::Because("macOS did not recognize you. Try again.".into()));
        assert_eq!(no("another", 7), No::Because("macOS could not ask you (another 7). Try again.".into()));
    }

    #[test]
    fn a_key_is_found_again_and_nonsense_is_none() {
        if !can() {
            return;
        }
        let key = make().expect("a key");
        assert_eq!(key.public[0], 4);
        assert_eq!(public(&key.blob), Some(key.public));
        assert_eq!(public(b"nonsense"), None);
    }

    /// The enclave itself says no while nobody has shown that they are there. Nothing appears on the screen.
    #[cfg(not(feature = "played-person"))]
    #[test]
    fn nothing_is_signed_without_the_person() {
        if !can() {
            return;
        }
        let key = make().expect("a key");
        assert_eq!(Question::new(true).sign(&key.blob, "say yes to a test", b"text"), Err(No::Because("macOS may not ask you now.".into())));
        let question = Question::new(false);
        question.stop();
        assert!(question.sign(&key.blob, "say yes to a test", b"text").is_err());
    }

    /// macOS asks, nobody answers, and the app takes the question back, as it does when its window is closed. Press nothing.
    #[cfg(not(feature = "played-person"))]
    #[test]
    #[ignore = "shows the question of macOS for two seconds"]
    fn the_question_of_macos_waits_for_the_person_and_can_be_taken_back() {
        if !can() {
            return;
        }
        let (key, question, began) = (make().expect("a key"), Question::new(false), std::time::Instant::now());
        let other = question.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_secs(2));
            other.stop();
        });
        assert_eq!(question.sign(&key.blob, "show a test that ends by itself", b"text"), Err(No::Closed));
        // No answer at once: macOS did wait for somebody.
        assert!(began.elapsed() >= Duration::from_secs(2));
    }

    /// The switch that answers in place of the person is in test builds only. The name is put together here, or this test would find itself.
    #[cfg(not(feature = "played-person"))]
    #[test]
    fn a_real_build_has_no_switch_that_answers_for_the_person() {
        let name = ["DAYCHAIN", "PLAYED", "PERSON"].join("_");
        let program = std::fs::read(std::env::current_exe().expect("this program")).expect("its bytes");
        assert!(!program.windows(name.len()).any(|part| part == name.as_bytes()));
        // Also a key as a test build makes it: one that asks nobody.
        assert!(program.windows(b"daychain_person_sign".len()).any(|part| part == b"daychain_person_sign"), "this looks into the right file");
    }
}
