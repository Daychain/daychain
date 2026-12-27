// What the work cost, added up where the numbers are. A reader in another
// process would have to fetch every single row first.
//
// A row of `spend` is what one attempt used on one day, and its time is the
// midnight with which that day began. So `from` and `to` choose whole days.

import type { Millis, Principal } from "../contract"
import { isPerson, programOf } from "../core/rules"
import type { Book, Row } from "./record"

export const SPLITS = ["goal", "task", "day", "person", "program", "model", "role"] as const
export type SplitBy = (typeof SPLITS)[number]
export type Sum = { cost: number; tokens: number; attempts: number; accepted: number }
export type Split = Sum & {
  /** Money for work that was refused, stopped or lost. */
  wasted: number
  /** `by` is an id, the start of a day, a name or "" when there is none, for example no program. `title` says what a goal or task is about. The dearest first, days from the latest on. */
  parts: (Sum & { by: string; title: string })[]
  /** What the parts left out come to, so that all of it together is still the whole. */
  others: (Sum & { parts: number }) | null
}
export type Span = { from?: Millis | undefined; to?: Millis | undefined }

/** Only what a session said that it used. A guess for one that never did counts against the limits and is not shown as a price. */
const REAL = "(s.assumed = 0 OR s.fresh + s.cached + s.output > 0)"
const SUMS = "COALESCE(SUM(s.cost), 0) cost, COALESCE(SUM(s.fresh + s.cached + s.output), 0) tokens, COUNT(DISTINCT s.attempt) attempts, COUNT(DISTINCT CASE WHEN a.outcome = 'accepted' THEN s.attempt END) accepted"
const KEYS: Record<SplitBy, string> = {
  goal: "'G' || a.goal", task: "CASE WHEN a.task IS NULL THEN 'G' || a.goal ELSE 'T' || a.task END", day: "s.day", person: "g.by", program: "g.by", role: "a.role",
  model: "CASE WHEN a.provider IS NULL THEN a.model ELSE a.provider || '/' || a.model END",
}

export function split(book: Book, by: SplitBy, { from = 0, to = Number.MAX_SAFE_INTEGER }: Span, most: number): Split {
  const rows = `FROM spend s JOIN attempt a ON a.id = s.attempt JOIN goal g ON g.n = a.goal WHERE ${REAL} AND s.day BETWEEN ? AND ?`
  const whole = book.one(`SELECT ${SUMS}, COALESCE(SUM(CASE WHEN a.outcome IN ('refused', 'infra', 'stopped') THEN s.cost END), 0) wasted ${rows}`, from, to)!
  const found = new Map<string, Sum>()
  for (const row of book.all(`SELECT ${KEYS[by]} by, ${SUMS} ${rows} GROUP BY 1`, from, to)) {
    const name = nameOf(by, String(row.by)), before = found.get(name)
    found.set(name, before ? add([before, sumOf(row)]) : sumOf(row))
  }
  const all = [...found].map(([name, sum]) => ({ by: name, ...sum })).sort((a, b) => (by === "day" ? Number(b.by) - Number(a.by) : b.cost - a.cost || b.tokens - a.tokens || (a.by < b.by ? -1 : 1)))
  const shown = all.slice(0, most), rest = all.slice(most), titles = titlesOf(book, shown.map(item => item.by))
  return { ...sumOf(whole), wasted: whole.wasted, parts: shown.map(item => ({ ...item, title: titles.get(item.by) ?? "" })), others: rest.length ? { parts: rest.length, ...add(rest) } : null }
}

const sumOf = ({ cost, tokens, attempts, accepted }: Row): Sum => ({ cost, tokens, attempts, accepted })
const add = (all: Sum[]): Sum => all.reduce((a, b) => ({ cost: a.cost + b.cost, tokens: a.tokens + b.tokens, attempts: a.attempts + b.attempts, accepted: a.accepted + b.accepted }), { cost: 0, tokens: 0, attempts: 0, accepted: 0 })

/** Whoever asked for the goal: a person, or a program for one. */
function nameOf(by: SplitBy, key: string): string {
  if (by !== "person" && by !== "program") return key
  const both = programOf(key as Principal)
  if (both) return both[by]
  return isPerson(key as Principal) ? (by === "person" ? key.slice("person:".length) : "") : by === "person" ? "" : key
}

function titlesOf(book: Book, ids: string[]): Map<string, string> {
  const of = (letter: string): string => JSON.stringify(ids.filter(id => new RegExp(`^${letter}\\d+$`).test(id)).map(id => Number(id.slice(1))))
  return new Map([
    ...book.all("SELECT 'G' || n id, title FROM goal WHERE n IN (SELECT value FROM json_each(?))", of("G")), ...book.all("SELECT 'T' || n id, json_extract(spec, '$.title') title FROM task WHERE n IN (SELECT value FROM json_each(?))", of("T")),
  ].map(row => [row.id, row.title]))
}
