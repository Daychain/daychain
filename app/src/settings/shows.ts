// What a setting holds, as a person reads it, and back from what somebody typed. A value comes from files that people write by
// hand, so it can have another form than the map says: then it is shown as it is and not changed here.

import { sayWhen } from "../ui/When"
import type { Setting } from "./map"

type Holds = Setting["holds"]
type Plain = Record<string, unknown>

const isThing = (value: unknown): value is Plain => typeof value === "object" && value !== null && !Array.isArray(value)
export const isEmpty = (value: unknown): boolean => value === null || value === undefined || value === "" || (Array.isArray(value) && !value.length) || (isThing(value) && !Object.keys(value).length)

const UNITS: Partial<Record<Holds["is"], [one: string, many: string]>> = { minutes: ["minute", "minutes"], days: ["day", "days"], megabytes: ["MB", "MB"] }

/** The values of a list, also of one that has a name around it: { allowedHosts: [...] }. Null: it is no list of words. */
export function linesOf(value: unknown): string[] | null {
  if (value === null || value === undefined) return []
  if (Array.isArray(value)) return value.every((each) => typeof each === "string" || typeof each === "number") ? value.map(String) : null
  if (!isThing(value)) return null
  const lists = Object.values(value)
  return lists.length === 1 && Array.isArray(lists[0]) ? linesOf(lists[0]) : null
}
/** The same, back into the form it had. */
export function withLines(value: unknown, lines: string[]): unknown {
  const [name] = isThing(value) ? Object.keys(value) : []
  return name === undefined ? lines : { [name]: lines }
}

const PROGRAMS: Record<string, string> = { "claude-code": "Claude Code", claude: "Claude Code", codex: "Codex", ollama: "Ollama" }
const large = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)
export const programOf = (id: string): string => (Object.hasOwn(PROGRAMS, id) ? PROGRAMS[id]! : large(id))
/** "Claude Code, sonnet". The files write a program as `type`, the service as `program`. */
export function modelOf(value: unknown): string | null {
  if (typeof value === "string") return value || null
  if (!isThing(value)) return null
  const program = value.type ?? value.program ?? value.provider
  const says = [typeof program === "string" ? programOf(program) : "", typeof value.model === "string" ? value.model : ""].filter(Boolean)
  return says.length ? says.join(", ") : null
}

const sentence = (many: number, one: string, more: string): string => `${many} ${many === 1 ? one : more}`

/** A moment inside a sentence. Names of days keep their capital. */
export const saidWhen = (at: number, now: number): string => sayWhen(at, now).replace(/^(Yesterday|Tomorrow)/, (word) => word.toLowerCase())

/** One line. Null: it has no form that fits on one, and is read on its own. */
export function shows(holds: Holds, value: unknown): string | null {
  if (holds.is === "switch") return typeof value === "boolean" ? (value ? "On" : "Off") : null
  if (isEmpty(value)) return ("none" in holds && holds.none) || "Not set"
  if (holds.is === "choice") return typeof value === "string" ? (Object.hasOwn(holds.options, value) ? holds.options[value]! : value) : null
  if (holds.is === "model") return modelOf(value)
  if (typeof value === "number") {
    if (holds.is === "dollars") return `$${value % 1 ? value.toFixed(2) : value}`
    if (holds.is === "percent") return `${value} percent`
    const unit = UNITS[holds.is]
    return unit ? sentence(value, ...unit) : String(value)
  }
  if (holds.is === "command" && Array.isArray(value)) return value.map(String).join(" ")
  const lines = linesOf(value)
  if (lines) return lines.length ? (lines.length > 3 ? `${lines.slice(0, 2).join(", ")} and ${lines.length - 2} more` : lines.join(", ")) : (("none" in holds && holds.none) || "None")
  if (typeof value === "string") return value.includes("\n") || value.length > 90 ? null : value
  return null
}

/** The whole of it, for who opens it. */
export const whole = (value: unknown): string => (typeof value === "string" ? value : (linesOf(value)?.join("\n") ?? JSON.stringify(value, null, 2) ?? ""))

// ── Numbers ──────────────────────────────────────────────────────────────────

type Counted = Extract<Holds, { least: number }>
export const isCounted = (holds: Holds): holds is Counted => "least" in holds

/** How far one press goes. An amount that is no whole number goes in small steps, so that 0.5 does not become 1.5. */
export function stepOf(holds: Counted, value: number): number {
  if (value % 1) return 0.1
  if (holds.is === "megabytes") return value >= 4_096 ? 1_024 : 256
  if (holds.is === "minutes") return value >= 120 ? 60 : value >= 10 ? 5 : 1
  return value >= 1_000 ? 100 : value >= 100 ? 10 : value >= 20 ? 5 : 1
}
/** One step from here. Null at the end. */
export function stepped(holds: Counted, value: number, by: 1 | -1): number | null {
  const next = Math.min(holds.most ?? Infinity, Math.max(holds.least, Number((value + by * stepOf(holds, value)).toFixed(2))))
  return next === value ? null : next
}

export type Typed = { value: unknown } | { wrong: string }
/** What somebody typed for a number. Empty means none, where the map has a word for none. */
export function typedNumber(holds: Counted, text: string): Typed {
  const plain = text.trim().replace(/^\$\s*/, "").replace(",", ".")
  if (!plain) return holds.none ? { value: null } : { wrong: "It needs a number." }
  const value = Number(plain)
  if (!/^\d*\.?\d+$/.test(plain) || !Number.isFinite(value)) return { wrong: "This is not a number." }
  if (value < holds.least) return { wrong: `The least is ${holds.least}.` }
  if (holds.most !== undefined && value > holds.most) return { wrong: `The most is ${holds.most}.` }
  return { value }
}

/** One on each line, without empty ones and without the same one twice. */
export const typedLines = (text: string): string[] => [...new Set(text.split("\n").map((line) => line.trim()).filter(Boolean))]

export const isSame = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
