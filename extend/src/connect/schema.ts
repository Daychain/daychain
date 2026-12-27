// Turns the schema of a stranger's tool into the words that the engine checks.
// What cannot be said in them is not checked here but told to the agent in words,
// and it is named in `unchecked`. The service checks it itself in any case.

import { schemaFault } from "../../../engine/src/tools/schema"
import { oneLine } from "../../../engine/src/text"
import { HIDDEN } from "../../../factory/src/text"

export type Translated = { schema: Schema; unchecked: string[]; /** Why nothing can be made of it. */ fault: string | null }
type Schema = Record<string, unknown>

const DEEPEST = 12, MOST_PARTS = 4_000, MOST_BYTES = 32_768
/** A long text tells an agent little more than a short one, and somebody pays for it in every session. */
const TEXTS = [700, 240, 90, 0]
const NAME = /^[^\p{Cc}\p{Cf}\s"`\\]{1,100}$/u
/** Says nothing about what is allowed. */
const SILENT = new Set(["$schema", "$id", "$anchor", "$comment", "$defs", "definitions", "title", "description", "default", "examples", "example", "deprecated", "readOnly", "writeOnly", "nullable", "contentEncoding", "contentMediaType"])

const isObject = (value: unknown): value is Schema => typeof value === "object" && value !== null && !Array.isArray(value)
const clean = (text: unknown): string => (typeof text === "string" ? oneLine(text.replace(HIDDEN, ""), 4_000) : "")
const short = (value: unknown, most = 160): string => { const text = clean(JSON.stringify(value) ?? ""); return text.length > most ? `${text.slice(0, most - 3)}...` : text }
const typeOf = (value: unknown): string => (typeof value === "number" ? (Number.isInteger(value) ? "integer" : "number") : typeof value)

export function translate(raw: unknown): Translated {
  for (const most of TEXTS) {
    const made = once(raw, most)
    if (made.fault !== null || JSON.stringify(made.schema).length <= MOST_BYTES || most === 0) {
      if (made.fault === null && JSON.stringify(made.schema).length > MOST_BYTES) return { ...made, fault: "The list of what it takes is too long." }
      return made
    }
  }
  throw new Error("unreachable")
}

function once(raw: unknown, most: number): Translated {
  const unchecked: string[] = []
  let parts = 0
  const note = (path: string, what: string): void => { if (unchecked.length < 40) unchecked.push(`${path || "all of it"}: ${what}`) }

  /** What a reference points to, inside the same schema only. */
  const target = (ref: string): unknown => {
    if (ref === "#") return raw
    if (!ref.startsWith("#/")) return undefined
    let at: unknown = raw
    for (const step of ref.slice(2).split("/").map(part => decode(part).replaceAll("~1", "/").replaceAll("~0", "~"))) {
      if (typeof at !== "object" || at === null || !Object.hasOwn(at, step)) return undefined
      at = (at as Schema)[step]
    }
    return at
  }

  /** Null when it can be anything, or something the engine has no word for. `also` collects what has to be said in words. */
  const node = (given: unknown, path: string, depth: number, open: readonly string[], also: string[]): Schema | null => {
    if (++parts > MOST_PARTS || depth > DEEPEST) return null
    if (!isObject(given)) return null
    let from = given
    if (typeof from["$ref"] === "string") {
      const ref = from["$ref"], found = open.includes(ref) ? undefined : target(ref)
      if (!isObject(found)) { note(path, open.includes(ref) ? "contains itself" : "points to somewhere else"); return null }
      from = { ...found, ...Object.fromEntries(Object.entries(from).filter(([key]) => key !== "$ref")) }
      open = [...open, ref]
      if (typeof from["$ref"] === "string") return node(from, path, depth + 1, open, also)
    }
    for (const key of ["anyOf", "oneOf", "allOf"]) {
      const ways = from[key]
      if (!Array.isArray(ways) || from["type"] !== undefined) continue
      const real = ways.filter(way => !(isObject(way) && (way["type"] === "null" || way["const"] === null)))
      const { [key]: _, ...rest } = from
      const merged = real.length === 1 ? real[0] : key === "allOf" ? together(real) : oneOfValues(real)
      if (isObject(merged)) return node({ ...merged, ...rest }, path, depth + 1, open, also)
      note(path, `one of ${real.length} kinds`)
      also.push(`One of: ${short(real, 400)}.`)
      return null
    }

    const values = from["const"] !== undefined ? [from["const"]] : Array.isArray(from["enum"]) ? from["enum"].filter(value => value !== null) : null
    let type = from["type"]
    if (Array.isArray(type)) { const real = type.filter(item => item !== "null"); type = real.length === 2 && real.includes("integer") && real.includes("number") ? "number" : real.length === 1 ? real[0] : real }
    if (type === undefined) type = values?.length ? (new Set(values.map(typeOf)).size === 1 ? typeOf(values[0]) : undefined) : isObject(from["properties"]) ? "object" : from["items"] !== undefined ? "array" : undefined
    if (typeof type !== "string" || !["object", "array", "string", "integer", "number", "boolean"].includes(type)) {
      note(path, Array.isArray(type) ? `can be ${type.map(clean).join(" or ")}` : "can be anything")
      if (Array.isArray(type)) also.push(`Can be ${type.map(clean).join(" or ")}.`)
      if (values) also.push(`One of: ${short(values, 400)}.`)
      return null
    }

    const made: Schema = { type }, known = new Set(["type", "enum", "const"])
    const number = (key: string, to = key, plus = 0): void => { known.add(key); const value = from[key]; if (typeof value === "number" && Number.isFinite(value)) made[to] = value + plus }
    if (values) {
      if (values.length && values.length <= 300 && values.every(value => typeOf(value) === type || (type === "number" && typeof value === "number"))) made["enum"] = values.map(value => (typeof value === "string" ? value.replace(HIDDEN, "") : value))
      else { note(path, "only some values"); also.push(`One of: ${short(values, 400)}.`) }
    }
    if (type === "string") { number("minLength"); number("maxLength") }
    if (type === "integer" || type === "number") {
      number("minimum"); number("maximum")
      for (const [key, to, step] of [["exclusiveMinimum", "minimum", 1], ["exclusiveMaximum", "maximum", -1]] as const) if (typeof from[key] === "number") {
        known.add(key)
        if (type === "integer" && Number.isInteger(from[key])) made[to] = step > 0 ? Math.max(Number(made[to] ?? -Infinity), from[key] + 1) : Math.min(Number(made[to] ?? Infinity), from[key] - 1)
        else { note(path, `${step > 0 ? "more" : "less"} than ${from[key]}`); also.push(`${step > 0 ? "More" : "Less"} than ${from[key]}.`) }
      }
    }
    if (type === "array") {
      number("minItems"); number("maxItems"); known.add("items")
      const inside: string[] = [], items = from["items"] === undefined || from["items"] === true ? null : node(from["items"], `${path}[]`, depth + 1, open, inside)
      if (items) made["items"] = items
      if (inside.length && !items) also.push(`Each item: ${inside.join(" ")}`)
    }
    if (type === "object") objectOf(from, made, known, path, depth, open, also)
    // "int32" and the like say how a number is kept there, and nothing an agent could get wrong.
    if (type === "integer" || type === "number") known.add("format")
    else if (typeof from["format"] === "string") { known.add("format"); note(path, `the form "${short(from["format"], 40).replaceAll('"', "")}"`); also.push(`Form: ${clean(from["format"]).slice(0, 40)}.`) }
    if (typeof from["pattern"] === "string") { known.add("pattern"); note(path, "a pattern"); if (from["pattern"].length <= 160) also.push(`Pattern: ${clean(from["pattern"])}`) }
    const lost = Object.keys(from).filter(key => !known.has(key) && !SILENT.has(key) && !key.startsWith("x-"))
    if (lost.length) { note(path, `rules it has besides (${lost.map(key => clean(key).slice(0, 30)).join(", ")})`); if (lost.some(key => ["anyOf", "oneOf", "allOf", "not", "if", "dependentRequired"].includes(key))) also.push(`Also: ${short(Object.fromEntries(lost.map(key => [key, from[key]])), 300)}.`) }
    if (from["default"] !== undefined && from["default"] !== null) also.push(`Default: ${short(from["default"], 80)}.`)
    const says = words(from["description"], also, most)
    if (says) made["description"] = says
    return made
  }

  const objectOf = (from: Schema, made: Schema, known: Set<string>, path: string, depth: number, open: readonly string[], also: string[]): void => {
    for (const key of ["properties", "required", "additionalProperties"]) known.add(key)
    const wanted = Array.isArray(from["required"]) ? from["required"].filter((name): name is string => typeof name === "string") : []
    const properties: [string, Schema][] = [], told: string[] = []
    for (const [name, inner] of Object.entries(isObject(from["properties"]) ? from["properties"] : {})) {
      const at = path ? `${path}.${name}` : name
      if (!NAME.test(name)) {
        if (wanted.includes(name)) throw new Unusable("It needs a value with a name that cannot be shown.")
        note(path, "a value with a name that cannot be shown")
        continue
      }
      const inside: string[] = [], found = node(inner, at, depth + 1, open, inside)
      if (found) properties.push([name, found])
      else { if (!isObject(inner)) note(at, "can be anything"); told.push(`"${name}": ${words(isObject(inner) ? inner["description"] : "", inside, most) || "any value."}`) }
    }
    // From entries, so that a value named __proto__ is a value like any other.
    if (properties.length || from["properties"] !== undefined) made["properties"] = Object.fromEntries(properties)
    // Such a name is only text that an agent reads, and nobody can give it a value.
    if (wanted.some(name => !told.some(line => line.startsWith(`"${name}": `)) && !properties.some(([one]) => one === name))) throw new Unusable("It needs a value that it does not describe.")
    if (wanted.length) made["required"] = [...new Set(wanted)]
    if (told.length) also.push(`Takes besides, not checked here: ${told.join(" ")}`)
    const more = from["additionalProperties"]
    if (more === false && !told.length) made["additionalProperties"] = false
    else if (isObject(more) && Object.keys(more).length) { note(path, "values under names of your own"); also.push(`Other names may be used, each with: ${short(more, 200)}.`) }
  }

  try {
    if (!isObject(raw)) return { schema: { type: "object" }, unchecked, fault: raw === undefined ? null : "What it takes is not described in a way that can be read." }
    const also: string[] = [], made = node({ ...raw, type: raw["type"] ?? "object" }, "", 0, ["#"], also)
    if (!made || made["type"] !== "object") return { schema: { type: "object" }, unchecked, fault: "What it takes is not described in a way that can be read." }
    if (parts > MOST_PARTS) return { schema: { type: "object" }, unchecked, fault: "The list of what it takes is too long." }
    return { schema: made, unchecked, fault: schemaFault(made) === null ? null : "What it takes cannot be checked." }
  } catch (error) {
    if (error instanceof Unusable) return { schema: { type: "object" }, unchecked, fault: error.message }
    throw error
  }
}

class Unusable extends Error {}

const decode = (part: string): string => { try { return decodeURIComponent(part) } catch { return part } }
const words = (own: unknown, also: string[], most: number): string => {
  const text = clean(own), rest = also.join(" "), room = Math.max(0, most - rest.length)
  return [text.length > room ? (room > 20 ? `${text.slice(0, room - 3).trimEnd()}...` : "") : text, most === 0 ? "" : rest.slice(0, 1_200)].filter(Boolean).join(" ")
}

/** Several ways that are each only a value become one list of values. */
function oneOfValues(ways: unknown[]): Schema | null {
  if (!ways.length || !ways.every(isObject)) return null
  const values = ways.flatMap(way => (way["const"] !== undefined ? [way["const"]] : Array.isArray(way["enum"]) ? way["enum"] : [undefined]))
  return values.includes(undefined) || new Set(values.map(typeOf)).size !== 1 ? null : { enum: values }
}
/** Several objects that count together become one. */
function together(ways: unknown[]): Schema | null {
  if (!ways.length || !ways.every((way): way is Schema => isObject(way) && isObject(way["properties"]) && Object.keys(way).every(key => ["type", "properties", "required", "description", "title"].includes(key)))) return null
  return { type: "object", properties: Object.fromEntries(ways.flatMap(way => Object.entries(way["properties"] as Schema))), required: ways.flatMap(way => (Array.isArray(way["required"]) ? way["required"] : [])) }
}
