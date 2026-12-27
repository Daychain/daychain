//! The channels of one bridge. Each one reads and writes like a connection of its own.
//!
//! There is no brake per channel on the way in, because one that is not read would hold up all others. What came in and was not read
//! yet is counted instead, and a channel that holds too much ends the whole line. On the way out a writer waits when the pipe is full.

use bytes::{Buf, Bytes, BytesMut};
use std::{
    collections::HashMap,
    io,
    pin::Pin,
    sync::{
        atomic::{AtomicU32, AtomicUsize, Ordering::Relaxed},
        Arc, Mutex,
    },
    task::{Context, Poll, Waker},
};
use tokio::{
    io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt, ReadBuf},
    sync::{mpsc, Notify},
};

use crate::frames::{self, Kind, MOST};

/// When this much waits to go out, writers wait too.
const FULL: usize = 256 * 1024;

pub(crate) enum Stop {
    /// The other side closed the pipe.
    Closed,
    /// It sent bytes that are no frame.
    NotAFrame,
    TooMuch,
}

enum In {
    Bytes(Bytes),
    End,
}

struct Way {
    to: mpsc::UnboundedSender<In>,
    unread: Arc<AtomicUsize>,
}

#[derive(Default)]
struct Out {
    bytes: BytesMut,
    waiting: Vec<Waker>,
    closed: bool,
}

#[derive(Default)]
pub(crate) struct Channels {
    ways: Mutex<HashMap<u32, Way>>,
    used: AtomicU32,
    out: Mutex<Out>,
    more: Notify,
    /// Rings when something was read, or a channel closed.
    room: Notify,
}

impl Channels {
    pub fn open(self: &Arc<Self>) -> io::Result<Channel> {
        let id = self.used.fetch_add(1, Relaxed) + 1;
        let (to, from) = mpsc::unbounded_channel();
        let unread = Arc::<AtomicUsize>::default();
        let way = Way {
            to,
            unread: unread.clone(),
        };
        self.ways.lock().unwrap().insert(id, way);
        let channel = Channel {
            id,
            all: self.clone(),
            from,
            unread,
            left: Bytes::new(),
            ended: Ended::default(),
        };
        if !self.push(Kind::Open, id, &[]) {
            return Err(io::ErrorKind::BrokenPipe.into());
        }
        Ok(channel)
    }

    /// False once the pipe is closed.
    fn push(&self, kind: Kind, id: u32, bytes: &[u8]) -> bool {
        let mut out = self.out.lock().unwrap();
        if out.closed {
            return false;
        }
        frames::write(&mut out.bytes, kind, id, bytes);
        drop(out);
        self.more.notify_one();
        true
    }

    /// Carries everything out. Ends when the pipe does.
    pub async fn write_to(&self, mut pipe: impl AsyncWrite + Unpin) {
        loop {
            let (bytes, waiting) = {
                let mut out = self.out.lock().unwrap();
                (out.bytes.split(), std::mem::take(&mut out.waiting))
            };
            waiting.into_iter().for_each(Waker::wake);
            if bytes.is_empty() {
                self.more.notified().await;
            } else if pipe.write_all(&bytes).await.is_err() || pipe.flush().await.is_err() {
                return;
            }
        }
    }

    /// Hands out everything that comes in. `held` is what came after the bridge's first line. With `waits`, a channel that is not read
    /// holds up the pipe instead of ending it.
    pub async fn read_from(
        &self,
        mut pipe: impl AsyncRead + Unpin,
        mut held: BytesMut,
        most_unread: usize,
        waits: bool,
    ) -> Stop {
        loop {
            loop {
                match frames::read(&mut held) {
                    Ok(Some(frame)) => {
                        let channel = frame.channel;
                        let unread = self.hand_out(frame);
                        if waits {
                            while self.unread(channel) > FULL {
                                self.room.notified().await;
                            }
                        } else if unread > most_unread {
                            return Stop::TooMuch;
                        }
                    }
                    Ok(None) => break,
                    Err(_) => return Stop::NotAFrame,
                }
            }
            held.reserve(MOST);
            match pipe.read_buf(&mut held).await {
                Ok(0) | Err(_) => return Stop::Closed,
                Ok(_) => {}
            }
        }
    }

    fn unread(&self, channel: u32) -> usize {
        let ways = self.ways.lock().unwrap();
        ways.get(&channel).map_or(0, |way| way.unread.load(Relaxed))
    }

    /// Returns how much of this channel waits to be read now.
    fn hand_out(&self, frame: frames::Frame) -> usize {
        let mut ways = self.ways.lock().unwrap();
        // What still comes for a channel that is over was on its way.
        let Some(way) = ways.get(&frame.channel) else {
            return 0;
        };
        match frame.kind {
            // Nothing to read, so nothing to keep: they would not count and could fill the memory.
            Kind::Data if frame.bytes.is_empty() => {}
            Kind::Data => {
                let length = frame.bytes.len();
                let before = way.unread.fetch_add(length, Relaxed);
                let _ = way.to.send(In::Bytes(frame.bytes));
                return before + length;
            }
            Kind::End => {
                let _ = way.to.send(In::End);
            }
            // Only the app opens channels. A bridge that sends `open` for one of ours is out of step.
            Kind::Gone | Kind::Open => {
                ways.remove(&frame.channel);
            }
        }
        0
    }

    /// The pipe is gone, and so is every channel in it.
    pub fn close(&self) {
        let waiting = {
            let mut out = self.out.lock().unwrap();
            out.closed = true;
            std::mem::take(&mut out.waiting)
        };
        waiting.into_iter().for_each(Waker::wake);
        self.ways.lock().unwrap().clear();
    }
}

#[derive(Default)]
struct Ended {
    here: bool,
    there: bool,
}

pub(crate) struct Channel {
    id: u32,
    all: Arc<Channels>,
    from: mpsc::UnboundedReceiver<In>,
    unread: Arc<AtomicUsize>,
    left: Bytes,
    ended: Ended,
}

impl AsyncRead for Channel {
    fn poll_read(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        into: &mut ReadBuf<'_>,
    ) -> Poll<io::Result<()>> {
        while self.left.is_empty() && !self.ended.there {
            match self.from.poll_recv(cx) {
                Poll::Ready(Some(In::Bytes(bytes))) => self.left = bytes,
                Poll::Ready(Some(In::End)) => self.ended.there = true,
                Poll::Ready(None) => {
                    return Poll::Ready(Err(io::ErrorKind::ConnectionReset.into()))
                }
                Poll::Pending => return Poll::Pending,
            }
        }
        let length = self.left.len().min(into.remaining());
        into.put_slice(&self.left[..length]);
        self.left.advance(length);
        self.unread.fetch_sub(length, Relaxed);
        self.all.room.notify_one();
        Poll::Ready(Ok(()))
    }
}

impl AsyncWrite for Channel {
    fn poll_write(
        self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        bytes: &[u8],
    ) -> Poll<io::Result<usize>> {
        let mut out = self.all.out.lock().unwrap();
        if out.closed || self.ended.here {
            return Poll::Ready(Err(io::ErrorKind::BrokenPipe.into()));
        }
        if out.bytes.len() >= FULL {
            out.waiting.push(cx.waker().clone());
            return Poll::Pending;
        }
        let now = &bytes[..bytes.len().min(MOST)];
        if !now.is_empty() {
            frames::write(&mut out.bytes, Kind::Data, self.id, now);
            drop(out);
            self.all.more.notify_one();
        }
        Poll::Ready(Ok(now.len()))
    }

    fn poll_flush(self: Pin<&mut Self>, _: &mut Context<'_>) -> Poll<io::Result<()>> {
        Poll::Ready(Ok(()))
    }

    /// The HTTP client does this once the whole answer has come. Sooner, the service would drop the call without answering.
    fn poll_shutdown(mut self: Pin<&mut Self>, _: &mut Context<'_>) -> Poll<io::Result<()>> {
        if !self.ended.here {
            self.ended.here = true;
            self.all.push(Kind::End, self.id, &[]);
        }
        Poll::Ready(Ok(()))
    }
}

impl Drop for Channel {
    fn drop(&mut self) {
        // Still in the list: the other side did not break it off.
        let known = self.all.ways.lock().unwrap().remove(&self.id).is_some();
        self.all.room.notify_one();
        if known && !(self.ended.here && self.ended.there) {
            self.all.push(Kind::Gone, self.id, &[]);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// They cost the sender nine bytes each, and would never count as too much.
    #[tokio::test]
    async fn frames_without_bytes_are_not_kept() {
        let channels = Arc::<Channels>::default();
        let channel = channels.open().unwrap();
        let mut sent = BytesMut::new();
        for _ in 0..1_000 {
            frames::write(&mut sent, Kind::Data, channel.id, &[]);
        }
        frames::write(&mut sent, Kind::Data, channel.id, b"x");
        channels
            .read_from(&sent[..], BytesMut::new(), 1, false)
            .await;
        assert_eq!(channel.from.len(), 1);
    }
}
