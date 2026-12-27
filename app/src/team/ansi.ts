// The lines of a terminal, as pieces with a colour. A terminal moves its cursor and paints with signs that are no letters:
// what they mean for the text is done here, and nothing of them reaches the page.

import { HIDDEN, keysIn } from "./plain"

export type Tone = "good" | "bad" | "warn" | "dim" | "bold"
export type Piece = { text: string; tone: Tone | null }

const ESC = "\u001b"
// Everything that begins with ESC: colours (they end in m), other orders to the terminal, titles and links, and single letters.
const ORDER = new RegExp(`${ESC}\\[([0-?]*)[ -/]*([@-~])|${ESC}[\\]PX^_][\\s\\S]*?(?:\\u0007|${ESC}\\\\|$)|${ESC}[ -/]*[0-~]|${ESC}`, "g")

/** What a number of a colour order means. Undefined: it changes nothing here. */
function toneOf(code: number): Tone | null | undefined {
  if (code === 0 || code === 22 || code === 39) return null
  if (code === 1) return "bold"
  if (code === 2 || code === 90) return "dim"
  if (code === 31 || code === 91) return "bad"
  if (code === 32 || code === 92) return "good"
  if (code === 33 || code === 93) return "warn"
  return undefined
}

/** The signs that programs put before a line when something went well or not, also when they do not paint them. */
const MARKS: Record<string, Tone> = { "$": "good", "✓": "good", "✔": "good", "✗": "bad", "✘": "bad", "✖": "bad" }

/** One line after the cursor went back in it: what was written over is gone. */
type Cell = { char: string; tone: Tone | null }
const NOTHING = /[\u0000-\u001F\u007F-\u009F\u061C\u200B\u200E\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/

export function rowsOf(text: string): Piece[][] {
  const rows: Cell[][] = [[]]
  let tone: Tone | null = null
  let column = 0
  const write = (plain: string) => {
    for (const char of plain) {
      if (char === "\n") {
        rows.push([])
        column = 0
      } else if (char === "\r") column = 0
      else if (char === "\b") column = Math.max(0, column - 1)
      else if (char === "\t") for (const end = column + 8 - (column % 8); column < end; column++) rows.at(-1)![column] = { char: " ", tone }
      else if (!NOTHING.test(char)) rows.at(-1)![column++] = { char, tone }
    }
  }
  let at = 0
  for (const order of text.matchAll(ORDER)) {
    write(text.slice(at, order.index))
    at = order.index + order[0].length
    const [, numbers = "", what] = order
    if (what === "m") {
      const codes = numbers.split(/[;:]/).map(Number)
      // 38 and 48 bring a colour of their own along, whose numbers are no orders.
      for (let i = 0; i < codes.length; i++) {
        if (codes[i] === 38 || codes[i] === 48) i += codes[i + 1] === 5 ? 2 : 4
        else tone = toneOf(codes[i]!) === undefined ? tone : toneOf(codes[i]!)!
      }
    } else if (what === "K") rows.at(-1)!.length = numbers === "2" ? 0 : Math.min(rows.at(-1)!.length, numbers === "1" ? rows.at(-1)!.length : column)
  }
  write(text.slice(at))
  return hidden(rows)
}

/** Keys are looked for in the text as it is read, not as it was sent: a colour in the middle of one hides nothing. */
function hidden(rows: Cell[][]): Piece[][] {
  const cells = rows.map((row) => Array.from(row, (cell) => cell ?? { char: " ", tone: null }))
  const lines = cells.map((row) => row.map(({ char }) => char).join(""))
  const keys = keysIn(lines.join("\n"))
  let start = 0
  return cells.map((row, i) => {
    const pieces: Piece[] = []
    const add = (text: string, tone: Tone | null) => {
      const last = pieces.at(-1)
      if (last && last.tone === tone) last.text += text
      else if (text) pieces.push({ text, tone })
    }
    let at = start
    const mark = lines[i]!.search(/\S/)
    for (const [j, { char, tone }] of row.entries()) {
      const key = keys.find(([from, to]) => from < at + char.length && at < to)
      if (!key) add(char, tone ?? (at - start === mark && (row[j + 1]?.char ?? " ") === " " ? (MARKS[char] ?? null) : null))
      // A key over several lines is said once, where it begins.
      else if (key[0] >= at) add(HIDDEN, "dim")
      at += char.length
    }
    start += lines[i]!.length + 1
    return pieces
  })
}
