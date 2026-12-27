//! The windows of the system for choosing a place, asking and telling. They hang on a window and hold nothing else up.

use std::path::PathBuf;

use block2::RcBlock;
use objc2::rc::Retained;
use objc2::MainThreadMarker;
use objc2_app_kit::{NSAlert, NSAlertFirstButtonReturn, NSModalResponse, NSModalResponseOK, NSOpenPanel, NSSavePanel, NSWindow};
use objc2_foundation::{NSString, NSURL};

fn text(text: &str) -> Retained<NSString> {
    NSString::from_str(text)
}

fn path(url: Option<Retained<NSURL>>) -> Option<PathBuf> {
    url.and_then(|url| url.path()).map(|path| PathBuf::from(path.to_string()))
}

/// Asks for one file or one folder that is there already. A folder can be made on the way.
pub fn choose(mtm: MainThreadMarker, over: &NSWindow, folder: bool, answer: impl Fn(Option<PathBuf>) + 'static) {
    let panel = NSOpenPanel::openPanel(mtm);
    panel.setCanChooseFiles(!folder);
    panel.setCanChooseDirectories(folder);
    panel.setCanCreateDirectories(folder);
    panel.setAllowsMultipleSelection(false);
    panel.setPrompt(Some(&text("Choose")));
    let chosen = panel.clone();
    let done = RcBlock::new(move |response: NSModalResponse| answer((response == NSModalResponseOK).then(|| path(chosen.URL())).flatten()));
    panel.beginSheetModalForWindow_completionHandler(over, &done);
}

/// Asks where a new file goes. The system itself asks before one that is there is replaced.
pub fn save(mtm: MainThreadMarker, over: &NSWindow, name: &str, answer: impl Fn(Option<PathBuf>) + 'static) {
    let panel = NSSavePanel::savePanel(mtm);
    panel.setNameFieldStringValue(&text(name));
    panel.setCanCreateDirectories(true);
    let chosen = panel.clone();
    let done = RcBlock::new(move |response: NSModalResponse| answer((response == NSModalResponseOK).then(|| path(chosen.URL())).flatten()));
    panel.beginSheetModalForWindow_completionHandler(over, &done);
}

/// Two ways to go on. Return presses `stay`; `go` has to be pressed by hand.
pub fn ask(mtm: MainThreadMarker, over: &NSWindow, title: &str, more: &str, stay: &str, go: &str, answer: impl Fn(bool) + 'static) {
    let alert = NSAlert::new(mtm);
    alert.setMessageText(&text(title));
    alert.setInformativeText(&text(more));
    alert.addButtonWithTitle(&text(stay));
    alert.addButtonWithTitle(&text(go));
    let done = RcBlock::new(move |response: NSModalResponse| answer(response != NSAlertFirstButtonReturn));
    alert.beginSheetModalForWindow_completionHandler(over, Some(&done));
}

pub fn tell(mtm: MainThreadMarker, over: &NSWindow, title: &str, more: &str, then: impl Fn() + 'static) {
    let alert = NSAlert::new(mtm);
    alert.setMessageText(&text(title));
    alert.setInformativeText(&text(more));
    let done = RcBlock::new(move |_: NSModalResponse| then());
    alert.beginSheetModalForWindow_completionHandler(over, Some(&done));
}
