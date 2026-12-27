// A client for the Model Context Protocol, written after the specification of 2026-07-28 and of 2025-11-25, because the official library is not
// among the packages of this repository. It is strict: what the specification says a server MUST do is checked with every message.

import { makeDoor, type Own } from "../src/mcp/door"
import { serveStdio } from "../src/mcp/stdio"
import type { Client, DoorOptions, Rpc } from "../contract"

export type Era = "2026-07-28" | "2025-11-25" | "2025-06-18"
export const ERAS: Era[] = ["2026-07-28", "2025-11-25", "2025-06-18"]
type Thing = Record<string, unknown>
export class RpcError extends Error { constructor(readonly code: number, message: string, readonly data: unknown, readonly status?: number) { super(message) } }

/** Carries messages. `get` is called for everything that comes back for this message. */
export type Wire = { send(message: Rpc, get: (message: Rpc) => void, signal?: AbortSignal): Promise<void>; close(): Promise<void>; other?: (get: (message: Rpc) => void) => void }

const LISTS = ["server/discover", "tools/list", "prompts/list", "resources/list", "resources/templates/list", "resources/read"]
const check = (holds: unknown, says: string): void => { if (!holds) throw new Error(`Against the specification: ${says}`) }

export type Handlers = { question?: (params: Thing) => Thing; progress?: (params: Thing) => void; updated?: (uri: string) => void }
export class McpClient {
  private next = 1
  info: Thing = {}
  /** What it calls itself. */
  called = "daychain-test"
  constructor(private readonly wire: Wire, readonly era: Era, readonly abilities: Thing = {}, readonly on: Handlers = {}) {
    wire.other?.(message => this.fromServer(message))
  }
  private fromServer(message: Rpc): void {
    if (message.method === "notifications/progress") return this.on.progress?.(message.params!)
    if (message.method === "notifications/resources/updated") return this.on.updated?.(String(message.params!.uri))
    if (message.method === "elicitation/create") {
      check(this.era !== "2026-07-28", "the newest protocol has no requests from the server")
      const said = this.on.question?.(message.params!)
      if (said) void this.wire.send({ jsonrpc: "2.0", id: message.id!, result: said }, () => {})
    }
  }
  meta(progress?: string): Thing {
    return { ...(this.era === "2026-07-28" ? { "io.modelcontextprotocol/protocolVersion": this.era, "io.modelcontextprotocol/clientInfo": { name: this.called, version: "1" }, "io.modelcontextprotocol/clientCapabilities": this.abilities } : {}), ...(progress ? { progressToken: progress } : {}) }
  }
  async request(method: string, params: Thing = {}, o: { progress?: string; signal?: AbortSignal } = {}): Promise<Thing> {
    const id = this.next++, meta = this.meta(o.progress)
    let answer: Rpc | null = null
    await this.wire.send({ jsonrpc: "2.0", id, method, params: { ...params, ...(Object.keys(meta).length ? { _meta: meta } : {}) } }, message => {
      if (message.method) return this.fromServer(message)
      check(!answer, "one answer for one request")
      check(message.id === id, "the answer has the id of the request")
      answer = message
    }, o.signal)
    if (!answer) throw new Error("No answer came.")
    const { error, result } = answer as Rpc
    if (error) {
      check(Number.isInteger(error.code) && typeof error.message === "string", "an error has a code and a message")
      if (this.era === "2026-07-28") check(![-32002, -32042].includes(error.code), "codes of older versions are not used any more")
      throw new RpcError(error.code, error.message, error.data)
    }
    const it = result as Thing
    if (this.era === "2026-07-28") {
      check(["complete", "input_required", "task"].includes(String(it.resultType)), "every result says what it is")
      if (LISTS.includes(method)) check(Number.isInteger(it.ttlMs) && (it.ttlMs as number) >= 0 && ["public", "private"].includes(String(it.cacheScope)), `${method} says how long it may be kept`)
      if (it.resultType === "input_required") check(method === "tools/call" && Object.keys(it.inputRequests as Thing).length, "a question belongs to a tool and is not empty")
      if (it.resultType === "task") check(typeof it.taskId === "string" && (it.taskId as string).length <= 128 && typeof it.createdAt === "string" && "ttlMs" in it, "a task has a name, a time and an end")
    } else for (const field of ["resultType", "ttlMs", "cacheScope"]) check(!(field in it), `an older client gets no ${field}`)
    return it
  }
  async connect(): Promise<this> {
    if (this.era === "2026-07-28") {
      this.info = await this.request("server/discover")
      check((this.info.supportedVersions as string[]).includes(this.era), "the version is on the list")
    } else {
      this.info = await this.request("initialize", { protocolVersion: this.era, capabilities: this.abilities, clientInfo: { name: "daychain-test", version: "1" } })
      check(this.info.protocolVersion === this.era, "the version that was asked for")
      await this.wire.send({ jsonrpc: "2.0", method: "notifications/initialized" }, () => {})
    }
    check(typeof (this.info.capabilities as Thing).tools === "object", "tools are offered")
    return this
  }
  /** One tool, with everything a client does around it: it answers questions and waits for tasks. */
  async tool(name: string, args: Thing = {}, o: { progress?: string; signal?: AbortSignal; polls?: number } = {}): Promise<{ text: string; isError: boolean; images: Thing[]; asked: Thing[]; tasks: Thing[] }> {
    const asked: Thing[] = [], tasks: Thing[] = []
    let result = await this.request("tools/call", { name, arguments: args }, o)
    for (let round = 0; result.resultType === "input_required" && round < 5; round++) {
      const inputResponses = Object.fromEntries(Object.entries(result.inputRequests as Record<string, { method: string; params: Thing }>).map(([key, { params }]) => { asked.push(params); return [key, this.on.question?.(params) ?? { action: "cancel" }] }))
      result = await this.request("tools/call", { name, arguments: args, inputResponses, ...(result.requestState === undefined ? {} : { requestState: result.requestState }) }, o)
    }
    if (result.resultType === "task") {
      tasks.push(result)
      for (let i = 0; i < (o.polls ?? 5); i++) { const now = await this.request("tasks/get", { taskId: result.taskId }); tasks.push(now); if (now.status !== "working") { result = now.result as Thing; break } }
    }
    const content = (result.content ?? []) as Thing[]
    return { text: content.filter(it => it.type === "text").map(it => it.text).join("\n"), isError: result.isError === true, images: content.filter(it => it.type === "image"), asked, tasks }
  }
  close(): Promise<void> { return this.wire.close() }
}

/** Lines in both directions. */
export function lineWire(write: (line: string) => void, lines: AsyncIterable<string>, close: () => Promise<void>): Wire {
  const waiting = new Map<string | number, { get: (message: Rpc) => void; done: () => void }>()
  let rest: (message: Rpc) => void = () => {}
  void (async () => {
    for await (const line of lines) {
      if (!line.trim()) continue
      const message = JSON.parse(line) as Rpc
      check(message.jsonrpc === "2.0", "every line is a message")
      const mine = !message.method && message.id !== undefined ? waiting.get(message.id) : undefined
      if (mine) { waiting.delete(message.id!); mine.get(message); mine.done() } else rest(message)
    }
    for (const { done } of waiting.values()) done()
  })()
  return {
    other(get) { rest = get },
    send(message, get, signal) {
      if (!message.method || message.id === undefined) { write(JSON.stringify(message)); return Promise.resolve() }
      return new Promise(done => {
        waiting.set(message.id!, { get, done })
        signal?.addEventListener("abort", () => { write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: message.id, reason: "test" } })); waiting.delete(message.id!); done() })
        write(JSON.stringify(message))
      })
    },
    close,
  }
}

async function* linesOf(stream: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  let held = ""
  const decoder = new TextDecoder()
  for await (const part of stream as unknown as AsyncIterable<Uint8Array>) { held += decoder.decode(part, { stream: true }); for (let at; (at = held.indexOf("\n")) >= 0; ) { yield held.slice(0, at); held = held.slice(at + 1) } }
}

export const optionsFor = (client: Client | Client[], more: Partial<DoorOptions> = {}): DoorOptions => ({ factories: async () => [client].flat().map((it, i) => ({ name: i ? `factory-${i + 1}` : "home", client: it, isDefault: i === 0 })), projectHere: async () => null, signedOut: async () => null, version: "0.0.0", ...more })
/** The door in this process, with the real line around it. */
export function stdioWire(options: DoorOptions, own: Own = {}): Wire & { over: Promise<void>; raw(text: string): void; out: string[] } {
  const input = new TransformStream<Uint8Array, Uint8Array>(), writer = input.writable.getWriter(), output = new TransformStream<Uint8Array, Uint8Array>(), out = output.writable.getWriter(), encoder = new TextEncoder(), stop = new AbortController(), said: string[] = []
  const over = serveStdio(makeDoor(options, own), { input: input.readable, write: line => { said.push(line); void out.write(encoder.encode(`${line}\n`)) }, signal: stop.signal }).finally(() => void out.close().catch(() => {}))
  const wire = lineWire(line => void writer.write(encoder.encode(`${line}\n`)).catch(() => {}), linesOf(output.readable), async () => { await writer.close().catch(() => {}); await over })
  return Object.assign(wire, { over, out: said, raw: (text: string) => void writer.write(encoder.encode(text)) })
}
/** Another program, started as a client starts it. */
export function processWire(command: string[], env: Record<string, string | undefined> = process.env): Wire & { child: Bun.Subprocess<"pipe", "pipe", "pipe"> } {
  const child = Bun.spawn(command, { stdin: "pipe", stdout: "pipe", stderr: "pipe", env })
  return Object.assign(lineWire(line => { child.stdin.write(`${line}\n`); void child.stdin.flush() }, linesOf(child.stdout), async () => { await child.stdin.end(); await child.exited }), { child })
}
/** Over HTTP, with the headers of the newest protocol. `more` can break them. */
export function httpWire(send: (request: Request) => Promise<Response | null>, url: string, more: Record<string, string> = {}, seen: { status: number; type: string | null }[] = []): Wire {
  let era: string | null = null
  return {
    async send(message, get, signal) {
      const params = message.params ?? {}, meta = (params._meta ?? {}) as Thing, version = meta["io.modelcontextprotocol/protocolVersion"] as string | undefined, name = params.name ?? params.uri
      const headers: Record<string, string> = { "content-type": "application/json", accept: "application/json, text/event-stream", ...(version ? { "mcp-protocol-version": version, "mcp-method": message.method!, ...(["tools/call", "prompts/get", "resources/read"].includes(message.method!) ? { "mcp-name": /^[\x21-\x7e]+$/.test(String(name)) ? String(name) : `=?base64?${Buffer.from(String(name)).toString("base64")}?=` } : {}) } : era ? { "mcp-protocol-version": era } : {}), ...more }
      const response = (await send(new Request(url, { method: "POST", headers, body: JSON.stringify(message), ...(signal ? { signal } : {}) })))!, type = response.headers.get("content-type")
      seen.push({ status: response.status, type })
      if (message.id === undefined) { check(response.status === 202 && !(await response.text()), "a notification is accepted without a body"); return }
      if (type?.startsWith("text/event-stream")) {
        try { for await (const line of linesOf(response.body!)) if (line.startsWith("data: ")) get(JSON.parse(line.slice(6))) } catch (error) { if (!signal?.aborted) throw error }
        return
      }
      check(type?.startsWith("application/json"), "one JSON answer")
      const answer = await response.json() as Rpc
      if (answer.error && answer.id === undefined) throw new RpcError(answer.error.code, answer.error.message, response.headers.get("www-authenticate"), response.status)
      if (message.method === "initialize") era = String((answer.result as Thing | undefined)?.protocolVersion ?? "")
      get(answer)
    },
    async close() {},
  }
}
