// Reads one entry of `mcpServers` and says in words what is wrong with it. The
// factory calls it for what is in a file, the app and the command for a draft.

import { looksSecret, looksSecretSetting } from "../../../engine/src/computer/secrets"
import { JUDGES as ALL_JUDGES, MAKERS } from "../../../factory/src/roles"
import { entryOf } from "../catalogue"
import type { ConnectorEntry, ConnectorExtras, ConnectorLimits, ConnectorPin, ResolvedConnector, Role, ToolRule } from "../../contract"

/** The same values as in extend/settings.ts. A test holds them together. */
export const LIMITS: ConnectorLimits = { callsPerSession: 30, callsPerDay: 500, seconds: 60, resultBytes: 32_768, dayUsd: 0 }
const RANGES: Record<keyof ConnectorLimits, [number, number]> = { callsPerSession: [1, 10_000], callsPerDay: [1, 1_000_000], seconds: [1, 600], resultBytes: [1_024, 65_536], dayUsd: [0, 100_000] }
const ROLES = new Set<Role>(["planner", "tester", "coder", "senior", "reviewer", "signer", "user_tester", "rescuer", "explorer", "orchestrator"])
const RULES = new Set<ToolRule>(["read", "ask", "goal", "auto"])
/** Those who judge the work and may look something up. The user tester reaches nothing but the product. */
export const JUDGES: readonly Role[] = ALL_JUDGES.filter(role => role !== "user_tester")

const HOST = /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/, NAME = /^[a-z0-9][a-z0-9_-]{0,63}$/i, SECRET = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/, HEADER = /^[A-Za-z0-9-]{1,64}$/
const IMAGE = /^[a-z0-9][a-z0-9._:/-]{0,200}@sha256:[0-9a-f]{64}$/
/** Settings that lead a program, or the docker command that starts it, somewhere else. A key or an address under such a name would do that. */
export const steers = (name: string): boolean => /^((https?|all|no|ftp|ws|wss)_proxy|path|home|tmpdir|temp|tmp|shell|env|bash_env|node_options|node_path|pythonpath|pythonhome|perl5lib|perl5opt|rubyopt|rubylib|java_tool_options|git_.*|docker_.*|ld_.*|dyld_.*|ssl_.*|node_extra_ca_certs|requests_ca_bundle|curl_ca_bundle)$/i.test(name)
/** The protocol sets these itself. */
const TAKEN = new Set(["host", "content-type", "content-length", "accept", "connection", "transfer-encoding", "mcp-protocol-version", "mcp-session-id", "mcp-method", "mcp-name"])

export type EntryFault = { /** Inside the entry, for the line in the file. */ at: (string | number)[]; what: string; fix: string }
/** A name such as x-api-key says it with dashes. Stricter than isKey() of factory/: ${NAME} is a fault here as well, because nobody fills it in and the service would get these letters. */
const isKey = (name: string, value: string): boolean => looksSecretSetting(name.replaceAll("-", "_"), value) || looksSecret(value)
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

/** `connector` is there whenever its address could be read, so that a screen can show it beside its faults. Use it only without faults. */
export function readEntry(name: string, entry: ConnectorEntry | Record<string, unknown>, pin: ConnectorPin | null = null): { connector: ResolvedConnector | null; faults: EntryFault[] } {
  const faults: EntryFault[] = [], no = (at: (string | number)[], what: string, fix: string): void => void faults.push({ at, what, fix })
  const { url: rawUrl, headers: rawHeaders, "x-daychain": rawExtras, ...others } = entry as Record<string, unknown>
  if (!NAME.test(name)) no([], `the name ${JSON.stringify(name.slice(0, 80))} cannot be used`, "Use letters, digits, dashes and underscores.")
  if ("command" in others) no(["command"], "a program would run on this machine, with everything it can reach", "Name an image with its digest under x-daychain: image. It then runs in a sealed container.")
  for (const key of Object.keys(others)) if (key !== "command" && !((key === "args" || key === "env") && "command" in others)) no([key], `"${key}" is not known here`, "Take it out.")
  if (rawExtras !== undefined && !isObject(rawExtras)) no(["x-daychain"], "is not a list of settings", "Write names with values below it.")
  const extras = (isObject(rawExtras) ? rawExtras : {}) as ConnectorExtras, at = (...path: (string | number)[]): (string | number)[] => ["x-daychain", ...path]
  for (const key of Object.keys(extras)) if (!["from", "key", "tools", "roles", "hosts", "image", "limits"].includes(key)) no(at(key), `"${key}" is not known here`, "Take it out. There are: from, key, tools, roles, hosts, image and limits.")

  let url: string | null = null
  if (typeof rawUrl === "string") {
    try {
      const parsed = new URL(rawUrl.trim())
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") no(["url"], "is not a web address", "Begin with https://.")
      else if (parsed.username || parsed.password) no(["url"], "holds a name or a password", "Put the key in the vault, and its name under x-daychain: key.")
      else if ([...parsed.searchParams].some(([key, value]) => isKey(key, value))) no(["url"], "holds something that looks like a key", "Addresses end up in the logs of others. Put the key in the vault, and its name under x-daychain: key.")
      else { parsed.hash = ""; url = parsed.href }
    } catch { no(["url"], "is not a web address", "Write the whole address, for example https://mcp.example.com/mcp.") }
  } else if (!("command" in others)) no(["url"], "has no address", "Write the address of the server. For an image: the address of the service that its program talks to.")

  const headers: Record<string, string> = {}
  if (rawHeaders !== undefined && !isObject(rawHeaders)) no(["headers"], "is not a list of headers", "Write names with values below it.")
  for (const [key, value] of Object.entries(isObject(rawHeaders) ? rawHeaders : {})) {
    if (typeof value !== "string" || !HEADER.test(key) || /[^\x20-\x7e]/.test(value) || value.length > 1_000) no(["headers", key], "is not a header that can be sent", "Use plain letters.")
    else if (/^(authorization|proxy-authorization|cookie)$/i.test(key) || isKey(key, value)) no(["headers", key], "looks like a key", "Files are read by many. Put the key in the vault, and its name under x-daychain: key.")
    else if (TAKEN.has(key.toLowerCase())) no(["headers", key], "is set by Daychain", "Take it out.")
    else headers[key.toLowerCase()] = value
  }

  const hosts = new Set<string>(url ? [new URL(url).hostname] : [])
  for (const [index, host] of list(extras.hosts, () => no(at("hosts"), "is not a list", "Write [a.example.com, b.example.com].")).entries()) {
    if (typeof host === "string" && HOST.test(host.toLowerCase())) hosts.add(host.toLowerCase())
    else no(at("hosts", index), `${JSON.stringify(host)} is not the exact name of a host`, "Write a name like api.example.com, without https:// and without *.")
  }

  let image: ResolvedConnector["image"] = null
  if (extras.image !== undefined) {
    const { name: from, command, base } = extras.image ?? {}
    if (typeof from !== "string" || !IMAGE.test(from)) no(at("image", "name"), "does not name the exact image", "Write it with its digest, for example ghcr.io/owner/name@sha256:… . A tag can become another program over night.")
    else if (command !== undefined && !(Array.isArray(command) && command.every(word => typeof word === "string"))) no(at("image", "command"), "is not a list of words", 'Write ["serve", "--stdio"].')
    else if (base !== undefined && !(typeof base?.env === "string" && SECRET.test(base.env) && httpsHost(base.url) !== null)) no(at("image", "base"), "needs the name of a setting and an https address", "For example { env: SERVICE_URL, url: https://api.example.com }.")
    else if (base !== undefined && steers(base.env)) no(at("image", "base", "env"), "is the name of a setting that steers programs", "Name the setting in which this program reads the address of its service.")
    else if (base !== undefined && !hosts.has(httpsHost(base.url)!)) no(at("image", "base", "url"), "leads to a host that this connector may not reach", "Add it to hosts.")
    else image = { name: from, command: command ?? [], ...(base ? { base } : {}) }
  }

  let key: ResolvedConnector["key"] = null
  if (extras.key !== undefined && extras.key !== null) {
    const { secret, put, how = "door", as = "factory" } = extras.key
    if (typeof secret !== "string" || !SECRET.test(secret)) no(at("key", "secret"), "needs the name of a secret", "Letters, digits and _, for example LINEAR. The value itself goes into the vault.")
    else if (looksSecret(secret)) no(at("key", "secret"), "looks like the key itself", "Put the key in the vault and give it a name. The name goes here.")
    else if (how === "handed" && steers(secret)) no(at("key", "secret"), "is the name of a setting that steers programs", "Keep the key under another name. The program gets it by that name.")
    else if (how !== "door" && how !== "handed") no(at("key", "how"), "is door or handed", "Leave it out. Then the key is added on the way out, and no program has it.")
    else if (as !== "factory" && as !== "person") no(at("key", "as"), "is factory or person", "Leave it out when everybody uses the same key.")
    else if (how === "handed" && !extras.image) no(at("key", "how"), "a key is only handed to a program in a container", "Leave it out.")
    else if (how === "door" && !isPut(put)) no(at("key", "put"), "says not where the key goes", 'For example { header: authorization, before: "Bearer " }.')
    else if (how === "door" && image && !image.base) no(at("image", "base"), "is needed so that the key can be added on the way out", "Name the setting with which this program is told the address of its service. Without one, write how: handed. The program then has the key itself.")
    else key = { secret, put: how === "door" ? put! : null, how, as }
  }

  const roles = extras.roles === undefined ? MAKERS : rolesOf(extras.roles, at("roles"))
  function rolesOf(given: unknown, path: (string | number)[]): Role[] {
    const found = list(given, () => no(path, "is not a list", "Write [coder, planner]."))
    for (const role of found) if (!ROLES.has(role as Role)) no(path, `${JSON.stringify(role)} is not a role`, `There are: ${[...ROLES].join(", ")}.`)
    return [...new Set(found.filter((role): role is Role => ROLES.has(role as Role)))]
  }

  const known = entryOf({ from: typeof extras.from === "string" ? extras.from : null, url, image }), tools: ResolvedConnector["tools"] = {}
  if (extras.tools !== undefined && !isObject(extras.tools)) no(at("tools"), "is not a list of tools", "Write names with read, ask, goal or auto.")
  for (const [tool, given] of Object.entries(isObject(extras.tools) ? extras.tools : {})) {
    const { rule, roles: own } = (isObject(given) ? given : { rule: given }) as { rule: ToolRule; roles?: unknown }, about = known && Object.hasOwn(known.tools, tool) ? known.tools[tool]! : null
    if (!RULES.has(rule)) { no(at("tools", tool), "says not what agents may do with it", "Write read, ask, goal or auto. Leave the tool out to switch it off."); continue }
    if (rule !== "ask" && about?.heavy) { no(at("tools", tool), `${known!.title} does something here that reaches people, costs money or cannot be taken back, so it asks every time`, "Write ask."); continue }
    if (rule === "read" && about?.effect === "change") { no(at("tools", tool), "changes something there, so it is not only reading", "Write ask, goal or auto."); continue }
    const fewer = own === undefined ? roles : rolesOf(own, at("tools", tool, "roles")).filter(role => roles.includes(role))
    if (own !== undefined && fewer.length === 0) no(at("tools", tool, "roles"), "leaves nobody who may use it", "A tool can be given to some of the roles of its connector, and not to others.")
    Object.defineProperty(tools, tool, { value: { rule, roles: fewer }, enumerable: true, configurable: true, writable: true })
  }
  const judges = [...new Set(Object.values(tools).flatMap(tool => tool.roles))].filter(role => JUDGES.includes(role))
  if (judges.length && (known?.strangers ?? true)) no(at("roles"), `its answers can hold words by people outside, so ${judges.join(" and ")} may not read them`, "Those who judge the work must not be told by strangers how good it is. Take them out.")
  if (Object.values(tools).some(tool => tool.roles.includes("user_tester"))) no(at("roles"), "the user tester sees only the product", "Take user_tester out.")

  const limits = { ...LIMITS }
  for (const [limit, value] of Object.entries(isObject(extras.limits) ? extras.limits : {})) {
    const range = Object.hasOwn(RANGES, limit) ? RANGES[limit as keyof ConnectorLimits] : null
    if (!range) no(at("limits", limit), `"${limit}" is not known here`, `There are: ${Object.keys(RANGES).join(", ")}.`)
    else if (typeof value !== "number" || !Number.isFinite(value) || value < range[0] || value > range[1] || (limit !== "dayUsd" && !Number.isInteger(value))) no(at("limits", limit), `is a number from ${range[0]} to ${range[1]}`, "Correct it.")
    else limits[limit as keyof ConnectorLimits] = value
  }
  return { connector: url === null ? null : { name, from: typeof extras.from === "string" ? extras.from : null, url, headers, image, key, tools, hosts: [...hosts], limits, pin }, faults }
}

const list = (value: unknown, wrong: () => void): unknown[] => { if (value === undefined || Array.isArray(value)) return value ?? []; wrong(); return [] }
const httpsHost = (url: unknown): string | null => { try { const parsed = new URL(String(url)); return parsed.protocol === "https:" && !parsed.username && !parsed.search ? parsed.hostname : null } catch { return null } }
const isPut = (put: unknown): boolean => isObject(put) && (("header" in put && typeof put["header"] === "string" && HEADER.test(put["header"]) && !TAKEN.has(put["header"].toLowerCase()) && typeof put["before"] === "string" && /^[\x20-\x7e]{0,40}$/.test(put["before"])) || (typeof put["basic"] === "string" && !("header" in put)))
