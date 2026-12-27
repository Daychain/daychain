// Model answers are untrusted text. An answer is either exactly the shape that
// was asked for, or it is refused with faults precise enough to correct it.

import type { Id, ModelPick, Role } from "../contract"
import { askGrant, type SessionGrant } from "../core/grants"
import { middleOut, whole } from "../text"
import { fenced } from "./text"

export { sameModel } from "../judges"

// ── Shapes ───────────────────────────────────────────────────────────────────

/** Reads one value. Adds to `faults` when it does not fit; the result only counts when there are none. */
export type Decode<T> = (value: unknown, at: string, faults: string[]) => T

const show = (value: unknown): string => {
  const text = value === undefined ? "nothing" : JSON.stringify(value)
  return text.length > 60 ? `${text.slice(0, 57)}...` : text
}

export const text = (min: number, max: number): Decode<string> => (value, at, faults) => {
  if (typeof value !== "string") { faults.push(`${at} must be text, not ${show(value)}`); return "" }
  const clean = value.trim()
  if (clean.length < min) faults.push(clean ? `${at} is too short (${clean.length} characters, at least ${min})` : `${at} is empty`)
  if (clean.length > max) faults.push(`${at} is too long (${clean.length} characters, at most ${max})`)
  if (clean.includes("\0")) faults.push(`${at} contains a character that is not allowed`)
  return clean
}

/** A sentence for the owner that stands beside the answer. The work is not judged by it, so an answer is never sent back for one that is missing or long. */
export const aside = (max: number): Decode<string> => value => (typeof value === "string" ? whole(value.replaceAll("\0", ""), max) : "")
/** Fields that may be left out of an answer, with what they are then. */
export const leaving = <T>(without: Partial<T>, inner: Decode<T>): Decode<T> => (value, at, faults) => inner(typeof value === "object" && value !== null && !Array.isArray(value) ? { ...without, ...value } : value, at, faults)

export const bool: Decode<boolean> = (value, at, faults) => {
  if (typeof value !== "boolean") faults.push(`${at} must be true or false, not ${show(value)}`)
  return value === true
}

export const oneOf = <const T extends string | number>(options: readonly T[]): Decode<T> => (value, at, faults) => {
  const found = options.find(option => option === value)
  if (found === undefined) faults.push(`${at} must be one of ${options.join(", ")}, not ${show(value)}`)
  return found as T
}

export const integer: Decode<number> = (value, at, faults) => {
  if (!Number.isSafeInteger(value)) faults.push(`${at} must be a whole number, not ${show(value)}`)
  return value as number
}

export const orNull = <T>(inner: Decode<T>): Decode<T | null> => (value, at, faults) => (value === null ? null : inner(value, at, faults))

export const list = <T>(inner: Decode<T>, min: number, max: number): Decode<T[]> => (value, at, faults) => {
  if (!Array.isArray(value)) { faults.push(`${at} must be a list, not ${show(value)}`); return [] }
  if (value.length < min) faults.push(`${at} has ${value.length} items, at least ${min} needed`)
  if (value.length > max) { faults.push(`${at} has ${value.length} items, at most ${max} allowed`); return [] }
  return value.map((item, index) => inner(item, `${at}[${index}]`, faults))
}

export const shape = <T extends Record<string, unknown>>(fields: { [K in keyof T]: Decode<T[K]> }): Decode<T> => (value, at, faults) => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) { faults.push(`${at} must be an object, not ${show(value)}`); return {} as T }
  const given = value as Record<string, unknown>, result: Record<string, unknown> = {}
  for (const key of Object.keys(given)) if (!Object.hasOwn(fields, key)) faults.push(`${at} has a field "${key}" that was not asked for`)
  for (const key of Object.keys(fields)) {
    if (!Object.hasOwn(given, key)) faults.push(`${at}.${key} is missing`)
    else result[key] = fields[key as keyof T](given[key], `${at}.${key}`, faults)
  }
  return result as T
}

export type Parsed<T> = { ok: true; value: T } | { ok: false; faults: string[] }

/** Accepts one JSON object, bare or as the only code block of the answer, also when some words lead up to it. Two of them are a fault: there is no guessing which one counts. */
export function parseAnswer<T>(raw: string, decode: Decode<T>): Parsed<T> {
  const blocks = [...raw.matchAll(/^```(?:json)?[ \t]*\n([\s\S]*?)\n```[ \t]*$/gm)]
  const only = blocks.length === 1 && blocks[0]?.[1] !== undefined ? blocks[0][1].trim() : blocks.length ? raw.trim() : /^\{[\s\S]*/m.exec(raw)?.[0].trim() ?? raw.trim()
  if (!only) return { ok: false, faults: ["the answer is empty"] }
  if (!only.startsWith("{")) return { ok: false, faults: [`answer with one JSON object and nothing else; this answer starts with ${show(only)}`] }
  let value: unknown
  try { value = JSON.parse(only) } catch { return { ok: false, faults: [jsonFault(only)] } }
  const faults: string[] = []
  const decoded = decode(value, "answer", faults)
  return faults.length ? { ok: false, faults } : { ok: true, value: decoded }
}

/** Names the usual reasons. The runtime's own message carries no position. */
function jsonFault(source: string): string {
  let depth = 0, inString = false
  for (let i = 0; i < source.length; i++) {
    const char = source[i]
    if (inString) {
      if (char === "\\") i++
      else if (char === '"') inString = false
      else if (char === "\n") return `the JSON is broken: a text has a real line break in it near ${show(source.slice(Math.max(0, i - 40), i))}; write \\n`
    } else if (char === '"') inString = true
    else if (char === "{" || char === "[") depth++
    else if (char === "}" || char === "]") {
      depth--
      if (depth === 0 && source.slice(i + 1).trim()) return `there is text after the JSON object: ${show(source.slice(i + 1).trim())}`
    }
  }
  if (inString || depth > 0) return "the JSON stops before it is complete; give a shorter answer that ends properly"
  return "the answer is not valid JSON; look for a missing comma, a trailing comma or an unescaped quote inside a text"
}

// ── Asking ───────────────────────────────────────────────────────────────────

export type AskRequest = {
  role: Role; goal: Id; task: Id | null; pick: ModelPick; system: string; prompt: string; grant: SessionGrant
  /** `system` is all the model is told. Left out: it holds the rules of one step, and what the factory tells this role is added to it. */
  whole?: boolean
}

/** `ok: false` means the call itself failed: no model, no network, a crash. Never that the answer was poor. */
export type AskReply =
  | { ok: true; text: string; attempt: number; /** The model that really answered. */ model: string; cost: number; ms: number }
  | { ok: false; detail: string; cost: number; ms: number }

/** One session: the brief in, the final text out. The engine records the attempt and serves the granted tools. */
export interface Models {
  ask(request: AskRequest): Promise<AskReply>
  /** Characters of a question that fit this model and leave it room to answer. Left out: enough for every question. */
  room?(pick: ModelPick): number
}

/** The sizes in the questions were chosen for a model that has this much room. */
const WIDE = 240_000
/** What the smallest of these models can take of a full question, from 0 to 1. */
export const shareOf = (room: Models["room"], picks: ModelPick[]): number => Math.min(1, ...picks.map(pick => (room?.(pick) ?? WIDE) / WIDE))
/** Material for a question, cut in the middle to what the model can take. */
export const fencedTo = (share: number) => (name: string, text: string, max: number): string => fenced(name, text, Math.floor(max * share))

export type Trail = { calls: number; cost: number; ms: number; faults: string[] }
export const newTrail = (): Trail => ({ calls: 0, cost: 0, ms: 0, faults: [] })

export type Answer<T> =
  | { ok: true; value: T; attempt: number; model: string }
  | { ok: false; why: "infra" | "unusable"; detail: string }

const RETRIES = 2

/**
 * Asks until the answer has the right shape and passes `check`, with at most two
 * retries. The brief stays first and unchanged, so a retry reuses the prompt cache.
 */
export async function askFor<T>(models: Models, request: Omit<AskRequest, "grant">, decode: Decode<T>, check: (value: T) => string[], trail: Trail): Promise<Answer<T>> {
  const cut = fencedTo(shareOf(models.room, [request.pick]))
  let prompt = request.prompt, faults: string[] = []
  for (let call = 0; call <= RETRIES; call++) {
    const reply = await models.ask({ ...request, prompt, grant: askGrant(request.role, request.task) })
      .catch((error: unknown): AskReply => ({ ok: false, detail: error instanceof Error ? error.message : String(error), cost: 0, ms: 0 }))
    trail.calls++; trail.cost += reply.cost; trail.ms += reply.ms
    if (!reply.ok) return { ok: false, why: "infra", detail: reply.detail }
    const parsed = parseAnswer(reply.text, decode)
    faults = parsed.ok ? check(parsed.value) : parsed.faults
    if (parsed.ok && !faults.length) return { ok: true, value: parsed.value, attempt: reply.attempt, model: reply.model }
    trail.faults.push(...faults)
    prompt = `${request.prompt}\n\n# Your previous answer was refused\n${cut("previous answer", reply.text, 40_000)}\n\n# What to correct\n${bullets(faults)}\nGive the complete corrected answer.`
  }
  return { ok: false, why: "unusable", detail: middleOut(faults.join("; "), 600) }
}

export const bullets = (lines: string[]): string => lines.map(line => `- ${line}`).join("\n")

/** Models are listed from cheapest to strongest, so each further round uses a stronger one while there is one. */
export function pickAt(picks: ModelPick[], round: number): ModelPick {
  const pick = picks[Math.min(round, picks.length - 1)]
  if (!pick) throw new Error("No model is configured for this role.")
  return pick
}
