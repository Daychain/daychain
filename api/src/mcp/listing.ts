// The list of tools as a client gets it. It lies in front of the model for the whole session, so every word in it is paid for again and again.
// Nothing is written here a second time: the list of operations/tools.ts is made shorter by rules. What is left out is checked all the same,
// and whoever does it wrong gets a sentence with the right form.

import type { Name } from "../../contract"
import { project as projectField } from "../../operations/models"
import { operation, target, type JsonSchema } from "../../operations"
import { listed, tools, toolsNow, type Tool } from "../../operations/tools"
import type { Thing } from "./protocol"

/** A digest as an example is only an invitation to send it. */
const MADE_UP = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)\w{8,}$/
/** Without limits, patterns and notes for programs. An example stands in the sentence, where it takes half the room. */
function short(schema: JsonSchema, told = new Set<string>()): JsonSchema {
  const { minLength: _a, maxLength: _b, pattern: _c, minimum: _d, minItems: _e, maxItems: _f, examples, additionalProperties, maximum, default: otherwise, properties, items, required, description, "x-foreign": _g, ...rest } = target(schema)
  const example = typeof examples?.[0] === "string" && !description?.includes(examples[0]) && !MADE_UP.test(examples[0]) ? examples[0] : null
  const whole = [description, example ? `E.g. ${example}` : ""].filter(Boolean).join(" "), said = told.has(whole) ? "" : whole
  // The same sentence once for a tool.
  told.add(whole)
  return {
    ...rest, ...(said ? { description: said } : {}), ...(maximum !== undefined && maximum < 100 ? { maximum } : {}), ...(otherwise === undefined || otherwise === false ? {} : { default: otherwise }),
    ...(typeof additionalProperties === "object" ? { additionalProperties: short(additionalProperties, told) } : {}),
    ...(properties ? { properties: Object.fromEntries(Object.entries(properties).map(([name, field]) => [name, short(field, told)])) } : {}), ...(required?.length ? { required } : {}), ...(items ? { items: short(items, told) } : {}),
  }
}

/** Fields that only an operation takes which cannot be called yet, for example the line of a remark. */
function idle(tool: Tool): (field: string) => boolean {
  const has = (call: Tool["calls"][number]["call"], field: string): boolean => call !== "any" && Object.hasOwn(target(operation(call).in).properties ?? {}, field)
  const gone = tools.find(it => it.name === tool.name)!.calls.filter(it => !tool.calls.some(now => now.call === it.call && now.value === it.value))
  return field => gone.some(it => has(it.call, field)) && !tool.calls.some(it => has(it.call, field) || it.field === field)
}

/** `factories`: how many somebody can choose from. With one there is nothing to choose, so no tool asks. */
export function listing(factories: number, can?: (name: Name) => boolean): Thing[] {
  return toolsNow(can).map(tool => {
    const { properties = {}, ...schema } = target(tool.in), useless = idle(tool), kept = Object.fromEntries(Object.entries(properties).filter(([name]) => (name !== "factory" || factories > 1) && !useless(name)))
    if (kept.project && projectField.examples) kept.project = { type: "string", description: "Its id, when there are several." }
    return { ...listed(tool), inputSchema: { ...short({ ...schema, properties: kept }), type: "object" } }
  })
}
