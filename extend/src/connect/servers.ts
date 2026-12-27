// The entries of `mcpServers` that belong to Daychain, as the resolver of a factory needs
// them: the connectors, what is wrong and in which line, one setting for each value, and
// what a yes is needed for, in words. It reads nothing itself and knows no files, so
// factory/ can call it as well as ../factory.ts, which stands in for it until then.

import type { Allowed, ConnectorEntry, ConnectorPin, Problem, ResolvedConnector } from "../../contract"
import { titleOf } from "../catalogue"
import { readEntry } from "./entry"
import { allowed } from "./pin"

const MAIN = "factory.yaml", LOCK = "daychain.lock.json", SERVERS = "mcpServers"

export type ServerSetting = { key: string; value: unknown; /** Null: Daychain's own value. */ line: number | null; /** Whether more of it needs a yes. */ asks: boolean }
export type Servers = { connectors: ResolvedConnector[]; problems: Omit<Problem, "spec">[]; settings: ServerSetting[]; /** What the protection "connectors" holds. */ value: Allowed[] }

/** `lineOf` gives the line of a place inside `mcpServers`. */
export function readServers(entries: Record<string, ConnectorEntry>, pins: readonly ConnectorPin[], lineOf: (path: (string | number)[]) => number): Servers {
  const connectors: ResolvedConnector[] = [], problems: Servers["problems"] = [], settings: ServerSetting[] = []
  const names = new Map<string, string>()
  for (const [name, entry] of Object.entries(entries)) {
    const other = names.get(name.toLowerCase())
    if (other === undefined) names.set(name.toLowerCase(), name)
    else problems.push({ level: "error", file: MAIN, line: lineOf([name]), what: `${SERVERS}.${name} has the same name as ${JSON.stringify(other)}, in other letters`, fix: "Give one of them another name. Agents and people would take one for the other." })
    const pin = pins.find(item => item.name === name) ?? null, { connector, faults } = readEntry(name, entry, pin), line = (path: (string | number)[]): number => lineOf([name, ...path])
    problems.push(...faults.map(({ at, what, fix }) => ({ level: "error" as const, file: MAIN, line: line(at), what: [SERVERS, name, ...at].join(".") + (/^(is|has|does|needs|says|looks|leads|holds|leaves|changes)\b/.test(what) ? ` ${what}` : `: ${what}`), fix })))
    if (!connector || faults.length) continue
    if (!pin) problems.push({ level: "warning", file: MAIN, line: line([]), what: `${name} was not tried yet, so agents get nothing of it`, fix: `Try it with daychain connectors:test ${name}. Only what it really offers can be approved.` })
    connectors.push(connector)
    const said = entry["x-daychain"] ?? {}, set = (key: string, value: unknown, path: (string | number)[]): void => void settings.push({ key: `connectors/${name}/${key}`, value, line: line(path), asks: true })
    const own = (field: string): (string | number)[] => (Object.hasOwn(said, field) ? ["x-daychain", field] : [])
    set("tools", Object.fromEntries(Object.entries(connector.tools).map(([tool, { rule }]) => [tool, rule])), own("tools"))
    set("roles", [...new Set(Object.values(connector.tools).flatMap(tool => tool.roles))], own("roles"))
    if (connector.key) set("key", connector.key.secret, own("key"))
    set("hosts", connector.hosts, own("hosts"))
    for (const [limit, value] of Object.entries(connector.limits)) settings.push({ key: `connectors/${name}/limits.${limit}`, value, line: Object.hasOwn(said.limits ?? {}, limit) ? line(["x-daychain", "limits", limit]) : null, asks: limit === "dayUsd" })
  }
  for (const { name } of pins) if (!Object.hasOwn(entries, name)) problems.push({ level: "warning", file: LOCK, line: null, what: `it has a connector ${JSON.stringify(name)} that ${MAIN} does not have`, fix: "It does nothing. The next change of connectors takes it out." })
  return { connectors, problems, settings, value: allowed(connectors) }
}

/** One line for each thing that is new, the ways out first. `before` is what a yes was given to. */
export function inWords(entries: readonly Allowed[], before: readonly Allowed[] = []): string[] {
  type Tool = Extract<Allowed, { may: string }>
  const at = (item: Allowed): string => titleIn(item.connector, entries), out: string[] = [], tools = new Map<string, Tool>(), who = new Map<string, { at: string; roles: string[] }>()
  for (const item of entries) {
    if ("reaches" in item) out.push(`${at(item)} may be reached at ${item.reaches}${item.headers ? `, with ${Object.entries(item.headers).map(([name, value]) => `${name}: ${value}`).join(", ")}` : ""}.`)
    else if ("runs" in item) out.push(`${at(item)} runs the program ${item.runs} in a sealed container.`)
    else if ("secret" in item) out.push(`${at(item)} gets the key ${item.secret}${item.as === "person" ? " of the person it works for" : ""}, ${item.how === "door" ? "added on the way out, so no agent has it" : "handed to its program"}.`)
    // A looser rule has all entries of the stricter ones. They come in that order, so the last one says it all.
    else if ("may" in item) tools.set(`${item.connector} ${item.tool}`, item)
    else { const key = `${item.connector} ${item.tool}`, one = who.get(key) ?? { at: `"${item.tool}" at ${at(item)}`, roles: [] }; one.roles.push(item.role.replace("_", " ")); who.set(key, one) }
  }
  const groups = new Map<string, string[]>(), into = (key: string, item: string): void => void groups.set(key, [...(groups.get(key) ?? []), item])
  for (const item of tools.values()) {
    const other = before.some(one => "may" in one && one.connector === item.connector && one.tool === item.tool && one.may === item.may)
    into(other ? "Describes itself in another way than you agreed to" : { read: "Agents may look things up with", change: "Agents may change something, and you see each time what it is, with", "change in a goal": "Agents may change something, with one yes for a whole goal, with", "change always": "Agents may change something without asking, with" }[item.may], `"${item.tool}" at ${at(item)}`)
  }
  const teams = new Map<string, string[]>()
  for (const { at, roles } of who.values()) teams.set(roles.join(", "), [...(teams.get(roles.join(", ")) ?? []), at])
  return [...out, ...[...groups].map(([key, items]) => `${key}: ${items.join(", ")}.`), ...[...teams].map(([roles, items]) => `Only for ${roles}: ${items.join(", ")}.`)]
}
const titleIn = (name: string, entries: readonly Allowed[]): string => {
  const own = entries.find((item): item is Extract<Allowed, { reaches: string }> => "reaches" in item && item.connector === name && item.reaches.includes("://"))
  return own ? titleOf({ from: null, url: own.reaches, image: null }, name) : name
}
