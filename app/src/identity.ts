// Generated identity: no photographs, no emoji, no outside images.

/** A small, stable number for a text (FNV-1a). */
export function hash(text: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

// A short fixed set, spread around the wheel and away from plain blue. Chroma is set in CSS.
export const HUES = [25, 55, 95, 135, 170, 200, 305, 345] as const

/**
 * The hue of a tile. An agent seat ("worker-3") steps through the set by seat number, so
 * neighbours in one role never look alike. Anything else is placed by its name.
 */
export function hueOf(seed: string): number {
  const seat = /^(.+)-([1-9]\d*)$/.exec(seed)
  const index = seat ? hash(seat[1]!) + Number(seat[2]) - 1 : hash(seed)
  return HUES[index % HUES.length]!
}

/**
 * A 3 by 3 pattern for a symbol tile, mirrored left to right, read row by row.
 * Between three and seven cells are filled so every symbol has a shape.
 */
export function symbolCells(name: string): boolean[] {
  let bits = hash(name)
  const half: boolean[] = []
  for (let i = 0; i < 6; i++) {
    half.push((bits & 1) === 1)
    bits >>>= 1
  }
  const cells = () => [0, 1, 2].flatMap((row) => [half[row * 2]!, half[row * 2 + 1]!, half[row * 2]!])
  const count = () => cells().filter(Boolean).length
  // Too empty or too full says nothing: flip cells in a fixed order until it reads as a shape.
  for (let i = 0; count() < 3; i++) half[(bits + i) % 6] = true
  for (let i = 0; count() > 7; i++) half[(bits + i) % 6] = false
  return cells()
}

/** The letter shown on an agent or person tile. */
export function initial(name: string): string {
  return (name.trim()[0] ?? "?").toUpperCase()
}
