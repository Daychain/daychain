//! Keys as the page writes them: "mod+shift+k". `mod` is Command on a Mac.

/// Name, how the menu crate calls it, and its place on the keyboard for the one key of the whole computer (Carbon's numbers).
const NAMED: [(&str, &str, u32); 70] = [
    ("a", "A", 0x00), ("b", "B", 0x0b), ("c", "C", 0x08), ("d", "D", 0x02), ("e", "E", 0x0e), ("f", "F", 0x03), ("g", "G", 0x05),
    ("h", "H", 0x04), ("i", "I", 0x22), ("j", "J", 0x26), ("k", "K", 0x28), ("l", "L", 0x25), ("m", "M", 0x2e), ("n", "N", 0x2d),
    ("o", "O", 0x1f), ("p", "P", 0x23), ("q", "Q", 0x0c), ("r", "R", 0x0f), ("s", "S", 0x01), ("t", "T", 0x11), ("u", "U", 0x20),
    ("v", "V", 0x09), ("w", "W", 0x0d), ("x", "X", 0x07), ("y", "Y", 0x10), ("z", "Z", 0x06),
    ("0", "0", 0x1d), ("1", "1", 0x12), ("2", "2", 0x13), ("3", "3", 0x14), ("4", "4", 0x15), ("5", "5", 0x17), ("6", "6", 0x16),
    ("7", "7", 0x1a), ("8", "8", 0x1c), ("9", "9", 0x19),
    ("[", "[", 0x21), ("]", "]", 0x1e), (",", ",", 0x2b), (".", ".", 0x2f), ("/", "/", 0x2c), (";", ";", 0x29), ("'", "'", 0x27),
    ("\\", "\\", 0x2a), ("`", "`", 0x32), ("=", "=", 0x18), ("-", "-", 0x1b),
    ("enter", "Enter", 0x24), ("escape", "Escape", 0x35), ("space", "Space", 0x31), ("tab", "Tab", 0x30), ("backspace", "Backspace", 0x33),
    ("up", "Up", 0x7e), ("down", "Down", 0x7d), ("left", "Left", 0x7b), ("right", "Right", 0x7c), ("home", "Home", 0x73), ("end", "End", 0x77),
    ("f1", "F1", 0x7a), ("f2", "F2", 0x78), ("f3", "F3", 0x63), ("f4", "F4", 0x76), ("f5", "F5", 0x60), ("f6", "F6", 0x61),
    ("f7", "F7", 0x62), ("f8", "F8", 0x64), ("f9", "F9", 0x65), ("f10", "F10", 0x6d), ("f11", "F11", 0x67), ("f12", "F12", 0x6f),
];
/// From here on nobody writes with them, so they can stand alone.
const WRITES_NOTHING: usize = 58;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Key {
    pub main: bool,
    pub ctrl: bool,
    pub alt: bool,
    pub shift: bool,
    /// Index in NAMED.
    key: usize,
}

/// Belong to every Mac app, and are in the menus already.
const TAKEN: [&str; 13] = [
    "mod+q", "mod+h", "mod+alt+h", "mod+m", "mod+z", "mod+shift+z", "mod+x", "mod+c", "mod+v", "mod+alt+shift+v", "mod+a", "mod+ctrl+f",
    "mod+shift+w",
];

impl Key {
    /// Each part once, the key last. One of mod, ctrl or alt has to be in it: a letter alone would be taken from whoever types it.
    /// Only F1 to F12 can stand alone.
    pub fn read(text: &str) -> Result<Key, String> {
        let fault = || format!("\"{}\" is not a key such as mod+shift+k.", crate::words::one_line(text, 40));
        let mut parts: Vec<&str> = text.split('+').collect();
        let last = parts.pop().ok_or_else(fault)?;
        let mut key = Key { main: false, ctrl: false, alt: false, shift: false, key: NAMED.iter().position(|(name, _, _)| *name == last).ok_or_else(fault)? };
        for part in parts {
            let held = match part {
                "mod" => &mut key.main,
                "ctrl" => &mut key.ctrl,
                "alt" => &mut key.alt,
                "shift" => &mut key.shift,
                _ => return Err(fault()),
            };
            if std::mem::replace(held, true) {
                return Err(fault());
            }
        }
        if key.main || key.ctrl || key.alt || key.key >= WRITES_NOTHING { Ok(key) } else { Err(fault()) }
    }

    /// For an item of the page.
    pub fn for_menu(text: &str) -> Result<Key, String> {
        let key = Key::read(text)?;
        if TAKEN.iter().any(|taken| Key::read(taken) == Ok(key)) {
            return Err(format!("{text} belongs to the system or to the app's own menus."));
        }
        Ok(key)
    }

    /// For the one key that works in every program. Two of mod, ctrl and alt, so that it takes no usual key from another program.
    pub fn for_everywhere(text: &str) -> Result<Key, String> {
        let key = Key::read(text)?;
        if u8::from(key.main) + u8::from(key.ctrl) + u8::from(key.alt) < 2 {
            return Err("A key that works everywhere needs two of Command, Control and Option, so that it takes no key from another program.".into());
        }
        Ok(key)
    }

    /// As the menu crate reads it.
    pub fn accelerator(self) -> String {
        let held = [(self.main, "Cmd+"), (self.ctrl, "Ctrl+"), (self.alt, "Alt+"), (self.shift, "Shift+")];
        let mut text: String = held.iter().filter(|(on, _)| *on).map(|(_, name)| *name).collect();
        text.push_str(NAMED[self.key].1);
        text
    }

    /// Number of the key and of what is held with it, as RegisterEventHotKey wants them.
    pub fn carbon(self) -> (u32, u32) {
        let held = [(self.main, 0x0100), (self.shift, 0x0200), (self.alt, 0x0800), (self.ctrl, 0x1000)];
        (NAMED[self.key].2, held.iter().filter(|(on, _)| *on).map(|(_, bit)| bit).sum())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_are_written_one_way() {
        let key = Key::read("mod+shift+k").expect("key");
        assert_eq!(key.accelerator(), "Cmd+Shift+K");
        assert_eq!(key, Key::read("shift+mod+k").expect("the order does not matter"));
        assert_eq!(key.carbon(), (0x28, 0x0300));
        assert_eq!(Key::read("ctrl+alt+space").expect("key").carbon(), (0x31, 0x1800));
        assert_eq!(Key::read("shift+f6").expect("key").accelerator(), "Shift+F6");
        assert_eq!(Key::read("f12").expect("key").accelerator(), "F12");
        for bad in ["", "k", "shift+k", "mod", "mod+", "mod+K", "mod+mod+k", "cmd+k", "mod+k+k", "mod+f13", "f13", "shift+end", "mod++", "mod + k", "é"] {
            assert!(Key::read(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn the_keys_of_the_system_stay_with_it() {
        for taken in ["mod+q", "mod+c", "mod+v", "shift+mod+z", "ctrl+mod+f"] {
            assert!(Key::for_menu(taken).is_err(), "{taken}");
        }
        for free in ["mod+k", "mod+w", "mod+shift+f", "mod+1", "mod+,", "mod+[", "mod+0"] {
            assert!(Key::for_menu(free).is_ok(), "{free}");
        }
    }

    #[test]
    fn a_key_for_everywhere_takes_none_from_other_programs() {
        assert!(Key::for_everywhere("ctrl+alt+d").is_ok());
        assert!(Key::for_everywhere("mod+alt+space").is_ok());
        for usual in ["mod+c", "mod+shift+4", "alt+e", "f5", "mod+f5"] {
            assert!(Key::for_everywhere(usual).is_err(), "{usual}");
        }
    }

    #[test]
    fn the_menu_crate_knows_every_key() {
        for (name, _, _) in NAMED {
            let key = Key::read(&format!("mod+{name}")).expect(name);
            assert!(key.accelerator().parse::<muda::accelerator::Accelerator>().is_ok(), "{name}");
        }
        let numbers: std::collections::HashSet<u32> = NAMED.iter().map(|(_, _, number)| *number).collect();
        assert_eq!(numbers.len(), NAMED.len());
    }
}
