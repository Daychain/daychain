//! The Trash and the Finder, for when the app is taken off this Mac.

use std::path::{Path, PathBuf};

use objc2::msg_send;
use objc2::rc::Retained;
use objc2_app_kit::NSWorkspace;
use objc2_foundation::{NSArray, NSBundle, NSError, NSString, NSURL, NSUserDefaults};

fn url(path: &Path) -> Retained<NSURL> {
    NSURL::fileURLWithPath(&NSString::from_str(&path.to_string_lossy()))
}

/// Moves it into the Trash. Nothing is erased, and the Finder can put it back.
pub fn put(path: &Path) -> Result<(), String> {
    // SAFETY: the shared manager can be used on any thread. The method takes a place, a place for the new address that may be null, and a place
    // for an error, which `_` stands for.
    let done: Result<(), Retained<NSError>> = unsafe {
        let files: Retained<objc2::runtime::AnyObject> = msg_send![objc2::class!(NSFileManager), defaultManager];
        msg_send![&*files, trashItemAtURL: &*url(path), resultingItemURL: std::ptr::null_mut::<*mut NSURL>(), error: _]
    };
    done.map_err(|why| why.localizedDescription().to_string())
}

/// What macOS keeps under the name of the app: the places of its windows, and no choice of the person.
pub fn forget_choices(app: &str) {
    NSUserDefaults::standardUserDefaults().removePersistentDomainForName(&NSString::from_str(app));
}

/// Where the app lies. None when it runs without a bundle.
pub fn this_app() -> Option<PathBuf> {
    super::in_bundle().then(|| PathBuf::from(NSBundle::mainBundle().bundlePath().to_string()))
}

/// Opens the Finder with these marked.
pub fn show(paths: &[PathBuf]) {
    if !paths.is_empty() {
        let all: Vec<_> = paths.iter().map(|path| url(path)).collect();
        NSWorkspace::sharedWorkspace().activateFileViewerSelectingURLs(&NSArray::from_retained_slice(&all));
    }
}
