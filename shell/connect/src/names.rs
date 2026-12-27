//! Names: cut to one short line, compared by how they look, and the mark the app draws beside each.

use serde::{Deserialize, Serialize};

/// The longest name of a connection.
pub const NAME: usize = 40;

/// One line without invisible or direction-changing characters, at most `most` characters long.
pub(crate) fn one_line(text: &str, most: usize) -> String {
    let mut out = String::new();
    let mut length = 0;
    for word in text.split(|c: char| c.is_whitespace() || c.is_control()) {
        let mut shown = word.chars().filter(|c| !is_hidden(*c)).peekable();
        if shown.peek().is_none() {
            continue;
        }
        if length > 0 {
            if length + 1 >= most {
                break;
            }
            out.push(' ');
            length += 1;
        }
        for c in shown {
            if length == most {
                return out;
            }
            out.push(c);
            length += 1;
        }
    }
    out
}

fn is_hidden(c: char) -> bool {
    matches!(c,
        '\u{ad}' | '\u{34f}' | '\u{61c}' | '\u{115f}' | '\u{1160}' | '\u{3164}' | '\u{ffa0}'
        | '\u{180b}'..='\u{180f}' | '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}'
        | '\u{2060}'..='\u{206f}' | '\u{feff}' | '\u{fff9}'..='\u{fffb}' | '\u{e0000}'..='\u{e0fff}')
}

/// The plain letter or digit behind a wide one (\u{ff21}) or one made for formulas (\u{1d5a0}).
fn plain(c: char) -> char {
    let of = |first: u8, n: u32| char::from(first + n as u8);
    match u32::from(c) {
        n @ 0xff01..=0xff5e => of(b'!', n - 0xff01),
        n @ 0x1d400..=0x1d6a3 => of(b'a', (n - 0x1d400) % 26),
        n @ 0x1d7ce..=0x1d7ff => of(b'0', (n - 0x1d7ce) % 10),
        _ => c,
    }
}

/// What is left of a name when letters that look the same count as the same.
fn skeleton(name: &str) -> Vec<char> {
    let lower = name.chars().map(plain).collect::<String>().to_lowercase();
    let lower = lower.replace("rn", "m").replace("vv", "w");
    lower
        .chars()
        .filter(|c| c.is_alphanumeric())
        .map(|c| match c {
            '0' | 'о' | 'ο' => 'o',
            '1' | 'i' | 'ı' | 'і' | 'ι' => 'l',
            '5' | 'ѕ' => 's',
            'а' | 'α' => 'a',
            'е' => 'e',
            'р' | 'ρ' => 'p',
            'с' => 'c',
            'у' => 'y',
            'х' => 'x',
            'ј' => 'j',
            'ԁ' => 'd',
            other => other,
        })
        .collect()
}

/// Whether a person could take one name for the other: the same to the eye, or one letter apart.
pub(crate) fn look_alike(one: &str, other: &str) -> bool {
    let (a, b) = (skeleton(one), skeleton(other));
    if a == b {
        return true;
    }
    let (short, long) = if a.len() <= b.len() { (a, b) } else { (b, a) };
    if long.len() < 4 || long.len() - short.len() > 1 {
        return false;
    }
    let same = short.iter().zip(&long).take_while(|(x, y)| x == y).count();
    let skip = usize::from(short.len() == long.len());
    short[same + skip..] == long[same + 1..]
}

/// Letter and colour, chosen by the app, so that no two connections look the same.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Mark {
    pub letter: String,
    pub colour: u8,
}

const COLOURS: u8 = 8;

pub(crate) fn mark(name: &str, taken: &[Mark]) -> Mark {
    let own = name.to_uppercase();
    let letters = own
        .chars()
        .filter(|c| c.is_alphanumeric())
        .chain('A'..='Z')
        .chain('0'..='9');
    // A colour that nobody has yet comes first, then any that this letter does not have.
    let fresh = |colour: &u8| taken.iter().all(|m| m.colour != *colour);
    let mut colours: Vec<u8> = (0..COLOURS).filter(fresh).collect();
    colours.extend((0..COLOURS).filter(|c| !fresh(c)));
    for letter in letters {
        for colour in &colours {
            let made = Mark {
                letter: letter.to_string(),
                colour: *colour,
            };
            if !taken.contains(&made) {
                return made;
            }
        }
    }
    Mark {
        letter: "?".into(),
        colour: 0,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_becomes_one_short_visible_line() {
        assert_eq!(one_line("  Acme \n\t shop ", 40), "Acme shop");
        assert_eq!(one_line("Acme\u{202e}pohs\u{200b}", 40), "Acmepohs");
        assert_eq!(one_line("\u{202e}\u{200b}", 40), "");
        assert_eq!(one_line(&"é".repeat(5_000), 40), "é".repeat(40));
        assert_eq!(one_line("abc def", 4), "abc");
        assert_eq!(one_line("abc def", 5), "abc d");
    }

    #[test]
    fn names_that_look_the_same_are_found() {
        for (a, b) in [
            ("Acme", "acme"),
            ("Acme", "Аcme"),
            ("Shop 1", "Shop l"),
            ("Modern", "Modem"),
            ("Acme 1", "Acme 2"),
            ("Acme shop", "Acme shops"),
            ("Acme 1", "\u{ff21}\u{ff43}\u{ff4d}\u{ff45} \u{ff11}"),
            ("Acme 1", "\u{1d5a0}\u{1d5bc}\u{1d5c6}\u{1d5be} \u{1d7e3}"),
        ] {
            assert!(look_alike(a, b) && look_alike(b, a), "{a} {b}");
        }
        for (a, b) in [("Acme", "Beta"), ("A", "B"), ("Acme", "Acme shop")] {
            assert!(!look_alike(a, b) && !look_alike(b, a), "{a} {b}");
        }
    }

    #[test]
    fn no_two_marks_are_the_same() {
        let mut taken = vec![];
        for _ in 0..200 {
            let made = mark("Acme", &taken);
            assert!(!taken.contains(&made) && made.colour < COLOURS);
            taken.push(made);
        }
        assert_eq!(taken[0].letter, "A");
        assert_ne!(taken[0].colour, taken[1].colour);
        assert_eq!(mark("", &[]).letter, "A");
    }
}
