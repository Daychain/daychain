// Servers that a plugin names. One with a public address becomes a connector, with
// one host. Of a key only its name is read, and only where a file leaves a place
// open for it; a value that stands in a file is never taken over. Nothing is
// called here: what a server can do is asked by tryConnector().

import type { ConnectorExtras, Part } from "../contract"
import { type Fields, isMap, slug, textField } from "./text"

export type Server = { name: string; value: unknown; file: string }
export type Connector = Extract<Part, { kind: "connector" }>
export type Turned = { part: Connector } | { why: string }

/** `{ "mcpServers": {…} }`, or the names at the top as some have it. */
export function serversIn(value: unknown, file: string): Server[] {
  const all = isMap(value) ? (isMap(value["mcpServers"]) ? value["mcpServers"] : value) : {}
  return Object.entries(all).filter(([name, item]) => isMap(item) && !name.startsWith("$")).map(([name, item]) => ({ name, value: item, file }))
}

const NAME = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/
/** "Bearer ${NAME}", "${env:NAME}", "$NAME", and nothing else around it. */
const OPEN = /^((?:Bearer|Token|Basic) )?\$(?:\{(?:env:)?([A-Za-z_]\w*)\}|([A-Za-z_]\w*))$/

export function connectorOf({ name, value }: Server): Turned {
  const entry = value as Fields, url = textField(entry, "url") ?? textField(entry, "httpUrl") ?? textField(entry, "serverUrl"), own = slug(name)
  if (!own) return { why: "its name cannot be used" }
  if (!url) return ofProgram(own, entry)
  if (/[${}]/.test(url)) return { why: "its address has an open place that only its own program fills in" }
  const at = URL.parse(url)
  if (!at || at.protocol !== "https:" || at.username || at.password) return { why: "its address is not a protected one" }
  if (!isPublicName(at.hostname)) return { why: `${at.hostname} is on the machine or in the network of whoever installs it` }
  if (textField(entry, "type") === "sse" || textField(entry, "transport") === "sse") return { why: "it speaks an old form that Daychain does not use" }

  const changed: string[] = [], keys: { secret: string; put: { header: string; before: string } }[] = [], dropped: string[] = []
  for (const [header, text] of Object.entries(isMap(entry["headers"]) ? entry["headers"] : {})) {
    const found = typeof text === "string" ? OPEN.exec(text.trim()) : null, secret = found?.[2] ?? found?.[3]
    if (secret && NAME.test(secret)) keys.push({ secret, put: { header: header.toLowerCase(), before: found![1] ?? "" } })
    else dropped.push(header)
  }
  if (keys.length > 1) return { why: "it wants more than one key at once" }
  if (dropped.length) changed.push(`What it wrote into ${dropped.join(", ")} was not taken over.`)
  if (isMap(entry["oauth"]) || entry["oauth_resource"]) changed.push("Its own settings for signing in were left out. The vault asks the service itself.")
  const extras: ConnectorExtras = keys[0] ? { key: keys[0] } : {}
  return { part: { kind: "connector", name: own, says: `A server at ${at.hostname}. What it can do is asked before you say yes.`, changed, entry: { url: at.href, "x-daychain": extras } } }
}

function ofProgram(name: string, entry: Fields): Turned {
  const command = textField(entry, "command"), args = Array.isArray(entry["args"]) ? entry["args"].filter(item => typeof item === "string") : []
  if (!command) return { why: "it has neither an address nor a program" }
  const at = /(^|\/)(docker|podman)$/.test(command) ? args.findIndex(item => /@sha256:[0-9a-f]{64}$/.test(item)) : -1
  if (at >= 0) return { part: { kind: "connector", name, says: "A program that runs in a sealed container of its own.", changed: ["The options for its container were left out. Daychain has its own."], entry: { "x-daychain": { image: { name: args[at]!, command: args.slice(at + 1) } } } } }
  return { why: /(^|\/)(docker|podman)$/.test(command) ? "it runs an image without an exact version" : `it starts a program on the machine (${[command, ...args].slice(0, 3).join(" ").slice(0, 80)})` }
}

function isPublicName(host: string): boolean {
  return /^([a-z0-9-]+\.)+[a-z][a-z0-9-]+$/i.test(host) && !/\.(local|localhost|internal|lan|home|test|invalid|example)$/i.test(host)
}
