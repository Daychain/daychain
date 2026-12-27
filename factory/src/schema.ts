// Checks a value against the schemas of the Open Factory Spec. It knows the parts
// of JSON Schema 2020-12 that those schemas use, and throws on any other, so that
// a newer copy of the spec can never be checked halfway without anybody noticing.

export type Fault = {
  /** Where it is, for example ["blueprint", "stages", "review", "to"]. */
  at: (string | number)[]
  what: string
  /** For a name that nobody knows: the names that could have been meant. */
  known?: string[]
}
type Schema = boolean | { [keyword: string]: any }
const TYPES: Record<string, string> = { string: "text", number: "a number", integer: "a whole number", boolean: "true or false", array: "a list", object: "a group of names with values", null: "empty" }

/** `schemas` holds each file by its name. `ref` is a file, or a part of one: "factory.schema.json#/$defs/blueprint". */
export function createChecker(schemas: Record<string, Schema>) {
  function find(ref: string, file: string): { schema: Schema; file: string } {
    const [name, pointer = ""] = ref.split("#") as [string, string?], home = name || file
    let schema: any = schemas[home]
    for (const key of pointer.split("/").slice(1)) schema = schema?.[key]
    if (schema === undefined) throw new Error(`The schemas have no ${ref}.`)
    return { schema, file: home }
  }

  function faults(schema: Schema, value: unknown, file: string, at: Fault["at"]): Fault[] {
    if (schema === true) return []
    if (schema === false) return [{ at, what: "is not allowed here" }]
    const found: Fault[] = []
    const add = (what: string): void => void found.push({ at, what })
    const inside = (part: Schema, item: unknown = value, where = at): Fault[] => faults(part, item, file, where)
    const fits = (part: Schema): boolean => inside(part).length === 0
    /** What is wrong with the choice that comes closest. */
    const nearest = (parts: Schema[]): Fault[] => parts.map(part => inside(part)).reduce((a, b) => (b.length < a.length ? b : a))

    for (const [keyword, rule] of Object.entries(schema)) {
      switch (keyword) {
        case "$schema": case "$defs": case "title": case "description": case "default": case "examples": case "deprecated": break
        case "$ref": { const target = find(rule, file); found.push(...faults(target.schema, value, target.file, at)); break }
        case "type": if (![rule].flat().some(type => isType(value, type))) add(typeof value === "number" && !Number.isFinite(value) ? "needs an amount" : `must be ${[rule].flat().map(type => TYPES[type]).join(" or ")}`); break
        case "enum": if (!rule.includes(value)) add(`must be one of: ${rule.map(String).join(", ")}`); break
        case "const": if (!Bun.deepEquals(value, rule)) add(`must be ${JSON.stringify(rule)}`); break
        case "allOf": for (const part of rule) found.push(...inside(part)); break
        case "anyOf": if (!rule.some(fits)) found.push(...nearest(rule)); break
        case "oneOf": {
          const count = rule.filter(fits).length
          if (count === 0) found.push(...nearest(rule))
          if (count > 1) add("fits more than one form, so it is not clear which is meant")
          break
        }
        case "not": if (fits(rule)) add(rule.required ? `must not have ${rule.required.join(" and ")}${rule.required.length > 1 ? " together" : ""}` : "has a form that is not allowed"); break
        case "if": found.push(...inside((fits(rule) ? schema["then"] : schema["else"]) ?? true)); break
        case "then": case "else": break
        case "minimum": if (typeof value === "number" && value < rule) add(`must be at least ${rule}`); break
        case "maximum": if (typeof value === "number" && value > rule) add(`must be at most ${rule}`); break
        case "minLength": if (typeof value === "string" && value.length < rule) add("must not be empty"); break
        case "maxLength": if (typeof value === "string" && value.length > rule) add(`may have at most ${rule} characters`); break
        case "maxItems": if (Array.isArray(value) && value.length > rule) add(`may have at most ${rule} ${rule === 1 ? "entry" : "entries"}`); break
        case "pattern": if (typeof value === "string" && !new RegExp(rule, "u").test(value)) add(`has a form that is not allowed: ${JSON.stringify(value.slice(0, 120))}`); break
        case "minItems": if (Array.isArray(value) && value.length < rule) add(`needs at least ${rule} ${rule === 1 ? "entry" : "entries"}`); break
        case "uniqueItems": if (Array.isArray(value) && value.some((item, index) => value.slice(0, index).some(other => Bun.deepEquals(item, other)))) add("has the same entry twice"); break
        case "items": if (Array.isArray(value)) value.forEach((item, index) => found.push(...inside(rule, item, [...at, index]))); break
        case "minProperties": if (isMap(value) && Object.keys(value).length < rule) add("must not be empty"); break
        case "required": if (isMap(value)) for (const key of rule) if (!Object.hasOwn(value, key)) add(`needs "${key}"`); break
        case "dependentRequired": if (isMap(value)) for (const [key, needs] of Object.entries<string[]>(rule)) for (const other of needs) if (Object.hasOwn(value, key) && !Object.hasOwn(value, other)) add(`"${key}" needs "${other}"`); break
        case "propertyNames": if (isMap(value)) for (const key of Object.keys(value)) found.push(...inside(rule, key, [...at, key]).map(fault => ({ ...fault, what: `is a name that cannot be used here: it ${fault.what}` }))); break
        case "properties": if (isMap(value)) for (const [key, part] of Object.entries<Schema>(rule)) if (Object.hasOwn(value, key)) found.push(...inside(part, value[key], [...at, key])); break
        case "patternProperties": if (isMap(value)) for (const [pattern, part] of Object.entries<Schema>(rule)) for (const key of Object.keys(value)) if (new RegExp(pattern, "u").test(key)) found.push(...inside(part, value[key], [...at, key])); break
        case "additionalProperties": {
          if (!isMap(value)) break
          const patterns = Object.keys(schema["patternProperties"] ?? {}).map(pattern => new RegExp(pattern, "u"))
          for (const key of Object.keys(value)) {
            if (Object.hasOwn(schema["properties"] ?? {}, key) || patterns.some(pattern => pattern.test(key))) continue
            found.push(...(rule === false ? [{ at: [...at, key], what: "is not a setting the spec knows", known: Object.keys(schema["properties"] ?? {}) }] : inside(rule, value[key], [...at, key])))
          }
          break
        }
        default: throw new Error(`The schemas use "${keyword}", which this check does not know.`)
      }
    }
    return found
  }

  return (ref: string, value: unknown): Fault[] => {
    const { schema, file } = find(ref, "")
    return faults(schema, value, file, [])
  }
}

export const isMap = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const isType = (value: unknown, type: string): boolean =>
  type === "null" ? value === null : type === "array" ? Array.isArray(value) : type === "object" ? isMap(value) : type === "integer" ? Number.isInteger(value) : type === "number" ? Number.isFinite(value) : typeof value === type
