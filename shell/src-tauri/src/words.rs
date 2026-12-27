//! Text from elsewhere, made fit to stand in the app's own windows, menus and messages.

/// Characters that change how the text around them is drawn, or that nobody can see.
pub fn unseen(c: char) -> bool {
    c.is_control()
        || matches!(c, '\u{ad}' | '\u{61c}' | '\u{180e}' | '\u{200b}'..='\u{200f}' | '\u{2028}'..='\u{202e}'
            | '\u{2060}'..='\u{206f}' | '\u{feff}' | '\u{fff9}'..='\u{fffb}' | '\u{e0000}'..='\u{e007f}')
}

/// One line of at most `most` characters: breaks become spaces, unseen characters go, and "…" shows where it was cut.
pub fn one_line(text: &str, most: usize) -> String {
    let visible: String = text
        .chars()
        .map(|c| if c.is_whitespace() { ' ' } else { c })
        .filter(|c| !unseen(*c))
        .collect();
    let line = visible.split_whitespace().collect::<Vec<_>>().join(" ");
    if line.chars().count() <= most {
        return line;
    }
    let cut: String = line.chars().take(most.saturating_sub(1)).collect();
    format!("{}…", cut.trim_end())
}

/// Whether a text is already one clean line that fits, for names that must not be changed on the way.
pub fn is_line(text: &str, most: usize) -> bool {
    !text.is_empty() && one_line(text, most) == text
}

/// "1 agent", "3 agents".
pub fn count(n: u32, one: &str, many: &str) -> String {
    format!("{n} {}", if n == 1 { one } else { many })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_text_becomes_one_visible_line() {
        assert_eq!(one_line("  a\n\tb \r\n c ", 20), "a b c");
        // Right-to-left marks can turn "exe.gnp" into "png.exe" on the screen.
        assert_eq!(one_line("photo\u{202e}gnp.exe\u{200b}", 40), "photognp.exe");
        assert_eq!(one_line("\u{1b}[31mred", 40), "[31mred");
        assert_eq!(one_line("", 10), "");
    }

    #[test]
    fn a_long_text_is_cut_at_a_character() {
        assert_eq!(one_line("ääääää", 6), "ääääää");
        assert_eq!(one_line("ääääääx", 6), "äääää…");
        assert_eq!(one_line("one two three", 5), "one…");
    }

    #[test]
    fn a_name_is_taken_as_it_is_or_not_at_all() {
        assert!(is_line("Garden shop", 40));
        for bad in ["", " x", "a  b", "a\nb", "a\u{202e}b", "much too long for this"] {
            assert!(!is_line(bad, 12), "{bad:?}");
        }
    }
}
