//! Looking for a text in the page that a window shows.

use block2::RcBlock;
use objc2::MainThreadMarker;
use objc2_foundation::NSString;
use objc2_web_kit::{WKFindConfiguration, WKFindResult, WKWebView};

/// Marks the next place and scrolls to it. Begins again at the other end.
///
/// # Safety
/// `view` is the WKWebView of a window that is still open.
pub unsafe fn find(mtm: MainThreadMarker, view: *mut std::ffi::c_void, text: &str, back: bool, answer: impl Fn(bool) + 'static) {
    // SAFETY: upheld by the caller. The block has the form that the method names, and is copied by it.
    unsafe {
        let Some(view) = view.cast::<WKWebView>().as_ref() else { return answer(false) };
        let how = WKFindConfiguration::new(mtm);
        how.setBackwards(back);
        how.setCaseSensitive(false);
        how.setWraps(true);
        let done = RcBlock::new(move |result: std::ptr::NonNull<WKFindResult>| answer(result.as_ref().matchFound()));
        view.findString_withConfiguration_completionHandler(&NSString::from_str(text), Some(&how), &done);
    }
}
