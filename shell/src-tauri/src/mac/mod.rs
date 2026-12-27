//! The parts of macOS that Tauri does not reach. Each file does one thing and holds nothing about factories.
//! What touches a window takes a `MainThreadMarker`, so that it cannot be called from another thread.

pub mod dialogs;
pub mod ending;
pub mod everywhere;
pub mod full_screen;
pub mod keychain;
pub mod login;
pub mod menu_bar;
pub mod notify;
pub mod page;
pub mod person;
pub mod power;
pub mod secret_window;
pub mod signature;
pub mod sizes;
pub mod title_bar;
pub mod trash;
pub mod yes_window;

use objc2::rc::Retained;
use objc2::MainThreadMarker;
use objc2_app_kit::{NSApplication, NSBitmapImageFileType, NSWindow};
use objc2_foundation::{NSBundle, NSDictionary, NSProcessInfo, NSString};

/// Without a bundle (a plain `cargo run`) macOS has no notifications and no login item for this program, and ends it when it asks.
pub fn in_bundle() -> bool {
    let bundle = NSBundle::mainBundle();
    bundle.bundleIdentifier().is_some() && bundle.bundlePath().to_string().ends_with(".app")
}

/// The name under which macOS keeps things for this app: its folders, its choices, whether it may call. It stands in the bundle, and a build for
/// trying can have another one there than in `tauri.conf.json`. None without a bundle.
pub fn own_name() -> Option<String> {
    in_bundle().then(|| NSBundle::mainBundle().bundleIdentifier()).flatten().map(|name| name.to_string())
}

/// What the person calls this Mac, for the list of devices of a factory on another one.
pub fn computer_name() -> String {
    use core_foundation::base::TCFType;
    use core_foundation::string::{CFString, CFStringRef};

    #[link(name = "SystemConfiguration", kind = "framework")]
    extern "C" {
        fn SCDynamicStoreCopyComputerName(store: *const std::ffi::c_void, encoding: *mut u32) -> CFStringRef;
    }
    // SAFETY: both arguments may be null. What comes back is a text that belongs to whoever asked, or null.
    let name = unsafe {
        let name = SCDynamicStoreCopyComputerName(std::ptr::null(), std::ptr::null_mut());
        (!name.is_null()).then(|| CFString::wrap_under_create_rule(name).to_string())
    };
    let name = name.map(|name| crate::words::one_line(&name, 60));
    name.filter(|name| !name.is_empty()).unwrap_or_else(|| "A Mac".into())
}

/// "15.2" or "12.0.1".
pub fn version() -> String {
    let version = NSProcessInfo::processInfo().operatingSystemVersion();
    match version.patchVersion {
        0 => format!("{}.{}", version.majorVersion, version.minorVersion),
        patch => format!("{}.{}.{patch}", version.majorVersion, version.minorVersion),
    }
}

/// A second start does this for the first one, whose number is `pid`: asks it to show a window, and hands it the front.
pub fn bring_forward(pid: i32) {
    use objc2_app_kit::{NSApplicationActivationOptions, NSRunningApplication};
    // SAFETY: a plain system call. Whoever holds the lock wrote its own number, so this is the first one, and it still runs.
    unsafe { libc::kill(pid, crate::signals::SHOW) };
    // SAFETY: a method of the class that takes the number of a process and may find nothing.
    let app: Option<Retained<NSRunningApplication>> =
        unsafe { objc2::msg_send![objc2::class!(NSRunningApplication), runningApplicationWithProcessIdentifier: pid] };
    if let Some(app) = app {
        app.activateWithOptions(NSApplicationActivationOptions::ActivateAllWindows);
    }
}

/// The window for a secret, or the one for a yes. There is one at a time.
pub fn a_panel_is_open() -> bool {
    secret_window::is_open() || yes_window::is_open()
}

/// For tests/native.rs: a window as a PNG, drawn by itself and not taken from the screen.
fn drawn(window: &NSWindow) -> Vec<u8> {
    // With what is around it: the bar at the top and the background.
    // SAFETY: the view above the content belongs to the window, which stays open while this runs.
    let view = unsafe { window.contentView().expect("a view").superview() }.expect("a frame");
    view.layoutSubtreeIfNeeded();
    let area = view.bounds();
    let image = view.bitmapImageRepForCachingDisplayInRect(area).expect("an image");
    view.cacheDisplayInRect_toBitmapImageRep(area, &image);
    // SAFETY: no properties are given.
    let data = unsafe { image.representationUsingType_properties(NSBitmapImageFileType::PNG, &NSDictionary::new()) };
    data.expect("a PNG").to_vec()
}

pub fn app(mtm: MainThreadMarker) -> Retained<NSApplication> {
    NSApplication::sharedApplication(mtm)
}

/// The number on the icon in the Dock.
pub fn badge(mtm: MainThreadMarker, number: u32) {
    let text = (number > 0).then(|| NSString::from_str(&number.to_string()));
    app(mtm).dockTile().setBadgeLabel(text.as_deref());
}

/// The window behind a Tauri window.
///
/// # Safety
/// `window` is what `ns_window()` gave for a window that is still open.
pub unsafe fn window(_mtm: MainThreadMarker, window: *mut std::ffi::c_void) -> Option<Retained<NSWindow>> {
    // SAFETY: upheld by the caller.
    unsafe { Retained::retain(window.cast::<NSWindow>()) }
}
