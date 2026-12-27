// Works out the change that adds a connector to a factory, or takes it away: its
// entry in factory.yaml and its pin in the lock. It writes no file of the tree;
// apply() of the factory does, after a person has seen the change. In factory.yaml
// it touches only the lines of this one entry, so the notes of people stay.

import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { digest, same } from "../../../factory/src/files"
import { lockText } from "../../../factory/src/setup"
import { LOCK } from "../../../factory/src/shelf"
import { prefixOf, siteOf } from "../../../factory/src/site"
import { State } from "../../../factory/src/state"
import { block, word } from "../../../factory/src/text"
import { readYaml, YamlFault, type Place } from "../../../factory/src/yaml"
import type { Change, ConnectorEntry, ConnectorPin, Entry, Problem, Result, Tried, Where } from "../../contract"
import { catalogue, titleOf } from "../catalogue"
import { readEntry } from "./entry"
import { pinOf, placeOf } from "./pin"
import { openTexts } from "./store"

const MAIN = "factory.yaml", KEY = "mcpServers"
type Json = Record<string, unknown>
const problem = (what: string, fix: string, file: string | null = null, line: number | null = null): Problem => ({ level: "error", file, line, what, fix, spec: null })
const no = (...problems: Problem[]): { ok: false; problems: Problem[] } => ({ ok: false, problems })
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value)

/** Where the calls, the questions and the approved texts of a factory are: ConnectorsOptions.folder. Null until this machine has met the factory. */
export function connectorsFolder(where: Where): string | null {
  const id = new State(where).id()
  return id === null ? null : join(where.home, "factories", id, "connectors")
}

/** `draft.entry` is what will stand in the file. `tried` is what the service said a moment ago, and what the owner sees on the card. */
export async function addConnector(where: Where, draft: { name: string; from: Entry | null; entry: ConnectorEntry; tried: Tried }): Promise<Result<Change>> {
  const { name, from, tried } = draft
  const entry: ConnectorEntry = from ? { ...draft.entry, "x-daychain": { from: from.name, ...draft.entry["x-daychain"] } } : draft.entry
  const { connector, faults } = readEntry(name, entry)
  if (!connector || faults.length) return no(...faults.map(({ at, what, fix }) => problem(`${[KEY, name, ...at].join(".")} ${what}`, fix, MAIN)))
  if (!tried.ok) return no(problem(`${titleOf(connector, name)} has not answered yet`, "Try it first. Only what it really offers can be approved."))
  const offered = new Map(tried.tools.map(tool => [tool.name, tool])), wrong = Object.keys(connector.tools).flatMap(tool => {
    const found = offered.get(tool)
    return !found ? [problem(`there is no "${tool}" at ${name}`, `It offers: ${[...offered.keys()].slice(0, 40).join(", ")}.`, MAIN)] : found.fault ? [problem(`"${tool}" of ${name} cannot be used here: ${found.fault}`, "Leave it out.", MAIN)] : []
  })
  if (wrong.length) return no(...wrong)

  const on = Object.entries(connector.tools), reads = on.filter(([, { rule }]) => rule === "read").length, title = titleOf(connector, name)
  const folder = connectorsFolder(where)
  // Kept beside the factory, so that a later difference can be shown word by word. Without a folder it is kept at the first comparison.
  if (folder) { const texts = openTexts(folder); for (const tool of tried.tools) texts.keep(tool.whole) }
  return edit(where, name, entry, pinOf(name, placeOf(connector), tried.version, tried.tools), [
    `Connects ${title}. It offers ${tried.tools.length === 1 ? "one thing" : `${tried.tools.length} things`}. ${reads ? `Agents may look things up with ${reads} of them` : "Agents may look nothing up"}${on.length - reads ? `, and change something with ${on.length - reads}` : ""}.`,
    `It sends to ${connector.hosts.join(", ")}${connector.key ? `, with the key ${connector.key.secret}, which ${connector.key.how === "door" ? "is added on the way out and which no agent has" : "its program has itself"}` : ", without a key"}.`,
    "Nothing of it works before your yes.",
  ])
}

export async function removeConnector(where: Where, name: string): Promise<Result<Change>> {
  return edit(where, name, null, null, [`Takes ${name} away. Its key stays in the vault until you remove it there, and works at the service until you end it there.`])
}

function edit(where: Where, name: string, entry: ConnectorEntry | null, pin: ConnectorPin | null, says: string[]): Result<Change> {
  const read = (file: string): string | null => { const path = join(where.tree, file); return existsSync(path) ? readFileSync(path, "utf8") : null }
  const before = read(MAIN), locked = read(LOCK)
  if (before === null || locked === null) return no(problem("there is no factory here yet", "Set one up with daychain setup.", before === null ? MAIN : LOCK))
  let lock: Json, text: string
  try { const found: unknown = JSON.parse(locked); if (!isObject(found)) throw new Error(); lock = found } catch { return no(problem("cannot be read", "Take it back from git, or run daychain upgrade.", LOCK)) }
  try { text = withEntry(before.replace(/\r\n?/g, "\n"), name, entry) } catch (error) {
    if (error instanceof YamlFault) return no(problem(error.message, "Correct this line first.", MAIN, error.line))
    throw error
  }
  const pins = (Array.isArray(lock["connectors"]) ? lock["connectors"] as ConnectorPin[] : []).filter(one => one.name !== name)
  if (entry === null && text === before && pins.length === (lock["connectors"] as unknown[] | undefined ?? []).length) return no(problem(`there is no connector ${name}`, "See the names with daychain connectors:list."))
  const { connectors: _, ...rest } = lock, all = [...pins, ...(pin ? [pin] : [])].sort((a, b) => (a.name < b.name ? -1 : 1))
  const next = lockText({ ...rest, ...(all.length ? { connectors: all } : {}) } as unknown as Parameters<typeof lockText>[0])
  const prefix = prefixOf(where.tree, siteOf(where.tree))
  return { ok: true, value: { files: ([[MAIN, before, text], [LOCK, locked, next]] as const).filter(([, old, now]) => old !== now).map(([path, old, now]) => ({ path: `${prefix}${path}`, content: now, before: digest(old) })), says } }
}

/** The same file with this entry as it should be. Throws a YamlFault when that cannot be done without touching more. */
export function withEntry(text: string, name: string, entry: ConnectorEntry | null): string {
  const { value, place } = readYaml(text)
  if (value !== null && !isObject(value)) throw new YamlFault(1, "is not a list of settings")
  const servers = value?.[KEY], at = place.parts.get(KEY), lines = text.split("\n")
  if (servers !== undefined && servers !== null && !isObject(servers)) throw new YamlFault(at?.line ?? null, `${KEY} is not a list of names with settings`)
  const wanted: Json = { ...(servers ?? {}) }
  if (entry === null) { if (!Object.hasOwn(wanted, name)) return text; delete wanted[name] } else wanted[name] = JSON.parse(JSON.stringify(entry))
  const rest = (all: unknown): Json => { const { [KEY]: _, ...others } = (all ?? {}) as Json; return others }
  const good = (made: string): string => {
    const { value: now } = readYaml(made)
    if (!same(rest(now), rest(value)) || !same((now as Json | null)?.[KEY] ?? {}, wanted)) throw new YamlFault(at?.line ?? null, `is written in a way in which ${KEY} cannot be changed by itself. Write ${KEY} with one name on each line`)
    return made
  }

  if (!at) return entry === null ? text : good(`${text.trimEnd()}${text.trim() ? "\n\n" : ""}${[`${KEY}:`, ...written(name, entry, "  ")].join("\n")}\n`)
  const own = at.parts.get(name), indented = isObject(servers) && Object.keys(servers).length > 0 && [...at.parts.values()].every(part => part.line > at.line) && isLines(at, lines)
  // On one line, or empty: written again as a whole. Nothing but this list is in these lines.
  if (!indented) {
    const kept = lines.slice(at.line - 1, at.end).join("\n")
    if (/(^|\s)#/.test(kept.replace(/"[^"]*"|'[^']*'/g, ""))) throw new YamlFault(at.line, `has a note between the parts of ${KEY}, which would be lost. Write ${KEY} with one name on each line`)
    const fresh = Object.keys(wanted).length ? [`${KEY}:`, ...Object.entries(wanted).flatMap(([key, item]) => written(key, item as ConnectorEntry, "  "))] : [`${KEY}: {}`]
    return good([...lines.slice(0, at.line - 1), ...fresh, ...lines.slice(at.end)].join("\n"))
  }
  const indent = /^ */.exec(lines[[...at.parts.values()][0]!.line - 1]!)![0], fresh = entry === null ? [] : written(name, entry, indent)
  if (own) {
    // The last one goes with the whole list, because an empty list would mean that something is meant to be there.
    if (entry === null && at.parts.size === 1) return good([...lines.slice(0, at.line - 1), ...lines.slice(at.end)].join("\n"))
    return good([...lines.slice(0, own.line - 1), ...fresh, ...lines.slice(own.end)].join("\n"))
  }
  return good([...lines.slice(0, at.end), ...fresh, ...lines.slice(at.end)].join("\n"))
}

/** Each entry begins on a line of its own and takes whole lines. */
function isLines(at: Place, lines: string[]): boolean {
  let last = at.line
  for (const [name, part] of at.parts) {
    if (part.line <= last) return false
    const line = lines[part.line - 1]!.trimStart()
    if (!line.startsWith(name) && !line.startsWith(word(name)) && !line.startsWith(`'${name}'`) && !line.startsWith(`"${name}"`)) return false
    last = part.end
  }
  return true
}

/** The order in which a person reads it, one thing on a line. */
function written(name: string, entry: ConnectorEntry, indent: string): string[] {
  const { url, headers, "x-daychain": extras, ...others } = entry as Json, { from, image, key, hosts, roles, tools, limits, ...more } = (extras ?? {}) as Json
  const own = Object.fromEntries(Object.entries({ from, image, key, hosts, roles, tools, limits, ...more }).filter(([, item]) => item !== undefined))
  const ordered = { url, headers, ...others, ...(Object.keys(own).length ? { "x-daychain": own } : {}) }
  const lines = (key: string, value: unknown, at: string): string[] => (isObject(value) && (key === "x-daychain" || (key === "tools" && Object.keys(value).length > 3)) && Object.keys(value).length ? [`${at}${word(key)}:`, ...Object.entries(value).flatMap(([inner, item]) => lines(inner, item, `${at}  `))] : block(key, value, at))
  return [`${indent}${word(name)}:`, ...Object.entries(ordered).filter(([, item]) => item !== undefined).flatMap(([key, item]) => lines(key, item, `${indent}  `))]
}

/** What an entry of Daychain's list becomes in a file, with what the owner filled in, and with the tools that are on by themselves. */
export function entryFrom(from: Entry, filled: Record<string, string> = {}): Result<ConnectorEntry> {
  const missing = from.asks.filter(({ name }) => !filled[name]?.trim())
  if (missing.length) return no(...missing.map(({ label, example }) => problem(`${label} is missing`, `For example ${example}.`)))
  const fill = (text: string): string => text.replace(/\{([^{}]+)\}/g, (all, name: string) => filled[name]?.trim() ?? all)
  const { url, image, hosts, headers } = from.start, tools = Object.fromEntries(Object.entries(from.tools).filter(([, tool]) => tool.on && tool.effect === "read" && !tool.heavy).map(([name]) => [name, "read" as const]))
  const key = from.signIn.kind === "key" ? { secret: from.signIn.suggest, put: from.signIn.put } : from.signIn.kind === "sign_in" ? { secret: from.name.toUpperCase().replaceAll("-", "_"), put: { header: "authorization", before: "Bearer " } } : undefined
  return { ok: true, value: {
    ...(url ? { url: fill(url) } : {}), ...(headers ? { headers: Object.fromEntries(Object.entries(headers).map(([name, value]) => [name, fill(value)])) } : {}),
    "x-daychain": { from: from.name, ...(image ? { image: { ...image, ...(image.base ? { base: { ...image.base, url: fill(image.base.url) } } : {}) } } : {}), ...(key ? { key } : {}), ...(hosts?.length ? { hosts: hosts.map(fill) } : {}), tools },
  } }
}

export const entryNamed = (name: string): Entry | null => catalogue.find(entry => entry.name === name) ?? null
