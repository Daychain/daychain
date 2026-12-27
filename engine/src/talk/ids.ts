// Ids in the way the service makes them: a letter, and 26 signs of which the first ten are the time, so that they sort by it.

const SIGNS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"

export function newId(letter: "t" | "m" | "x", at = Date.now()): string {
  let time = at, head = ""
  for (let n = 0; n < 10; n++) { head = SIGNS[time % 32]! + head; time = Math.floor(time / 32) }
  return `${letter}_${head}${[...crypto.getRandomValues(new Uint8Array(16))].map(byte => SIGNS[byte % 32]).join("")}`
}
