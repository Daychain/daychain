// What a service offers, as it was approved. A tool is its name, its texts, its
// two schemas and its hints. If one letter of that differs, it is another tool.

import { schemaFault } from "../../../engine/src/tools/schema"
import { head, oneLine } from "../../../engine/src/text"
import { canonical, digest } from "../../../factory/src/files"
import { HIDDEN } from "../../../factory/src/text"
import type { Allowed, ConnectorPin, Difference, LiveTool, ResolvedConnector } from "../../contract"
import { translate } from "./schema"
import { tooDeep } from "./words"

/** More than any real one has. Such a text only fills the state folder. */
const MOST_WHOLE = 262_144
const NAME = /^[A-Za-z0-9_./-]{1,128}$/

/** What came, as it is shown and used here. */
export function liveTools(raw: unknown[]): LiveTool[] {
  const tools = raw.map(liveTool), names = new Map<string, number>()
  for (const { name } of tools) names.set(name, (names.get(name) ?? 0) + 1)
  return tools.map(tool => (names.get(tool.name)! > 1 ? { ...tool, fault: `There are ${names.get(tool.name)} tools with this name, so nobody can say which one is meant.` } : tool))
}

function liveTool(raw: unknown): LiveTool {
  const from = (typeof raw === "object" && raw !== null && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>
  const hints = (typeof from["annotations"] === "object" && from["annotations"] !== null ? from["annotations"] : {}) as Record<string, unknown>
  const deep = tooDeep(raw), whole = deep ? "" : canonical({ name: from["name"], title: from["title"], description: from["description"], inputSchema: from["inputSchema"], outputSchema: from["outputSchema"], annotations: from["annotations"] })
  const name = typeof from["name"] === "string" ? from["name"] : "", { schema, unchecked, fault } = translate(deep ? undefined : from["inputSchema"])
  const hint = (key: string): boolean | null => (typeof hints[key] === "boolean" ? hints[key] : null)
  return {
    name: NAME.test(name) ? name : oneLine(visible(name), 80) || "(no name)",
    says: head((typeof from["description"] === "string" ? from["description"] : "").replace(HIDDEN, "").replace(/\r\n?/g, "\n").trim(), 1_024),
    schema, unchecked, digest: digest(whole), whole: whole.length > MOST_WHOLE ? whole.slice(0, MOST_WHOLE) : whole,
    hints: { reads: hint("readOnlyHint"), destroys: hint("destructiveHint") },
    fault: !NAME.test(name) ? "Its name cannot be used." : deep ? "Its description is nested too deep." : whole.length > MOST_WHOLE ? "Its description is too long." : fault,
  }
}

/** The tool that belongs to a kept text. Null when the text is not the one that was approved. */
export function fromKept(whole: string, wanted: string): LiveTool | null {
  if (digest(whole) !== wanted) return null
  try { return liveTool(JSON.parse(whole)) } catch { return null }
}

export const pinOf = (name: string, at: string, version: string | null, tools: readonly LiveTool[]): ConnectorPin =>
  ({ name, at, version, tools: Object.fromEntries([...tools].sort((a, b) => (a.name < b.name ? -1 : 1)).map(tool => [tool.name, tool.digest])) })

/** What nobody would see is written out: "\u{200b}". */
export const visible = (text: string): string => text.replace(HIDDEN, found => [...found].map(letter => `\\u{${letter.codePointAt(0)!.toString(16)}}`).join(""))

/** What is another way than at the approval. `kept` gives the approved text of a digest. */
export function differences(pin: ConnectorPin, now: readonly LiveTool[], kept: (digest: string) => string | null): Difference[] {
  const found: Difference[] = [], names = new Set(now.map(tool => tool.name))
  for (const tool of now) {
    const before = Object.hasOwn(pin.tools, tool.name) ? pin.tools[tool.name]! : null
    if (before === null) { const says = oneLine(visible(tool.says), 5_000); found.push({ tool: tool.name, what: "new", says: [`It says: "${says.slice(0, 300)}"${says.length > 300 ? ` There are ${says.length - 300} letters more. You see all of it before it is switched on.` : ""}`] }) }
    else if (before !== tool.digest) found.push({ tool: tool.name, what: "changed", says: changes(kept(before), tool.whole) })
  }
  for (const name of Object.keys(pin.tools)) if (!names.has(name)) found.push({ tool: name, what: "gone", says: ["The service no longer offers it."] })
  return found
}

const TITLES: Record<string, string> = { name: "its name", title: "its title", description: "what it says it does", inputSchema: "what it takes", outputSchema: "what it gives back", annotations: "what it says about itself" }

function changes(before: string | null, after: string): string[] {
  let old: Record<string, unknown> | null = null, now: Record<string, unknown> | null = null
  // A text that was cut, or that was not even made, is not JSON. Such a tool has a fault and cannot be used.
  try { now = JSON.parse(after) as Record<string, unknown> } catch { return ["It is another one than the approved one, and it is so long or so deep that it cannot be used."] }
  try { old = before === null ? null : JSON.parse(before) as Record<string, unknown> } catch { /* As if it were not here. */ }
  if (!old) return ["It is another one than the approved one. The earlier text is not on this machine, so only the new one can be shown.", ...Object.keys(TITLES).flatMap(key => { const lines = linesOf(now[key]); return lines.length ? [`Now ${TITLES[key]}:`, ...lines] : [] })]
  return Object.keys(TITLES).flatMap(key => {
    if (canonical(old[key]) === canonical(now[key])) return []
    const lines = lineDifferences(linesOf(old[key]), linesOf(now[key]))
    // Nothing is cut here: whoever wants to hide something puts it at the end of a long list.
    return [`Another text in ${TITLES[key]}${lines.length > 20 ? `, ${lines.length} lines` : ""}:`, ...(lines.length ? lines : ["Only empty lines are different."])]
  })
}
/** A long line falls apart where a sentence ends, and otherwise after so many letters. So one other word is one other line, and is seen. */
const MOST_IN_LINE = 300
const partsOf = (line: string): string[] => (line.length <= MOST_IN_LINE ? [line] : line.split(/(?<=[.!?])\s+/).flatMap(part => part.match(new RegExp(`.{1,${MOST_IN_LINE}}`, "gsu")) ?? []))
const linesOf = (value: unknown): string[] => (value === undefined || value === null ? "" : typeof value === "string" ? value : JSON.stringify(sorted(value), null, 1)).split("\n").flatMap(line => partsOf(visible(line))).filter(line => line.trim() !== "")
const sorted = (value: unknown): unknown => (Array.isArray(value) ? value.map(sorted) : typeof value === "object" && value !== null ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, item]) => [key, sorted(item)])) : value)

/** The lines that went and the ones that came, in order. */
function lineDifferences(before: string[], after: string[]): string[] {
  let start = 0, end = 0
  while (start < before.length && start < after.length && before[start] === after[start]) start++
  while (end < before.length - start && end < after.length - start && before.at(-1 - end) === after.at(-1 - end)) end++
  const old = before.slice(start, before.length - end), now = after.slice(start, after.length - end)
  if (old.length * now.length > 1_000_000) return [...old.map(line => `- ${line}`), ...now.map(line => `+ ${line}`)]
  // The longest run of lines that both have, so that one new line in the middle is one new line.
  const best = Array.from({ length: old.length + 1 }, () => new Uint32Array(now.length + 1))
  for (let i = old.length - 1; i >= 0; i--) for (let j = now.length - 1; j >= 0; j--) best[i]![j] = old[i] === now[j] ? best[i + 1]![j + 1]! + 1 : Math.max(best[i + 1]![j]!, best[i]![j + 1]!)
  const out: string[] = []
  for (let i = 0, j = 0; i < old.length || j < now.length;) {
    if (i < old.length && j < now.length && old[i] === now[j]) { i++; j++ }
    else if (j >= now.length || (i < old.length && best[i + 1]![j]! >= best[i]![j + 1]!)) out.push(`- ${old[i++]}`)
    else out.push(`+ ${now[j++]}`)
  }
  return out
}

/** Everything that an agent reads about a tool: what it says it does, and each word about what it takes. For whoever says yes to it. */
export function wordsOf({ says, schema }: Pick<LiveTool, "says" | "schema">): string {
  const lines: string[] = []
  const walk = (node: unknown, path: string): void => {
    if (typeof node !== "object" || node === null) return
    const { type, description, enum: values, properties, required, items } = node as Record<string, unknown>
    const words = [typeof description === "string" ? description : "", Array.isArray(values) ? `One of: ${values.map(String).join(", ")}.` : "", Array.isArray(required) && required.length ? `It needs: ${required.join(", ")}.` : ""].filter(Boolean).join(" ")
    if (path || words) lines.push(`${path ? `${path}: ` : ""}${words || String(type)}`)
    for (const [name, inner] of Object.entries(typeof properties === "object" && properties !== null ? properties : {})) walk(inner, path ? `${path}.${name}` : name)
    walk(items, `${path}[]`)
  }
  walk(schema, "")
  return visible([says || "It does not say what it does.", ...(lines.length ? ["", "What it takes:", ...lines] : [])].join("\n"))
}

// ── What the owner agrees to ─────────────────────────────────────────────────

/** Where it is, as in ConnectorPin.at. */
export const placeOf = (connector: Pick<ResolvedConnector, "url" | "image">): string => connector.image?.name ?? connector.url ?? ""

const MAY = { read: ["read"], ask: ["change"], goal: ["change", "change in a goal"], auto: ["change", "change in a goal", "change always"] } as const

/** The value of the protection "connectors". Everything that lets more happen is an entry more, so "fewer" is always stricter. */
export function allowed(connectors: readonly ResolvedConnector[]): Allowed[] {
  return connectors.flatMap(({ name, url, headers, image, key, hosts, tools, pin }): Allowed[] => {
    const own = url === null ? null : new URL(url).hostname
    return [
      ...(url === null ? [] : [{ connector: name, reaches: url, ...(Object.keys(headers).length ? { headers } : {}) }]),
      ...hosts.filter(host => host !== own).map(host => ({ connector: name, reaches: host })),
      ...(image ? [{ connector: name, runs: [image.name, ...image.command].join(" ") }] : []),
      ...(key ? [{ connector: name, secret: key.secret, how: key.how, as: key.as }] : []),
      ...Object.entries(tools).flatMap(([tool, { rule, roles }]): Allowed[] => [
        ...MAY[rule].map(may => ({ connector: name, tool, may, text: pin?.tools[tool] ?? "" as const }) as Allowed),
        ...roles.map(role => ({ connector: name, tool, role })),
      ]),
    ]
  })
}

/** False for a schema that the engine would stop at. Checked once more before a tool is handed to it. */
export const fits = (tool: LiveTool): boolean => tool.fault === null && schemaFault(tool.schema) === null
