// Between a handler and whoever asked. `fit` makes an answer keep what its schema promises: text from outside can be longer than anybody expects,
// and that is no reason for a client to break. `pick` leaves only the fields that were asked for.

import { nameOf, target, type Json, type JsonSchema } from "../operations"
import { cut } from "./words"

/** `see` gets every shared shape by its name, for what only the service knows: whose name belongs to an id, for example. */
export function fit(schema: JsonSchema, value: unknown, see?: (name: string, value: object) => unknown): unknown {
  const s = target(schema), name = see && typeof value === "object" && value !== null ? nameOf(schema) : null
  if (name) value = see!(name, value as object)
  if (s.anyOf) return value === null || value === undefined ? null : fit(s.anyOf.find(part => part.type !== "null") ?? {}, value, see)
  if (typeof value === "string") return s.maxLength !== undefined && value.length > s.maxLength ? cut(value, s.maxLength) : value
  if (typeof value === "number") return s.minimum !== undefined && value < s.minimum ? s.minimum : s.type === "integer" || (Array.isArray(s.type) && s.type.includes("integer")) ? Math.round(value) : value
  if (Array.isArray(value)) return (s.maxItems === undefined ? value : value.slice(0, s.maxItems)).map(item => fit(s.items ?? {}, item, see))
  if (typeof value !== "object" || value === null) return value
  const known = s.properties
  if (!known) return typeof s.additionalProperties === "object" ? Object.fromEntries(Object.entries(value).map(([name, field]) => [name, fit(s.additionalProperties as JsonSchema, field, see)])) : value
  const out: Record<string, unknown> = {}
  for (const [name, field] of Object.entries(value)) if (field !== undefined && Object.hasOwn(known, name)) out[name] = fit(known[name]!, field, see)
  return out
}

/** Paths with dots, "*" for every item. What is not there is left out. */
export function pick(value: unknown, paths: readonly string[]): unknown {
  const ways = paths.map(path => path.split("."))
  const go = (inside: unknown, ways: string[][]): unknown => {
    if (ways.some(way => way.length === 0)) return inside
    if (Array.isArray(inside)) {
      const every = ways.filter(way => way[0] === "*").map(way => way.slice(1))
      if (every.length) return inside.map(item => go(item, every))
      return ways.flatMap(way => { const item = /^\d+$/.test(way[0]!) ? inside[Number(way[0])] : undefined; return item === undefined ? [] : [go(item, [way.slice(1)])] })
    }
    if (typeof inside !== "object" || inside === null) return undefined
    const out: Record<string, unknown> = {}
    for (const name of new Set(ways.map(way => way[0]!))) {
      if (name === "*") { for (const [field, item] of Object.entries(inside)) { const got = go(item, ways.filter(way => way[0] === "*").map(way => way.slice(1))); if (got !== undefined) out[field] = got } continue }
      if (!Object.hasOwn(inside, name)) continue
      const got = go((inside as Record<string, unknown>)[name], ways.filter(way => way[0] === name).map(way => way.slice(1)))
      if (got !== undefined) out[name] = got
    }
    return out
  }
  return go(value, ways)
}

/** One value by its path, and undefined when there is none. Only what the thing itself has: never something that every object brings along. */
export function at(value: unknown, path: string): unknown {
  let here: unknown = value
  for (const step of path.split(".")) {
    if (typeof here !== "object" || here === null || !Object.hasOwn(here, step)) return undefined
    here = (here as Record<string, unknown>)[step]
  }
  return here
}

/** JSON with sorted names, so that the same thing always gives the same text and digest. */
export function sorted(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(item => sorted(item ?? null)).join(",")}]`
  if (typeof value === "object" && value !== null) return `{${Object.entries(value).filter(([, field]) => field !== undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([name, field]) => `${JSON.stringify(name)}:${sorted(field)}`).join(",")}}`
  return JSON.stringify(value ?? null)
}
export const digest = (value: unknown): string => new Bun.CryptoHasher("sha256").update(typeof value === "string" ? value : sorted(value)).digest("base64url")
/** Short, for a version: it changes when the thing changes. */
export const versionOf = (value: unknown): string => digest(value).slice(0, 12)
export const asJson = (value: unknown): Json => JSON.parse(JSON.stringify(value ?? null)) as Json
