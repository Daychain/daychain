// The one door between a model and everything else: MCP over streamable HTTP on
// loopback. Who is calling follows only from the token, never from what is
// said, and the grant behind that token is checked on every single call.

import { createHash, randomBytes, timingSafeEqual } from "node:crypto"
import { redact } from "../secrets.ts"
import type { Computer, Grant, ToolCall, ToolDef, ToolResult } from "../contract.ts"
import type { Clock } from "./clock.ts"
import { callHint, callName, callSchema, searchHint, searchName, searchSchema, searchTools, visible } from "./deferred.ts"
import { head } from "../text.ts"
import { bad, Denied } from "./result.ts"
import { fault, schemaFault } from "./schema.ts"

export type FactoryTool = ToolDef & {
  /** False hides the tool from a session, which then cannot call it either. */
  shownTo?(grant: Grant): boolean
  /** Added to its hint for this session, for example who can be reached. */
  hintFor?(grant: Grant): string
  /** The tool counts wrong arguments itself, so the server does not refuse them first. */
  checksOwnArguments?: true
  /** What is said with it stands somewhere else, where it can be removed. So the record of calls keeps none of it. */
  private?: true
}

/**
 * What comes from outside the work goes along with a result: the words of a person, or a wait. It is told when a call begins, and gets the
 * result before the model does. `below` goes out as a part of its own.
 */
export type Beside = (attempt: number, tool: string) => ((result: ToolResult) => Promise<{ result: ToolResult; below: string }>) | null

export type Limits = {
  requestBytes: number
  resultBytes: number
  /** Calls one session may make in any minute. */
  callsPerMinute: number
  /** Reading tools one session may have running. Changing tools always run one at a time. */
  atOnce: number
  /** Calls one session may have waiting for their turn. */
  waiting: number
  callMs: number
  /** After this long without a result the answer becomes a stream with signs of life. */
  quietMs: number
}

export const defaultLimits: Limits = { requestBytes: 2_000_000, resultBytes: 64_000, callsPerMinute: 120, atOnce: 4, waiting: 32, callMs: 20 * 60_000, quietMs: 5_000 }

export type ToolServerOptions = {
  /** Always declared, in this order. */
  core: FactoryTool[]
  /** Found through tool_search. */
  deferred: FactoryTool[]
  /** Called once for every call, allowed or not. `note` says what was asked for or why it was refused. */
  record(call: Omit<ToolCall, "id">): void
  /** True once a session has handed over its work. Nothing more may happen in it. */
  over(attempt: number): boolean
  beside?: Beside
  clock: Clock
  limits?: Partial<Limits>
}

export type ToolSession = { url: string; token: string; /** The token stops working at once. */ close(): void }

export type ToolServer = {
  readonly url: string
  /** `extra` are tools of this session alone, found with tool_search. One that cannot be offered is left out, and the others stay. */
  open(grant: Grant, computer: Computer | null, extra?: FactoryTool[]): ToolSession
  stop(): Promise<void>
}

type Live = { grant: Grant; computer: Computer | null; /** What this session finds with tool_search. */ found: FactoryTool[]; ending: AbortController; digest: Buffer; open: boolean; calls: number[]; reading: Gate; changing: Gate }

export function createToolServer(options: ToolServerOptions): ToolServer {
  const { core, deferred, clock } = options
  const limits = { ...defaultLimits, ...options.limits }
  checkTools([...core, ...deferred])
  const silent = new Set([...core, ...deferred].filter(tool => tool.private).map(tool => tool.name))
  const sessions = new Map<number, Live>()
  const http = Bun.serve({ hostname: "127.0.0.1", port: 0, idleTimeout: 60, fetch: handle, error: () => new Response("The tool server failed.", { status: 500 }) })
  const url = `http://127.0.0.1:${http.port}/mcp`

  function open(grant: Grant, computer: Computer | null, extra: FactoryTool[] = []): ToolSession {
    if (sessions.has(grant.attempt)) throw new Error(`Attempt ${grant.attempt} already has an open tool session.`)
    const token = randomBytes(32).toString("base64url")
    // A copy, so nothing can widen the grant while the session runs.
    const taken = new Set([searchName, callName, ...core.map(tool => tool.name), ...deferred.map(tool => tool.name)]), own = extra.filter(tool => { const fits = !taken.has(tool.name) && schemaFault(tool.schema) === null; taken.add(tool.name); return fits })
    const live: Live = { grant: structuredClone(grant), computer, found: [...deferred, ...own], ending: new AbortController(), digest: digest(token), open: true, calls: [], reading: createGate(limits.atOnce, limits.waiting), changing: createGate(1, limits.waiting) }
    sessions.set(grant.attempt, live)
    return {
      url,
      token,
      close() {
        live.open = false
        live.ending.abort()
        if (sessions.get(grant.attempt) === live) sessions.delete(grant.attempt)
      },
    }
  }

  async function handle(request: Request): Promise<Response> {
    // Another site opened in a browser could reach this port under its own name.
    const host = request.headers.get("host")
    if (host !== `127.0.0.1:${http.port}` && host !== `localhost:${http.port}`) return refuse(403, "Unknown host.")
    if (request.headers.has("origin")) return refuse(403, "Browsers may not call this server.")
    if (new URL(request.url).pathname !== "/mcp") return refuse(404, "Not found.")
    const live = whoIs(request.headers.get("authorization"))
    if (live === null) return refuse(401, "This token is not valid.")
    if (request.method !== "POST") return refuse(405, "Only POST is supported.")
    const text = await bodyOf(request, limits.requestBytes)
    if (text === null) return refuse(413, `A request may have at most ${limits.requestBytes} bytes.`)
    let message: { id?: unknown; method?: unknown; params?: unknown } | null
    try {
      message = JSON.parse(text)
    } catch {
      return Response.json(problem(null, -32700, "The request is not valid JSON."), { status: 400 })
    }
    if (typeof message !== "object" || message === null || Array.isArray(message) || typeof message.method !== "string") return Response.json(problem(null, -32600, "Send one JSON-RPC message at a time."), { status: 400 })
    const { id, method } = message
    if (id === undefined) return new Response(null, { status: 202 })
    const params = (typeof message.params === "object" && message.params !== null ? message.params : {}) as Record<string, unknown>
    switch (method) {
      case "initialize":
        return Response.json(answer(id, { protocolVersion: version(params["protocolVersion"]), capabilities: { tools: {} }, serverInfo: { name: "daychain", version: "1" } }))
      case "ping":
        return Response.json(answer(id, {}))
      case "tools/list":
        return Response.json(answer(id, { tools: declared(live.grant) }))
      case "tools/call":
        return reply(id, call(live, params), request.headers.get("accept")?.includes("text/event-stream") ?? false)
      default:
        return Response.json(problem(id, -32601, "This method is not supported."))
    }
  }

  function whoIs(header: string | null): Live | null {
    const presented = digest(/^Bearer (\S+)$/i.exec(header ?? "")?.[1] ?? "")
    let found: Live | null = null
    // Every session is compared, so the time taken says nothing about a near miss.
    for (const live of sessions.values()) if (timingSafeEqual(live.digest, presented)) found = live
    return found
  }

  function declared(grant: Grant) {
    const meta = [
      { name: searchName, hint: searchHint, schema: searchSchema },
      { name: callName, hint: callHint, schema: callSchema },
    ].filter((tool) => grant.tools.includes(tool.name))
    const own = visible(core, grant).map((tool) => ({ ...tool, hint: tool.hintFor ? `${tool.hint} ${tool.hintFor(grant)}` : tool.hint }))
    return [...own, ...meta].map((tool) => ({ name: tool.name, description: tool.hint, inputSchema: tool.schema }))
  }

  async function call(live: Live, params: Record<string, unknown>): Promise<{ result: ToolResult; below: string }> {
    const { grant } = live
    const started = clock.now()
    const args = (params["arguments"] ?? {}) as Record<string, unknown>
    // A call through tool_call is recorded under the name of the tool it reaches.
    const through = params["name"] === callName && grant.tools.includes(callName)
    const name = String((through ? args?.["name"] : params["name"]) ?? "").slice(0, 200)
    const goesOut = options.beside?.(grant.attempt, name) ?? null
    let denied = false
    let note = ""
    let result: ToolResult
    try {
      const late = new AbortController(), work = invoke(live, name, args, through, AbortSignal.any([live.ending.signal, late.signal]))
      result = await inTime(work, late)
      note = silent.has(name) ? "" : result.ok ? gist(through ? args["args"] : args) : result.text
    } catch (error) {
      note = error instanceof Error ? error.message : String(error)
      denied = error instanceof Denied
      // What went wrong inside the factory is for its operator. It may name things on this machine.
      result = bad(denied ? note : "The tool failed inside the factory. Try once more; if it keeps failing, go on without it or finish as blocked.")
    }
    const text = head(result.text, limits.resultBytes), cut = text !== result.text
    const more = cut ? (result.more ?? "the result was cut; ask for a smaller part") : result.more
    result = { ok: result.ok, text, more }
    const { effect = name === searchName ? "read" : null, outside = null } = toolFor(live, name, through) ?? {}
    options.record({ attempt: grant.attempt, tool: name, ok: result.ok, denied, bytes: Buffer.byteLength(text), ms: clock.now() - started, at: started, note: redact(note).slice(0, 300), effect, connector: outside?.connector ?? null, host: outside?.host ?? null })
    return goesOut ? goesOut(result) : { result, below: "" }
  }

  /** What this session may use under that name. An extra tool is only reached through tool_call. */
  const toolFor = (live: Live, name: string, through: boolean): FactoryTool | undefined => visible(through ? [...live.found, ...core] : core, live.grant).find((one) => one.name === name)

  function invoke(live: Live, name: string, args: Record<string, unknown>, through: boolean, signal: AbortSignal): Promise<ToolResult> {
    const { grant } = live
    const minuteAgo = clock.now() - 60_000
    live.calls = live.calls.filter((at) => at > minuteAgo)
    if (live.calls.length >= limits.callsPerMinute) throw new Denied("Too many calls in one minute. Wait a little.")
    live.calls.push(clock.now())
    if (typeof args !== "object" || args === null || Array.isArray(args)) return Promise.resolve(bad("The arguments must be an object."))
    const wrongCall = through ? fault(callSchema, args) : null
    if (wrongCall !== null) return Promise.resolve(bad(wrongCall))
    if (!through && name === searchName && grant.tools.includes(searchName)) {
      const wrong = fault(searchSchema, args)
      return Promise.resolve(wrong === null ? searchTools(visible(live.found, grant), args["query"] as string | undefined) : bad(wrong))
    }
    const tool = toolFor(live, name, through)
    if (tool === undefined) throw new Denied(`unknown tool: ${name}`)
    const input = through ? ((args["args"] ?? {}) as Record<string, unknown>) : args
    const wrong = tool.checksOwnArguments ? null : fault(tool.schema, input)
    if (wrong !== null) return Promise.resolve(bad(wrong))
    const gate = tool.effect === "write" ? live.changing : live.reading
    return gate(async () => {
      // Checked when its turn comes: the session may have ended while the call waited.
      if (!live.open || options.over(grant.attempt)) throw new Denied("This session has ended.")
      return tool.run({ grant: live.grant, computer: live.computer, signal }, input)
    })
  }

  function inTime(work: Promise<ToolResult>, late: AbortController): Promise<ToolResult> {
    const { promise, resolve } = Promise.withResolvers<ToolResult>()
    const cancel = clock.after(limits.callMs, () => { late.abort(); resolve(bad("The tool took too long and was given up on.")) })
    return Promise.race([work, promise]).finally(cancel)
  }

  /** Answers with plain JSON when the result is quick, and otherwise keeps the connection alive until it is there. */
  async function reply(id: unknown, work: Promise<{ result: ToolResult; below: string }>, streams: boolean): Promise<Response> {
    const done = work.then(({ result, below }) => answer(id, { content: [{ type: "text", text: result.more === null ? result.text : `${result.text}\n\n[More: ${result.more}]` }, ...(below ? [{ type: "text", text: below }] : [])], isError: !result.ok }))
    const { promise: slow, resolve } = Promise.withResolvers<null>()
    const cancel = streams ? clock.after(limits.quietMs, () => resolve(null)) : () => {}
    const quick = await Promise.race([done, slow])
    cancel()
    if (quick !== null) return Response.json(quick)
    let stopBeating = () => {}
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const encode = (text: string) => new TextEncoder().encode(text)
        const beat = () => {
          controller.enqueue(encode(": still working\n\n"))
          stopBeating = clock.after(limits.quietMs, beat)
        }
        beat()
        const message = await done
        stopBeating()
        controller.enqueue(encode(`event: message\ndata: ${JSON.stringify(message)}\n\n`))
        controller.close()
      },
      cancel: () => stopBeating(),
    })
    return new Response(stream, { headers: { "content-type": "text/event-stream", "cache-control": "no-store" } })
  }

  return {
    url,
    open,
    async stop() {
      for (const live of sessions.values()) { live.open = false; live.ending.abort() }
      sessions.clear()
      await http.stop(true)
    },
  }
}

type Gate = <T>(work: () => Promise<T>) => Promise<T>

/** Lets `most` pieces of work run at once and `waiting` more stand in line. */
function createGate(most: number, waiting: number): Gate {
  let running = 0
  const line: (() => void)[] = []
  return async (work) => {
    if (running >= most) {
      if (line.length >= waiting) throw new Denied("Too many calls at once. Wait for the others to finish.")
      await new Promise<void>((resolve) => line.push(resolve))
    } else running++
    try {
      return await work()
    } finally {
      // The place goes straight to the next in line, so nobody can slip in between.
      const next = line.shift()
      if (next === undefined) running--
      else next()
    }
  }
}

function checkTools(tools: FactoryTool[]): void {
  const names = new Set<string>([searchName, callName])
  for (const tool of tools) {
    if (names.has(tool.name)) throw new Error(`Two factory tools are called ${tool.name}.`)
    names.add(tool.name)
    const wrong = schemaFault(tool.schema)
    if (wrong !== null) throw new Error(`The tool ${tool.name} cannot be offered: ${wrong}`)
  }
}

/** Reads at most `most` bytes, whatever length the request claims to have. */
async function bodyOf(request: Request, most: number): Promise<string | null> {
  if (Number(request.headers.get("content-length") ?? 0) > most) return null
  const parts: Uint8Array[] = []
  let size = 0
  for await (const part of request.body ?? []) {
    size += part.length
    if (size > most) return null
    parts.push(part)
  }
  return Buffer.concat(parts).toString("utf8")
}

/** The short arguments that say what a call was about. File contents and messages are not repeated in the record. */
function gist(args: unknown): string {
  if (typeof args !== "object" || args === null) return ""
  const told = ["path", "name", "text", "check", "command", "to", "kind", "status"]
  return Object.entries(args)
    .filter(([key]) => told.includes(key))
    .map(([key, value]) => `${key}=${Array.isArray(value) ? value.join(" ") : String(value)}`)
    .join(" ")
}

const supported = ["2025-11-25", "2025-06-18", "2025-03-26"]
const version = (asked: unknown) => (supported.includes(asked as string) ? asked : supported[0])
const digest = (token: string) => createHash("sha256").update(token).digest()
const answer = (id: unknown, result: unknown) => ({ jsonrpc: "2.0", id, result })
const problem = (id: unknown, code: number, message: string) => ({ jsonrpc: "2.0", id, error: { code, message } })
const refuse = (status: number, message: string) => new Response(message, { status })
