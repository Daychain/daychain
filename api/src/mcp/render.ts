// The one text that a tool answers. It has to be short, because an agent pays for it with room in its head, and it has to be clear in it what
// agents, files and people wrote. Both come from the schemas: `brief` says what a short answer has, "x-foreign" what is from outside. No shape
// is written down here a second time.
//
// A text from outside stands in quotation marks when it is short and on one line. A longer one stands by itself between two marks, and the
// line it belongs to has its number.

import { HIDDEN, flat, money } from "../../../factory/src/text"
import type { Answer, MarkOutside, Name, OutsideText, Problem, RenderTool, Tool } from "../../contract"
import { all, as, commandName, commandsAt, errors, fault, hasWay, isBuilt, isName, isTime, listOf, nameOf, operation, shapes, target, today, type JsonSchema } from "../../operations"

// ── Single values ────────────────────────────────────────────────────────────

const unseen = new RegExp(`${HIDDEN.source}|[\\u2028\\u2029]`, "gu")
/** Everything that hides, turns around or moves is written out. Tabs stay: they are part of code. */
export const visible = (text: string): string => text.replace(/\r\n?/g, "\n").replace(unseen, sign => `<U+${sign.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}>`)
/** From outside, on one line. */
const quoted = (text: string): string => `"${visible(text).replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("\n", "\\n")}"`
/** Our own words. They stay on their line all the same. */
const own = (text: string): string => visible(flat(text))
/** One of several sentences. A line that belongs to the one above it stays under it. */
const point = (line: string): string => `${/^\s/.test(line) ? " " : "-"} ${own(line)}`
/** An id or a mark that may stand in a sentence of ours. Everything else is no id. */
const ID = /^[\w.:@~=+/-]{1,160}$/
const safe = (value: unknown): string | null => (typeof value === "string" && ID.test(value) ? value : typeof value === "number" ? String(value) : null)

const LONG = 300, WORDS = 700, MANY = 20, PIECE = 7_000
const fits = (text: string, most: number): boolean => text.length <= most && !/[\r\n\u2028\u2029]/.test(text.trim())

const isMoney = (name: string, schema: JsonSchema): boolean => (schema.type === "number" || (Array.isArray(schema.type) && schema.type.includes("number"))) && schema.maximum !== 1 && /usd|cost|spen|budget|today|total|limit|wasted|^(low|likely|high|fresh|cached|output|used)$/i.test(name)
/** "3 h ago" says it in three words, and most models do not know what time it is. */
export function ago(at: number, now: number): string {
  const apart = Math.abs(now - at), some = apart < 60_000 ? "" : apart < 5_400_000 ? `${Math.round(apart / 60_000)} min` : apart < 129_600_000 ? `${Math.round(apart / 3_600_000)} h` : `${Math.round(apart / 86_400_000)} days`
  return some ? (at > now ? `in ${some}` : `${some} ago`) : "now"
}
const spoken = (name: string): string => name.replace(/Usd$/, "").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()
const isThing = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const nothing = (value: unknown): boolean => value === null || value === undefined || value === "" || (Array.isArray(value) && !value.length) || (isThing(value) && !Object.keys(value).length)
/** A field that may be null, without the null. */
const real = (schema: JsonSchema): JsonSchema => { const parts = schema.anyOf?.filter(part => part.type !== "null"); return parts?.length === 1 ? parts[0]! : schema }
/** Without the name of a shared shape and without the null. */
const bare = (schema: JsonSchema): JsonSchema => target(real(target(schema)))

// ── What a short answer has ──────────────────────────────────────────────────

const lists = (out: JsonSchema): JsonSchema | null => { const s = target(out), items = s.properties?.items; return s.type === "object" && items?.items && "next" in s.properties! ? items.items : null }
/** By the name of a shape: what one line about it has. The operations that list it say so, and so does the one that shows it. */
const briefs = new Map<string, string[]>()
for (const [, it] of all) if (it.brief) { const shape = nameOf(lists(it.out) ?? it.out); if (shape && (lists(it.out) || !briefs.has(shape))) briefs.set(shape, it.brief) }
/** The field that says what something is. It stands without its name. */
const TITLES = ["title", "label", "name", "summary", "what", "path"]
/** Values that say enough without the name of their field. */
const PLAIN = new Set(["says", "reason", "kind", "state", "status", "stage", "at", "verdict", "outcome", "severity"])

/** A value without a schema: the shape that it fits, so that what is from outside is known in it. Null: nobody knows, so all of it counts as from outside. */
const shapeOf = (value: unknown): JsonSchema | null => {
  const name = isThing(value) ? Object.keys(shapes).find(it => shapes[it]!.type === "object" && (shapes[it]!.required?.length ?? 0) > 2 && !fault(shapes[it]!, value)) : undefined
  return name ? as("", { $ref: `#/models/${name}` }) : null
}

/** Every text from outside in a value, with where it is. Tests compare what is shown with this. */
export function outsideIn(schema: JsonSchema, value: unknown, at = ""): OutsideText[] {
  if (nothing(value)) return []
  const s = bare(schema)
  if (typeof value === "string") return s["x-foreign"] || !s.type ? [{ from: at, text: value }] : []
  if (Array.isArray(value)) return value.flatMap((item, i) => outsideIn(s.items ?? {}, item, `${at}[${i}]`))
  if (!isThing(value)) return []
  const known = s.properties ? s : target(shapeOf(value) ?? s)
  return Object.entries(value).flatMap(([name, inside]) => outsideIn(known.properties?.[name] ?? (typeof known.additionalProperties === "object" ? known.additionalProperties : {}), inside, at ? `${at}.${name}` : name))
}

const FOREIGN = { type: "string", "x-foreign": true } satisfies JsonSchema, MESSAGE = operation("messages.post").out
/** Writes lines, and puts long texts from outside to one side with a number. */
class Pen {
  readonly outside: OutsideText[] = []
  /** `asked`: what was asked for. It is not said again with everything that came. */
  constructor(private readonly now: number, private readonly asked: Record<string, unknown> = {}) {}
  private readonly told = new Set<string>()
  /** A value that Next: has already. */
  leave(name: string): void { this.told.add(name) }

  /** A long text goes to the side. What stays in the line is its number. */
  aside(text: string, of: string): string { this.outside.push({ from: `[${this.outside.length + 1}] ${of}`, text }); return `[${this.outside.length}]` }

  private known(name: string, value: Record<string, unknown>, kind?: string): boolean {
    const inside = value[name]
    return typeof inside === "string" && (this.asked[name] === inside || this.told.has(name) || (name === "kind" && inside === kind) || (name === "task" && inside === value.id))
  }

  scalar(schema: JsonSchema, value: string | number | boolean, name: string, of: string): string {
    if (typeof value === "string") return schema["x-foreign"] || !schema.type ? (fits(value, LONG) ? quoted(value.trim()) : this.aside(value, `${spoken(name)}${of}`)) : own(value)
    if (typeof value === "number") return isTime(schema) ? ago(value, this.now) : isMoney(name, schema) ? money(Math.round(value * 100) / 100) : schema.maximum === 1 ? `${Math.round(value * 100)}%` : String(value)
    return value ? "yes" : "no"
  }

  /** Something on its line, and below it what has lines of its own. `only`: these fields. `close`: what is no news is left out. */
  thing(schema: JsonSchema, value: Record<string, unknown>, o: { only?: readonly string[]; close?: boolean; kind?: string } = {}): string[] {
    const s = target(schema), shape = nameOf(schema), known = s.properties ?? {}, id = safe(value.id) ?? safe(value.code), head: string[] = [], below: string[] = []
    // Who did something: its id says it, and is never from outside.
    if (shape === "Actor" || shape === "Person") return [id ?? "somebody"]
    if (shape === "Message") return this.message(value)
    if (shape === "ChangedFile") return [`${quoted(String(value.path))} +${Number(value.added)} -${Number(value.removed)}${value.part === "tests" ? " tests" : ""}`]
    const of = id ? ` of ${id}` : "", names = (o.only ?? Object.keys(value)).map(name => name.split(".")[0]!).filter((name, i, them) => them.indexOf(name) === i && name !== "id" && !nothing(value[name]) && !this.known(name, value, o.kind))
    const title = names.find(name => TITLES.includes(name) && typeof value[name] === "string")
    let start = [id || title ? o.kind ?? "" : "", id ?? ""].filter(Boolean).join(" ")
    if (title) start = `${start} ${this.scalar(bare(known[title] ?? {}), value[title] as string, title, of)}`.trim()
    for (const name of names) {
      if (name === title) continue
      const inside = value[name], field = real(known[name] ?? {}), said = spoken(name)
      if (o.close && inside === false) continue
      if (!isThing(inside) && !Array.isArray(inside)) { const word = this.scalar(bare(field), inside as string, name, of).replace(/\.$/, ""); head.push(PLAIN.has(name) ? word : `${said} ${word}`); continue }
      const list = Array.isArray(inside) ? inside : lists(field) && Array.isArray(inside.items) ? inside.items : null
      if (list) {
        const items = lists(field) ?? target(field).items ?? {}
        if (list.every(item => !isThing(item) && !Array.isArray(item))) {
          const words = list.slice(0, MANY).map(item => this.scalar(bare(items), item as string, name, of))
          head.push(`${said} ${words.join(", ")}${list.length > MANY ? ` and ${list.length - MANY} more` : ""}`)
        } else below.push(`${said} (${list.length}):`, ...list.flatMap(item => this.item(items, item)).map(line => `  ${line}`))
        continue
      }
      const inner = this.item(field, inside)
      if (inner.length === 1) head.push(`${said} ${/^[^ ]+$/.test(inner[0]!) ? inner[0] : `(${inner[0]})`}`)
      else below.push(`${said}:`, ...inner.map(line => `  ${line}`))
    }
    const line = [start, head.join(", ")].filter(Boolean).join(start && head.length ? (title ? ", " : " ") : "")
    return [...(line ? [line] : []), ...below]
  }

  /** What somebody said: who, where and when, the words, and below them how far an answer is and what came of it. */
  message(value: Record<string, unknown>): string[] {
    const id = safe(value.id) ?? "", part = (name: string): Record<string, unknown> | null => (isThing(value[name]) ? value[name] as Record<string, unknown> : null), says = (it: Record<string, unknown>, of: string): string => this.scalar(FOREIGN, String(it.says ?? ""), of, ` of ${id}`)
    const from = part("from"), who = from ? safe(from.id) ?? "somebody" : "somebody", name = from && typeof from.name === "string" && from.name.toLowerCase().replaceAll(/\W+/g, "-") !== who ? `${quoted(from.name)} (${who}${typeof from.for === "string" ? `, for ${quoted(from.for)}` : ""})` : who
    const where = [safe(value.room), safe(value.thread)].filter((place, i, them) => place && place !== "general" && them.indexOf(place) === i && this.asked.thread !== place && this.asked.channel !== place && this.asked.to !== place)
    const body = value.removed ? "deleted" : typeof value.body === "string" && value.body ? this.scalar(FOREIGN, value.body, "body", ` of ${id}`) : "no words"
    const lines = [`${[`${id} ${name}${where.length ? ` in ${where.join(", ")}` : ""}`, ...(value.kind === "word" || !safe(value.kind) ? [] : [String(value.kind)]), ...(typeof value.at === "number" ? [ago(value.at, this.now)] : [])].join(", ")}: ${body}`.trim()]
    for (const turn of (Array.isArray(value.turns) ? value.turns : []).filter(isThing)) { const answer = safe(turn.answer); if (turn.says || answer) lines.push(`  ${[turn.says ? own(String(turn.says)) : "", answer ? `Answered in ${answer}.` : ""].filter(Boolean).join(" ")}`) }
    const record = part("record"), wish = part("wish"), promise = part("promise"), held = part("held"), talk = part("exchange")
    if (record) lines.push(`  ${own(String(record.says ?? ""))}`)
    if (wish) lines.push(`  wish ${safe(wish.id) ?? ""}: ${says(wish, "wish")}`)
    if (promise) lines.push(`  promise ${safe(promise.id) ?? ""}: ${says(promise, "promise")}`)
    if (held) lines.push(`  attempt ${Number(held.attempt)} is held. ${own(String(held.says ?? ""))}`)
    if (talk) lines.push(`  exchange ${safe(talk.id) ?? ""}, ${Number(talk.count)} messages: ${says(talk, "exchange")}`)
    return lines
  }

  /** One of a list, or something inside of something else. */
  item(schema: JsonSchema, value: unknown): string[] {
    if (!isThing(value)) return nothing(value) ? [] : Array.isArray(value) ? value.flatMap(inside => this.item(target(schema).items ?? {}, inside)) : [this.scalar(bare(schema), value as string, "text", "")]
    const of = nameOf(schema) || target(schema).properties ? schema : shapeOf(value)
    if (!of) return [this.data(value)]
    return this.thing(of, value, { only: briefs.get(nameOf(of) ?? "")?.filter(name => name !== "mark"), close: true })
  }

  /** Something that no schema describes. Its names are from outside as well. */
  data(value: unknown): string { const text = JSON.stringify(value); return fits(text, LONG) ? quoted(text) : this.aside(text, "data") }
}

// ── The forms that need more than the general one ────────────────────────────

/** What an operation takes, in one line a model can write from. "text" is left out, because most fields are. */
export function takes(schema: JsonSchema, deep = 0, most = 4): string {
  const s = bare(schema), kind = Array.isArray(s.type) ? s.type.find(it => it !== "null") : s.type
  if (s.enum) return s.enum.map(value => JSON.stringify(value)).join("|")
  switch (kind) {
    case "string": return "text"
    case "integer": return isTime(s) ? "ms since 1970" : "whole number"
    case "number": return "number"
    case "boolean": return "true|false"
    case "array": return `[${takes(s.items ?? {}, deep + 1, most)}]`
    case "object": {
      if (!s.properties || deep >= most) return typeof s.additionalProperties === "object" ? `{name: ${takes(s.additionalProperties, deep + 1, most)}}` : "{…}"
      return `{${Object.entries(s.properties).map(([name, field]) => { const type = takes(field, deep + 1, most); return `${name}${s.required?.includes(name) ? "" : "?"}${type === "text" ? "" : `: ${type}`}` }).join(", ")}}`
    }
    default: return "any"
  }
}
/** The same for a list of several: without the two fields that every list has, and without what lies deeper. */
const takesShort = (schema: JsonSchema, best: boolean): string => { const s = target(schema), { after, limit, ...properties } = s.properties ?? {}; return takes(after && limit ? { ...s, properties } : s, 0, best ? 4 : 1) }
const isReading = (name: Name): boolean => operation(name).effect === "reads"
/** What only a real answer has. A model that saw an example of it here sent the example. */
const FROM_ELSEWHERE: Record<string, string> = { project: "<the project>", seen: "<the seen that show gave>" }
/** The whole call as a tool takes it, so that nobody has to work out how an example becomes one. */
const callOf = (name: Name, example: unknown): string => {
  const input = isThing(example) ? { ...example, ...Object.fromEntries(Object.entries(FROM_ELSEWHERE).filter(([field]) => field in example)) } : example
  return isReading(name) ? `read ${JSON.stringify({ steps: [{ as: "it", call: name, input }] })}` : `change ${JSON.stringify({ call: name, input })}`
}

const NOW: Record<string, string> = { "yes": "", "makes-an-ask": ", needs a person's yes", "not-allowed": ", not given to you", "not-here": ", not possible in this factory", "not-built": ", not built yet" }

function found(data: { items: { name: string; does: string; now: string }[]; areas: { area: string; count: number }[] }, words: boolean, several = false): Text {
  if (!words) return { lines: ["Operations by area. Call find again with words, for example: retry a task.", data.areas.map(it => `${own(it.area)} ${it.count}`).join(", ")], next: null, more: null }
  if (!data.items.length) return { lines: ["No operation does that."], next: "try other words. If nothing fits, tell the person that the factory cannot do it.", more: null }
  // Only what fits best is proposed. When that cannot be called, the next one would do something else, and often something with a wider reach.
  const [best] = data.items, name = best && isName(best.name) ? best.name : null, bar = name && best ? barred(name, best.now) : null, form = (it: { name: string }, i: number): string => (isName(it.name) && !(bar && !isReading(it.name)) ? ` ${takesShort(operation(it.name).in, i === 0)}` : "")
  // Whoever only wanted to know something is served by the best that reads. It takes nothing away and starts nothing.
  const near = bar && data.items.find(it => isName(it.name) && isReading(it.name) && it.now === "yes" && !forPerson(it.name)), instead = near && isName(near.name) ? ` To look something up there is: ${callOf(near.name, today(operation(near.name).example))}` : ""
  return {
    // The best one is told also when nobody can call it yet. Others like it would only be in the way.
    lines: data.items.filter((it, i) => i === 0 || it.now !== "not-built").map((it, i) => `${own(it.name)}${form(it, i)}${isName(it.name) && !isReading(it.name) ? " changes" : ""}${isName(it.name) && forPerson(it.name) ? ", only for a person" : NOW[it.now] ?? ""}: ${own(it.does)}`),
    next: bar ? bar + instead : (name ? `${callOf(name, today(operation(name).example))}${several ? " It is the same call in your other factories." : ""}` : null), more: null,
  }
}
/** What no agent can do or ask for, with the reason of the catalogue. */
const forPerson = (name: Name): boolean => operation(name).person?.ask === false || !hasWay(operation(name), "agent")
/** Why the one that fits cannot be called, and what to do instead. Null: it can. */
function barred(name: Name, now: string): string | null {
  const it = operation(name)
  if (!isBuilt(it) || now === "not-built") return `${name} is not built yet. If that is what the person wants, tell them so, and do not take another one for it.`
  if (now === "not-here") return `this factory cannot do ${name}. If that is what the person wants, tell them so, and do not take another one for it.`
  if (forPerson(name)) return `only a person can do this.${hasWay(it, "command") ? ` Tell them the command: daychain ${commandName(name)}` : ""}`
  return now === "not-allowed" ? `you were not given this. Tell the person. An owner can give it with: daychain programs:give <your name there> ${name}` : null
}

/** What came of a request. What was asked for is known already by whoever waited for it. */
const settledAsk = (shape: JsonSchema, it: Record<string, unknown>): Record<string, unknown> => (nameOf(shape) === "Ask" && it.state !== "open" ? { ...it, code: null, operation: null, input: null, by: null, does: [], costs: null, words: null, seen: null, made: null, ends: null, project: null, ways: [], result: isThing(it.result) && "options" in it.result ? { question: it.result.id, title: it.result.title, ...(isThing(it.result.answered) ? { option: it.result.answered.option ?? undefined, words: it.result.answered.words ?? undefined } : {}) } : it.result } : it)

type Shown = { name: string; does: string; more: string; input: unknown; example: unknown; outside: string | null; final: string | null; undo: string | null; person: string | null; command: string | null; errors: { code: string; means: string; next: string }[]; waitsFor: string[] }
function shownOne(data: Shown): Text {
  const it = isName(data.name) ? operation(data.name) : null, input = target(it?.in ?? (isThing(data.input) ? data.input as JsonSchema : {}))
  // What every call can answer is not said for each. What the catalogue says about this one is.
  const particular = data.errors.filter(error => it?.errors[error.code as keyof typeof it.errors])
  return {
    lines: [
      `${own(data.name)}: ${own(data.does)} ${own(data.more)}`.trim(),
      ...Object.entries(input.properties ?? {}).map(([name, field]) => { const type = takes(field), about = bare(field).description ?? field.description; return `- ${name}${input.required?.includes(name) ? "" : "?"}${type === "text" ? "" : `: ${type}`}${about ? `  ${own(about)}` : ""}` }),
      ...(data.person ? [`A person decides: ${own(data.person)}`] : []), ...(data.outside ? [`Leaves the factory: ${own(data.outside)}`] : []), ...(data.final ? [`Cannot be undone: ${own(data.final)}`] : []),
      ...(data.undo ? [`Undone by ${own(data.undo)}.`] : []), ...particular.map(error => `Error ${own(error.code)}: ${own(error.means)}`), ...(data.waitsFor.length ? [`Not built yet. ${data.waitsFor.map(own).join(" ")}`] : []),
    ],
    next: isName(data.name) ? barred(data.name, data.waitsFor.length ? "not-built" : "yes") ?? callOf(data.name, data.example) : null, more: null,
  }
}

/** Data for whoever asked for data. Names of fields that repeat stand once, times are readable, and null is left out unless somebody asked for it. */
export function dense(schema: JsonSchema | null, value: unknown, exact = false): unknown {
  const s = schema && bare(schema)
  if (typeof value === "number" && s && isTime(s)) return new Date(value).toISOString().replace(/:\d\d\.\d+Z$/, "Z")
  if (Array.isArray(value)) {
    const items = value.map(item => dense(s?.items ?? (s?.properties && !s.items ? schema : null), item, exact)), first = items[0]
    if (items.length > 2 && isThing(first)) {
      const columns = [...new Set(items.flatMap(item => (isThing(item) ? Object.keys(item) : [])))]
      // Worth it where nearly every row has nearly every field.
      const filled = items.reduce<number>((sum, item) => sum + (isThing(item) ? Object.keys(item).length : 0), 0)
      if (items.every(isThing) && columns.length > 1 && filled >= columns.length * items.length * 0.7) return { columns, rows: items.map(item => columns.map(name => item[name] ?? null)) }
    }
    return items
  }
  if (!isThing(value)) return value
  return Object.fromEntries(Object.entries(value).filter(([, inside]) => exact || !nothing(inside)).map(([name, inside]) => [name, dense(s?.properties?.[name] ?? null, inside, exact)]))
}

type Step = { as: string; call: string; keep?: unknown; each?: unknown }
type Read = { results: { as: string; ok: boolean; data: unknown; problem: { detail: string; code: string } | null; left: number }[]; calls: number }
/** Only what a short answer has, and the names of the rest. */
function cut(name: Name, data: unknown): { data: unknown; left: string[] } {
  const it = operation(name), left = new Set<string>()
  if (!it.brief) return { data, left: [] }
  const keep = new Set(it.brief.map(path => path.split(".")[0]!))
  const one = (value: unknown): unknown => (isThing(value) ? Object.fromEntries(Object.entries(value).filter(([field, inside]) => { const stays = keep.has(field); if (!stays && !nothing(inside)) left.add(field); return stays })) : value)
  const whole = (value: unknown): unknown => (isThing(value) && Array.isArray(value.items) && lists(it.out) ? { items: value.items.map(one), ...(value.next ? { next: value.next } : {}) } : one(value))
  return { data: Array.isArray(data) ? data.map(whole) : whole(data), left: [...left] }
}
function reading(data: Read, steps: Step[], pen: Pen): Text {
  const lines: string[] = [], parts: string[] = [], left: string[] = []
  for (const result of data.results) {
    const step = steps.find(it => it.as === result.as), name = step && isName(step.call) ? step.call : null, as = safe(result.as) ?? "step"
    if (!result.ok) { lines.push(`${as} failed: ${own(result.problem?.detail ?? "no reason given")}`); continue }
    if (nothing(result.data)) { lines.push(`${as}: nothing there`); continue }
    const short = name && !step?.keep ? cut(name, result.data) : { data: result.data, left: [] }
    if (short.left.length) left.push(`${as} also has ${short.left.join(", ")}`)
    if (result.left) left.push(`${result.left} items of ${as} did not fit: use first, where or keep`)
    parts.push(`${as} = ${JSON.stringify(dense(name ? operation(name).out : null, short.data, Boolean(step?.keep)))}`)
  }
  // One pair of marks for all of it: in JSON a text cannot leave its line.
  if (parts.length) { const text = parts.join("\n"); pen.outside.push({ from: "data", text }) }
  return { lines, next: null, more: left.length ? `${left.join(". ")}.${left.some(it => it.includes("also has")) ? " Name fields in keep to get them." : ""}` : null }
}

// ── What to do now ───────────────────────────────────────────────────────────

const byPerson = (code: string, same = ""): string => `tell the person how to confirm it. You cannot. Then call wait with for: "${code}"${same}.`
/** The factory and the project of this call belong into the next one, when somebody had to name them. */
function sameOf(input: Record<string, unknown> | undefined, project: unknown = input?.project): string {
  return (["project", "factory"] as const).flatMap(name => { const value = safe(name === "project" ? project : input?.factory); return value ? [`, ${name}: "${value}"`] : [] }).join("")
}
/** What to do about a question. Most are for the person alone; one about the direction of its own work may be answered by a program that knows what the person wants. */
function answerWith(it: Record<string, unknown>, input: Record<string, unknown> | undefined, same: string): string {
  const id = safe(it.id)!, call = `call answer with question: "${id}", seen: "${safe(it.seen) ?? ""}"${same}`, project = safe(it.project) ?? safe(input?.project)
  if (it.class === "direction" && it.needs !== "owner") return `when the person has told you enough to decide it, ${call} and an option or text. Otherwise ask the person first.`
  const about = isThing(it.about) && ["task", "change"].includes(String(it.about.kind)) ? safe(it.about.id) : null
  return `${about && it.class === "release" ? `show with what: "diff", id: "${about}"${same} has the change. Only` : "only"} the person decides this. Show the question with its options and stop there. The person answers with: daychain answer ${id}${project ? ` --project ${project}` : ""}. Or tells you the answer: then ${call}, and the person confirms it.`
}
/** A sentence of ours. Of the answer it has only ids, and only those that look like one. */
function nextOf(tool: Tool, call: Name, data: unknown, input?: Record<string, unknown>): string | null {
  const same = sameOf(input)
  const it = isThing(data) ? data : {}, id = safe(it.id)
  if (tool.name === "status" && call !== "events.since") {
    const waits = (Array.isArray(it.waiting) ? it.waiting : []).filter(isThing), first = waits.find(one => one.you !== false) ?? waits[0], which = first && safe(first.id)
    const several = Array.isArray(it.projects) && it.projects.length > 1 ? sameOf(input, first?.project) : same
    if (first && which) return first.kind === "question" ? `call show with what: "question", id: "${which}"${several}.` : `tell the person about ${first.kind === "ask" ? "request" : String(first.kind).replace(/\W/g, "")} ${which}. Only the person can decide it.`
    return Array.isArray(it.trouble) && it.trouble.some(one => isThing(one) && one.fixes === "person") ? "tell the person what is wrong and what helps." : null
  }
  if (call === "events.since") return it.more === true && safe(it.mark) ? `there is more. Call status with since: "${safe(it.mark)}"${same}.` : null
  if (call === "goals.create" && id) return `tell the person that it started. Call wait with for: "${id}"${same}, or go on with something else.`
  const question = nameOf(operation(call).out) === "Question" ? it : null
  if (question && id && call === "questions.answer" && question.answered) return "tell the person that it is settled. What waited for it goes on by itself."
  if (question && id) return question.answered ? null : answerWith(it, input, same)
  if (call === "asks.get") { const code = safe(it.code); return it.state === "open" && code ? byPerson(code, sameOf({ factory: input?.factory })) : null }
  if (call === "changes.get" && id && safe(it.seen)) return `show with what: "diff", id: "${id}"${same} gives the lines. review takes seen: "${safe(it.seen)}".`
  if (call === "comments.add" && id) return it.told ? "nothing more. The agent that works on this change has the remark now." : "nothing more. Nobody works on this change now, so the remark only stays with it. To have something done about it: review with verdict: \"send_back\" while the change waits, or a new goal when it is merged."
  if (call === "messages.post" && id) return Array.isArray(it.turns) && it.turns.some(turn => isThing(turn) && turn.who) ? `call wait with for: "${id}"${same}, or go on with something else.` : `nothing more. People read it when they look in. wait with for: "${id}"${same} hears when somebody answers.`
  if (call === "jobs.get" && id) return ["waits", "running"].includes(String(it.state)) ? `call wait with for: "${id}"${same}.` : null
  if (call === "events.wait") {
    if (it.reached === false && String(input?.for).startsWith("room:") && safe(it.mark)) return `call wait again with after: "${safe(it.mark)}"${same}, or tell the person and stop.`
    if (it.reached === false) return "call wait again, or tell the person that it goes on and stop."
    const now = isThing(it.now) ? it.now : {}, wish = Array.isArray(now.answers) ? now.answers.filter(isThing).map(({ wish }) => (isThing(wish) && wish.state === "with-quin" ? safe(wish.id) : null)).find(Boolean) : null
    if (Array.isArray(now.messages) && safe(it.mark)) return `answer with say, or call wait again with after: "${safe(it.mark)}"${same}.`
    if (wish) return `nothing has to be done. To hear what becomes of the wish, call wait with for: "${wish}"${same}.`
    const waits = Array.isArray(now.questions) ? now.questions.find(isThing) : now.kind === "question" || now.options ? now : null, which = waits && safe(waits.id)
    return it.state === "needs-you" ? (which ? answerWith(waits, input, same) : "tell the person what is needed.") : null
  }
  return null
}

// ── The text ─────────────────────────────────────────────────────────────────

type Text = { words?: string | null; lines: string[]; next: string | null; more: string | null }

/** Something that looks like one of our marks is moved a little, so that it is none. */
const LOOKS = /^(?=[^\S\n]*[-\u2010-\u2015\u2212\u2500\uFE58\uFE63\uFF0D_=]{2,}[^\S\n]*(?:from\s+outside|end\s+of))/gimu
export const markOutside: MarkOutside = (text, word) => `---- from outside ${word}: ${own(text.from).replace(/-{2,}/g, "-")} ----\n${visible(text.text).trimEnd().replace(LOOKS, " ")}\n---- end of ${word} ----`

/** In parts of at most `most` characters, at the end of a line where there is one. */
function pieces(text: string, most: number): string[] {
  const parts: string[] = []
  let rest = visible(text).trimEnd()
  while (rest.length > most) {
    const line = rest.lastIndexOf("\n", most), at = line > most / 2 ? line + 1 : /[\uD800-\uDBFF]/.test(rest[most - 1]!) ? most - 1 : most
    parts.push(rest.slice(0, at).replace(/\n$/, "")); rest = rest.slice(at)
  }
  return [...parts, rest]
}

export type Rendered = ReturnType<RenderTool> & { parts: number }
/** `input`: what the tool was called with. `project` and `about`: what the operation was called with. `bytes`: of a file, read before. `now` and `word` are for tests. */
type Given = { most: number; part?: number; now?: number; word?: string; input?: Record<string, unknown>; project?: string | null; about?: Record<string, unknown>; bytes?: Uint8Array | null }

/** Puts it together and cuts it into parts, never inside of a line or between two marks. */
function compose(tool: Tool, text: Text, pen: Pen, o: Given, more: { isError?: boolean; images?: Rendered["images"] } = {}): Rendered {
  const word = o.word ?? crypto.randomUUID().slice(0, 4), room = Math.max(400, o.most - 700), piece = Math.min(PIECE, room - 200)
  const blocks = pen.outside.flatMap(({ from, text: long }) => { const parts = pieces(long, piece); return parts.map((part, i) => markOutside({ from: parts.length > 1 ? `${from}, part ${i + 1} of ${parts.length}` : from, text: part }, word)) })
  // An agent with several factories passes the commands on, and the person has to reach the right one with them.
  const at = safe(o.input?.factory) ?? null, lines = [...(text.words ? [text.words, ""] : []), ...text.lines.map(line => commandsAt(line, at))], next = text.next && commandsAt(text.next, at)
  while (lines.at(-1) === "") lines.pop()
  const chunks = [...lines.flatMap(line => pieces(line, piece)).map(line => ({ text: line, gap: "\n" })), ...blocks.map(block => ({ text: block, gap: "\n\n" }))]
  const sheets: string[] = []
  for (const chunk of chunks) {
    const last = sheets.at(-1)
    if (last !== undefined && last.length + chunk.text.length + 2 <= room) sheets[sheets.length - 1] = `${last}${chunk.gap}${chunk.text}`
    else sheets.push(chunk.text)
  }
  const part = Math.min(Math.max(o.part ?? 0, 0), Math.max(sheets.length - 1, 0)), rest = part + 1 < sheets.length, can = Boolean(target(tool.in).properties?.more), after = afterOf(o.input?.more)
  const onward = rest
    ? can ? `part ${part + 1} of ${sheets.length}. Call ${tool.name} again with the same input and more: "${after}@${part + 1}".` : `${sheets.length - part - 1} more parts of this size were left out. Ask for less at once${tool.name === "read" ? ": first, where or keep" : ", with read"}.`
    : text.more
  const closing = [...(next && !rest ? [`Next: ${next}`] : []), ...(onward ? [`More: ${onward}`] : [])]
  return { text: [sheets[part] ?? "", closing.join("\n")].filter(Boolean).join("\n\n") || "Done.", isError: more.isError ?? false, images: more.images ?? [], parts: sheets.length }
}
/** `more` has the factory's own place in a list and the part of our text: "p_2@1". */
const afterOf = (more: unknown): string => (typeof more === "string" ? more.replace(/@\d+$/, "") : "")
export const placeOf = (more: unknown): { after: string | null; part: number } => ({ after: afterOf(more) || null, part: typeof more === "string" ? Number(/@(\d{1,6})$/.exec(more)?.[1] ?? 0) : 0 })

/** What leads on from a problem. Of the factory's own sentence only the name of the call that shows more is taken. Null: the answer is final. */
function onward({ code, next, at }: Problem): string | null {
  if (next === "") return null
  const said = /^([a-z]+\.[a-z_]+) shows /.exec(next)?.[1], shows = said && isName(said) ? said : code === "not-found" && at ? listOf(at) : null
  return shows ? `${shows} shows what is there.` : Object.hasOwn(errors, code) ? errors[code].next : own(next)
}

export const renderTool = (tool: Tool, call: Name, answer: Answer, o: Given): Rendered => {
  const now = o.now ?? Date.now(), pen = new Pen(now, { project: o.project, ...o.about }), it = operation(call)
  switch (answer.got) {
    case "problem": {
      const { problem } = answer, lines = [own(problem.detail)]
      if (problem.now !== undefined && !nothing(problem.now)) lines.push("It is now:", ...pen.item(isThing(problem.now) && !fault(it.out, problem.now) ? it.out : {}, problem.now))
      // Whoever filled it in wrongly gets the right form at once, without a further call.
      if (problem.code === "wrong" && tool.name === "change") lines.push(`${call} takes ${takes(it.in)}`)
      // Of the factory's own sentence only the names are taken, as everywhere in "Next".
      const give = problem.code === "not-allowed" ? /daychain programs:give ([a-z0-9-]{1,64}) ([a-z_]+\.[a-z_]+)\./.exec(problem.next) : null
      const known = give && isName(give[2]!) ? `tell the person. An owner can give it with: daychain programs:give ${give[1]} ${give[2]}. Do not look for another way around it.` : problem.at === "call" ? "call find with a few words, or with the name of one of these." : problem.code === "wrong" ? (tool.name === "change" ? "correct that and call it again." : "correct that and call it again. find with the name of an operation shows its form.") : onward(problem)
      return compose(tool, { lines, next: known && `${known}${problem.retry ? ` Not before ${problem.retry} s.` : ""}`, more: null }, pen, o, { isError: true })
    }
    case "ask": {
      const { ask } = answer, code = safe(ask.code) ?? ""
      const lines = [`Nothing was done yet. This needs a person's yes:`, ...ask.does.map(point), ...(ask.costs ? [`Costs: ${own(ask.costs)}`] : []), `To confirm: ${ask.ways.map(way => own(way)).join("   or ")}`, `It ends ${ago(ask.ends, now)}.`]
      return compose(tool, { lines, next: byPerson(code, sameOf({ factory: o.input?.factory })), more: null }, pen, o)
    }
    case "try": {
      const { trial } = answer
      const lines = [trial.possible ? "Nothing was changed. It would:" : "It would be refused.", ...trial.would.map(point), ...(trial.possible && trial.checked === false ? ["Not checked: this operation cannot say beforehand whether it is possible."] : []), ...(trial.problem ? [own(trial.problem.detail)] : []), ...(trial.costs ? [`Costs: ${own(trial.costs)}`] : []), ...(trial.asks ? ["A person would have to say yes."] : [])]
      for (const file of trial.files) lines.push(`file ${quoted(file.path)} ${pen.aside(file.diff, "lines of a file")}`)
      return compose(tool, { lines, next: trial.possible ? "show this to the person when it matters, then call it without try." : trial.problem ? onward(trial.problem) : null, more: null }, pen, o)
    }
    case "job": return compose(tool, { lines: [`It goes on by itself as ${safe(answer.job.id) ?? "a job"}. ${own(answer.job.says)}`.trim()], next: safe(answer.job.id) ? `call wait with for: "${answer.job.id}"${sameOf({ factory: o.input?.factory })}, or go on with something else.` : null, more: null }, pen, o)
    case "stream": return compose(tool, { lines: ["This is a stream that does not end. wait and status do the same."], next: null, more: null }, pen, o, { isError: true })
    case "file": {
      const lines = isThing(answer.fields) ? pen.thing(it.out, answer.fields, { close: true }) : [], image = /^image\/(png|jpeg|gif|webp)$/.exec(answer.type), bytes = o.bytes
      if (bytes && image) return compose(tool, { lines, next: null, more: null }, pen, o, { images: [{ type: answer.type, data: Buffer.from(bytes).toString("base64") }] })
      if (bytes && /^text\/|json|xml|javascript|csv/.test(answer.type)) pen.outside.push({ from: "file", text: new TextDecoder().decode(bytes) })
      else lines.push(`It is a file (${own(answer.type)}, ${answer.bytes} bytes) that cannot be shown here.`)
      return compose(tool, { lines, next: null, more: null }, pen, o)
    }
    case "data": return data(tool, call, answer.data, pen, o)
  }
}

function data(tool: Tool, call: Name, value: unknown, pen: Pen, o: Given): Rendered {
  if (call === "operations.find") return compose(tool, found(value as Parameters<typeof found>[0], Boolean(o.input?.words), o.input?.factory !== undefined), pen, o)
  if (call === "operations.get") return compose(tool, shownOne(value as Shown), pen, o)
  if (call === "calls.read") return compose(tool, reading(value as Read, (o.input?.steps ?? []) as Step[], pen), pen, o)
  const it = operation(call), schema = it.out, out = target(schema), next = nextOf(tool, call, value, o.input)
  if (next?.includes("seen: \"")) pen.leave("seen")
  if (!isThing(value)) return compose(tool, { lines: nothing(value) ? ["Nothing there."] : pen.item(schema, value), next, more: null }, pen, o)
  const rows = lists(schema), lines: string[] = []
  // Where it goes on, in the factory's own words for the place.
  const place = safe(value.next), more = place && target(tool.in).properties?.more ? `call ${tool.name} again with more: "${place}".` : null
  if (rows) {
    const items = value.items as unknown[]
    lines.push(...(items.length ? items.flatMap(item => pen.item(rows, item)) : ["Nothing there."]))
    return compose(tool, { lines, next, more }, pen, o)
  }
  let words: string | null = null, rest: string | null = null
  // The pictures and the answers about events have words that the service made. A request has the words of whoever asked.
  if (typeof value.words === "string" && value.words && out.properties?.mark) { const said = commandsAt(value.words, safe(o.input?.factory) ?? null); words = fits(said, WORDS) ? quoted(said.trim()) : pen.aside(said, "words of the factory") }
  if (call === "events.wait") {
    // What somebody said is told as it stands in a room, and not once more as a sentence about it.
    const talk = isThing(value.now) ? [value.now.answers, value.now.messages].find(Array.isArray) : undefined
    if (talk?.length) { lines.push(...talk.flatMap(message => pen.item(MESSAGE, message))); if (safe(value.mark)) lines.push(`mark ${value.mark}`); return compose(tool, { lines, next, more: null }, pen, o) }
    const settled = isThing(value.now) && value.reached === true && !talk ? value.now : null, shape = settled && shapeOf(settled)
    lines.push(value.reached === false ? "Not so yet." : `It is so: ${String(value.state).replace(/-/g, " ")}.`)
    // Its words were said already.
    if (settled && shape) lines.push(...pen.item(shape, "mark" in settled ? { ...settled, words: "" } : settledAsk(shape, settled)))
    return compose(tool, { words, lines, next, more: null }, pen, o)
  }
  if (typeof value.ok === "boolean") return compose(tool, { lines: [`${value.ok ? "" : "It was not done. "}${own(typeof value.says === "string" ? value.says : value.ok ? "Done." : "")}`], next, more: null }, pen, o)
  // Whoever changed something knows what it wrote. The short form is enough then.
  const brief = call === "questions.answer" ? ["title", "answered"] : it.brief ?? (it.effect === "changes" ? briefs.get(nameOf(schema) ?? "") : undefined), gone = new Set(["mark", "next", ...(words ? ["words"] : []), ...(call === "events.since" ? ["more"] : [])])
  lines.push(...pen.thing(schema, value, { only: (brief ?? Object.keys(value)).filter(name => !gone.has(name)), kind: nameOf(schema)?.toLowerCase(), close: it.effect === "changes" && Boolean(brief) }))
  if (target(tool.in).properties?.since && safe(value.mark)) lines.push(`mark ${value.mark}`)
  if (it.brief && tool.name === "show") {
    const left = Object.keys(out.properties ?? {}).filter(name => !it.brief!.includes(name) && !nothing(value[name]))
    if (left.length) rest = `${left.map(name => `${spoken(name)}${Array.isArray(value[name]) ? ` (${(value[name] as unknown[]).length})` : ""}`).join(", ")}: read with call "${call}" and keep: ["${left[0]}"].`
  }
  return compose(tool, { words, lines, next, more: more ?? rest }, pen, o)
}

/** Whether an agent can call it at all, here and now. */
export const forAgents = (name: Name): boolean => hasWay(operation(name), "agent") && isBuilt(operation(name))
