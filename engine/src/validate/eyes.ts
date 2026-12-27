// Whether pictures reach the model. A program may leave them out and a model
// may not be able to read them, and neither has to say so. So it is tried, with
// a picture of letters that were picked a moment ago. The model is told that they
// are no word, because a model that expects one reads LRRAY as READY.

import { randomInt } from "node:crypto"
import { crc32, deflateSync } from "node:zlib"
import { fault, s } from "../tools/schema.ts"
import type { TesterEnd, TesterSession } from "./tester.ts"

/** A model that can see may still misread a letter once. */
const tries = 2
const letters = 5

/** `blind` says why the model gets nothing from a picture, or is null when it read the letters. */
export type Eyes = { blind: string | null } | { outage: string }

type Ask = (about: Pick<TesterSession, "system" | "brief" | "tools" | "over">) => Promise<TesterEnd>

export async function tryEyes(ask: Ask): Promise<Eyes> {
  let blind = ""
  let cut: string | null = null
  for (let turn = 0; turn < tries; turn++) {
    const { word, shown, said, end } = await askLetters(ask, true)
    if (read(said, word)) return { blind: null }
    // Nothing was tried yet when it never got as far as the picture.
    if (!shown && end.why !== "final") return { outage: end.detail }
    blind = said === null ? `Shown a picture with letters on it, it gave no answer. ${end.detail}`.trim() : `Asked to read random letters from a picture, it answered ${JSON.stringify(said.slice(0, 60))}.`
    cut = said === null && end.why !== "final" ? end.detail : null
  }
  if (cut === null) return { blind }
  // It broke off after the picture. Either it cannot take one, or it does not answer at all just now, which the same question in words tells apart.
  const { word, said } = await askLetters(ask, false)
  return read(said, word) ? { blind } : { outage: cut }
}

const read = (said: string | null, word: string): boolean => said !== null && said.toUpperCase().replace(/[^A-Z]/g, "") === word

/** One session that is shown letters, as a picture or in words, and says which they are. */
async function askLetters(ask: Ask, picture: boolean): Promise<{ word: string; shown: boolean; said: string | null; end: TesterEnd }> {
  const word = Array.from({ length: letters }, () => alphabet[randomInt(alphabet.length)]).join("")
  const { promise: over, resolve } = Promise.withResolvers<string>()
  const [tool, shows] = picture ? ["show_picture", "a picture"] : ["show_letters", "a line of text"]
  let shown = false
  let said: string | null = null
  const end = await ask({
    system: `You read letters from ${shows}. If you get none, or cannot read them, you say so and never guess.`,
    brief: `Read the letters. Call ${tool} first and look at ${picture ? "the picture" : "what"} it gives you. It has ${letters} capital letters, picked at random: they are no word, and a letter can come twice. Then call tell_letters with exactly what you see from left to right, or with NONE when you see ${picture ? "no picture" : "none"}.`,
    over,
    tools: {
      tools: [
        { name: tool, description: `Shows you ${shows} with ${letters} random capital letters${picture ? " on it" : ""}.`, schema: s.object({}) },
        { name: "tell_letters", description: `Says which letters ${picture ? "are on the picture" : "you were shown"}. NONE when you see ${picture ? "no picture" : "none"}.`, schema: answer },
      ],
      async call(name, args) {
        if (said !== null) return { ok: false, text: "This is over. Nothing more can be done." }
        if (name === tool) {
          shown = true
          return picture ? { ok: true, text: "This is the picture.", image: drawLetters(word) } : { ok: true, text: `The letters are: ${[...word].join(" ")}` }
        }
        const wrong = name === "tell_letters" ? fault(answer, args) : `There is no such tool: ${name.slice(0, 100)}.`
        if (wrong !== null) return { ok: false, text: wrong }
        if (!shown) return { ok: false, text: `Call ${tool} first.` }
        said = (args as { letters: string }).letters.trim()
        resolve(said)
        return { ok: true, text: "Thank you. Reply with one word: done." }
      },
    },
  })
  return { word, shown, said, end }
}

const answer = s.object({ letters: s.text("The letters, or NONE.", 100) })

/**
 * Letters as lines from x, y to x, y, four wide and six high. Drawn like this
 * they are read as well as those of a browser. Letters of square points are not:
 * a model that read these without a fault took nearly every A for an M or an N.
 */
const strokes: Record<string, [number, number, number, number][]> = {
  A: [[0, 6, 2, 0], [2, 0, 4, 6], [0.8, 4, 3.2, 4]],
  E: [[0, 0, 0, 6], [0, 0, 4, 0], [0, 3, 3.4, 3], [0, 6, 4, 6]],
  F: [[0, 0, 0, 6], [0, 0, 4, 0], [0, 3, 3.4, 3]],
  H: [[0, 0, 0, 6], [4, 0, 4, 6], [0, 3, 4, 3]],
  K: [[0, 0, 0, 6], [4, 0, 0, 3.6], [1.4, 2.6, 4, 6]],
  L: [[0, 0, 0, 6], [0, 6, 4, 6]],
  M: [[0, 6, 0, 0], [0, 0, 2, 4], [2, 4, 4, 0], [4, 0, 4, 6]],
  N: [[0, 6, 0, 0], [0, 0, 4, 6], [4, 6, 4, 0]],
  T: [[0, 0, 4, 0], [2, 0, 2, 6]],
  X: [[0, 0, 4, 6], [4, 0, 0, 6]],
  Y: [[0, 0, 2, 3], [4, 0, 2, 3], [2, 3, 2, 6]],
  Z: [[0, 0, 4, 0], [4, 0, 0, 6], [0, 6, 4, 6]],
}
export const alphabet = Object.keys(strokes)
/** Pixels per unit. The rest is in units: the white edge, the room for a letter and half the width of a line. */
const scale = 10
const edge = 4
const pitch = 6.5
const pen = 0.5

/** Which letter, counted from zero, a column of pixels belongs to. */
export const placeOf = (x: number) => Math.max(0, Math.min(letters - 1, Math.floor((x / scale - edge + (pitch - 4) / 2) / pitch)))

/** A PNG with the letters in black on white. */
export function drawLetters(word: string): Uint8Array {
  const width = (letters * pitch - (pitch - 4) + 2 * edge) * scale
  const height = (6 + 2 * edge) * scale
  // Each row starts with the number of its filter. Zero is none.
  const rows = Buffer.alloc((width + 1) * height)
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const place = placeOf(column)
      const x = (column + 0.5) / scale - edge - place * pitch
      const y = (row + 0.5) / scale - edge
      const away = Math.min(...strokes[word[place]!]!.map((line) => distance(x, y, line)))
      rows[row * (width + 1) + 1 + column] = Math.round(255 * Math.max(0, Math.min(1, (away - pen) * scale + 0.5)))
    }
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  // Eight bits of grey for each pixel.
  header[8] = 8
  return Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), chunk("IHDR", header), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))])
}

/** From a point to the nearest point of a line. */
function distance(x: number, y: number, [fromX, fromY, toX, toY]: [number, number, number, number]): number {
  const [alongX, alongY] = [toX - fromX, toY - fromY]
  const part = Math.max(0, Math.min(1, ((x - fromX) * alongX + (y - fromY) * alongY) / (alongX ** 2 + alongY ** 2)))
  return Math.hypot(x - fromX - part * alongX, y - fromY - part * alongY)
}

function chunk(name: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(name, "latin1"), data])
  const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)]
  length.writeUInt32BE(data.length)
  sum.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, sum])
}
