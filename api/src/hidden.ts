// What is marked `x-secret` goes in and never comes out, and it never reaches the disk: not in a request that waits for a yes, not under a key, and
// not as a plain digest, because a word can be short enough to be found by trying.

import { createHmac, randomBytes } from "node:crypto"
import { isName, operation, target, type JsonSchema } from "../operations"
import { digest, sorted } from "./fit"

/** Only in memory, and new at every start. What was marked with it before says nothing any more. */
const KEY = randomBytes(32)
const mark = (text: string): string => createHmac("sha256", KEY).update(text).digest("base64url")

/** The value without what is secret in it, however deep that lies. Undefined: it is itself a secret. */
export function bare(schema: JsonSchema, value: unknown): unknown {
  if (value === undefined || value === null) return value
  const s = target(schema)
  if (s["x-secret"]) return undefined
  if (s.anyOf) return s.anyOf.reduce<unknown>((left, part) => bare(part, left), value)
  if (Array.isArray(value)) return value.map(item => bare(s.items ?? {}, item) ?? null)
  if (typeof value !== "object") return value
  const other = typeof s.additionalProperties === "object" ? s.additionalProperties : {}
  return Object.fromEntries(Object.entries(value).flatMap(([name, inside]) => { const left = bare(s.properties?.[name] ?? other, inside); return left === undefined ? [] : [[name, left] as const] }))
}

/** What may be written down of an input. Several calls in one carry the inputs of others, and each of those has secrets of its own. */
export function written(name: string, input: unknown): unknown {
  if (!isName(name)) return input
  if (name !== "calls.run") return bare(operation(name).in, input)
  const { calls, ...rest } = input as { calls: { call: string; input?: unknown }[] }
  return { ...rest, calls: calls.map(step => ({ ...step, input: written(step.call, step.input) })) }
}

/**
 * The digest of a call that may be kept: of name, input and `more`. With a secret in the input it has three parts: the digest without the secrets,
 * which start of the service made it, and that start's own mark of all of it.
 */
export function digestOf(name: string, input: unknown, ...more: unknown[]): string {
  const kept = written(name, input), whole = digest([name, input, ...more])
  return sorted(kept) === sorted(input) ? whole : `${digest([name, kept, ...more])} ${mark("")} ${mark(whole)}`
}
/** Whether a digest of `digestOf` was made of an input with a secret in it. */
export const hides = (made: string): boolean => made.includes(" ")
/** The same call. The mark of an earlier start cannot be checked any more, so then all but the secrets counts. */
export function sameCall(before: string, now: string): boolean {
  const [a, start, all] = before.split(" "), [b, mine, own] = now.split(" ")
  return a === b && hides(before) === hides(now) && (start !== mine || all === own)
}
