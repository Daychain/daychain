// Small helpers for text that somebody else wrote. All of it is data: it is cut,
// cleaned and quoted, and nothing in it is ever followed.

import { looksSecret } from "../../engine/src/computer/secrets"
import { HIDDEN, quote } from "../../factory/src/text"
import { type Files, textOf } from "../../factory/src/files"

/** Words of somebody else, so that they cannot be taken for ours. */
export { quote }
export type Fields = Record<string, unknown>
export const isMap = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value)
export const textField = (from: unknown, key: string): string | null => { const value = isMap(from) ? from[key] : null; return typeof value === "string" && value.trim() ? value.trim() : null }
/** "3 files", "1 file". */
export const count = (many: number, one: string, more = `${one}s`): string => `${many} ${many === 1 ? one : more}`
/** The first few, and how many more there are. */
export const few = (all: readonly string[], most = 6): string => (all.length <= most ? all.join(", ") : `${all.slice(0, most).join(", ")} and ${all.length - most} more`)

/** A name as files of a factory have it: small letters, digits, single dashes. Empty when nothing is left. */
export const slug = (text: string): string => text.normalize("NFKD").replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 64).replace(/^-+|-+$/g, "")

/** Marks without a width that get into a text by copying. They are taken out. */
const HARMLESS = /[\u200b\u2060\ufeff\u00ad\u200e\u200f\ufe0f]|[\f\v]/g
export type Clean = { text: string; /** How many marks were taken out. */ marks: number } | { why: string }
/** A text without marks that nobody can see. One that hides more than stray marks is refused: that is how orders are smuggled in. */
export function clean(bytes: Uint8Array): Clean {
  const text = textOf(bytes)?.replace(/^\ufeff/, "") ?? null
  if (text === null) return { why: "it is not text" }
  const hidden = [...text.matchAll(HIDDEN)]
  if (!hidden.length) return key(text) ?? { text, marks: 0 }
  const plain = text.replace(HIDDEN, mark => mark.replace(HARMLESS, "")), left = plain.search(HIDDEN)
  if (left >= 0) return { why: `it has characters that nobody can see, in line ${plain.slice(0, left).split("\n").length}` }
  return key(plain) ?? { text: plain, marks: hidden.length }
}
/** An example of a key is not a key. */
const STAND_IN = /x{4,}|\.{3}|\*{3,}|your|example|1234567|abcdef|placeholder|redacted|fake|dummy|test/i
function key(text: string): { why: string } | null {
  const line = looksSecret(text) ? text.split("\n").findIndex(line => looksSecret(line) && !STAND_IN.test(line)) : -1
  return line < 0 ? null : { why: `line ${line + 1} looks like a key` }
}

export type Head = { meta: Fields; body: string; /** The header was not valid, and only its simplest lines were read. */ mended: boolean }
/** A Markdown file with a header, read generously: many public ones have a colon in their description and no quotes. */
export function headOf(text: string): Head {
  const block = /^---[ \t]*\n((?:[\s\S]*?\n)?)---[ \t]*(?:\n|$)/.exec(text)
  if (!block) return { meta: {}, body: text.trim(), mended: false }
  const body = text.slice(block[0].length).trim()
  try { const meta = Bun.YAML.parse(block[1]!); if (isMap(meta)) return { meta, body, mended: false } } catch {}
  const meta: Fields = {}
  let last = ""
  for (const line of block[1]!.split("\n")) {
    const found = /^([A-Za-z][\w-]*):[ \t]*(.*)$/.exec(line)
    if (found) { last = found[1]!; if (!(last in meta)) meta[last] = found[2]!.replace(/^[>|][+-]?$/, "").replace(/^(["'])(.*)\1$/, "$2").trim() } else if (/^\s+\S/.test(line) && typeof meta[last] === "string") meta[last] = `${meta[last]} ${line.trim()}`.trim()
  }
  return { meta, body, mended: true }
}

/** Settings of others in JSON. Null when there is no such file, a text when it cannot be read. */
export function jsonAt(files: Files, path: string): Fields | unknown[] | string | null {
  const bytes = files.get(path)
  if (!bytes) return null
  try { const value: unknown = JSON.parse(textOf(bytes)?.replace(/^\ufeff/, "") ?? ""); return isMap(value) || Array.isArray(value) ? value : `${path} does not hold settings` } catch { return `${path} is not valid JSON` }
}

/** "./a/../b/" from "x" is "x/b". Null when it leaves the folder. */
export function within(folder: string, path: string): string | null {
  const parts: string[] = folder ? folder.split("/") : []
  for (const part of path.split("/")) {
    if (!part || part === ".") continue
    if (part !== "..") parts.push(part)
    else if (!parts.length) return null
    else parts.pop()
  }
  return parts.join("/")
}
export const folderOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf("/")))
export const lastOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1)
