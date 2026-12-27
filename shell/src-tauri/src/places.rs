//! Where each window was, and where it goes when the app starts again.
//! All numbers are points from the top left corner of the first screen, as macOS counts them for a person.

use serde::{Deserialize, Serialize};

use crate::keep;

/// Enough of the top edge has to be on a screen to take hold of the window there.
const GRIP_WIDTH: f64 = 160.0;
const GRIP_HEIGHT: f64 = 28.0;
/// A second window does not cover the first one wholly.
const STEP: f64 = 28.0;
pub const LEAST: (f64, f64) = (900.0, 640.0);
pub const MOST_WINDOWS: usize = 12;

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct Window {
    pub at: Rect,
    #[serde(default, deserialize_with = "keep::or_usual")]
    pub full: bool,
    #[serde(default = "usual", deserialize_with = "zoom")]
    pub zoom: f64,
    /// The page's own address, from "#/" on. Never a sign-in.
    #[serde(default, deserialize_with = "keep::or_usual")]
    pub address: String,
    /// The first window only: the person closed it. Its page goes on, and it stays out of sight at the next start when there are others.
    #[serde(default, deserialize_with = "keep::or_usual")]
    pub closed: bool,
    /// Under which its page keeps how it is arranged: "main", or a number. Empty: it has none yet.
    #[serde(default, deserialize_with = "keep::or_usual")]
    pub name: String,
}

pub const MAIN: &str = "main";

/// The name for a window that is about to open, and whether it is the one it had the last time. `taken` are those of the others.
pub fn name_for(main: bool, had: &str, taken: &[&str]) -> (String, bool) {
    if main {
        return (MAIN.into(), had == MAIN);
    }
    let sound = (2..=MOST_WINDOWS).any(|n| n.to_string() == had);
    if sound && !taken.contains(&had) {
        return (had.into(), true);
    }
    let free = (2..).map(|n: usize| n.to_string()).find(|name| !taken.contains(&name.as_str()));
    (free.unwrap_or_default(), false)
}

/// The file may say anything. A page five hundred times its size cannot be used, and not be put right either.
fn zoom<'de, D: serde::Deserializer<'de>>(from: D) -> Result<f64, D::Error> {
    Ok(zoom_within(serde_json::Value::deserialize(from)?.as_f64().unwrap_or(f64::NAN)))
}

fn usual() -> f64 {
    1.0
}

/// `windows.json`. The first one is the main window.
#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(default)]
pub struct Windows {
    #[serde(deserialize_with = "keep::each")]
    pub windows: Vec<Window>,
}

impl Rect {
    fn right(&self) -> f64 {
        self.x + self.width
    }

    fn bottom(&self) -> f64 {
        self.y + self.height
    }

    fn holds(&self, x: f64, y: f64) -> bool {
        (self.x..self.right()).contains(&x) && (self.y..self.bottom()).contains(&y)
    }

    fn sound(&self) -> bool {
        [self.x, self.y, self.width, self.height].iter().all(|n| n.is_finite() && n.abs() < 1e6)
    }
}

/// Whether a person can take hold of the window's top edge somewhere on this screen.
fn reachable(at: &Rect, screen: &Rect) -> bool {
    let across = at.right().min(screen.right()) - at.x.max(screen.x);
    let top = at.y >= screen.y && at.y + GRIP_HEIGHT <= screen.bottom();
    top && across >= GRIP_WIDTH.min(at.width)
}

/// The place for a window that was at `at`. It stays there while it can be reached. Otherwise, when its screen is gone or has
/// another size, it goes to the middle of the first screen, and is never larger than that. `screens` are the free parts, without
/// menu bar and Dock, the first screen first.
pub fn fit(at: Rect, screens: &[Rect]) -> Option<Rect> {
    let first = screens.first()?;
    let on = screens.iter().find(|screen| at.sound() && reachable(&at, screen));
    let screen = on.unwrap_or(first);
    let width = at.width.max(LEAST.0).min(screen.width.max(LEAST.0));
    let height = at.height.max(LEAST.1).min(screen.height.max(LEAST.1));
    Some(match on {
        // Made smaller, it can only have come closer to its own corner.
        Some(_) => Rect { width, height, ..at },
        None => Rect {
            x: first.x + ((first.width - width) / 2.0).max(0.0),
            y: first.y + ((first.height - height) / 2.0).max(0.0),
            width,
            height,
        },
    })
}

/// The place for a new window beside `front`: the same size, a step down and to the right, or back at the top left of that screen.
pub fn beside(front: Rect, screens: &[Rect]) -> Option<Rect> {
    let next = Rect { x: front.x + STEP, y: front.y + STEP, ..front };
    let screen = screens.iter().find(|screen| screen.holds(front.x, front.y)).or(screens.first())?;
    if next.right() <= screen.right() && next.bottom() <= screen.bottom() {
        return fit(next, screens);
    }
    fit(Rect { x: screen.x, y: screen.y, ..front }, screens)
}

/// A page's own address. It is put behind the service's address, so it cannot be another page and cannot carry a sign-in.
pub fn is_address(text: &str) -> bool {
    let carries = |word: &str| text.split(['&', '#', '?']).any(|part| part.trim_start_matches('/').starts_with(word));
    text.len() <= 2000
        && text.starts_with("#/")
        && text.bytes().all(|b| b.is_ascii_graphic() && !b"\"<>\\`".contains(&b))
        && !text[1..].contains('#')
        && !carries("token=")
        && !carries("shell=")
}

const STEPS: [f64; 13] = [0.5, 0.67, 0.75, 0.8, 0.9, 1.0, 1.1, 1.25, 1.5, 1.75, 2.0, 2.5, 3.0];

/// The next size of text in this direction.
pub fn zoom_step(now: f64, larger: bool) -> f64 {
    let found = if larger {
        STEPS.into_iter().find(|step| *step > now + 0.005)
    } else {
        STEPS.into_iter().rev().find(|step| *step < now - 0.005)
    };
    found.unwrap_or(if larger { STEPS[12] } else { STEPS[0] })
}

pub fn zoom_within(to: f64) -> f64 {
    if to.is_finite() { to.clamp(STEPS[0], STEPS[12]) } else { 1.0 }
}

#[cfg(test)]
mod tests {
    use super::*;

    const LAPTOP: Rect = Rect { x: 0.0, y: 38.0, width: 1512.0, height: 870.0 };
    /// To the right of the laptop and higher.
    const WIDE: Rect = Rect { x: 1512.0, y: -400.0, width: 3440.0, height: 1400.0 };
    const LEFT: Rect = Rect { x: -1920.0, y: 0.0, width: 1920.0, height: 1080.0 };

    fn rect(x: f64, y: f64, width: f64, height: f64) -> Rect {
        Rect { x, y, width, height }
    }

    #[test]
    fn a_window_comes_back_where_it_was() {
        for at in [rect(100.0, 80.0, 1360.0, 800.0), rect(2000.0, -300.0, 2000.0, 1200.0), rect(-1800.0, 10.0, 1000.0, 700.0)] {
            assert_eq!(fit(at, &[LAPTOP, WIDE, LEFT]), Some(at));
        }
        // Partly off the edge, as a person put it.
        let aside = rect(1200.0, 500.0, 1200.0, 800.0);
        assert_eq!(fit(aside, &[LAPTOP]), Some(aside));
    }

    #[test]
    fn a_window_whose_screen_is_gone_comes_to_the_first_one() {
        assert_eq!(fit(rect(2000.0, -300.0, 1200.0, 800.0), &[LAPTOP]), Some(rect(156.0, 73.0, 1200.0, 800.0)));
        // Larger than what is left.
        assert_eq!(fit(rect(1600.0, -300.0, 3000.0, 1300.0), &[LAPTOP]), Some(rect(0.0, 38.0, 1512.0, 870.0)));
        assert_eq!(fit(rect(-1800.0, 100.0, 1000.0, 700.0), &[LAPTOP, WIDE]), Some(rect(256.0, 123.0, 1000.0, 700.0)));
    }

    #[test]
    fn the_top_edge_has_to_be_in_reach() {
        // Above the screen, below it, or only a sliver at the side.
        for at in [rect(100.0, -20.0, 1000.0, 700.0), rect(100.0, 890.0, 1000.0, 700.0), rect(1400.0, 100.0, 1000.0, 700.0), rect(-900.0, 100.0, 1000.0, 700.0)] {
            let placed = fit(at, &[LAPTOP]).expect("placed");
            assert_ne!(placed, at);
            assert!(reachable(&placed, &LAPTOP), "{placed:?}");
        }
    }

    #[test]
    fn numbers_that_are_none_do_no_harm() {
        for at in [rect(f64::NAN, 0.0, 1000.0, 700.0), rect(1e300, 0.0, 1000.0, 700.0), rect(0.0, 0.0, -5.0, f64::INFINITY)] {
            let placed = fit(at, &[LAPTOP]).expect("placed");
            assert!(placed.sound() && placed.width >= LEAST.0 && placed.height >= LEAST.1, "{placed:?}");
        }
        assert_eq!(fit(rect(0.0, 0.0, 1000.0, 700.0), &[]), None);
        // A screen smaller than the smallest window: the window keeps its least size, with its corner in view.
        assert_eq!(fit(rect(0.0, 0.0, 900.0, 640.0), &[rect(0.0, 24.0, 800.0, 500.0)]), Some(rect(0.0, 24.0, 900.0, 640.0)));
    }

    #[test]
    fn a_second_window_does_not_cover_the_first() {
        let first = rect(100.0, 80.0, 1000.0, 700.0);
        assert_eq!(beside(first, &[LAPTOP]), Some(rect(128.0, 108.0, 1000.0, 700.0)));
        assert_eq!(beside(rect(500.0, 180.0, 1000.0, 700.0), &[LAPTOP]), Some(rect(0.0, 38.0, 1000.0, 700.0)));
        assert_eq!(beside(rect(1600.0, -300.0, 1000.0, 700.0), &[LAPTOP, WIDE]), Some(rect(1628.0, -272.0, 1000.0, 700.0)));
    }

    #[test]
    fn an_address_stays_inside_the_page() {
        for good in ["#/", "#/w/demo/c/chat:new/p/tasks", "#/f/c_1/w/demo?find=a%20b", "#/w/demo/c/tokens"] {
            assert!(is_address(good), "{good}");
        }
        for bad in [
            "", "/", "#", "#w/demo", "https://example.com/#/", "//example.com", "#/w/demo&token=abc", "#/?token=abc", "#/&shell=0", "#/token=abc",
            "#/a b", "#/a\n", "#/<img>", "#/w/demo#token=x", "#/ü",
        ] {
            assert!(!is_address(bad), "{bad}");
        }
        assert!(!is_address(&format!("#/{}", "a".repeat(2000))));
    }

    #[test]
    fn text_grows_and_shrinks_in_steps() {
        assert_eq!((zoom_step(1.0, true), zoom_step(1.0, false)), (1.1, 0.9));
        assert_eq!((zoom_step(3.0, true), zoom_step(0.5, false)), (3.0, 0.5));
        // From a size between two steps.
        assert_eq!((zoom_step(1.2, true), zoom_step(1.2, false)), (1.25, 1.1));
        assert_eq!((zoom_within(9.0), zoom_within(0.0), zoom_within(f64::NAN)), (3.0, 0.5, 1.0));
    }

    #[test]
    fn a_file_of_before_is_read() {
        let read: Windows = serde_json::from_str(r#"{"windows":[{"at":{"x":1,"y":2,"width":3,"height":4}}]}"#).expect("windows");
        assert_eq!(read.windows, [Window { at: rect(1.0, 2.0, 3.0, 4.0), full: false, zoom: 1.0, address: String::new(), closed: false, name: String::new() }]);
    }

    #[test]
    fn one_odd_window_does_not_cost_the_others() {
        let text = r##"{"windows":[{"at":{"x":1,"y":2,"width":3,"height":4},"zoom":500,"address":7},{"at":"here"},null,
                      {"at":{"x":5,"y":6,"width":7,"height":8},"zoom":"large","full":"yes","address":"#/w/demo"}]}"##;
        let read: Windows = serde_json::from_str(text).expect("windows");
        let window = |at, zoom, address: &str| Window { at, full: false, zoom, address: address.into(), closed: false, name: String::new() };
        assert_eq!(read.windows, [window(rect(1.0, 2.0, 3.0, 4.0), 3.0, ""), window(rect(5.0, 6.0, 7.0, 8.0), 1.0, "#/w/demo")]);
        assert_eq!(serde_json::from_str::<Windows>(r#"{"windows":{}}"#).expect("windows"), Windows::default());
    }
}
