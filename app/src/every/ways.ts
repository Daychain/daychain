// The same thing from somewhere else: as a command for a terminal, and as the call of another agent. Both are made from what
// stands in the form, so what is copied does what the button would do.

import { commandName, hasWay, operation, type Name } from "../../../api/operations"
import { toolsNow } from "../../../api/operations/tools"
import type { Values } from "./things"

/** "budgetUsd" is "--budget-usd". The rule is that of api/contract.ts, which is not for a browser. A test holds the two together. */
export const optionName = (field: string): string => field.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)

/** A word of a shell. Whatever stands in it is one word there and runs nothing. */
export const quoted = (word: string): string => (/^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`)
const PLAIN = new Set(["string", "number"])

/** The options of one field: a list several times, yes and no as with and without, and what has fields of its own as JSON. */
function optionsFor(field: string, value: unknown): string[] {
  const option = `--${optionName(field)}`
  if (typeof value === "boolean") return [value ? option : `--no-${optionName(field)}`]
  if (Array.isArray(value) && value.length && value.every((each) => PLAIN.has(typeof each))) return value.flatMap((each) => [option, quoted(String(each))])
  if (PLAIN.has(typeof value)) return [option, quoted(String(value))]
  return [option, quoted(JSON.stringify(value))]
}

/** What is typed into a terminal. What is still missing stands between < and >. Null: there is no command for it. */
export function commandFor(name: Name, values: Values, { version, shown = false }: { version?: string | null; /** Only the start of it, before anybody filled in a form. */ shown?: boolean } = {}): string | null {
  const it = operation(name)
  if (!hasWay(it, "command")) return null
  const { args } = it.command
  const start = ["daychain", commandName(name)]
  const placed = args.map((arg) => {
    const value = values[arg]
    return value === undefined || value === "" ? `<${optionName(arg)}>` : quoted(Array.isArray(value) ? value.join(",") : typeof value === "object" ? JSON.stringify(value) : String(value))
  })
  if (shown) return [...start, ...placed].join(" ")
  const given = Object.entries(values).filter(([field, value]) => !args.includes(field) && value !== undefined && value !== "")
  // An option holds words. "Nothing, on purpose" is no word, and only the whole input can say it.
  const whole = given.some(([, value]) => value === null || (Array.isArray(value) && value.length === 0))
  const rest = whole ? ["--input", "-"] : given.flatMap(([field, value]) => optionsFor(field, value))
  const needed = (it.in.required ?? []).filter((field) => !args.includes(field) && values[field] === undefined && field !== "project").flatMap((field) => [`--${optionName(field)}`, `<${optionName(field)}>`])
  return [...start, ...placed, ...rest, ...needed, ...(version ? ["--if", quoted(version)] : []), ...(whole ? ["<<<", quoted(JSON.stringify(Object.fromEntries(given)))] : [])].join(" ")
}

const TOOLS = toolsNow(() => true)
/** The tool of an agent that does it and what it is given. Null: agents do not have it. */
export function toolFor(name: Name, values: Values, version?: string | null): { tool: string; input: Values } | null {
  const it = operation(name)
  if (!hasWay(it, "agent") || it.person?.ask === false) return null
  const input = Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined && value !== ""))
  for (const tool of TOOLS) {
    const call = tool.calls.find((each) => each.call === name)
    if (!call) continue
    const fields = Object.keys(tool.in.properties ?? {})
    if (tool.name === "read") return { tool: "read", input }
    // Its one field for "which" takes the id, whatever the operation calls it.
    if (call.field && call.value) {
      const [main] = it.command.args
      const field = main && !fields.includes(main) ? (fields.includes("id") ? "id" : main) : null
      const { [main ?? ""]: which, ...rest } = input
      const given = field ? { [field]: which ?? `<${main}>`, ...rest } : input
      if (Object.keys(given).every((each) => fields.includes(each))) return { tool: tool.name, input: { [call.field]: call.value, ...given } }
      continue
    }
    if (Object.keys(input).every((each) => fields.includes(each)) && (!call.field || input[call.field] !== undefined || fields.includes(call.field))) return { tool: tool.name, input }
  }
  return it.effect === "reads" ? { tool: "read", input: { steps: [{ as: "it", call: name, input }] } } : { tool: "change", input: { call: name, input, ...(version ? { if: version } : {}) } }
}
export function toolText(name: Name, values: Values, version?: string | null): string | null {
  const found = toolFor(name, values, version)
  return found && (Object.keys(found.input).length ? `${found.tool} ${JSON.stringify(found.input)}` : found.tool)
}
