//! What is accepted from one factory. Past a limit that factory is disconnected, and only that one.

use std::time::Duration;

/// `LIMITS` of the contract, and the few times that are this library's own. Tests shorten them; the app uses the default.
#[derive(Clone, Debug)]
pub struct Limits {
    pub answer_bytes: usize,
    pub event_bytes: usize,
    pub events_per_second: u32,
    pub open_calls: usize,
    /// To the door. Over SSH: from starting ssh to the bridge's first line, at the first try.
    pub connect: Duration,
    /// A line that needed longer gets twice the time at the next try, up to this. Somebody may have to approve the use of a key first.
    pub longest_connect: Duration,
    /// Without a new byte.
    pub read: Duration,
    pub write: Duration,
    /// In all.
    pub answer: Duration,
    pub transfer_silent: Duration,
    pub transfer_bytes: u64,
    /// Without a sign of life the connection is lost.
    pub silent: Duration,

    /// Without a sign of life it is called slow: one missed keep-alive.
    pub slow: Duration,
    /// How long events are gathered before they go to the screens.
    pub gather: Duration,
    /// The first wait before trying again. It doubles up to `longest_wait`.
    pub first_wait: Duration,
    pub longest_wait: Duration,
    /// How long a line gets after waking to show that it still works, or to finish connecting.
    pub check: Duration,
    /// A connection that held this long was a good one: waits are short again, and the factory on this computer may be started again.
    pub steady: Duration,
    /// How often a stopped connection is looked at again, when what stopped it can go away on the other side.
    pub recheck: Duration,
}

impl Default for Limits {
    fn default() -> Self {
        let ms = Duration::from_millis;
        Self {
            answer_bytes: 32 * 1024 * 1024,
            event_bytes: 4 * 1024 * 1024,
            events_per_second: 5_000,
            open_calls: 32,
            connect: ms(10_000),
            longest_connect: ms(60_000),
            read: ms(15_000),
            write: ms(30_000),
            answer: ms(120_000),
            transfer_silent: ms(60_000),
            transfer_bytes: 2 * 1024 * 1024 * 1024,
            silent: ms(45_000),
            slow: ms(25_000),
            gather: ms(16),
            first_wait: ms(500),
            longest_wait: ms(60_000),
            check: ms(5_000),
            steady: ms(30_000),
            recheck: ms(300_000),
        }
    }
}
