// What code can say about a text for certain: how long it is, whether it is
// JSON, where two texts part. The tester asks, so it never has to count or
// guess, and it can read a text of any length one part at a time.

import { createHash } from "node:crypto"

/**
 * What was printed, or lies in a file. `content` is what was kept of it, and
 * that is all of it when `whole` is true. The rest is known of all of it:
 * `lines` counts a last one without a line end, and `ended` says whether it has one.
 */
export type Text = { content: Uint8Array; whole: boolean; bytes: number; lines: number; ended: boolean; sha256: string }

export function weighed(content: Uint8Array): Text {
  const ends = content.reduce((all, byte) => (byte === 10 ? all + 1 : all), 0)
  const ended = content.length === 0 || content.at(-1) === 10
  return { content, whole: true, bytes: content.length, lines: ends + (ended ? 0 : 1), ended, sha256: createHash("sha256").update(content).digest("hex") }
}

/** Nothing is left out, not even the mark that some programs put before a text. A cut may fall inside a character. */
export const readable = ({ content, whole }: Text): string => new TextDecoder("utf-8", { ignoreBOM: true }).decode(content, { stream: !whole })

/** With its signs for colours and movements where somebody can see them. */
export const visible = (text: string): string => text.replaceAll("\x1b", "\u241b")

function isReadable({ content, whole }: Text): boolean {
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(content, { stream: !whole })
    return true
  } catch {
    return false
  }
}

const size = (bytes: number): string => (bytes >= 1024 ** 2 ? `${Math.round(bytes / 1024 ** 2)} MB` : count(bytes, "byte"))

/** What nobody can say, because not all of a text was kept. Null when it was. */
export const leftOut = ({ content, whole, bytes }: Text): string | null =>
  whole ? null : content.length === 0 ? "It is too large to be read here." : `Only the first ${size(content.length)} of its ${count(bytes, "byte")} were kept, and nothing is known of what the rest says.`

/** So much of a text is shown at once. */
export const partLength = 6000
const mostMatches = 40
const matchLength = 300

const count = (many: number, one: string): string => `${many.toLocaleString("en-US")} ${one}${many === 1 ? "" : "s"}`

/** A last line without a line end counts, as it does for whoever looks at it. */
const linesOf = (text: string): string[] => (text === "" ? [] : (text.endsWith("\n") ? text.slice(0, -1) : text).split("\n"))

/** Says nothing in the words of the text itself, which come from the product. */
export function factsOf(text: Text): string {
  if (text.bytes === 0) return "nothing at all"
  const facts = [
    `${count(text.bytes, "byte")} in ${count(text.lines, "line")}${text.ended ? "" : ", without a line end at the end"}.`,
    leftOut(text),
    isReadable(text) ? null : "It is not all UTF-8: what is not is shown as \ufffd.",
    readable(text).startsWith("\ufeff") ? "It begins with a byte order mark, which does not show." : null,
    text.content.includes(27) ? "\u241b stands for the sign that begins a colour or a movement." : null,
    text.whole && isReadable(text) ? jsonFact(readable(text)) : null,
  ]
  return facts.filter((fact) => fact !== null).join(" ")
}

function jsonFact(text: string): string | null {
  if (!/^\s*[[{]/.test(text)) return null
  try {
    return `It is one JSON ${Array.isArray(JSON.parse(text)) ? "list" : "object"} and nothing else.`
  } catch {
    const lines = linesOf(text)
    return lines.length > 1 && lines.every(isJson) ? "It is not one JSON value: every line is one of its own." : "It begins like JSON and is not valid JSON."
  }
}

function isJson(text: string): boolean {
  try {
    JSON.parse(text)
    return true
  } catch {
    return false
  }
}

/** One part of a text, from a character on, and how to read the next one. */
export function partFrom(text: string, from: number): { shown: string; about: string } {
  if (from >= text.length) return { shown: "", about: `It has only ${count(text.length, "character")}.` }
  const to = Math.min(text.length, from + partLength)
  const line = (at: number): number => text.slice(0, at).split("\n").length
  if (from === 0 && to === text.length) return { shown: text, about: "This is all of it." }
  const next = to < text.length ? ` The next part starts at ${to}.` : " This is the last part."
  return { shown: text.slice(from, to), about: `Characters ${from} to ${to} of ${text.length}, which are in lines ${line(from)} to ${line(to - 1)}.${next}` }
}

/** Both ends of a text. `how` says how to read what is left out. */
export function endsOf(text: string, most: number, how: (from: number) => string): string {
  if (text.length <= most) return text || "(nothing)"
  const start = Math.floor((most * 2) / 3)
  const end = text.length - (most - start)
  return `${text.slice(0, start)}\n[... ${count(end - start, "character")} left out here. ${how(start)} ...]\n${text.slice(end)}`
}

/** Every line that holds `wanted`, letter for letter. */
export function linesWith(text: string, wanted: string): { shown: string; about: string } {
  const found = linesOf(text).flatMap((line, index) => (line.includes(wanted) ? [{ line, number: index + 1 }] : []))
  const shown = found.slice(0, mostMatches).map(({ line, number }) => {
    const at = Math.max(0, line.indexOf(wanted) - matchLength / 3)
    const piece = line.slice(at, at + matchLength)
    return `${number}: ${at > 0 ? "..." : ""}${piece}${at + matchLength < line.length ? "..." : ""}`
  })
  const rest = found.length > mostMatches ? ` These are the first ${mostMatches}.` : ""
  return { shown: shown.join("\n"), about: `${found.length === 1 ? "1 line has" : `${found.length} lines have`} exactly that text.${rest}` }
}

/** The part of a JSON text that a path such as `items[0].name` leads to. */
export function jsonPart(of: Text, path: string): { value: unknown; about: string } | { fault: string } {
  if (!of.whole) return { fault: `Nobody can look into it as JSON. ${leftOut(of)}` }
  if (!isReadable(of)) return { fault: "It is not all UTF-8, so it is no JSON that every program can read." }
  const text = readable(of)
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (error) {
    return { fault: `It is not valid JSON: ${(error as Error).message.slice(0, 200)}` }
  }
  const steps = [...path.matchAll(/\[(\d+)\]|\["((?:[^"\\]|\\.)*)"\]|([^.[\]]+)/g)]
  let walked = "the whole"
  for (const [step, index, quoted, name] of steps) {
    const key = index ?? (quoted === undefined ? name! : (JSON.parse(`"${quoted}"`) as string))
    if (typeof value !== "object" || value === null || !Object.hasOwn(value, key)) return { fault: `There is no ${step} in ${walked}, which is ${kindOf(value)}.` }
    value = (value as Record<string, unknown>)[key]
    walked = walked === "the whole" ? step : `${walked}${step.startsWith("[") ? "" : "."}${step}`
  }
  return { value, about: `${walked === "the whole" ? "The whole" : walked} is ${kindOf(value)}.` }
}

function kindOf(value: unknown): string {
  if (Array.isArray(value)) return `a list of ${value.length}`
  if (value === null) return "null"
  if (typeof value !== "object") return `the ${typeof value === "string" ? "text" : typeof value} ${JSON.stringify(value).slice(0, 100)}`
  const names = Object.keys(value)
  return `an object with ${count(names.length, "name")}${names.length === 0 ? "" : `: ${names.slice(0, 40).join(", ")}${names.length > 40 ? ", ..." : ""}`}`
}

/** Whether two texts are the same, and where they part when they are not. `most` looks at so many lines from the start only. */
export function compareTexts(first: Text, second: Text, most?: number): string {
  const both = [first, second]
  if (first.sha256 === second.sha256) return "They are the same, to the last byte."
  // Where one was cut, the other goes on, and that is no difference.
  const reach = Math.min(...both.map(({ content, whole }) => (whole ? Infinity : content.length)))
  // One character for each byte, so that bytes which are no text differ too.
  const parts = both.map(({ content }) => Buffer.from(content).toString("latin1").slice(0, reach))
  const [left, right] = parts.map((part) => linesOf(part).slice(0, most)) as [string[], string[]]
  const what = most === undefined ? "They" : `Their first ${count(most, "line")}`
  if (left.length !== right.length || left.some((line, index) => line !== right[index])) return `${what} differ. ${parting(left, right)}`
  if (most !== undefined && (reach === Infinity || parts.every((part) => part.split("\n", most + 1).length > most))) return `${what} are the same.${both.some(({ lines }) => lines < most) ? " One of them has fewer lines than that." : ""}`
  if (most !== undefined) return `Nobody can say whether that many lines are the same. ${both.map(leftOut).filter(Boolean).join(" ")}`
  if (reach === Infinity) return "They differ only in the line end at the very end."
  return `They differ, and ${reach === 0 ? "they are too large to say where" : `not in the first ${size(reach)}, which is all that can be looked into`}. They have ${both.map(({ bytes }) => count(bytes, "byte")).join(" and ")}.`
}

/** Where two lists of lines first differ, and what is there. Every character is one byte. */
function parting(left: string[], right: string[]): string {
  const found = left.findIndex((line, index) => line !== right[index])
  const at = found === -1 ? left.length : found
  const lines = [left[at], right[at]]
  const [one = "", other = ""] = lines
  let column = 0
  while (column < one.length && one[column] === other[column]) column++
  let from = column > matchLength ? column - matchLength / 3 : 0
  while (from > 0 && /[\x80-\xbf]/.test(one[from]!)) from--
  // What looks the same, or like nothing, has to be told in numbers.
  const hidden = /[^\x20-\x7e]/.test(`${one[column] ?? ""}${other[column] ?? ""}`)
  const show = (line: string | undefined): string => {
    if (line === undefined) return "it has ended before that line"
    const bytes = Buffer.from(line.slice(column, column + 8), "latin1").toString("hex")
    return `${JSON.stringify(Buffer.from(line.slice(from, from + 400), "latin1").toString("utf8"))}${hidden ? `, with the bytes ${bytes || "of the line end"} where they part` : ""}`
  }
  return `The first difference is in line ${at + 1}${from === 0 ? "" : `, after ${count(column, "byte")} of it`}.\nFirst: ${show(lines[0])}\nSecond: ${show(lines[1])}`
}
