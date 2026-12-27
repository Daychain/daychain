// What the command writes and how it looks: a few quiet styles, lines that fit
// the window, and no control characters from anybody else.

import { randomInt } from "node:crypto"
import type { ReadStream, WriteStream } from "node:tty"
import { HIDDEN } from "../../factory/src/text"

export type Look = {
  /** Colours and weights. */
  colour: boolean
  /** Questions as plain lines, for a screen reader and for a terminal that cannot move its cursor. */
  plain: boolean
}

const styles = { bold: [1, 22], dim: [2, 22], green: [32, 39], yellow: [33, 39], red: [31, 39] } as const
type Style = keyof typeof styles
export const bold = (text: string): string => paint("bold", text)
export const dim = (text: string): string => paint("dim", text)
export const green = (text: string): string => paint("green", text)
export const yellow = (text: string): string => paint("yellow", text)
export const red = (text: string): string => paint("red", text)
/** A number that no file can know. A style without it did not come from this program, so it is text. */
const mark = randomInt(100_000_000, 1_000_000_000)
const paint = (style: Style, text: string): string => `\x1b[${mark};${styles[style][0]}m${text}\x1b[${mark};${styles[style][1]}m`

const ours = new RegExp(`\\x1b\\[${mark};(\\d+)m`, "g"), unseen = new RegExp(`${HIDDEN.source}|[\\u2028\\u2029]`, "gu")
/** Everything that could move the cursor, hide text or turn it around is written out instead. */
export function visible(text: string): string {
  return text.replace(/\r\n?/g, "\n").replaceAll("\t", "  ").replace(unseen, (character, at: number) => {
    ours.lastIndex = at
    return character === "\x1b" && ours.exec(text)?.index === at ? character : `<U+${character.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}>`
  })
}

/** What stands before the words of a point, of a choice ("1  careful    ") or of an event ("12:04  "). */
const LEADS = /^(?:- |\d\d:\d\d {2}|\d{1,2} {2}(?:\S+(?: \S+)* {2,}(?=\S))?)/
/** A command at the end of a sentence, after a colon. */
const COMMAND = /: (daychain (?:[^".]|"[^"]*"|\.(?=\S))*\.?)$/
/** Text is easier to read when a wide window does not stretch it. */
const widest = 92

export type Terminal = {
  look: Look
  /** Somebody is there to answer. */
  interactive: boolean
  stdin: ReadStream
  stdout: WriteStream
  /** Columns to write in. */
  width(): number
  /** One paragraph. `indent` also holds for the lines it is broken into. */
  say(text?: string, indent?: number): void
  /** The same, for errors: it goes to standard error. */
  complain(text: string, indent?: number): void
  /** The lines of a paragraph as they will stand in the window. */
  fold(text: string, indent?: number): string[]
  /** With the styles as the window takes them, or without them when there is no colour. */
  shade(line: string): string
}

export function createTerminal(streams: { stdin: ReadStream; stdout: WriteStream; stderr: WriteStream }, look: Look, interactive: boolean): Terminal {
  const { stdin, stdout, stderr } = streams
  // Without a window, lines are left whole: another program or a file gets them.
  const width = (out = stdout): number => (out.isTTY ? Math.max(20, Math.min(widest, (out.columns || 80) - 1)) : Infinity)
  const shade = (line: string): string => line.replace(ours, look.colour ? "\x1b[$1m" : "")
  const fold = (text: string, indent = 0, columns = width()): string[] =>
    shade(visible(text)).split("\n").flatMap(line => {
      const lead = " ".repeat(indent + /^ */.exec(line)![0].length)
      // The second line of a point stands under its words and not under its mark, its number or its time.
      const text = line.trimStart(), bare = Bun.stripANSI(text), begins = LEADS.exec(bare)?.[0].length ?? 0, hang = begins <= columns / 3 ? begins : 0, plain = bare === text
      const head = plain ? text.slice(0, hang) : "", words = text.slice(head.length), command = plain ? COMMAND.exec(words)?.[1] : undefined
      const wrap = (text: string, less: number): string[] => (columns === Infinity ? text : Bun.wrapAnsi(text, Math.max(10, columns - lead.length - less), { hard: true })).split("\n")
      const parts = wrap(words, hang)
      // A command at the end that would be broken gets a line of its own, so that it can be copied as it is.
      const whole = command && !parts.some(part => part.includes(command)) ? [...wrap(words.slice(0, -command.length).trimEnd(), hang), ...wrap(command, hang + 2).map(part => `  ${part}`)] : parts
      return whole.map((part, i) => (part || (!i && head) ? lead + (i ? " ".repeat(hang) : head) + part : ""))
    })
  return {
    look, interactive, stdin, stdout, width, fold, shade,
    say: (text = "", indent = 2) => void stdout.write(`${fold(text, look.plain ? 0 : indent).join("\n")}\n`),
    complain: (text, indent = 2) => void stderr.write(`${fold(text, look.plain ? 0 : indent, width(stderr)).join("\n")}\n`),
  }
}
