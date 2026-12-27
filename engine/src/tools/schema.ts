// Checks arguments against the part of JSON Schema that factory tools use. A
// schema with anything else is refused when the server is built, so a rule that
// would not be checked can never look as if it were.

type Schema = Record<string, unknown>

const known = new Set(["type", "description", "properties", "required", "additionalProperties", "items", "enum", "minItems", "maxItems", "minLength", "maxLength", "minimum", "maximum"])
const types = new Set(["object", "array", "string", "integer", "number", "boolean"])

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

/** Says what is wrong with a schema itself, or null. */
export function schemaFault(schema: unknown, at = "schema"): string | null {
  if (!isObject(schema)) return `${at} is not an object.`
  const odd = Object.keys(schema).find((key) => !known.has(key))
  if (odd !== undefined) return `${at} uses "${odd}", which is not checked here.`
  if (!types.has(String(schema["type"]))) return `${at} needs a type that is one of ${[...types].join(", ")}.`
  for (const [name, inner] of Object.entries((schema["properties"] as Schema | undefined) ?? {})) {
    const fault = schemaFault(inner, `${at}.${name}`)
    if (fault !== null) return fault
  }
  return schema["items"] === undefined ? null : schemaFault(schema["items"], `${at}[]`)
}

/** Says in one sentence what is wrong with a value, or null when it fits. */
export function fault(schema: Schema, value: unknown, at = ""): string | null {
  const name = at === "" ? "The arguments" : `"${at}"`
  switch (schema["type"]) {
    case "object":
      return isObject(value) ? objectFault(schema, value, at) : `${name} must be an object.`
    case "array": {
      if (!Array.isArray(value)) return `${name} must be a list.`
      if (value.length < Number(schema["minItems"] ?? 0)) return `${name} needs at least ${schema["minItems"]} item(s).`
      if (value.length > Number(schema["maxItems"] ?? Infinity)) return `${name} may have at most ${schema["maxItems"]} items.`
      for (const [index, item] of value.entries()) {
        const found = schema["items"] === undefined ? null : fault(schema["items"] as Schema, item, `${at}[${index}]`)
        if (found !== null) return found
      }
      return null
    }
    case "string":
      if (typeof value !== "string") return `${name} must be text.`
      if (value.trim().length < Number(schema["minLength"] ?? 0)) return `${name} may not be empty.`
      if (value.length > Number(schema["maxLength"] ?? Infinity)) return `${name} may have at most ${schema["maxLength"]} characters.`
      break
    case "integer":
    case "number":
      if (typeof value !== "number" || !Number.isFinite(value)) return `${name} must be a number.`
      if (schema["type"] === "integer" && !Number.isInteger(value)) return `${name} must be a whole number.`
      if (value < Number(schema["minimum"] ?? -Infinity)) return `${name} must be at least ${schema["minimum"]}.`
      if (value > Number(schema["maximum"] ?? Infinity)) return `${name} must be at most ${schema["maximum"]}.`
      break
    case "boolean":
      if (typeof value !== "boolean") return `${name} must be true or false.`
  }
  const allowed = schema["enum"] as unknown[] | undefined
  return allowed === undefined || allowed.includes(value) ? null : `${name} must be one of: ${allowed.join(", ")}.`
}

function objectFault(schema: Schema, value: Record<string, unknown>, at: string): string | null {
  const properties = (schema["properties"] ?? {}) as Record<string, Schema>
  const path = (key: string) => (at === "" ? key : `${at}.${key}`)
  for (const key of (schema["required"] ?? []) as string[]) if (!Object.hasOwn(value, key)) return `"${path(key)}" is missing.`
  for (const [key, inner] of Object.entries(value)) {
    if (!Object.hasOwn(properties, key)) {
      if (schema["additionalProperties"] === false) return `"${path(key).slice(0, 80)}" is not known here. Known: ${Object.keys(properties).join(", ") || "nothing"}.`
      continue
    }
    const found = fault(properties[key]!, inner, path(key))
    if (found !== null) return found
  }
  return null
}

const described = (schema: Schema, description?: string): Schema => (description === undefined ? schema : { ...schema, description })

/** Short ways to write the schemas in this folder. */
export const s = {
  text: (description?: string, most = 4000, least = 1): Schema => described({ type: "string", minLength: least, maxLength: most }, description),
  whole: (minimum: number, maximum: number, description?: string): Schema => described({ type: "integer", minimum, maximum }, description),
  flag: (description?: string): Schema => described({ type: "boolean" }, description),
  one: (values: readonly string[], description?: string): Schema => described({ type: "string", enum: [...values] }, description),
  list: (items: Schema, most: number, description?: string, least = 0): Schema => described({ type: "array", items, minItems: least, maxItems: most }, description),
  object: (properties: Record<string, Schema>, required: string[] = Object.keys(properties)): Schema => ({ type: "object", properties, required, additionalProperties: false }),
}
