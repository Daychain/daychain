//! The sign in the menu bar: the mark, a number or a word beside it, and a menu. What it says comes from `status.rs`.

use std::cell::RefCell;

use muda::{ContextMenu, IsMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use objc2::rc::Retained;
use objc2::{AnyThread, MainThreadMarker};
use objc2_app_kit::{NSCellImagePosition, NSImage, NSMenu, NSStatusBar, NSStatusItem};
use objc2_foundation::{NSData, NSSize, NSString};

use crate::status::{Line, Status};

/// The mark in one colour, twice as large as it is shown. The system draws it white or black, as the menu bar needs it.
const MARK: &[u8] = include_bytes!("../../icons/menu-bar.png");
/// As wide as it is wherever it stands, which is what the system calls variable.
const VARIABLE: f64 = -1.0;

struct Sign {
    item: Retained<NSStatusItem>,
    /// The menu that is shown. It has to live as long as it hangs there.
    menu: Menu,
}

thread_local! {
    static SIGN: RefCell<Option<Sign>> = const { RefCell::new(None) };
}

fn hang(menu: &Menu, lines: &[Line]) -> muda::Result<()> {
    lines.iter().try_for_each(|line| menu.append(&*made(line)?))
}

fn made(line: &Line) -> muda::Result<Box<dyn IsMenuItem>> {
    Ok(match line {
        Line::Says(text) => Box::new(MenuItem::new(plain(text), false, None)),
        Line::Gap => Box::new(PredefinedMenuItem::separator()),
        Line::Does { id, title } => Box::new(MenuItem::with_id(id.as_str(), plain(title), true, None)),
        Line::Under { title, lines } => {
            let under = Submenu::new(plain(title), true);
            lines.iter().try_for_each(|line| under.append(&*made(line)?))?;
            Box::new(under)
        }
    })
}

/// "&" before a letter underlines it on other systems and vanishes here. A name with one keeps it.
fn plain(text: &str) -> String {
    text.replace('&', "&&")
}

fn new_item(mtm: MainThreadMarker) -> Retained<NSStatusItem> {
    let item = NSStatusBar::systemStatusBar().statusItemWithLength(VARIABLE);
    // So that macOS keeps the place a person dragged it to.
    item.setAutosaveName(Some(&NSString::from_str("daychain")));
    if let (Some(button), Some(image)) = (item.button(mtm), NSImage::initWithData(NSImage::alloc(), &NSData::with_bytes(MARK))) {
        image.setSize(NSSize::new(18.0, 18.0));
        image.setTemplate(true);
        button.setImage(Some(&image));
        button.setImagePosition(NSCellImagePosition::ImageLeading);
    }
    item
}

/// Puts the sign there, or changes it.
pub fn show(mtm: MainThreadMarker, status: &Status) -> muda::Result<()> {
    let menu = Menu::new();
    hang(&menu, &status.menu())?;
    SIGN.with_borrow_mut(|sign| {
        let sign = sign.get_or_insert_with(|| Sign { item: new_item(mtm), menu: Menu::new() });
        if let Some(button) = sign.item.button(mtm) {
            button.setTitle(&NSString::from_str(&status.sign()));
            button.setToolTip(Some(&NSString::from_str(&status.says())));
        }
        // SAFETY: muda gives the menu that belongs to `menu`, which is kept in the sign below.
        let shown = unsafe { menu.ns_menu().cast::<NSMenu>().as_ref() };
        sign.item.setMenu(shown);
        sign.menu = menu;
    });
    Ok(())
}

pub fn take_away() {
    if let Some(sign) = SIGN.take() {
        NSStatusBar::systemStatusBar().removeStatusItem(&sign.item);
    }
}

/// What stands beside the mark, for the test.
pub fn title(mtm: MainThreadMarker) -> Option<String> {
    SIGN.with_borrow(|sign| sign.as_ref().and_then(|sign| sign.item.button(mtm)).map(|button| button.title().to_string()))
}
