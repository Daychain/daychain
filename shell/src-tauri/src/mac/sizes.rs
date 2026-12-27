//! How large the windows of the system are drawn. The person chose a size of text in the page, and a window in which they read what they
//! agree to is the last place where it may be smaller again.

use std::sync::atomic::{AtomicU64, Ordering};

use objc2::rc::Retained;
use objc2_app_kit::{NSButton, NSControlSize, NSFont};

/// Against the usual size, as bits. Zero stands for "nobody said".
static TIMES: AtomicU64 = AtomicU64::new(0);
/// The least and the most that a page can ask for.
pub const LEAST: f64 = 0.5;
pub const MOST: f64 = 4.0;
/// A window is not made wider than fits on the screen of a small laptop, with room beside it.
const WIDEST: f64 = 1.6;
/// The largest letters that fit into the largest button of the system.
const ON_A_BUTTON: f64 = 17.0;

pub fn set(times: f64) {
    if (LEAST..=MOST).contains(&times) {
        TIMES.store(times.to_bits(), Ordering::Relaxed);
    }
}

/// How much larger than usual the text in the pages is.
pub fn times() -> f64 {
    match TIMES.load(Ordering::Relaxed) {
        0 => 1.0,
        bits => f64::from_bits(bits),
    }
}

/// The small letters of the system are as small as they may get.
fn letters() -> f64 {
    times().max(1.0)
}

pub fn font(points: f64) -> Retained<NSFont> {
    NSFont::systemFontOfSize(points * letters())
}

/// For what has to be read letter by letter.
pub fn even_font(points: f64) -> Option<Retained<NSFont>> {
    NSFont::userFixedPitchFontOfSize(points * letters())
}

/// How wide or high something is that holds text.
pub fn long(points: f64) -> f64 {
    (points * letters().min(WIDEST)).round()
}

pub fn button(button: &NSButton) {
    if letters() > 1.0 {
        button.setControlSize(NSControlSize::Large);
        button.setFont(Some(&NSFont::systemFontOfSize((13.0 * letters()).min(ON_A_BUTTON))));
    }
}
