// SHA-1, piece by piece. Git names everything by it. The browser has one of its own, but only where the address is safe
// (https, or this computer) and only for a text that is there as a whole. A pack of a hundred megabytes is neither.

export function sha1() {
  const state = new Int32Array([0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476, 0xc3d2e1f0 | 0])
  const words = new Int32Array(80)
  const rest = new Uint8Array(64)
  let held = 0
  let length = 0

  function block(from: Uint8Array, at: number): void {
    for (let i = 0; i < 16; i++) words[i] = (from[at + i * 4]! << 24) | (from[at + i * 4 + 1]! << 16) | (from[at + i * 4 + 2]! << 8) | from[at + i * 4 + 3]!
    for (let i = 16; i < 80; i++) {
      const x = words[i - 3]! ^ words[i - 8]! ^ words[i - 14]! ^ words[i - 16]!
      words[i] = (x << 1) | (x >>> 31)
    }
    let [a, b, c, d, e] = state as unknown as [number, number, number, number, number]
    for (let i = 0; i < 80; i++) {
      const mix = i < 20 ? ((b & c) | (~b & d)) + 0x5a827999 : i < 40 ? (b ^ c ^ d) + 0x6ed9eba1 : i < 60 ? ((b & c) | (b & d) | (c & d)) + 0x8f1bbcdc : (b ^ c ^ d) + 0xca62c1d6
      const next = (((a << 5) | (a >>> 27)) + mix + e + words[i]!) | 0
      e = d
      d = c
      c = (b << 30) | (b >>> 2)
      b = a
      a = next
    }
    state[0] = state[0]! + a
    state[1] = state[1]! + b
    state[2] = state[2]! + c
    state[3] = state[3]! + d
    state[4] = state[4]! + e
  }

  return {
    add(bytes: Uint8Array): void {
      length += bytes.length
      let at = 0
      if (held) {
        at = Math.min(64 - held, bytes.length)
        rest.set(bytes.subarray(0, at), held)
        held += at
        if (held < 64) return
        block(rest, 0)
        held = 0
      }
      for (; at + 64 <= bytes.length; at += 64) block(bytes, at)
      rest.set(bytes.subarray(at))
      held = bytes.length - at
    },
    end(): Uint8Array {
      const tail = new Uint8Array(held < 56 ? 64 : 128)
      tail.set(rest.subarray(0, held))
      tail[held] = 0x80
      const view = new DataView(tail.buffer)
      view.setUint32(tail.length - 8, Math.floor(length / 0x20000000))
      view.setUint32(tail.length - 4, (length << 3) >>> 0)
      for (let at = 0; at < tail.length; at += 64) block(tail, at)
      const sum = new Uint8Array(20)
      const out = new DataView(sum.buffer)
      state.forEach((word, i) => out.setInt32(i * 4, word))
      return sum
    },
  }
}

export const hex = (bytes: Uint8Array): string => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")
