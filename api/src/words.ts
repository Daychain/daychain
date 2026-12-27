// Words for people. Whatever comes from outside goes through here before it stands in a sentence of the service, so that it can never be taken
// for one: in quotation marks, on one line, and with nothing in it that cannot be seen.

import { HIDDEN } from "../../factory/src/text"

const UNSEEN = new RegExp(`${HIDDEN.source}|[\\u2028\\u2029]`, "gu")
/** Everything that hides text or turns it around is written out, as `visible` in cli/src/terminal.ts does. */
export const plain = (text: string): string => text.replace(/\r\n?/g, "\n").replaceAll("\t", "  ").replace(UNSEEN, sign => `<U+${sign.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}>`)
/** Never cuts a character in half. */
export function cut(text: string, most: number): string {
  if (text.length <= most) return text
  const end = /[\ud800-\udbff]/.test(text[most - 2] ?? "") ? most - 2 : most - 1
  return `${text.slice(0, end)}…`
}
export const line = (text: string): string => plain(text).replace(/\s+/g, " ").trim()
/** Words from outside, inside a sentence of ours. */
export const quote = (text: string, most = 120): string => `"${cut(line(text), most).replaceAll("\"", "'")}"`

/** For what a person says yes to: nothing of it is left out, however long it is. */
export const whole = (text: string): string => quote(text, Infinity)

const FEW = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"]
export const few = (n: number): string => FEW[n] ?? String(n)
/** "two tasks", "one task", "no tasks". */
export const count = (n: number, thing: string, things = `${thing}s`): string => `${few(n)} ${n === 1 ? thing : things}`
export const upper = (text: string): string => text.slice(0, 1).toUpperCase() + text.slice(1)
export const usd = (amount: number): string => `$${amount.toFixed(2).replace(/\.00$/, "")}`
/** "a, b and c". */
export const listed = (parts: readonly string[], and = "and"): string => (parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} ${and} ${parts.at(-1)}`)

const two = (n: number): string => String(n).padStart(2, "0")
/** The day as the service's own clock counts it, "2026-12-27". */
export const dayOf = (at: number): string => { const d = new Date(at); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}` }
export const clock = (at: number): string => { const d = new Date(at); return `${two(d.getHours())}:${two(d.getMinutes())}` }
/** "at 09:12" today, "on 2026-12-24 at 09:12" otherwise. */
export const when = (at: number, now: number): string => (dayOf(at) === dayOf(now) ? `at ${clock(at)}` : `on ${dayOf(at)} at ${clock(at)}`)
export function span(ms: number): string {
  if (ms < 45_000) return "less than a minute"
  const minutes = Math.max(1, Math.round(ms / 60_000))
  return minutes < 90 ? count(minutes, "minute") : minutes < 48 * 60 ? count(Math.round(minutes / 60), "hour") : count(Math.round(minutes / 1_440), "day")
}
