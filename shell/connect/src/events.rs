//! Splits a live stream into events, and counts how much comes in. It works on bytes, because a piece may end inside a character.

use std::time::{Duration, Instant};

use crate::{http::Broke, limits::Limits};

#[derive(Debug, Default, PartialEq, Eq, Clone)]
pub struct Event {
    pub id: Option<u64>,
    pub data: String,
}

pub struct Splitter {
    held: Vec<u8>,
    /// Up to here `held` was looked through for a line end.
    looked: usize,
    now: Event,
    any: bool,
    most: usize,
}

impl Splitter {
    pub fn new(most: usize) -> Self {
        Self {
            held: vec![],
            looked: 0,
            now: Event::default(),
            any: false,
            most,
        }
    }

    /// Calls `out` for each event that `piece` completes.
    pub(crate) fn feed(
        &mut self,
        piece: &[u8],
        mut out: impl FnMut(Event) -> Result<(), Broke>,
    ) -> Result<(), Broke> {
        self.held.extend_from_slice(piece);
        let held = std::mem::take(&mut self.held);
        let mut start = 0;
        while let Some(n) = held[self.looked..].iter().position(|b| *b == b'\n') {
            let end = self.looked + n;
            self.line(&held[start..end], &mut out)?;
            start = end + 1;
            self.looked = start;
        }
        self.held = held;
        self.held.drain(..start);
        self.looked = self.held.len();
        if self.held.len() + self.now.data.len() > self.most {
            return Err(Broke::TooMuch);
        }
        Ok(())
    }

    fn line(
        &mut self,
        line: &[u8],
        out: &mut impl FnMut(Event) -> Result<(), Broke>,
    ) -> Result<(), Broke> {
        let line = std::str::from_utf8(line).map_err(|_| Broke::Nonsense)?;
        let line = line.strip_suffix('\r').unwrap_or(line);
        if line.is_empty() {
            let whole = std::mem::take(&mut self.now);
            if std::mem::take(&mut self.any) {
                if whole.data.len() > self.most {
                    return Err(Broke::TooMuch);
                }
                out(whole)?;
            }
            return Ok(());
        }
        let (field, value) = line.split_once(':').unwrap_or((line, ""));
        let value = value.strip_prefix(' ').unwrap_or(value);
        match field {
            // The service counts its events. An id of another form is no id.
            "id" => self.now.id = value.parse().ok(),
            "data" => {
                if std::mem::replace(&mut self.any, true) {
                    self.now.data.push('\n');
                }
                self.now.data.push_str(value);
            }
            // A keep-alive line has no field, only ": keep-alive".
            _ => {}
        }
        Ok(())
    }
}

/// How much came within this second.
pub(crate) struct Pace {
    began: Instant,
    events: u32,
    bytes: usize,
    most_events: u32,
    most_bytes: usize,
}

impl Pace {
    /// A second of a stream may not bring more bytes than one answer may have.
    pub fn new(limits: &Limits) -> Self {
        Self {
            began: Instant::now(),
            events: 0,
            bytes: 0,
            most_events: limits.events_per_second,
            most_bytes: limits.answer_bytes,
        }
    }

    pub fn count(&mut self, events: u32, bytes: usize) -> Result<(), Broke> {
        if self.began.elapsed() >= Duration::from_secs(1) {
            (self.began, self.events, self.bytes) = (Instant::now(), 0, 0);
        }
        self.events += events;
        self.bytes += bytes;
        if self.events > self.most_events || self.bytes > self.most_bytes {
            return Err(Broke::TooMuch);
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn split(pieces: &[&[u8]], most: usize) -> Result<Vec<Event>, Broke> {
        let (mut splitter, mut got) = (Splitter::new(most), vec![]);
        for piece in pieces {
            splitter.feed(piece, |e| {
                got.push(e);
                Ok(())
            })?;
        }
        Ok(got)
    }

    #[test]
    fn events_are_the_same_however_the_bytes_are_cut() {
        let text = ": keep-alive\n\nid: 7\ndata: {\"a\":\"h\u{e9}\u{1f642}\"}\n\nid: 8\r\ndata: 1\r\ndata: 2\r\n\r\nevent: x\nid: no\ndata:3\n\n".as_bytes();
        let event = |id, data: &str| Event {
            id,
            data: data.into(),
        };
        let wanted = vec![
            event(Some(7), "{\"a\":\"h\u{e9}\u{1f642}\"}"),
            event(Some(8), "1\n2"),
            event(None, "3"),
        ];
        for a in 0..=text.len() {
            for b in a..=text.len() {
                let got = split(&[&text[..a], &text[a..b], &text[b..]], 1024).unwrap();
                assert_eq!(got, wanted, "cut at {a} and {b}");
            }
        }
        let single: Vec<&[u8]> = text.chunks(1).collect();
        assert_eq!(split(&single, 1024).unwrap(), wanted);
    }

    #[test]
    fn an_endless_line_an_endless_event_and_broken_text_end_it() {
        let line = vec![b'x'; 600];
        assert_eq!(split(&[b"data: ", &line, &line], 1024), Err(Broke::TooMuch));
        let lines = b"data: 0123456789\n".repeat(100);
        assert_eq!(split(&[&lines], 1024), Err(Broke::TooMuch));
        let whole = [&b"data: "[..], &line, &line, b"\n\n"].concat();
        assert_eq!(split(&[&whole], 1024), Err(Broke::TooMuch));
        assert_eq!(split(&[b"data: \xff\n\n"], 1024), Err(Broke::Nonsense));
    }

    #[test]
    fn too_many_events_or_bytes_in_a_second_end_it() {
        let limits = Limits::default();
        let mut pace = Pace::new(&limits);
        pace.count(5_000, 0).unwrap();
        assert_eq!(pace.count(1, 0), Err(Broke::TooMuch));
        let mut pace = Pace::new(&limits);
        pace.count(1, limits.answer_bytes).unwrap();
        assert_eq!(pace.count(0, 1), Err(Broke::TooMuch));
    }
}
