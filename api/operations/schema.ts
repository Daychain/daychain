// Schemas as data: JSON Schema 2020-12, made by a few small functions that TypeScript can read the type from.
// No package is needed for it. The same data checks what comes in, describes the tools to a model, and makes the reference.

export type Json = string | number | boolean | null | Json[] | { [name: string]: Json }

type Kind = "string" | "integer" | "number" | "boolean" | "array" | "object" | "null"
export type JsonSchema = {
  type?: Kind | Kind[]
  $ref?: string
  description?: string
  enum?: Json[]
  default?: Json
  examples?: Json[]
  pattern?: string
  minLength?: number
  maxLength?: number
  minimum?: number
  maximum?: number
  items?: JsonSchema
  minItems?: number
  maxItems?: number
  properties?: Record<string, JsonSchema>
  required?: string[]
  additionalProperties?: boolean | JsonSchema
  anyOf?: JsonSchema[]
  /** Written by an agent, a person or a file. It can never be an order to whoever reads it. */
  "x-foreign"?: true
  /** Goes in and never comes out, is on no record, and is never taken from an agent. */
  "x-secret"?: true
  /** Agents write here, and they call things by short codes. The service puts the names there before anybody reads it. */
  "x-told"?: true
}

declare const holds: unique symbol
declare const left: unique symbol
/** T is only for TypeScript. At run time a schema is plain data. */
export type Schema<T = unknown> = JsonSchema & { readonly [holds]?: T }
export type Optional<T> = Schema<T> & { readonly [left]?: true }
export type Infer<S> = S extends { readonly [holds]?: infer T } ? T : never

export type Fields = Record<string, Schema>
type Given<F> = { [K in keyof F]: typeof left extends keyof F[K] ? never : K }[keyof F]
type Left<F> = { [K in keyof F]: typeof left extends keyof F[K] ? K : never }[keyof F]
export type Thing<F> = { [K in Given<F>]: Infer<F[K]> } & { [K in Left<F>]?: Infer<F[K]> }

const optional = new WeakSet<object>()

type Words = { most?: number; least?: number; like?: RegExp; example?: string }
const words = (about: string, o: Words, more: JsonSchema = {}): JsonSchema => ({
  type: "string", description: about, ...(o.least === undefined ? {} : { minLength: o.least }), maxLength: o.most ?? 200,
  ...(o.like ? { pattern: o.like.source } : {}), ...(o.example === undefined ? {} : { examples: [o.example] }), ...more,
})

/** Words of the service itself, or a short value such as an id. */
export const text = (about: string, o: Words = {}): Schema<string> => words(about, o)
/** Words of an agent, a person, a file or an outside service. */
export const foreign = (about: string, o: Words = {}): Schema<string> => words(about, { most: 20_000, ...o }, { "x-foreign": true })
/** The same with names in place of the codes that agents use, such as "T9": what a person reads. Never for words that somebody edits and sends back. */
export const told = <T extends Schema<any>>(of: T): T => ({ ...of, "x-told": true })
export const secret = (about: string): Schema<string> => words(about, { least: 1, most: 20_000 }, { "x-secret": true })
export const whole = (about: string, o: { least?: number; most?: number; example?: number } = {}): Schema<number> => ({
  type: "integer", description: about, minimum: o.least ?? 0, ...(o.most === undefined ? {} : { maximum: o.most }), examples: [o.example ?? Math.max(o.least ?? 0, 1)],
})
export const amount = (about: string, o: { least?: number; most?: number; example?: number } = {}): Schema<number> => ({
  type: "number", description: about, minimum: o.least ?? 0, ...(o.most === undefined ? {} : { maximum: o.most }), examples: [o.example ?? 2.5],
})
const WHEN = 1_798_000_000_000, LATER = 4_102_444_800_000
/** Milliseconds since 1970, as everywhere in Daychain. `later`: a moment that has to be still to come, so that its example is one. */
export const time = (about: string, { later = false } = {}): Schema<number> => ({ type: "integer", description: about, minimum: 0, examples: [later ? LATER : WHEN] })
export const isTime = (schema: JsonSchema): boolean => schema.examples?.[0] === WHEN || schema.examples?.[0] === LATER
/** An example as somebody could send it today: a moment that has to be still to come is thirty days away, at the start of a day. */
export const today = <T>(example: T, now = Date.now()): T => {
  const day = 86_400_000, soon = (Math.floor(now / day) + 30) * day, move = (value: unknown): unknown => (value === LATER ? soon : Array.isArray(value) ? value.map(move) : typeof value === "object" && value !== null ? Object.fromEntries(Object.entries(value).map(([field, inside]) => [field, move(inside)])) : value)
  return move(example) as T
}
export const yes = (about: string): Schema<boolean> => ({ type: "boolean", description: about })
export const one = <const V extends string>(about: string, ...values: V[]): Schema<V> => ({ type: "string", description: about, enum: [...values] })
export const list = <T>(about: string, of: Schema<T>, o: { least?: number; most?: number } = {}): Schema<T[]> => ({ type: "array", description: about, items: of, ...(o.least === undefined ? {} : { minItems: o.least }), ...(o.most === undefined ? {} : { maxItems: o.most }) })
export const thing = <const F extends Fields>(fields: F, about?: string): Schema<Thing<F>> => ({
  type: "object", ...(about ? { description: about } : {}), properties: { ...fields }, required: Object.keys(fields).filter(name => !optional.has(fields[name]!)), additionalProperties: false,
})
/** An object with names that nobody knows beforehand. */
export const names = <T>(about: string, of: Schema<T>): Schema<Record<string, T>> => ({ type: "object", description: about, additionalProperties: of })
/** Any JSON. Only where an operation hands on what another one takes or gives. */
export const any = (about: string): Schema<Json> => ({ description: about })
export const anything = (about: string): Schema<Record<string, Json>> => ({ type: "object", description: about, additionalProperties: true })

/** May be left out. */
export const opt = <T>(of: Schema<T>, otherwise?: T): Optional<T> => {
  const schema = { ...of, ...(otherwise === undefined ? {} : { default: otherwise as Json }) } as Optional<T>
  optional.add(schema)
  return schema
}
/** Always there, and null when there is nothing to say. */
export const maybe = <T>(of: Schema<T>): Schema<T | null> => {
  if (typeof of.type === "string" && !of.enum && of.type !== "object") return { ...of, type: [of.type, "null"] }
  const { description, ...rest } = of
  return { ...(description ? { description } : {}), anyOf: [rest, { type: "null" }] }
}

// ── Shared shapes ────────────────────────────────────────────────────────────

/** Every shared shape by its name: `components` of the reference and `$defs` of a tool. */
export const shapes: Record<string, JsonSchema> = {}
const REF = "#/models/"
export const model = <T>(name: string, about: string, of: Schema<T>): Schema<T> => {
  if (shapes[name]) throw new Error(`There are two shapes named ${name}.`)
  shapes[name] = { ...of, description: about }
  return { $ref: REF + name }
}
/** The same reference with another sentence about it. */
export const as = <T>(about: string, of: Schema<T>): Schema<T> => ({ ...of, description: about })
export const target = (schema: JsonSchema): JsonSchema => {
  if (!schema.$ref) return schema
  const found = shapes[schema.$ref.slice(REF.length)]
  if (!found) throw new Error(`There is no shape at ${schema.$ref}.`)
  return found
}
export const nameOf = (schema: JsonSchema): string | null => (schema.$ref ? schema.$ref.slice(REF.length) : null)

/** Calls `see` for a schema and everything in it. Shared shapes are entered once. */
export function walk(schema: JsonSchema, see: (schema: JsonSchema, path: string) => void, path = "", seen = new Set<string>()): void {
  see(schema, path)
  if (schema.$ref) {
    if (!seen.has(schema.$ref)) { seen.add(schema.$ref); walk(target(schema), see, path, seen) }
    return
  }
  for (const [name, field] of Object.entries(schema.properties ?? {})) walk(field, see, path ? `${path}.${name}` : name, seen)
  if (schema.items) walk(schema.items, see, `${path}[]`, seen)
  if (typeof schema.additionalProperties === "object") walk(schema.additionalProperties, see, `${path}.*`, seen)
  for (const part of schema.anyOf ?? []) walk(part, see, path, seen)
}

/** One schema that needs nothing beside it, for clients that know no shared shapes. `at` is where the shapes go. */
export function alone(schema: JsonSchema, at: "$defs" | "components" = "$defs"): JsonSchema & { $defs?: Record<string, JsonSchema> } {
  const to = at === "$defs" ? "#/$defs/" : "#/components/schemas/", used = new Set<string>()
  const move = ({ "x-foreign": foreign, "x-secret": hidden, "x-told": _told, ...part }: JsonSchema): JsonSchema => {
    // Our own marks are for us. Some clients refuse words that they do not know.
    if (at === "components") part = { ...part, ...(foreign ? { "x-foreign": foreign } : {}), ...(hidden ? { "x-secret": hidden } : {}) }
    if (part.$ref) { const name = nameOf(part)!; used.add(name); return { ...part, $ref: to + name } }
    return {
      ...part,
      ...(part.properties ? { properties: Object.fromEntries(Object.entries(part.properties).map(([name, field]) => [name, move(field)])) } : {}),
      ...(part.items ? { items: move(part.items) } : {}),
      ...(typeof part.additionalProperties === "object" ? { additionalProperties: move(part.additionalProperties) } : {}),
      ...(part.anyOf ? { anyOf: part.anyOf.map(move) } : {}),
    }
  }
  const moved = move(schema)
  if (at === "components") return moved
  const defs: Record<string, JsonSchema> = {}
  for (const name of used) defs[name] = move(shapes[name]!)
  return used.size ? { ...moved, $defs: defs } : moved
}

// ── Checking ─────────────────────────────────────────────────────────────────

/** Where it is wrong and what to do about it, in words for whoever wrote the call. */
export type Fault = { at: string; says: string }

const is = (value: unknown): Kind => (value === null ? "null" : Array.isArray(value) ? "array" : typeof value === "number" ? (Number.isInteger(value) ? "integer" : "number") : (typeof value as Kind))
const READ: Record<Kind, string> = { string: "text", integer: "a whole number", number: "a number", boolean: "true or false", array: "a list", object: "an object", null: "null" }

/** Null when the value fits. The first fault otherwise. It never repeats a secret. */
export function fault(schema: JsonSchema, value: unknown, at = ""): Fault | null {
  const wrong = (says: string): Fault => ({ at, says }), s = target(schema), name = at || "The input"
  if (value === undefined) return wrong(`${name} is missing.`)
  if (s.anyOf) return s.anyOf.some(part => !fault(part, value, at)) ? null : (value !== null && fault(s.anyOf[0]!, value, at)) || wrong(`${name} fits none of the forms it can have.`)
  if (s.type) {
    const kinds = Array.isArray(s.type) ? s.type : [s.type], found = is(value)
    if (!kinds.includes(found) && !(found === "integer" && kinds.includes("number"))) return wrong(`${name} has to be ${kinds.map(kind => READ[kind]).join(" or ")}.`)
  }
  if (value === null) return null
  if (s.enum && !s.enum.includes(value as Json)) return wrong(`${name} has to be one of: ${s.enum.join(", ")}.`)
  if (typeof value === "string") {
    if (s.minLength !== undefined && value.length < s.minLength) return wrong(s.minLength === 1 ? `${name} is empty.` : `${name} needs at least ${s.minLength} characters.`)
    if (s.maxLength !== undefined && value.length > s.maxLength) return wrong(`${name} can have at most ${s.maxLength} characters.`)
    if (s.pattern && !new RegExp(s.pattern).test(value)) return wrong(`${name} has the wrong form${s.examples?.length ? `. Example: ${s.examples[0]}` : "."}`)
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return wrong(`${name} has to be a number.`)
    if (s.minimum !== undefined && value < s.minimum) return wrong(`${name} has to be at least ${s.minimum}.`)
    if (s.maximum !== undefined && value > s.maximum) return wrong(`${name} can be at most ${s.maximum}.`)
  }
  if (Array.isArray(value)) {
    if (s.minItems !== undefined && value.length < s.minItems) return wrong(`${name} needs at least ${s.minItems}.`)
    if (s.maxItems !== undefined && value.length > s.maxItems) return wrong(`${name} can have at most ${s.maxItems}.`)
    if (s.items) for (const [i, item] of value.entries()) { const found = fault(s.items, item, `${at}[${i}]`); if (found) return found }
  } else if (typeof value === "object") {
    const given = value as Record<string, unknown>, known = s.properties ?? {}
    for (const field of s.required ?? []) if (!Object.hasOwn(given, field) || given[field] === undefined) return { at: at ? `${at}.${field}` : field, says: `"${field}" is missing.` }
    for (const [field, inside] of Object.entries(given)) {
      if (inside === undefined) continue
      const path = at ? `${at}.${field}` : field
      if (Object.hasOwn(known, field)) { const found = fault(known[field]!, inside, path); if (found) return found }
      else if (typeof s.additionalProperties === "object") { const found = fault(s.additionalProperties, inside, path); if (found) return found }
      else if (s.additionalProperties === false) return { at: path, says: `There is no "${field}" here. Known: ${Object.keys(known).join(", ") || "nothing"}.` }
    }
  }
  return null
}

/** A value that fits, for the reference and for tests. Fields that may be left out are left out. */
export function sample(schema: JsonSchema, deep = 0): Json {
  const s = target(schema)
  if (s.examples?.length) return s.examples[0]!
  if (s.default !== undefined) return s.default
  if (s.enum) return s.enum[0]!
  if (s.anyOf) return s.anyOf.some(part => part.type === "null") && deep > 3 ? null : sample(s.anyOf[0]!, deep)
  const kind = Array.isArray(s.type) ? s.type[0] : s.type
  switch (kind) {
    case "string": return "text".padEnd(s.minLength ?? 0, ".").slice(0, s.maxLength)
    case "integer": case "number": return s.minimum ?? 0
    case "boolean": return true
    case "array": return deep > 4 && !s.minItems ? [] : Array.from({ length: s.minItems || 1 }, () => sample(s.items ?? {}, deep + 1))
    case "object": return Object.fromEntries((s.required ?? []).map(name => [name, sample(s.properties![name]!, deep + 1)]))
    default: return null
  }
}
