//! Many byte streams over one pipe. A frame is: kind (1 byte), channel (4), length (4), then that many bytes. The high byte comes first.

use bytes::{Buf, BufMut, Bytes, BytesMut};

/// The most bytes in one frame.
pub const MOST: usize = 64 * 1024;
const HEAD: usize = 9;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Open = 1,
    Data = 2,
    /// No more bytes from this side.
    End = 3,
    /// Broken off.
    Gone = 4,
}

#[derive(Debug, PartialEq, Eq)]
pub struct Frame {
    pub kind: Kind,
    pub channel: u32,
    pub bytes: Bytes,
}

#[derive(Debug, PartialEq, Eq)]
pub struct NotAFrame;

/// Adds one frame. `bytes` is at most `MOST` long, and empty except for `Data`.
pub fn write(to: &mut BytesMut, kind: Kind, channel: u32, bytes: &[u8]) {
    debug_assert!(channel > 0 && bytes.len() <= if kind == Kind::Data { MOST } else { 0 });
    to.reserve(HEAD + bytes.len());
    to.put_u8(kind as u8);
    to.put_u32(channel);
    to.put_u32(bytes.len() as u32);
    to.put_slice(bytes);
}

/// Takes the first whole frame out of what came in. `None`: more bytes are needed.
pub fn read(from: &mut BytesMut) -> Result<Option<Frame>, NotAFrame> {
    let Some(mut head) = from.get(..HEAD) else {
        return Ok(None);
    };
    let kind = match head.get_u8() {
        1 => Kind::Open,
        2 => Kind::Data,
        3 => Kind::End,
        4 => Kind::Gone,
        _ => return Err(NotAFrame),
    };
    let (channel, length) = (head.get_u32(), head.get_u32() as usize);
    if channel == 0 || length > if kind == Kind::Data { MOST } else { 0 } {
        return Err(NotAFrame);
    }
    if from.len() < HEAD + length {
        return Ok(None);
    }
    from.advance(HEAD);
    Ok(Some(Frame {
        kind,
        channel,
        bytes: from.split_to(length).freeze(),
    }))
}
