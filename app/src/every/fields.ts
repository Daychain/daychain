// What a field of an operation is for the person who fills it in: something to choose, a moment, an amount, a few words. It is
// read from the form in the catalogue, so an operation that is new there has a form here without a line of ours.

import { fault, isTime, operation, target, type JsonSchema, type Name } from "../../../api/operations"
import { choiceName, followsFrom, labelOf, ownHelp } from "./names"
import { helpOf } from "./sentences"
import { thingsFor, type Source, type Values } from "./things"

export type Option = { id: string; name: string; says?: string }
/** A unit that people say, and how many of the catalogue's there are in one. */
export type Unit = { name: string; one: string; of: number }
export type Kind =
  | { is: "line"; example?: string }
  | { is: "text" }
  | { is: "thing"; from: readonly Source[]; many: boolean; /** The choice is a number for the service. */ number: boolean }
  | { is: "one"; of: readonly Option[]; /** The choice is a number for the service. */ number: boolean }
  | { is: "some"; of: readonly Option[] }
  | { is: "yes" }
  | { is: "moment"; ahead: boolean }
  | { is: "money" }
  | { is: "number"; units: readonly Unit[]; least: number; most: number | null; whole: boolean; presets: readonly number[] }
  | { is: "clock" }
  | { is: "days" }
  | { is: "schedule" }
  | { is: "lines" }
  | { is: "pairs"; of: readonly Option[] | null }
  | { is: "group"; fields: readonly Field[] }
  | { is: "groups"; fields: readonly Field[] }
  | { is: "model"; many: boolean; /** For one that nobody uses here yet. */ fields: readonly Field[] }
  | { is: "file"; for: "project" | "handover"; many: boolean }
  | { is: "call"; effect: "reads" | "changes" }
  | { is: "setting" }
  /** Nobody types it in the app: a key, a word, a code. */
  | { is: "secret" }
  /** The app fills it in by itself: what was read before a yes, or a number that has to be new. */
  | { is: "itself" }

export type Field = {
  name: string
  label: string
  help: string
  kind: Kind
  must: boolean
  /** What it says when it is empty on purpose, where that means something. Null: it cannot be. */
  none: string | null
  /** Folded away until somebody wants it. */
  rare: boolean
  schema: JsonSchema
}

/** The parts of a list: a form shows none of it, because the answer has "More". */
const PAGING = new Set(["limit", "after"])
/** What the service wants back from what was shown, and what only a program needs. */
const ITSELF = new Set(["seen", "nonce", "plugins.install:digest", "plugins.update:digest", "releases.go_live:offer", "releases.refuse:offer"])
/** What people fill in although they do not have to. Everything else that may be left out is folded away. */
const USUAL = new Set(["text", "option", "find", "about", "what", "minutes", "until", "state", "title", "value", "goal", "body", "to", "since", "from", "sentence", "on", "models", "cron", "event", "improvements.keep_here:here", "signals.report:severity"])
/** Long in the catalogue and short in life. */
const SHORT = new Set(["path", "url", "source", "folder", "repository", "link", "connector", "where", "server", "address", "to", "place", "page", "file", "check", "start", "commit", "title", "says"])
const NONE: Record<string, string> = { projects: "All, also later ones", usdPerDay: "Only the limit of the factory", usdPerGoal: "No limit", goalsPerDay: "No limit", hours: "At any hour", dayUsd: "Only the limit of the factory", address: "None", port: "None", backMinutes: "Never", liveUntil: "Never", judge: "The same one, which is a weaker check", provider: "The sign-in of the program", secret: "None", ends: "Never", pick: "The factory chooses", position: "The factory puts it in order", version: "The last one that counted" }

const MINUTES: readonly Unit[] = [{ name: "minutes", one: "minute", of: 1 }, { name: "hours", one: "hour", of: 60 }]
const HOURS: readonly Unit[] = [{ name: "hours", one: "hour", of: 1 }, { name: "days", one: "day", of: 24 }]
const MEGABYTES: readonly Unit[] = [{ name: "GB", one: "GB", of: 1024 }, { name: "MB", one: "MB", of: 1 }]
const UNITS: Record<string, { units: readonly Unit[]; presets: readonly number[] }> = {
  minutes: { units: MINUTES, presets: [30, 60, 120] }, backMinutes: { units: MINUTES, presets: [15, 60, 240] }, for: { units: MINUTES, presets: [15, 60, 240] }, hours: { units: HOURS, presets: [4, 24, 72] }, days: { units: [{ name: "days", one: "day", of: 1 }], presets: [1, 7, 30] },
  seconds: { units: [{ name: "seconds", one: "second", of: 1 }], presets: [] }, memoryMb: { units: MEGABYTES, presets: [512, 1024, 2048] }, diskMb: { units: MEGABYTES, presets: [1024, 5120, 10240] }, computersMb: { units: MEGABYTES, presets: [4096, 8192, 16384] },
  resultBytes: { units: [{ name: "KB", one: "KB", of: 1024 }], presets: [] }, runsPerDay: { units: [], presets: [1, 4, 24] },
}

const typeOf = (schema: JsonSchema): string | undefined => (Array.isArray(schema.type) ? schema.type.find((each) => each !== "null") : schema.type)
/** The schema without "or null", and whether null was allowed. */
function open(schema: JsonSchema): { of: JsonSchema; none: boolean } {
  const own = target(schema)
  if (own.anyOf) return { of: target(own.anyOf.find((each) => each.type !== "null") ?? {}), none: own.anyOf.some((each) => each.type === "null") }
  return { of: own, none: Array.isArray(own.type) && own.type.includes("null") }
}
/** Whether an operation takes this field at all. */
export const hasField = (name: Name, field: string): boolean => Object.hasOwn(operation(name).in.properties ?? {}, field)
const optionsOf = (name: Name, field: string, values: readonly unknown[], inside?: string): Option[] => values.map((value) => ({ id: String(value), name: choiceName(inside ? inside : name, field, String(value)), says: followsFrom(field, String(value)) }))
const MODEL = ["program", "provider", "model", "effort"]
const isModel = (schema: JsonSchema): boolean => MODEL.every((each) => schema.properties?.[each])

function kindOf(name: Name, field: string, schema: JsonSchema, inside?: string): Kind {
  const { of } = open(schema)
  const type = typeOf(of)
  const key = `${name}:${field}`
  if (!inside && (ITSELF.has(field) || ITSELF.has(key))) return { is: "itself" }
  if (of["x-secret"]) return { is: "secret" }
  if (isTime(schema) || isTime(of)) return { is: "moment", ahead: field !== "from" && field !== "to" && field !== "since" }
  if (isModel(of)) return { is: "model", many: false, fields: groupOf(name, of, "pick") }
  if (of.items && isModel(target(of.items))) return { is: "model", many: true, fields: groupOf(name, target(of.items), "pick") }
  if (field === "file" && (name === "projects.create" || name === "work.hand_over" || name === "work.return")) return { is: "file", for: name === "projects.create" ? "project" : "handover", many: false }
  if (field === "files" && name === "messages.post") return { is: "file", for: "handover", many: true }
  if (name === "settings.set" && field === "value") return { is: "setting" }
  if (field === "cron") return { is: "schedule" }
  if (field === "days" && type === "array") return { is: "days" }
  if (field === "quietFrom" || field === "quietTo" || (inside === "hours" && (field === "from" || field === "to"))) return { is: "clock" }
  if (field === "input" && inside) return { is: "call", effect: inside === "calls" ? "changes" : "reads" }
  if (type === "boolean") return { is: "yes" }
  if (of.enum) return { is: "one", of: optionsOf(name, field, of.enum, inside), number: false }
  if (type === "array" && of.items && target(of.items).enum) return { is: "some", of: optionsOf(name, field, target(of.items).enum!, inside) }

  const from = thingsFor(name, field, inside)
  if (from && (type === "string" || type === "integer" || type === "array")) return { is: "thing", from, many: type === "array", number: type === "integer" || from.some((each) => each.number === true) }
  if (type === "integer" && of.maximum !== undefined && of.maximum <= 3) return { is: "one", of: optionsOf(name, field, Array.from({ length: of.maximum - (of.minimum ?? 0) + 1 }, (_, i) => (of.minimum ?? 0) + i), inside), number: true }
  if (type === "number" || type === "integer") {
    if (/Usd|^usd/.test(field)) return { is: "money" }
    const { units = [], presets = [] } = Object.hasOwn(UNITS, field) ? UNITS[field]! : {}
    const least = of.minimum ?? 0
    const most = of.maximum ?? null
    return { is: "number", units, least, most, whole: type === "integer", presets: presets.filter((each) => each >= least && (most === null || each <= most)) }
  }
  if (type === "array") {
    const items = target(of.items ?? {})
    return items.properties ? { is: "groups", fields: groupOf(name, items, insideOf(field)) } : { is: "lines" }
  }
  if (type === "object") {
    if (of.properties) return { is: "group", fields: groupOf(name, of, insideOf(field)) }
    const each = typeof of.additionalProperties === "object" ? target(of.additionalProperties) : {}
    return { is: "pairs", of: each.enum ? optionsOf(name, "rule", each.enum) : null }
  }
  // A reason is a sentence, and what is wrong with a plan is more than one.
  if (type === "string" && (of.maxLength ?? 0) > (field === "note" ? 1_000 : 500) && !SHORT.has(field)) return { is: "text" }
  return { is: "line", example: typeof of.examples?.[0] === "string" ? of.examples[0] : undefined }
}
/** The same thing under other names: a task is a task, whether it is made or one is split into it. */
const insideOf = (field: string): string => (field === "spec" || field === "into" ? "task" : field)

function fieldOf(name: Name, field: string, schema: JsonSchema, must: boolean, inside?: string): Field {
  const { of, none } = open(schema)
  const label = labelOf(name, field, inside)
  const help = ownHelp(name, field, inside) ?? helpOf(schema.description ?? of.description ?? "", label)
  return {
    name: field,
    label,
    help,
    kind: kindOf(name, field, schema, inside),
    must,
    none: none ? (Object.hasOwn(NONE, field) ? NONE[field]! : "None") : null,
    rare: !must && !USUAL.has(field) && !USUAL.has(`${name}:${field}`),
    schema,
  }
}
function groupOf(name: Name, schema: JsonSchema, inside?: string): Field[] {
  const must = new Set(schema.required ?? [])
  return Object.entries(schema.properties ?? {}).map(([field, of]) => fieldOf(name, field, of, must.has(field), inside))
}

const known = new Map<Name, readonly Field[]>()
/** The fields of an operation in the order in which a person fills them in: what is needed first, then what is usual, then the rest. */
export function fieldsOf(name: Name): readonly Field[] {
  const before = known.get(name)
  if (before) return before
  const all = groupOf(name, operation(name).in).filter((field) => !PAGING.has(field.name))
  const free = all.filter((field) => !field.must)
  // Two or three fields hide nothing from anybody.
  const few = all.filter((field) => field.kind.is !== "itself").length <= 3
  const ordered = [...all.filter((field) => field.must && field.name === "project"), ...all.filter((field) => field.must && field.name !== "project"), ...free.filter((field) => !field.rare), ...free.filter((field) => field.rare)]
  const fields = few ? ordered.map((field) => ({ ...field, rare: false })) : ordered
  known.set(name, fields)
  return fields
}

// ── What is not right yet ────────────────────────────────────────────────────

/** What is wrong, by the path of the field: "title", "spec.accept", "calls.0.call". */
export type Wrong = Record<string, string>
export const isEmpty = (value: unknown): boolean => value === undefined || value === "" || (Array.isArray(value) && value.length === 0)

const NEEDED: Partial<Record<Kind["is"], string>> = { thing: "Choose one.", one: "Choose one.", model: "Choose one.", moment: "Say when.", schedule: "Say when.", money: "Say how much.", number: "Say how many.", file: "Choose a file.", yes: "Choose one." }

function check(fields: readonly Field[], values: Values, path: string, wrong: Wrong): void {
  for (const field of fields) {
    const at = path ? `${path}.${field.name}` : field.name
    const value = Object.hasOwn(values, field.name) ? values[field.name] : undefined
    const { kind } = field
    // What the app fills in is not the person's to repair. It is missing as long as the answer before it is not there.
    if (kind.is === "itself") {
      if (field.must && value === undefined) wrong[at] = ""
      continue
    }
    if (value === undefined) {
      if (field.must) wrong[at] = NEEDED[kind.is] ?? "This is needed."
      continue
    }
    if (value === null && field.none !== null) continue
    if (kind.is === "model") {
      for (const [i, each] of [value].flat().entries()) check(kind.fields, each as Values, kind.many ? `${at}.${i}` : at, wrong)
      continue
    }
    if (kind.is === "group" && typeof value === "object" && value !== null) {
      check(kind.fields, value as Values, at, wrong)
      continue
    }
    if (kind.is === "groups" && Array.isArray(value)) {
      value.forEach((each, i) => check(kind.fields, each as Values, `${at}.${i}`, wrong))
      if (!Object.keys(wrong).some((key) => key.startsWith(`${at}.`))) say(field, value, at, wrong)
      continue
    }
    say(field, value, at, wrong)
  }
}
function say(field: Field, value: unknown, at: string, wrong: Wrong): void {
  const found = fault(field.schema, value, "It")
  if (found) wrong[at] = found.says === "It is empty." ? (NEEDED[field.kind.is] ?? "This is needed.") : found.says
}

export function wrongIn(name: Name, values: Values): Wrong {
  const wrong: Wrong = {}
  check(fieldsOf(name), values, "", wrong)
  return wrong
}

const DAY = 86_400_000
/** What a program gets when nobody says more: it may look, and nothing else. How much it may spend is always said by a person. */
const GRANT = (now: number): Values => ({ role: "viewer", may: ["look"], limits: { usdPerGoal: null, goalsPerDay: null, callsPerMinute: 120, hours: null }, ends: new Date(now + 90 * DAY).setHours(0, 0, 0, 0) })

/** What a form begins with. Nothing that a person did not choose, except the rights of a program, which begin with the least. */
export function beginWith(name: Name, now = Date.now()): Values {
  return name === "programs.create" ? { grant: GRANT(now) } : {}
}
/** The same input with the field at `path` set. Undefined takes it out. */
export function put(values: Values, name: string, value: unknown): Values {
  const { [name]: _, ...rest } = values
  return value === undefined ? rest : { ...rest, [name]: value }
}
