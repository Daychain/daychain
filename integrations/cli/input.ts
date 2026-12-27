// From the words of a command to the input of an operation, by its schema. Nothing about a single operation stands here.

import { readFileSync, statSync } from "node:fs"
import { resolve } from "node:path"
import { LIMITS, optionName, type WayContext } from "../../api/contract"
import { fault, isTime, target, type Json, type JsonSchema, type Operation } from "../../api/operations"
import { usage } from "../src/trouble"

type Words = Pick<WayContext, "args" | "options" | "folder"> & { terminal: Pick<WayContext["terminal"], "stdin"> }
export type Kind = "text" | "secret" | "whole" | "number" | "time" | "yes" | "list" | "json"

const typesOf = (schema: JsonSchema): string[] => (schema.anyOf ?? [schema]).flatMap(part => { const { type } = target(part); return type ?? [] })
export function kindOf(schema: JsonSchema): Kind {
  const s = target(schema), types = typesOf(s)
  if (s["x-secret"]) return "secret"
  if (types.includes("array")) return "list"
  if (types.includes("boolean")) return "yes"
  if (types.includes("string")) return "text"
  // Milliseconds since 1970 are a whole number like any other for a program. A person writes a date.
  if (types.includes("integer")) return isTime(s) ? "time" : "whole"
  return types.includes("number") ? "number" : "json"
}
const mayBeNull = (schema: JsonSchema): boolean => typesOf(target(schema)).includes("null")
/** Texts of this length are rather written in a file than on a command line. */
const isLong = (schema: JsonSchema): boolean => (target(schema).maxLength ?? 0) >= 4_000

/** The value that a command shows in its help: <goal>, <dollars>. */
export function takesOf(field: string, schema: JsonSchema): string {
  const s = target(schema), items = s.items ? target(s.items) : null
  switch (kindOf(schema)) {
    case "secret": return "@<file>"
    case "whole": return "<number>"
    case "number": return /[Dd]ollar/.test(s.description ?? "") || /[Uu]sd/.test(field) ? "<dollars>" : "<number>"
    case "time": return "<date>"
    case "json": return "<json>"
    case "list": return items?.enum ? `<${items.enum.length > 4 ? "one" : items.enum.join("|")}>` : items?.type === "object" || items?.anyOf ? "<json>" : `<${optionName(field).replace(/s$/, "")}>`
    default: return s.enum && s.enum.length <= 4 ? `<${s.enum.filter(value => value !== null).join("|")}>` : `<${optionName(field)}>`
  }
}
/** What stands in the help beside it. */
export function aboutOf(schema: JsonSchema, required: boolean): string {
  const s = target(schema), description = (schema.description ?? s.description ?? "").replace(/\.$/, ""), items = s.items ? target(s.items) : null, choices = s.enum ?? items?.enum
  const more = [
    ...(required ? ["needed"] : []),
    ...(choices && choices.length > 4 ? [`one of ${choices.filter(value => value !== null).join(", ")}`] : []),
    ...(kindOf(schema) === "list" ? ["more than once for several"] : []),
    ...(kindOf(schema) === "secret" ? ["asked for when it is left out. - reads standard input"] : []),
    ...(kindOf(schema) === "json" || (items && (items.type === "object" || items.anyOf)) ? ["or @file"] : []),
    ...(kindOf(schema) === "text" && isLong(schema) ? ["- reads standard input"] : []),
    ...(s.default !== undefined && s.default !== false ? [`usually ${JSON.stringify(s.default)}`] : []),
  ]
  return `${description}${more.length ? ` (${more.join("; ")})` : ""}`
}

/** Standard input, once and up to the limit of a call. */
export async function readInput(stdin: NodeJS.ReadableStream & { isTTY?: boolean }): Promise<string> {
  if (stdin.isTTY) throw usage("Nothing comes on standard input.", "Pass it in, for example: daychain … - < file")
  const parts: Buffer[] = []
  let size = 0
  for await (const part of stdin) {
    const bytes = Buffer.from(part as Uint8Array | string)
    if ((size += bytes.length) > LIMITS.bodyBytes) throw usage("That is more than one call can take.", `The limit is ${LIMITS.bodyBytes.toLocaleString("en")} bytes.`)
    parts.push(bytes)
  }
  return Buffer.concat(parts).toString("utf8")
}
function readFile(folder: string, path: string): string {
  const file = resolve(folder, path)
  let size
  try { const found = statSync(file); if (!found.isFile() && !found.isFIFO()) throw new Error(); size = found.size } catch { throw usage(`There is no file ${file}.`, "Check the path and try again.") }
  if (size > LIMITS.bodyBytes) throw usage(`${file} is larger than one call can take.`, `The limit is ${LIMITS.bodyBytes.toLocaleString("en")} bytes.`)
  return readFileSync(file, "utf8")
}
const json = (text: string, what: string): Json => { try { return JSON.parse(text) as Json } catch { throw usage(`${what} is not valid JSON.`, `Write for example '{"a": 1}' in single quotes, or @file.`) } }

/** 30m, 2h, 90s, 1d as milliseconds. */
export function duration(typed: string, what: string): number {
  const found = /^(\d+(?:\.\d+)?)(s|m|h|d)$/.exec(typed.trim()), ms = found ? Number(found[1]) * { s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 }[found[2] as "s"]! : NaN
  if (!found || !Number.isFinite(ms) || ms <= 0) throw usage(`${what} is a time such as 30m, 2h or 1d, not ${JSON.stringify(typed)}.`, "s are seconds, m minutes, h hours, d days.")
  return ms
}

async function valueOf(schema: JsonSchema, typed: string, name: string, words: Words): Promise<Json> {
  const s = target(schema), wrong = (says: string) => usage(`${name} ${says}, not ${JSON.stringify(typed.slice(0, 100))}.`, "The command's help shows every option: daychain help <command>.")
  const text = async (): Promise<string> => (typed === "-" ? (await readInput(words.terminal.stdin)).replace(/\r?\n$/, "") : readFile(words.folder, typed.slice(1)).replace(/\r?\n$/, ""))
  if (typed === "none" && mayBeNull(schema)) return null
  switch (kindOf(schema)) {
    case "secret":
      // What stands on a command line is seen by every other program of this computer and stays in the history of the shell.
      if (typed === "-" || typed.startsWith("@")) return text()
      throw usage(`${name} is secret and cannot stand on the command line.`, "Leave it out to be asked for it, or give it as @file or - for standard input.")
    case "whole": case "number": {
      const number = Number(typed)
      if (typed.trim() === "" || !Number.isFinite(number) || !/^-?[\d.]+$/.test(typed)) throw wrong("has to be a number")
      if (kindOf(schema) === "whole" && !Number.isInteger(number)) throw wrong("has to be a whole number")
      return number
    }
    case "time": {
      if (/^\d{12,}$/.test(typed)) return Number(typed)
      const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typed), at = day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])).getTime() : /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(typed) ? new Date(typed.replace(" ", "T")).getTime() : NaN
      if (Number.isNaN(at)) throw wrong("has to be a date such as 2026-12-27 or 2026-12-27 14:30")
      return at
    }
    case "json": {
      const said = typed === "-" || typed.startsWith("@") ? await text() : typed
      try { return JSON.parse(said) as Json } catch { /* Where every kind of value is right, plain words are a text. Nobody has to know that JSON wants two pairs of quotes there. */ }
      return !s.type && !s.anyOf && !/^\s*["[{]/.test(said) ? said : json(said, name)
    }
    case "yes": case "list": throw new Error("not here")
    default:
      if (s.enum && !s.enum.includes(typed)) throw usage(`${name} cannot be ${JSON.stringify(typed.slice(0, 100))}.`, `It is one of: ${s.enum.join(", ")}.`)
      return typed === "-" && isLong(schema) ? text() : typed
  }
}

/** Everything the person gave, except what the command fills in itself. Options win over --input, so that a file can serve several times. */
export async function inputFrom(it: Pick<Operation, "in" | "command">, words: Words): Promise<Record<string, unknown>> {
  const fields = it.in.properties ?? {}, given = words.options["input"], input: Record<string, unknown> = {}
  if (typeof given === "string") {
    const whole = json(given === "-" ? await readInput(words.terminal.stdin) : readFile(words.folder, given), "The input")
    if (typeof whole !== "object" || whole === null || Array.isArray(whole)) throw usage("The input has to be an object.", 'Write for example {"title": "…"}.')
    Object.assign(input, whole)
  }
  const places = [...it.command.args, ...(it.command.also ? [it.command.also] : [])]
  if (words.args.length > it.command.args.length && it.command.also && words.options[optionName(it.command.also)] !== undefined) throw usage(`<${optionName(it.command.also)}> stands there twice.`, `Give it behind the command or as --${optionName(it.command.also)}, and not both.`)
  for (const [place, typed] of words.args.entries()) { const field = places[place]!; input[field] = await valueOf(fields[field]!, typed, `<${optionName(field)}>`, words) }
  for (const [field, schema] of Object.entries(fields)) {
    if (it.command.args.includes(field)) continue
    const option = optionName(field), typed = words.options[option], name = `--${option}`
    if (kindOf(schema) === "yes") {
      const not = words.options[`no-${option}`]
      if (typed && not) throw usage(`${name} and --no-${option} cannot stand together.`, "Take one of them.")
      if (typed || not) input[field] = Boolean(typed)
      continue
    }
    if (typed === undefined) continue
    if (kindOf(schema) !== "list") { input[field] = await valueOf(schema, String(typed), name, words); continue }
    const items = target(schema).items ?? {}, values: Json[] = []
    for (const one of [typed].flat() as string[]) { const value = await valueOf(items, one, name, words); if (Array.isArray(value)) values.push(...value); else values.push(value) }
    input[field] = values
  }
  return input
}

/** What is wrong with it, in the words of the command line. */
export function checkInput(it: Pick<Operation, "in" | "command">, input: unknown, command: string): void {
  const wrong = fault(it.in, input)
  if (!wrong) return
  const [field = ""] = wrong.at.split(/[.[]/), schema = it.in.properties?.[field], said = it.command.args.includes(field) || (field === it.command.also && (input as Record<string, unknown>)[field] === undefined) ? `<${optionName(field)}>` : `--${optionName(field)}`
  const missing = schema !== undefined && (input as Record<string, unknown>)[field] === undefined
  throw usage(missing ? `${said} is missing.` : schema ? wrong.says.replaceAll(wrong.at, `${said}${wrong.at.slice(field.length)}`) : wrong.says, missing ? `${aboutOf(schema, false)}. daychain help ${command} shows all of it.` : `daychain help ${command} shows what it takes.`)
}
