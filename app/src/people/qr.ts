// An address as a picture that a camera reads: a QR code after ISO/IEC 18004, for bytes, with the middle correction (M),
// up to version 20 (666 bytes). A link of an invite has about 200. The app takes no package for it, and nothing leaves this window.
// It follows Project Nayuki's QR Code generator library (MIT): https://www.nayuki.io/page/qr-code-generator-library
// Copyright (c) Project Nayuki. The licence text is in NOTICE.

/** For each version from 1: how many bytes of correction a block has, and how many blocks there are. */
const FIX = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26]
const BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16]

/** All bytes that fit in a version, the ones of the correction too. */
function room(version: number): number {
  let bits = (16 * version + 128) * version + 64
  if (version >= 2) {
    const marks = Math.floor(version / 7) + 2
    bits -= (25 * marks - 10) * marks - 55
    if (version >= 7) bits -= 36
  }
  return Math.floor(bits / 8)
}

/** Multiplies in the field of 256 numbers that the correction counts in. */
function times(a: number, b: number): number {
  let out = 0
  for (let i = 7; i >= 0; i--) out = (out << 1) ^ ((out >>> 7) * 0x11d) ^ (((b >>> i) & 1) * a)
  return out
}
function divisorOf(degree: number): number[] {
  const out = [...Array<number>(degree - 1).fill(0), 1]
  for (let i = 0, root = 1; i < degree; i++, root = times(root, 2)) for (let j = 0; j < degree; j++) out[j] = times(out[j]!, root) ^ (out[j + 1] ?? 0)
  return out
}
function restOf(data: readonly number[], divisor: readonly number[]): number[] {
  const out = divisor.map(() => 0)
  for (const byte of data) {
    const factor = byte ^ out.shift()!
    out.push(0)
    divisor.forEach((each, i) => (out[i]! ^= times(each, factor)))
  }
  return out
}

/** The bytes in the order in which they are drawn: cut into blocks, each with its correction, and then taken in turns. */
function bytesOf(text: string): { version: number; bytes: number[] } | null {
  const data = [...new TextEncoder().encode(text)]
  const fits = (at: number): boolean => 4 + (at < 10 ? 8 : 16) + data.length * 8 <= (room(at) - FIX[at - 1]! * BLOCKS[at - 1]!) * 8
  const version = FIX.findIndex((_, i) => fits(i + 1)) + 1
  if (!version) return null
  const fix = FIX[version - 1]!
  const blocks = BLOCKS[version - 1]!
  const most = room(version) - fix * blocks
  const bits: number[] = []
  const put = (value: number, count: number): void => {
    for (let i = count - 1; i >= 0; i--) bits.push((value >>> i) & 1)
  }
  put(4, 4)
  put(data.length, version < 10 ? 8 : 16)
  for (const byte of data) put(byte, 8)
  put(0, Math.min(4, most * 8 - bits.length))
  put(0, (8 - (bits.length % 8)) % 8)
  for (let pad = 0xec; bits.length < most * 8; pad ^= 0xec ^ 0x11) put(pad, 8)
  const words = Array.from({ length: most }, (_, i) => bits.slice(i * 8, i * 8 + 8).reduce((sum, bit) => (sum << 1) | bit, 0))

  const short = Math.floor(room(version) / blocks) - fix
  const shorts = blocks - (room(version) % blocks)
  const divisor = divisorOf(fix)
  const parts: { data: number[]; fix: number[] }[] = []
  for (let i = 0, at = 0; i < blocks; i++) {
    const part = words.slice(at, (at += short + (i < shorts ? 0 : 1)))
    parts.push({ data: part, fix: restOf(part, divisor) })
  }
  const bytes: number[] = []
  for (let i = 0; i <= short; i++) for (const part of parts) if (i < part.data.length) bytes.push(part.data[i]!)
  for (let i = 0; i < fix; i++) for (const part of parts) bytes.push(part.fix[i]!)
  return { version, bytes }
}

const MASKS: readonly ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
]

/** How hard a picture is to read: long runs, full squares, what looks like a corner, and too much of one colour. */
function badness(cells: readonly boolean[][]): number {
  const size = cells.length
  const lines = [...cells, ...cells.map((_, x) => cells.map((row) => row[x]!))]
  let bad = 0
  for (const line of lines) {
    for (let i = 0, run = 1; i < size; i++, run++) {
      if (line[i] === line[i + 1]) continue
      if (run >= 5) bad += run - 2
      run = 0
    }
    const text = line.map((dark) => (dark ? "1" : "0")).join("")
    for (const corner of ["10111010000", "00001011101"]) for (let at = text.indexOf(corner); at >= 0; at = text.indexOf(corner, at + 1)) bad += 40
  }
  let dark = 0
  cells.forEach((row, y) =>
    row.forEach((cell, x) => {
      if (cell) dark++
      if (x + 1 < size && y + 1 < size && cell === row[x + 1] && cell === cells[y + 1]![x] && cell === cells[y + 1]![x + 1]) bad += 3
    }),
  )
  return bad + Math.floor(Math.abs((dark * 20) / (size * size) - 10)) * 10
}

/** The picture as rows of dark and light, without the empty edge that it needs around it. Null: the text is too long. */
export function qrOf(text: string): boolean[][] | null {
  const made = bytesOf(text)
  if (!made) return null
  const { version, bytes } = made
  const size = version * 4 + 17
  const cells = Array.from({ length: size }, () => Array<boolean>(size).fill(false))
  const fixed = Array.from({ length: size }, () => Array<boolean>(size).fill(false))
  const set = (x: number, y: number, dark: boolean): void => {
    if (x < 0 || y < 0 || x >= size || y >= size) return
    cells[y]![x] = dark
    fixed[y]![x] = true
  }

  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0)
    set(i, 6, i % 2 === 0)
  }
  // The three corners by which a camera finds it.
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]] as const)
    for (let y = -4; y <= 4; y++)
      for (let x = -4; x <= 4; x++) {
        const far = Math.max(Math.abs(x), Math.abs(y))
        set(cx + x, cy + y, far !== 2 && far !== 4)
      }
  if (version > 1) {
    const count = Math.floor(version / 7) + 2
    const step = Math.ceil((version * 4 + 4) / (count * 2 - 2)) * 2
    const at = [6, ...Array.from({ length: count - 1 }, (_, i) => size - 7 - (count - 2 - i) * step)]
    at.forEach((cx, i) =>
      at.forEach((cy, j) => {
        if ((i === 0 && j === 0) || (i === 0 && j === count - 1) || (i === count - 1 && j === 0)) return
        for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) set(cx + x, cy + y, Math.max(Math.abs(x), Math.abs(y)) !== 1)
      }),
    )
  }
  const format = (mask: number): void => {
    // M is 00, so the mask alone stands in front of its own correction.
    let rest = mask
    for (let i = 0; i < 10; i++) rest = (rest << 1) ^ ((rest >>> 9) * 0x537)
    const bits = ((mask << 10) | rest) ^ 0x5412
    const bit = (i: number): boolean => ((bits >>> i) & 1) === 1
    for (let i = 0; i <= 5; i++) set(8, i, bit(i))
    set(8, 7, bit(6))
    set(8, 8, bit(7))
    set(7, 8, bit(8))
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i))
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i))
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i))
    set(8, size - 8, true)
  }
  format(0)
  if (version >= 7) {
    let rest = version
    for (let i = 0; i < 12; i++) rest = (rest << 1) ^ ((rest >>> 11) * 0x1f25)
    const bits = (version << 12) | rest
    for (let i = 0; i < 18; i++) {
      const dark = ((bits >>> i) & 1) === 1
      set(size - 11 + (i % 3), Math.floor(i / 3), dark)
      set(Math.floor(i / 3), size - 11 + (i % 3), dark)
    }
  }

  // The bytes go up and down in pairs of columns, from the right.
  let i = 0
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    for (let down = 0; down < size; down++)
      for (let j = 0; j < 2; j++) {
        const x = right - j
        const y = ((right + 1) & 2) === 0 ? size - 1 - down : down
        if (fixed[y]![x] || i >= bytes.length * 8) continue
        cells[y]![x] = ((bytes[i >>> 3]! >>> (7 - (i & 7))) & 1) === 1
        i++
      }
  }
  const under = cells.map((row) => [...row])
  let best: { bad: number; cells: boolean[][] } | null = null
  MASKS.forEach((mask, number) => {
    format(number)
    const masked = cells.map((row, y) => row.map((dark, x) => (fixed[y]![x] ? dark : under[y]![x]! !== mask(x, y))))
    const bad = badness(masked)
    if (!best || bad < best.bad) best = { bad, cells: masked }
  })
  return best!.cells
}

/** The same as one path, in units of one cell. */
export const pathOf = (cells: readonly boolean[][]): string => cells.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : []))).join("")
