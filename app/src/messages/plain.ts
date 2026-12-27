// A text of somebody else, as it may stand on the screen. Characters that nobody sees can turn a line around or hide a word
// in it: they are shown by their number. What is only quoted stands on one line and cannot end its own quotation marks.

/** Turns the direction of a text around, or takes no room at all. */
const HIDDEN = /[\u00ad\u061c\u180e\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff\u{e0000}-\u{e007f}]/u
/** Joins or parts letters. Some languages and many signs need it, and between Latin letters it only hides. */
const JOINS = /[\u200c\u200d]/
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/

export type Piece = { text: string } | { hidden: string }

const numbered = (sign: string): string => `U+${sign.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`

/** The text in pieces: what can be read, and the number of each character that cannot be seen. */
export function pieces(text: string): Piece[] {
  const all: Piece[] = []
  let read = ""
  const signs = Array.from(text)
  signs.forEach((sign, i) => {
    const joins = JOINS.test(sign) && (/^[\u0000-\u024f]?$/.test(signs[i - 1] ?? "") || /^[\u0000-\u024f]?$/.test(signs[i + 1] ?? ""))
    if (!HIDDEN.test(sign) && !CONTROL.test(sign) && !joins) return void (read += sign)
    if (read) all.push({ text: read })
    read = ""
    // The end of a line that Windows writes.
    if (sign !== "\r") all.push({ hidden: numbered(sign) })
  })
  if (read) all.push({ text: read })
  return all
}

/** The same as one string, for a title, a label and a preview. */
export const seen = (text: string): string => pieces(text).map((piece) => ("text" in piece ? piece.text : `[${piece.hidden}]`)).join("")
/** One line of it. */
export const lineOf = (text: string, most = 200): string => {
  const line = seen(text).replace(/\s+/g, " ").trim()
  return line.length > most ? `${line.slice(0, most - 1).trimEnd()}…` : line
}

/** What stands between quotation marks. Marks of its own become small ones, so that nothing after them looks as if it stood outside. */
export const quoted = (text: string, most = 160): string => lineOf(text, most).replace(/["“”„‟«»＂″〝〞]/g, "'")

/** The words without the marks of simple formatting, for one line of a message. */
export const unmarked = (text: string): string => text.replace(/```[^\n]*\n?/g, "").replace(/\*\*(.+?)\*\*/g, "$1").replace(/`([^`\n]+)`/g, "$1").replace(/^\s*[-*]\s+/gm, "")
