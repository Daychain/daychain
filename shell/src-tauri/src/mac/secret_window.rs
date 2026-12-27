//! The window in which a person types a secret. It is a window of the system, not of the page: no page can read it, fill it in or
//! press its buttons, and it cannot be seen in a picture of the screen that another program takes the usual way.
//!
//! There is one at a time. What is shown comes from `secret.rs`, and so does what is done with the value.

use std::cell::{Cell, RefCell};
use std::fs::File;
use std::io::Read;
use std::path::PathBuf;
use std::sync::Arc;

use objc2::rc::Retained;
use objc2::runtime::{AnyObject, NSObject, NSObjectProtocol, ProtocolObject};
use objc2::{define_class, msg_send, sel, DefinedClass, MainThreadMarker, MainThreadOnly, Message};
use objc2_app_kit::{
    NSBackingStoreType, NSButton, NSColor, NSControlTextEditingDelegate, NSLayoutAttribute, NSPanel, NSSecureTextField, NSStackView, NSTextField,
    NSTextFieldDelegate, NSUserInterfaceLayoutOrientation, NSView, NSWindow, NSWindowDelegate, NSWindowOrderingMode, NSWindowSharingType, NSWindowStyleMask,
};
use objc2_foundation::{NSArray, NSEdgeInsets, NSNotification, NSPoint, NSRect, NSSize, NSString};

use super::{dialogs, sizes};
use crate::secret::{Ask, Done, Kind, Place, Value, LONGEST};
use crate::words::one_line;

const WIDTH: f64 = 480.0;
const EDGE: f64 = 20.0;
const NAMES: f64 = 92.0;

/// The room between the two edges.
fn inside() -> f64 {
    sizes::long(WIDTH) - 2.0 * EDGE
}

/// What is left of it beside the names.
fn texts() -> f64 {
    inside() - sizes::long(NAMES) - 10.0
}

/// Puts the value where it belongs. Runs on a thread of its own.
pub type Keep = Arc<dyn Fn(&Ask, &Value) -> Result<Option<Place>, String> + Send + Sync>;
/// Runs something on the main thread, later.
pub type Later = Arc<dyn Fn(Box<dyn FnOnce() + Send>) + Send + Sync>;
type OnDone = Box<dyn FnOnce(Done)>;

struct Parts {
    ask: Ask,
    keep: Keep,
    later: Later,
    done: Cell<Option<OnDone>>,
    panel: Retained<NSPanel>,
    /// The window that asked, to give the keyboard back to.
    over: Option<Retained<NSWindow>>,
    name: Option<Retained<NSTextField>>,
    secret: Retained<NSSecureTextField>,
    says: Retained<NSTextField>,
    buttons: RefCell<Vec<Retained<NSButton>>>,
    from_file: RefCell<Option<Value>>,
    saving: Cell<bool>,
    /// The page that asked is gone. The window goes too, as soon as nothing is being saved.
    leaving: Cell<bool>,
}

define_class!(
    // SAFETY: NSObject has no rules for subclasses, and this class has no Drop.
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[ivars = Parts]
    struct Asking;

    unsafe impl NSObjectProtocol for Asking {}

    unsafe impl NSControlTextEditingDelegate for Asking {
        #[unsafe(method(controlTextDidChange:))]
        fn changed(&self, _note: &NSNotification) {
            self.say("", false);
            self.refresh();
        }
    }

    unsafe impl NSTextFieldDelegate for Asking {}

    unsafe impl NSWindowDelegate for Asking {
        #[unsafe(method(windowShouldClose:))]
        fn should_close(&self, _window: &NSWindow) -> bool {
            !self.ivars().saving.get()
        }

        #[unsafe(method(windowWillClose:))]
        fn will_close(&self, _note: &NSNotification) {
            self.finish(Done::Closed);
        }
    }

    impl Asking {
        #[unsafe(method(save:))]
        fn save(&self, _sender: Option<&AnyObject>) {
            self.begin();
        }

        #[unsafe(method(cancel:))]
        fn cancel(&self, _sender: Option<&AnyObject>) {
            self.ivars().panel.close();
        }

        #[unsafe(method(chooseFile:))]
        fn choose_file(&self, _sender: Option<&AnyObject>) {
            let this = self.retain();
            dialogs::choose(self.mtm(), &self.ivars().panel, false, move |file| {
                if let Some(file) = file {
                    this.take_file(file);
                }
            });
        }
    }
);

thread_local! {
    static OPEN: RefCell<Option<Retained<Asking>>> = const { RefCell::new(None) };
}

fn text(text: &str) -> Retained<NSString> {
    NSString::from_str(text)
}

/// Takes what was typed out of a field. The copy in the field goes when the window does.
fn typed(field: &NSTextField) -> Value {
    Value::from(field.stringValue().to_string().into_bytes())
}

fn read(file: &PathBuf) -> Option<Value> {
    // Room for all of it at once, so that nothing is copied while it grows.
    let mut bytes = Vec::with_capacity(LONGEST + 1);
    let whole = File::open(file).ok()?.take(LONGEST as u64 + 1).read_to_end(&mut bytes).is_ok();
    let value = Value::from(bytes);
    (whole && value.bytes().len() <= LONGEST).then_some(value)
}

impl Asking {
    fn say(&self, what: &str, bad: bool) {
        let says = &self.ivars().says;
        says.setStringValue(&text(what));
        let colour = if bad { NSColor::systemRedColor() } else { NSColor::secondaryLabelColor() };
        says.setTextColor(Some(&colour));
    }

    fn value(&self) -> Result<Value, &'static str> {
        let parts = self.ivars();
        let name = parts.name.as_ref().map(|field| field.stringValue().to_string()).unwrap_or_default();
        match &*parts.from_file.borrow() {
            Some(value) => Value::typed(parts.ask.kind, &name, value),
            None => Value::typed(parts.ask.kind, &name, &typed(&parts.secret)),
        }
    }

    /// Save can be pressed only when there is something to save.
    fn refresh(&self) {
        let parts = self.ivars();
        let (still, ready) = (!parts.saving.get(), self.value().is_ok());
        for (at, button) in parts.buttons.borrow().iter().enumerate() {
            button.setEnabled(still && (at > 0 || ready));
        }
        parts.secret.setEnabled(still && parts.from_file.borrow().is_none());
        if let Some(name) = &parts.name {
            name.setEnabled(still);
        }
    }

    fn take_file(&self, file: PathBuf) {
        let parts = self.ivars();
        let name = file.file_name().map(|name| one_line(&name.to_string_lossy(), 60)).unwrap_or_default();
        match read(&file) {
            Some(value) => {
                *parts.from_file.borrow_mut() = Some(value);
                parts.secret.setStringValue(&text(""));
                parts.secret.setPlaceholderString(Some(&text(&format!("From {name}"))));
                match self.value() {
                    Ok(_) => self.say("", false),
                    Err(why) => self.say(why, true),
                }
            }
            None => self.say(&format!("{name} cannot be read, or is longer than a secret can be."), true),
        }
        self.refresh();
    }

    fn begin(&self) {
        let parts = self.ivars();
        let value = match self.value() {
            _ if parts.saving.get() => return,
            Ok(value) => value,
            Err(why) => return self.say(why, true),
        };
        parts.saving.set(true);
        self.say("Saving…", false);
        self.refresh();
        let (ask, keep, later) = (parts.ask.clone(), parts.keep.clone(), parts.later.clone());
        std::thread::spawn(move || {
            let kept = keep(&ask, &value);
            drop(value);
            later(Box::new(move || {
                if let Some(this) = OPEN.with_borrow(Clone::clone) {
                    this.kept(kept);
                }
            }));
        });
    }

    fn kept(&self, kept: Result<Option<Place>, String>) {
        self.ivars().saving.set(false);
        match kept {
            Ok(place) => {
                self.finish(Done::Saved { place });
                self.ivars().panel.close();
            }
            Err(_) if self.ivars().leaving.get() => self.ivars().panel.close(),
            Err(why) => {
                self.say(&why, true);
                self.refresh();
            }
        }
    }

    /// Answers once, and empties the window.
    fn finish(&self, done: Done) {
        let parts = self.ivars();
        let Some(answer) = parts.done.take() else { return };
        parts.from_file.take();
        parts.secret.setStringValue(&text(""));
        if let Some(over) = &parts.over {
            over.removeChildWindow(&parts.panel);
        }
        parts.panel.setDelegate(None);
        OPEN.take();
        answer(done);
    }

    fn lay_out(&self, words: &crate::secret::Words) {
        let (parts, mtm) = (self.ivars(), self.mtm());
        let column = NSStackView::new(mtm);
        column.setOrientation(NSUserInterfaceLayoutOrientation::Vertical);
        column.setAlignment(NSLayoutAttribute::Leading);
        column.setSpacing(10.0);
        column.setEdgeInsets(NSEdgeInsets { top: EDGE, left: EDGE, bottom: EDGE, right: EDGE });

        for (name, what) in &words.rows {
            let value = NSTextField::wrappingLabelWithString(&text(what), mtm);
            value.setPreferredMaxLayoutWidth(texts());
            value.setFont(if *name == "Name" { sizes::even_font(13.0) } else { Some(sizes::font(13.0)) }.as_deref());
            self.row(&column, name, &value);
        }
        if let (Some(field), Some(label)) = (&parts.name, words.first_field) {
            self.field(&column, field, label);
        }
        self.field(&column, &parts.secret, words.field);

        parts.says.setPreferredMaxLayoutWidth(inside());
        parts.says.setFont(Some(&sizes::font(11.0)));
        column.addArrangedSubview(&parts.says);
        let note = NSTextField::wrappingLabelWithString(&text(words.note), mtm);
        note.setPreferredMaxLayoutWidth(inside());
        note.setFont(Some(&sizes::font(11.0)));
        note.setTextColor(Some(&NSColor::secondaryLabelColor()));
        column.addArrangedSubview(&note);

        let button = |title: &str, action, key: &str| {
            // SAFETY: this object answers to `action`, which takes the sender, and lives as long as the window is open.
            let button = unsafe { NSButton::buttonWithTitle_target_action(&text(title), Some(self), Some(action), mtm) };
            button.setKeyEquivalent(&text(key));
            sizes::button(&button);
            button
        };
        let (save, cancel, file) = (button("Save", sel!(save:), "\r"), button("Cancel", sel!(cancel:), "\u{1b}"), button("From a File…", sel!(chooseFile:), ""));
        let gap = NSView::new(mtm);
        let views: [&NSView; 4] = [&file, &gap, &cancel, &save];
        let bar = NSStackView::stackViewWithViews(&NSArray::from_slice(&views), mtm);
        column.addArrangedSubview(&bar);
        bar.widthAnchor().constraintEqualToConstant(inside()).setActive(true);
        *parts.buttons.borrow_mut() = vec![save, cancel, file];

        column.widthAnchor().constraintEqualToConstant(sizes::long(WIDTH)).setActive(true);
        parts.panel.setContentView(Some(&column));
        column.layoutSubtreeIfNeeded();
        parts.panel.setContentSize(column.fittingSize());
        self.refresh();
    }

    fn row(&self, column: &NSStackView, name: &str, value: &NSView) {
        let label = NSTextField::labelWithString(&text(name), self.mtm());
        label.setFont(Some(&sizes::font(13.0)));
        label.setTextColor(Some(&NSColor::secondaryLabelColor()));
        label.widthAnchor().constraintEqualToConstant(sizes::long(NAMES)).setActive(true);
        let views: [&NSView; 2] = [&label, value];
        let row = NSStackView::stackViewWithViews(&NSArray::from_slice(&views), self.mtm());
        row.setAlignment(NSLayoutAttribute::FirstBaseline);
        row.setSpacing(10.0);
        column.addArrangedSubview(&row);
    }

    fn field(&self, column: &NSStackView, field: &NSTextField, label: &str) {
        field.setFont(Some(&sizes::font(13.0)));
        field.widthAnchor().constraintEqualToConstant(texts()).setActive(true);
        // SAFETY: every view has this setter, which takes a text. The delegate lives as long as the window is open.
        unsafe {
            let _: () = msg_send![field, setAccessibilityLabel: &*text(label)];
            field.setDelegate(Some(ProtocolObject::from_ref(self)));
        }
        self.row(column, label, field);
    }
}

/// Opens the window over the one that asked. Gives back `false` when one is open already.
pub fn open(mtm: MainThreadMarker, over: Option<Retained<NSWindow>>, ask: Ask, factory: &str, keep: Keep, later: Later, done: OnDone) -> bool {
    if is_open() {
        return false;
    }
    let words = ask.words(factory);
    let panel = NSPanel::initWithContentRect_styleMask_backing_defer(
        NSPanel::alloc(mtm),
        NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(WIDTH, 300.0)),
        NSWindowStyleMask::Titled | NSWindowStyleMask::Closable,
        NSBackingStoreType::Buffered,
        false,
    );
    panel.setTitle(&text(words.title));
    panel.setHidesOnDeactivate(false);
    panel.setSharingType(NSWindowSharingType::None);
    // SAFETY: with this off, the window is freed by the counting of Rust and not by closing it.
    unsafe { panel.setReleasedWhenClosed(false) };
    let parts = Parts {
        name: (ask.kind == Kind::Client).then(|| NSTextField::new(mtm)),
        ask,
        keep,
        later,
        done: Cell::new(Some(done)),
        panel,
        over,
        secret: NSSecureTextField::new(mtm),
        says: NSTextField::wrappingLabelWithString(&text(""), mtm),
        buttons: RefCell::default(),
        from_file: RefCell::default(),
        saving: Cell::new(false),
        leaving: Cell::new(false),
    };
    let this = Asking::alloc(mtm).set_ivars(parts);
    // SAFETY: plain init of NSObject.
    let this: Retained<Asking> = unsafe { msg_send![super(this), init] };
    this.lay_out(&words);
    let parts = this.ivars();
    parts.panel.setDelegate(Some(ProtocolObject::from_ref(&*this)));
    parts.panel.center();
    if let Some(over) = &parts.over {
        // Above the window that asked, and not above other programs: a password manager may be needed now.
        // SAFETY: both windows are open, and the panel is taken off again before it closes.
        unsafe { over.addChildWindow_ordered(&parts.panel, NSWindowOrderingMode::Above) };
    }
    OPEN.set(Some(this.clone()));
    true
}

/// Brings it to the front with the keyboard in the first field. Apart from `open`, so that a test never shows it.
pub fn front() {
    if let Some(this) = OPEN.with_borrow(Clone::clone) {
        let parts = this.ivars();
        let first: &NSTextField = parts.name.as_deref().unwrap_or(&parts.secret);
        parts.panel.makeKeyAndOrderFront(None);
        parts.panel.makeFirstResponder(Some(first));
    }
}

pub fn is_open() -> bool {
    OPEN.with_borrow(Option::is_some)
}

/// Whether what is typed now goes into it.
pub fn has_keyboard() -> bool {
    OPEN.with_borrow(|open| open.as_ref().is_some_and(|this| this.ivars().panel.isKeyWindow()))
}

/// As if Cancel was pressed.
pub fn close() {
    if let Some(this) = OPEN.with_borrow(Clone::clone) {
        if !this.ivars().saving.get() {
            this.ivars().panel.close();
        }
    }
}

/// The window that asked goes, or shows another page. What was typed is emptied and the page hears "closed". A value that is being
/// saved now is first saved.
pub fn leave() {
    if let Some(this) = OPEN.with_borrow(Clone::clone) {
        this.ivars().leaving.set(true);
        close();
    }
}

/// For tests/native.rs: what a hand would do, and a look at the result.
#[doc(hidden)]
pub mod hand {
    use super::*;

    fn with<T>(what: impl FnOnce(&Asking) -> T) -> T {
        let this = OPEN.with_borrow(Clone::clone).expect("the window is open");
        what(&this)
    }

    pub fn type_name(name: &str) {
        with(|this| {
            this.ivars().name.as_ref().expect("a field for the name").setStringValue(&text(name));
            this.refresh();
        });
    }

    pub fn type_secret(secret: &str) {
        with(|this| {
            this.ivars().secret.setStringValue(&text(secret));
            this.refresh();
        });
    }

    pub fn give_file(file: PathBuf) {
        with(|this| this.take_file(file));
    }

    /// 0 is Save, 1 is Cancel. A button that is off does nothing, as under a real hand.
    pub fn press(button: usize) {
        let button = with(|this| this.ivars().buttons.borrow()[button].clone());
        // SAFETY: a plain press without a sender.
        unsafe { button.performClick(None) };
    }

    pub fn says() -> String {
        with(|this| this.ivars().says.stringValue().to_string())
    }

    pub fn can_save() -> bool {
        with(|this| this.ivars().buttons.borrow()[0].isEnabled())
    }

    pub fn is_hidden_from_pictures() -> bool {
        with(|this| this.ivars().panel.sharingType() == NSWindowSharingType::None)
    }

    pub fn picture() -> Vec<u8> {
        with(|this| super::super::drawn(&this.ivars().panel))
    }
}
