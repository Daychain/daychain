// The Model Context Protocol in both of its forms. With 2026-07-28 every message carries its version, who sends it and what that client can do.
// With 2025-11-25 and 2025-06-18 a handshake says it once. The rest of the door sees only a ClientCan and does not care.
// The rules are from modelcontextprotocol.io/specification, read on 27 December 2026.

import { MCP, type ClientCan, type Rpc } from "../../contract"

export const META = "io.modelcontextprotocol/"
export const VERSIONS: readonly string[] = [MCP.newest, ...MCP.older]
export const CODE = { parse: -32700, request: -32600, method: -32601, params: -32602, inside: -32603, header: -32020, ability: -32021, version: -32022, gone: -32002 } as const

/** A message that cannot be answered because it is no right message. What a tool refuses is no such fault: the model has to read that. */
export class RpcFault extends Error { constructor(readonly code: number, message: string, readonly data?: unknown) { super(message) } }

export type Thing = Record<string, unknown>
export const isThing = (value: unknown): value is Thing => typeof value === "object" && value !== null && !Array.isArray(value)
const inside = (value: unknown, name: string): Thing => (isThing(value) && isThing(value[name]) ? value[name] : {})

export const isNewest = (can: ClientCan): boolean => can.protocol === MCP.newest
/** The name a client gives itself. Everybody can claim one, so it is only shown. */
const says = (info: unknown): string | null => (isThing(info) && typeof info.name === "string" ? `${info.name} ${typeof info.version === "string" ? info.version : ""}`.trim().slice(0, 200) : null)
const token = (params: unknown): string | number | null => { const given = inside(params, "_meta").progressToken; return typeof given === "string" || typeof given === "number" ? given : null }

const abilities = (given: unknown, protocol: string): Pick<ClientCan, "asksWith" | "tasks"> => {
  const asks = isThing(given) && isThing(given.elicitation) ? given.elicitation : null
  // An empty object means forms, as it did before there were addresses.
  return { asksWith: { form: Boolean(asks && (asks.form || !Object.keys(asks).length)), url: Boolean(asks?.url && protocol !== "2025-06-18") }, tasks: protocol === MCP.newest && Boolean(inside(given, "extensions")[MCP.tasks]) }
}

/** Without a handshake that anybody remembers: the oldest form, and nothing that only some clients can. */
export const plain = (protocol?: string | null): ClientCan => ({ protocol: MCP.older.find(it => it === protocol) ?? "2025-06-18", says: null, asksWith: { form: false, url: false }, tasks: false, progress: null })

/** What the sender of this message can do. */
export function canOf(message: Rpc, session?: ClientCan): ClientCan {
  const meta = inside(message.params, "_meta"), progress = token(message.params), version = meta[`${META}protocolVersion`]
  if (version !== undefined || message.method === "server/discover") {
    if (typeof version !== "string") throw new RpcFault(CODE.params, `_meta needs "${META}protocolVersion".`)
    if (version !== MCP.newest) throw new RpcFault(CODE.version, "Unsupported protocol version", { supported: VERSIONS, requested: version.slice(0, 100) })
    const given = meta[`${META}clientCapabilities`]
    if (!isThing(given)) throw new RpcFault(CODE.params, `_meta needs "${META}clientCapabilities".`)
    return { protocol: version, says: says(meta[`${META}clientInfo`]), ...abilities(given, version), progress }
  }
  if (message.method === "initialize") {
    // A version that nobody here knows is answered with the newest one that has a handshake. The client decides whether it goes on.
    const protocol = MCP.older.find(it => it === message.params?.protocolVersion) ?? MCP.older[0]
    return { protocol, says: says(message.params?.clientInfo), ...abilities(message.params?.capabilities, protocol), progress: null }
  }
  return { ...(session ?? plain()), progress }
}

const about = (version: string): Thing => ({ name: MCP.name, title: "Daychain", version })

/** What a client may keep, and for how long. "private": it belongs to this sign-in. */
export type Keep = { ms: number; scope: "public" | "private" }

export function result(message: Rpc, can: ClientCan, body: object, o: { version: string; keep?: Keep; kind?: "complete" | "input_required" | "task" }): Rpc {
  const id = message.id!
  if (!isNewest(can)) return { jsonrpc: "2.0", id, result: body }
  const { _meta, ...rest } = body as Thing
  return { jsonrpc: "2.0", id, result: { resultType: o.kind ?? "complete", ...rest, ...(o.keep ? { ttlMs: o.keep.ms, cacheScope: o.keep.scope } : {}), _meta: { ...(isThing(_meta) ? _meta : {}), [`${META}serverInfo`]: about(o.version) } } }
}
export const fault = (id: string | number | undefined, code: number, message: string, data?: unknown): Rpc => ({ jsonrpc: "2.0", ...(id === undefined ? {} : { id }), error: { code, message, ...(data === undefined ? {} : { data }) } })
export const note = (method: string, params: Thing): Rpc => ({ jsonrpc: "2.0", method, params })

/** What this server offers. The list of tools does not change while somebody is connected, so it is not promised to be told. */
export const offers = (can: ClientCan): Thing => ({ tools: {}, resources: { subscribe: true }, prompts: {}, completions: {}, ...(isNewest(can) ? { extensions: { [MCP.tasks]: {} } } : {}) })
export const hello = (can: ClientCan, o: { version: string; instructions: string }): Thing => (isNewest(can)
  ? { supportedVersions: VERSIONS, capabilities: offers(can), instructions: o.instructions }
  : { protocolVersion: can.protocol, capabilities: offers(can), serverInfo: about(o.version), instructions: o.instructions })
