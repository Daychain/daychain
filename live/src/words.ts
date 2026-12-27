// Small things that every part needs: one spelling for a digest, plain words for
// people, and an error whose text may be shown.

import { createHash } from "node:crypto"
import { redact } from "../../engine/src/secrets"
import { oneLine } from "../../engine/src/text"
import type { Digest, Offer, Seen } from "../contract"

/** The same value always gives the same text, whatever the order of its names. */
export function spelled(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(spelled).join(",")}]`
  if (typeof value !== "object" || value === null) return JSON.stringify(value) ?? "null"
  return `{${Object.entries(value).filter(([, item]) => item !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, item]) => `${JSON.stringify(key)}:${spelled(item)}`).join(",")}}`
}
export const digestOf = (value: unknown): Digest => `sha256:${createHash("sha256").update(spelled(value)).digest("hex")}`
export const wordDigest = (word: string): Digest => `sha256:${createHash("sha256").update(word).digest("hex")}`

/** What a yes is bound to: everything in the offer, down to the last word on the card. */
export const seenOf = (offer: Offer): Seen => createHash("sha256").update(`daychain offer 1\n${spelled(offer)}`).digest("base64url")

/** Something stands in the way, said in words that a person may read. Nothing else that is thrown is shown as it is. */
export class Stop extends Error {}
export const says = (error: unknown): string => {
  const text = oneLine(redact(error instanceof Error ? error.message : String(error)), 400)
  return error instanceof Stop ? text : `Something unexpected happened: ${text}`
}

/** There is no room, no turn or no answer for it now. This says nothing about the version, so the same can be tried again later. */
export class Later extends Stop {}

/** One short line that somebody else wrote, for example a model. Nothing in it can begin a new line, move the cursor, hide or fill up the row. */
export const plainLine = (text: string, most = 160): string => oneLine(redact(String(text)).replace(/\u001b\[[0-9;?]*[A-Za-z]/g, "").replace(/[\u115f\u1160\u2800\u3164\uffa0]/g, " ").replace(/\p{M}{4,}/gu, ""), most)

/** A name that comes from a product, for example of a table. Anything that is not a plain name could be written to mislead. */
export const named = (name: string): string => (/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,59}$/.test(name) ? `"${name}"` : "one with an unusual name")

export const count = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString("en")} ${n === 1 ? one : many}`
/** In the unit in which a person would say it. */
export function lasts(ms: number): string {
  if (ms < 1000) return `${(Math.max(ms, 100) / 1000).toFixed(1)} seconds`
  for (const [unit, size, most] of [["second", 1000, 90], ["minute", 60_000, 90], ["hour", 3_600_000, 36]] as const) if (ms < most * size) return count(Math.round(ms / size), unit)
  return count(Math.round(ms / 86_400_000), "day")
}
export const list = (items: string[]): string => (items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`)
