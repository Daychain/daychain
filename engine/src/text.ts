// Small text helpers shared by every part.

import { createHash } from "node:crypto"

const encoder = new TextEncoder()
const decoder = new TextDecoder()

export const sha256 = (text: string | Uint8Array): string => createHash("sha256").update(text).digest("hex")

export const bytes = (text: string) => Buffer.byteLength(text)

/** The start of a text, at most `max` bytes, never ending inside a character. */
export function head(text: string, max: number): string {
  const raw = encoder.encode(text)
  if (raw.length <= max) return text
  let end = Math.max(0, max)
  while (end > 0 && (raw[end]! & 0xc0) === 0x80) end--
  return decoder.decode(raw.subarray(0, end))
}

/** Keeps the start and the end, because an error usually shows at one of the two. */
export function middleOut(text: string, max: number): string {
  if (bytes(text) <= max) return text
  const raw = encoder.encode(text)
  const start = head(text, Math.floor(max / 3))
  let from = raw.length - Math.floor((max * 2) / 3)
  while (from < raw.length && (raw[from]! & 0xc0) === 0x80) from++
  const end = decoder.decode(raw.subarray(from))
  return `${start}\n[... ${raw.length - bytes(start) - bytes(end)} bytes left out here ...]\n${end}`
}

const UNDER = "\n\n---\n\n"
/** What an agent says in one text of the record: a sentence for the owner above, and what colleagues need to go on below. */
export const withMore = (says: string, more: string): string => (says.trim() && more.trim() ? `${says.trim()}${UNDER}${more.trim()}` : (says.trim() || more.trim()))
/** The two parts of it again. A text without a sentence for the owner is all `more`. */
export function partsFor(text: string): { says: string; more: string } {
  const at = text.indexOf(UNDER)
  return at < 0 ? { says: "", more: text } : { says: text.slice(0, at).trim(), more: text.slice(at + UNDER.length).trim() }
}

/** A dot ends a sentence only before a space and something that begins one. "server.js", "3.5" and "e.g. this" go on. */
export const sentences = (text: string): string[] => text.trim().split(/(?<=[.!?]["”’)]?)(?<!\b(?:e\.g|i\.e|vs|etc)\.)\s+(?=["“‘(`]?[\p{Lu}\d`])/u).filter(Boolean)
/** One line of whole sentences, as many as fit. Only a first sentence that is too long by itself is cut, between two words. */
export function whole(text: string, max: number): string {
  const line = text.replace(/\s+/g, " ").trim(), [first = "", ...rest] = sentences(line)
  if (line.length <= max) return line
  if (first.length > max) {
    const cut = first.slice(0, max - 1), end = cut.lastIndexOf(" ")
    return `${(end > max / 2 ? cut.slice(0, end) : cut).replace(/[\s,;:(“"'-]+$/, "")}…`
  }
  let said = first
  for (const next of rest) { if (said.length + next.length + 1 > max) break; said += ` ${next}` }
  return said
}

/** One line without control characters or invisible marks, at most `max` characters. */
export function oneLine(text: string, max: number): string {
  const line = text.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim()
  const characters = [...line]
  return characters.length <= max ? line : characters.slice(0, max - 3).join("").trimEnd() + "..."
}

/** Wraps data so that nothing inside can close the wrapper. */
export function fence(text: string, label = ""): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map(run => run[0].length))
  const mark = "`".repeat(longest + 1)
  return `${mark}${label}\n${text.endsWith("\n") ? text : text + "\n"}${mark}`
}

const COMMON = new Set(
  "a an and any are as at be been but by can do does for from has have how if in into is it its may more must no not of on one only or our out over same should so than that the their them then there these they this to up use used uses was we were what when where which who will with without you your".split(" "),
)

/** `createUserSession` and `create_user_session` both become create, user, session. */
export const parts = (name: string) =>
  name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)

/** The distinct words worth searching for, in order of appearance. */
export function terms(text: string, limit = 40): string[] {
  const found = new Set<string>()
  for (const word of text.split(/[^\p{L}\p{N}_$]+/u)) {
    const pieces = parts(word)
    // The whole identifier too, so an exact name beats a file that has the same words apart.
    for (const term of pieces.length > 1 ? [word.toLowerCase(), ...pieces] : pieces) {
      if (term.length > 1 && !COMMON.has(term)) found.add(term)
      if (found.size >= limit) return [...found]
    }
  }
  return [...found]
}

/** How long something lasts, the way people say it. */
export function span(ms: number): string {
  const seconds = Math.max(1, Math.round(ms / 1000)), minutes = Math.round(seconds / 60), hours = Math.round(minutes / 60)
  return seconds === 1 ? "a second" : seconds < 100 ? `${seconds} seconds` : minutes < 100 ? `${minutes} minutes` : `${hours} hours`
}

/** An FTS5 query that finds any of the terms. Terms hold no quotes, so they cannot change the query. */
export const matchAny = (words: string[]) => words.map(word => `"${word.replaceAll('"', "")}"`).join(" OR ")
