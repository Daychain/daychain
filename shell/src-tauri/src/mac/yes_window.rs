//! The window in which a person says yes. Like the one for a secret it is a window of the system: no page can press in it, or change what stands
//! there. It shows the text that will be signed (`proof.rs`), and then macOS finds out who sits there (`person.rs`).
//!
//! There is one at a time, and only a signature is a yes. Closing it, waiting, or the page going away is none.

use std::cell::{Cell, RefCell};
use std::sync::mpsc::{channel, RecvTimeoutError, Sender};
use std::sync::Arc;

use objc2::rc::Retained;
use objc2::runtime::{AnyObject, NSObject, NSObjectProtocol, ProtocolObject};
use objc2::{define_class, msg_send, sel, DefinedClass, MainThreadMarker, MainThreadOnly};
use objc2_app_kit::{
    NSBackingStoreType, NSButton, NSColor, NSLayoutAttribute, NSPanel, NSScrollView, NSStackView, NSTextField, NSUserInterfaceLayoutOrientation, NSView,
    NSWindow, NSWindowDelegate, NSWindowOrderingMode, NSWindowSharingType, NSWindowStyleMask,
};
use objc2_foundation::{NSArray, NSEdgeInsets, NSNotification, NSPoint, NSRect, NSSize, NSString};

use super::person::{No, Question, PATIENCE};
use super::secret_window::Later;
use super::sizes;
use crate::proof::{now, Words};

const WIDTH: f64 = 480.0;
const EDGE: f64 = 20.0;
const NAMES: f64 = 80.0;
/// What is longer than this scrolls.
const HIGHEST: f64 = 280.0;

/// The room between the two edges.
fn inside() -> f64 {
    sizes::long(WIDTH) - 2.0 * EDGE
}

/// Asks macOS and signs. Runs on a thread of its own.
pub type Sign = Arc<dyn Fn(&Question) -> Result<Vec<u8>, No> + Send + Sync>;
/// The signature, or none.
type OnDone = Box<dyn FnOnce(Option<Vec<u8>>)>;

struct Parts {
    /// Tells this window from a later one, for an answer of macOS that comes late.
    number: u64,
    words: Words,
    ends: u64,
    sign: Sign,
    later: Later,
    done: Cell<Option<OnDone>>,
    panel: Retained<NSPanel>,
    /// The window that asked, to give the keyboard back to.
    over: Option<Retained<NSWindow>>,
    says: Retained<NSTextField>,
    scroll: Retained<NSScrollView>,
    buttons: RefCell<Vec<Retained<NSButton>>>,
    /// While macOS asks: the question, and what ends the wait for it.
    asked: RefCell<Option<(Question, Sender<()>)>>,
}

define_class!(
    // SAFETY: NSObject has no rules for subclasses, and this class has no Drop.
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[ivars = Parts]
    struct Agreeing;

    unsafe impl NSObjectProtocol for Agreeing {}

    unsafe impl NSWindowDelegate for Agreeing {
        #[unsafe(method(windowWillClose:))]
        fn will_close(&self, _note: &NSNotification) {
            self.finish(None);
        }
    }

    impl Agreeing {
        #[unsafe(method(yes:))]
        fn yes(&self, _sender: Option<&AnyObject>) {
            self.begin();
        }

        #[unsafe(method(notNow:))]
        fn not_now(&self, _sender: Option<&AnyObject>) {
            self.ivars().panel.close();
        }
    }
);

thread_local! {
    static OPEN: RefCell<Option<Retained<Agreeing>>> = const { RefCell::new(None) };
    static NUMBER: Cell<u64> = const { Cell::new(0) };
}

fn text(text: &str) -> Retained<NSString> {
    NSString::from_str(text)
}

/// Ends the question of macOS when nobody has come, so that it does not stand on the screen for hours.
fn no_longer_than(question: Question) -> Sender<()> {
    let (answered, wait) = channel::<()>();
    std::thread::spawn(move || {
        if wait.recv_timeout(PATIENCE) == Err(RecvTimeoutError::Timeout) {
            question.stop();
        }
    });
    answered
}

impl Agreeing {
    fn say(&self, what: &str, bad: bool) {
        let says = &self.ivars().says;
        says.setStringValue(&text(what));
        let colour = if bad { NSColor::systemRedColor() } else { NSColor::secondaryLabelColor() };
        says.setTextColor(Some(&colour));
    }

    /// How far below the visible part the text goes on.
    fn more(&self) -> f64 {
        let scroll = &self.ivars().scroll;
        let (seen, all) = (scroll.documentVisibleRect(), scroll.documentView().map_or(0.0, |all| all.frame().size.height));
        all - (seen.origin.y + seen.size.height)
    }

    fn begin(&self) {
        let parts = self.ivars();
        if parts.asked.borrow().is_some() {
            return;
        }
        if now() >= parts.ends {
            return self.say("This request has ended. Close this window and ask again.", true);
        }
        if self.more() > 8.0 {
            let seen = parts.scroll.documentVisibleRect();
            let further = (seen.size.height - 20.0).min(self.more());
            if let Some(all) = parts.scroll.documentView() {
                all.scrollPoint(NSPoint::new(0.0, seen.origin.y + further));
            }
            return self.say("There is more to read. Go to the end first, then press Yes.", true);
        }
        self.say("macOS asks you now: with your finger, your watch or your password.", false);
        parts.buttons.borrow()[0].setEnabled(false);
        let question = Question::new(false);
        *parts.asked.borrow_mut() = Some((question.clone(), no_longer_than(question.clone())));
        let (number, sign, later) = (parts.number, parts.sign.clone(), parts.later.clone());
        std::thread::spawn(move || {
            let signed = sign(&question);
            later(Box::new(move || {
                if let Some(this) = OPEN.with_borrow(Clone::clone).filter(|this| this.ivars().number == number) {
                    this.answered(signed);
                }
            }));
        });
    }

    fn answered(&self, signed: Result<Vec<u8>, No>) {
        let parts = self.ivars();
        parts.asked.take();
        match signed {
            Ok(signature) => {
                self.finish(Some(signature));
                parts.panel.close();
            }
            // At an ordinary answer of one's own the two windows are one step, and so is the no.
            Err(No::Closed) if !parts.words.twice => parts.panel.close(),
            Err(why) => {
                match why {
                    No::Closed => self.say("Nothing was agreed to. Press Yes to be asked again.", false),
                    No::Because(why) => self.say(&why, true),
                }
                parts.buttons.borrow()[0].setEnabled(true);
            }
        }
    }

    /// Answers once.
    fn finish(&self, signed: Option<Vec<u8>>) {
        let parts = self.ivars();
        let Some(answer) = parts.done.take() else { return };
        if let Some((question, _)) = parts.asked.take() {
            question.stop();
        }
        if let Some(over) = &parts.over {
            over.removeChildWindow(&parts.panel);
        }
        parts.panel.setDelegate(None);
        OPEN.take();
        answer(signed);
    }

    fn small(&self, field: &NSTextField) {
        field.setPreferredMaxLayoutWidth(inside());
        field.setFont(Some(&sizes::font(11.0)));
        field.setTextColor(Some(&NSColor::secondaryLabelColor()));
    }

    fn lay_out(&self) {
        let (parts, mtm) = (self.ivars(), self.mtm());
        let (inside, names, highest) = (inside(), sizes::long(NAMES), sizes::long(HIGHEST));
        let column = NSStackView::new(mtm);
        column.setOrientation(NSUserInterfaceLayoutOrientation::Vertical);
        column.setAlignment(NSLayoutAttribute::Leading);
        column.setSpacing(12.0);
        column.setEdgeInsets(NSEdgeInsets { top: EDGE, left: EDGE, bottom: EDGE, right: EDGE });

        // What happens is the largest thing here. A new line is one of the service; one inside of a line was written out (`visible`).
        let does = NSTextField::wrappingLabelWithString(&text(&parts.words.does.join("\n")), mtm);
        does.setFont(Some(&sizes::font(15.0)));
        does.setPreferredMaxLayoutWidth(inside - 16.0);
        let size = does.sizeThatFits(NSSize::new(inside - 16.0, 1.0e6));
        does.setFrame(NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(inside - 16.0, size.height)));
        parts.scroll.setDrawsBackground(false);
        parts.scroll.setHasVerticalScroller(size.height > highest);
        parts.scroll.setAutohidesScrollers(false);
        parts.scroll.setDocumentView(Some(&does));
        parts.scroll.widthAnchor().constraintEqualToConstant(inside).setActive(true);
        parts.scroll.heightAnchor().constraintEqualToConstant(size.height.min(highest)).setActive(true);
        column.addArrangedSubview(&parts.scroll);

        for (name, what) in &parts.words.rows {
            let value = NSTextField::wrappingLabelWithString(&text(what), mtm);
            value.setFont(Some(&sizes::font(13.0)));
            value.setPreferredMaxLayoutWidth(inside - names - 10.0);
            let label = NSTextField::labelWithString(&text(name), mtm);
            label.setFont(Some(&sizes::font(13.0)));
            label.setTextColor(Some(&NSColor::secondaryLabelColor()));
            label.widthAnchor().constraintEqualToConstant(names).setActive(true);
            let views: [&NSView; 2] = [&label, &value];
            let row = NSStackView::stackViewWithViews(&NSArray::from_slice(&views), mtm);
            row.setAlignment(NSLayoutAttribute::FirstBaseline);
            row.setSpacing(10.0);
            column.addArrangedSubview(&row);
        }

        self.small(&parts.says);
        // Room for two lines from the start, so that the buttons do not move away under the hand.
        parts.says.widthAnchor().constraintEqualToConstant(inside).setActive(true);
        parts.says.heightAnchor().constraintGreaterThanOrEqualToConstant(sizes::long(28.0)).setActive(true);
        let note = NSTextField::wrappingLabelWithString(&text(&parts.words.note), mtm);
        self.small(&note);
        column.addArrangedSubview(&note);
        column.addArrangedSubview(&parts.says);

        let button = |title: &str, action, key: &str| {
            // SAFETY: this object answers to `action`, which takes the sender, and lives as long as the window is open.
            let button = unsafe { NSButton::buttonWithTitle_target_action(&text(title), Some(self), Some(action), mtm) };
            button.setKeyEquivalent(&text(key));
            sizes::button(&button);
            button
        };
        // Return is what a hand presses without reading. For what cannot be taken back it presses nothing, and Escape is always the no.
        let (yes, not_now) = (button("Yes", sel!(yes:), if parts.words.twice { "" } else { "\r" }), button("Not now", sel!(notNow:), "\u{1b}"));
        let gap = NSView::new(mtm);
        let views: [&NSView; 3] = [&gap, &not_now, &yes];
        let bar = NSStackView::stackViewWithViews(&NSArray::from_slice(&views), mtm);
        column.addArrangedSubview(&bar);
        bar.widthAnchor().constraintEqualToConstant(inside).setActive(true);
        *parts.buttons.borrow_mut() = vec![yes, not_now];

        column.widthAnchor().constraintEqualToConstant(sizes::long(WIDTH)).setActive(true);
        parts.panel.setContentView(Some(&column));
        column.layoutSubtreeIfNeeded();
        parts.panel.setContentSize(column.fittingSize());
        does.scrollPoint(NSPoint::new(0.0, 0.0));
        if cfg!(feature = "played-person") {
            self.say("This is a test build: it plays the answer of macOS.", true);
        }
    }
}

/// Opens the window over the one that asked. Gives back `false` when one is open already. `ends` is when the request ends.
#[allow(clippy::too_many_arguments)]
pub fn open(mtm: MainThreadMarker, over: Option<Retained<NSWindow>>, words: Words, ends: u64, sign: Sign, later: Later, done: OnDone) -> bool {
    if is_open() {
        return false;
    }
    let panel = NSPanel::initWithContentRect_styleMask_backing_defer(
        NSPanel::alloc(mtm),
        NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(WIDTH, 300.0)),
        NSWindowStyleMask::Titled | NSWindowStyleMask::Closable,
        NSBackingStoreType::Buffered,
        false,
    );
    panel.setTitle(&text("Do you say yes to this?"));
    panel.setHidesOnDeactivate(false);
    panel.setSharingType(NSWindowSharingType::None);
    // SAFETY: with this off, the window is freed by the counting of Rust and not by closing it.
    unsafe { panel.setReleasedWhenClosed(false) };
    let parts = Parts {
        number: NUMBER.replace(NUMBER.get() + 1),
        words,
        ends,
        sign,
        later,
        done: Cell::new(Some(done)),
        panel,
        over,
        says: NSTextField::wrappingLabelWithString(&text(""), mtm),
        scroll: NSScrollView::new(mtm),
        buttons: RefCell::default(),
        asked: RefCell::default(),
    };
    let this = Agreeing::alloc(mtm).set_ivars(parts);
    // SAFETY: plain init of NSObject.
    let this: Retained<Agreeing> = unsafe { msg_send![super(this), init] };
    this.lay_out();
    let parts = this.ivars();
    parts.panel.setDelegate(Some(ProtocolObject::from_ref(&*this)));
    parts.panel.center();
    if let Some(over) = &parts.over {
        // SAFETY: both windows are open, and the panel is taken off again before it closes.
        unsafe { over.addChildWindow_ordered(&parts.panel, NSWindowOrderingMode::Above) };
    }
    OPEN.set(Some(this.clone()));
    true
}

/// Brings it to the front. An ordinary answer that can be read at one look asks macOS at once. Apart from `open`, so that a test never shows it.
pub fn front() {
    if let Some(this) = OPEN.with_borrow(Clone::clone) {
        this.ivars().panel.makeKeyAndOrderFront(None);
        at_once();
        #[cfg(feature = "played-person")]
        played_hand(&this);
    }
}

/// A test build also plays the hand: "Not now" for a played person who says no, and "Yes" for one who has another answer for macOS.
#[cfg(feature = "played-person")]
fn played_hand(this: &Agreeing) {
    let (number, later) = (this.ivars().number, this.ivars().later.clone());
    std::thread::spawn(move || {
        let mut before = None;
        for _ in 0..400 {
            std::thread::sleep(std::time::Duration::from_millis(300));
            let now = super::person::played::hand();
            if now != before {
                before = now;
                let Some(yes) = now else { continue };
                later(Box::new(move || {
                    if let Some(this) = OPEN.with_borrow(Clone::clone).filter(|this| this.ivars().number == number) {
                        if yes { this.begin() } else { this.ivars().panel.close() }
                    }
                }));
            }
        }
    });
}

fn at_once() {
    if let Some(this) = OPEN.with_borrow(Clone::clone) {
        if !this.ivars().words.twice && this.more() <= 8.0 {
            this.begin();
        }
    }
}

pub fn is_open() -> bool {
    OPEN.with_borrow(Option::is_some)
}

/// Whether what is typed now goes into it.
pub fn has_keyboard() -> bool {
    OPEN.with_borrow(|open| open.as_ref().is_some_and(|this| this.ivars().panel.isKeyWindow()))
}

/// As if "Not now" was pressed. Takes the question of macOS back too.
pub fn close() {
    if let Some(this) = OPEN.with_borrow(Clone::clone) {
        this.ivars().panel.close();
    }
}

/// For tests/native.rs: what a hand would do, and a look at the result.
#[doc(hidden)]
pub mod hand {
    use super::*;

    fn with<T>(what: impl FnOnce(&Agreeing) -> T) -> T {
        let this = OPEN.with_borrow(Clone::clone).expect("the window is open");
        what(&this)
    }

    /// What `front` does, without showing it.
    pub fn at_once() {
        super::at_once();
    }

    /// 0 is Yes, 1 is Not now. A button that is off does nothing, as under a real hand.
    pub fn press(button: usize) {
        let button = with(|this| this.ivars().buttons.borrow()[button].clone());
        // SAFETY: a plain press without a sender.
        unsafe { button.performClick(None) };
    }

    /// The keys that press Yes and Not now.
    pub fn keys() -> [String; 2] {
        with(|this| [0, 1].map(|button: usize| this.ivars().buttons.borrow()[button].keyEquivalent().to_string()))
    }

    /// How wide the window is, and how high the letters of its largest text are.
    pub fn sizes() -> (f64, f64) {
        with(|this| {
            let view = this.ivars().scroll.documentView().expect("a text");
            let letters = view.downcast::<NSTextField>().expect("a text").font().expect("a font").pointSize();
            (this.ivars().panel.contentLayoutRect().size.width, letters)
        })
    }

    pub fn says() -> String {
        with(|this| this.ivars().says.stringValue().to_string())
    }

    pub fn is_asking() -> bool {
        with(|this| this.ivars().asked.borrow().is_some())
    }

    pub fn has_more() -> bool {
        with(|this| this.more() > 8.0)
    }

    /// The largest text of the window, as it stands there.
    pub fn does() -> String {
        with(|this| {
            let view = this.ivars().scroll.documentView().expect("a text");
            view.downcast::<NSTextField>().expect("a text").stringValue().to_string()
        })
    }

    pub fn is_hidden_from_pictures() -> bool {
        with(|this| this.ivars().panel.sharingType() == NSWindowSharingType::None)
    }

    pub fn picture() -> Vec<u8> {
        with(|this| super::super::drawn(&this.ivars().panel))
    }
}
