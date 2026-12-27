// Many byte streams over one pipe. The form of a frame is in contract.ts, under "The bridge".

import { BRIDGE_FRAME as FRAME } from "../contract"

const HEAD = 9

export function frame(kind: number, channel: number, bytes: Uint8Array = new Uint8Array()): Buffer {
  const out = Buffer.allocUnsafe(HEAD + bytes.length)
  out[0] = kind
  out.writeUInt32BE(channel, 1)
  out.writeUInt32BE(bytes.length, 5)
  out.set(bytes, HEAD)
  return out
}

/** Takes the pipe in any pieces and calls `on` once for each whole frame. Throws at the first bytes that are not one. */
export function readFrames(on: (kind: number, channel: number, bytes: Buffer) => void): (piece: Uint8Array) => void {
  let held: Buffer = Buffer.alloc(0)
  return (piece) => {
    held = held.length ? Buffer.concat([held, piece]) : Buffer.from(piece.buffer, piece.byteOffset, piece.byteLength)
    let at = 0
    while (held.length - at >= HEAD) {
      const kind = held[at]!, channel = held.readUInt32BE(at + 1), length = held.readUInt32BE(at + 5)
      const known = kind >= FRAME.open && kind <= FRAME.gone
      if (!known || channel === 0 || length > FRAME.mostBytes || (length > 0 && kind !== FRAME.data)) throw new Error("These bytes are not a frame.")
      if (held.length - at < HEAD + length) break
      on(kind, channel, held.subarray(at + HEAD, at + HEAD + length))
      at += HEAD + length
    }
    held = held.subarray(at)
  }
}
