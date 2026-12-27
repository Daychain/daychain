/// <reference path="./client-package.d.ts" />
// Speaks MCP with one server, over HTTPS or with a program in a container. The
// protocol is the work of the official client. Here is what it does not do: it
// may not send anything itself, an answer has a size and a time, nothing is sent
// twice, and what went wrong is said in words for people.

import type { Client } from "@modelcontextprotocol/client"
import { oneLine } from "../../../engine/src/text"
import { lineTransport, type Line, type LineTransport } from "./line"
import { atMost, type Send } from "./send"
import { Trouble, troubleOf } from "./trouble"

export type Answer = { content: unknown; structured: unknown; isError: boolean }
/** One connection. It does one thing after the other. */
export type Caller = {
  /** What the other side says about itself: "Linear 1.4.0". Null when it says nothing. */
  readonly version: string | null
  /** The form of the protocol, for example "2026-07-28". */
  readonly speaks: string | null
  /** Every tool exactly as it came. */
  list(signal?: AbortSignal): Promise<unknown[]>
  /** Sends one message and never a second one, whatever happens. `schema` is the approved one, as it came. */
  call(tool: { name: string; schema: unknown }, args: Record<string, unknown>, signal?: AbortSignal): Promise<Answer>
  /** False once nothing can be done with it any more. */
  usable(): boolean
  close(): Promise<void>
}
/** `bytes`: the most that one answer may hold, on its way. What an agent reads of it is less. */
export type Bounds = { seconds: number; bytes: number }

const CONNECT_SECONDS = 25, PROBE_MS = 8_000
const MOST_PAGES = 30, MOST_TOOLS = 1_000
const ANY = { "~standard": { version: 1, vendor: "daychain", validate: (value: unknown) => ({ value }) } } as const

/** What is under way. Its trouble is what a person reads, not the error that the client makes of it. */
type Turn = { call: boolean; sent: boolean; stop: AbortController; fail(trouble: Trouble): void }

/** Also asked by `daychain inside`, whether the package is in the program. */
export const load = async (): Promise<typeof import("@modelcontextprotocol/client")> => {
  try { return await import("@modelcontextprotocol/client") } catch { throw new Trouble("refused", "The part of Daychain that speaks with other services is missing. Install Daychain again.", "no") }
}

/** For a server with an address. `send` is the only way out: the vault's door, or plainSend() where there is no key. */
export async function openAddress(at: { url: string; headers: Record<string, string>; send: Send }, bounds: Bounds, signal?: AbortSignal): Promise<Caller> {
  const { StreamableHTTPClientTransport } = await load(), url = new URL(at.url), host = url.hostname
  const { turns, connect } = caller(bounds, host, signal)
  const wire = async (input: string | URL, init: RequestInit = {}): Promise<Response> => {
    const turn = turns.now()
    // The older form keeps a line open for news. Nobody here reads news.
    if (init.method === "GET") return new Response(null, { status: 405 })
    if (!turn) return new Response(null, { status: 503 })
    try {
      const calls = typeof init.body === "string" && isCall(init.body)
      if (calls && turn.sent) throw new Trouble("refused", "A call is never sent twice.")
      const headers = new Headers(init.headers)
      for (const [name, value] of Object.entries(at.headers)) if (!headers.has(name)) headers.set(name, value)
      const request = new Request(typeof input === "string" ? input : input.href, { ...init, headers, redirect: "manual", signal: init.signal ? AbortSignal.any([init.signal, turn.stop.signal]) : turn.stop.signal })
      if (calls) turn.sent = true
      const response = await at.send(request).catch(error => { const trouble = troubleOf(error, host); if (trouble.reached === "no") turn.sent = false; throw trouble })
      const wrong = statusTrouble(response, host)
      // The client itself makes something of these: they are how an older server says that it is one.
      if (wrong && !turn.call && [400, 404, 405, 406, 415, 501].includes(response.status)) return sized(response, turn)
      if (wrong) { void response.body?.cancel().catch(() => {}); throw wrong }
      const type = response.headers.get("content-type") ?? ""
      if (response.status === 200 && !/^(application\/([\w.-]+\+)?json|text\/event-stream)\b/i.test(type)) { void response.body?.cancel().catch(() => {}); throw new Trouble("not_mcp", `${host} answers there, but not as a server for agents. Check the address.`) }
      return sized(response, turn)
    } catch (error) {
      const trouble = troubleOf(error, host)
      turn.fail(trouble)
      throw trouble
    }
  }
  const sized = (response: Response, turn: Turn): Response => atMost(response, bounds.bytes, () => { const trouble = tooLarge(bounds.bytes); turn.fail(trouble); return trouble },
    // The client waits for the rest of a stream that will never come.
    () => setTimeout(() => turn.fail(new Trouble("no_answer", `The connection to ${host} ended before an answer came.`)), 1_000))
  return connect(async () => ({ transport: new StreamableHTTPClientTransport(url, { fetch: wire }), mode: "auto", dead: () => null }), () => false)
}

/** For a program that speaks over its input and output. `start` is called a second time for a program that ends when it is asked in the new form. */
export async function openLine(start: () => Promise<Line>, name: string, bounds: Bounds, signal?: AbortSignal): Promise<Caller> {
  const { turns, connect } = caller(bounds, name, signal)
  let line: LineTransport | null = null, tries = 0
  return connect(async () => {
    line = lineTransport(await start(), bounds.bytes)
    const made = line, send = made.send
    made.send = async message => {
      const turn = turns.now()
      if ((message as { method?: unknown }).method === "tools/call" && turn) { if (turn.sent) throw new Trouble("refused", "A call is never sent twice."); turn.sent = true }
      made.fresh()
      await send(message)
    }
    return { transport: made, mode: tries++ === 0 ? "auto" : "legacy", dead: () => made.fault }
  }, () => tries === 1 && line?.fault?.why === "no_answer")
}

type Opened = { transport: unknown; mode: "auto" | "legacy"; /** Set once the connection itself is gone. */ dead(): Trouble | null }

function caller(bounds: Bounds, name: string, signal: AbortSignal | undefined) {
  let turn: Turn | null = null, last: Promise<unknown> = Promise.resolve(), usable = true
  const run = <T>(call: boolean, seconds: number, stop: AbortSignal | undefined, work: (options: { signal: AbortSignal; timeout: number }) => Promise<T>, dead: () => Trouble | null): Promise<T> => {
    const mine = last.then(async () => {
      let trouble: Trouble | null = null
      const failed = Promise.withResolvers<never>(), controller = new AbortController()
      failed.promise.catch(() => {})
      const now: Turn = { call, sent: false, stop: controller, fail(found) { if (trouble) return; trouble = found; failed.reject(found); controller.abort(found) } }
      const stopped = (): void => now.fail(new Trouble("stopped", "This was stopped before an answer came."))
      if (stop?.aborted) throw new Trouble("stopped", "This was stopped before it began.", "no")
      stop?.addEventListener("abort", stopped)
      const timer = setTimeout(() => now.fail(new Trouble("too_slow", `${name} did not answer within ${seconds} seconds.`)), seconds * 1000)
      turn = now
      try {
        return await Promise.race([work({ signal: controller.signal, timeout: seconds * 1000 + 5_000 }), failed.promise])
      } catch (error) {
        const found = trouble ?? dead() ?? await fromClient(error, name)
        if (call && !now.sent && found.reached === "maybe") found.reached = "no"
        // After these the connection may be half way through something. The next one begins afresh.
        if (!["said_no", "asks_back", "busy", "forbidden", "refused"].includes(found.why)) usable = false
        throw found
      } finally {
        clearTimeout(timer)
        stop?.removeEventListener("abort", stopped)
        turn = null
      }
    })
    last = mine.catch(() => {})
    return mine
  }

  const connect = async (open: () => Promise<Opened>, again: () => boolean): Promise<Caller> => {
    const { Client } = await load()
    let client: Client, opened: Opened
    const attempt = async (): Promise<void> => {
      opened = await open()
      client = new Client({ name: "daychain", version: "1" }, {
        // It can do nothing for a server: no model, no files, no questions to a person.
        capabilities: {}, versionNegotiation: { mode: opened.mode, probe: { timeoutMs: PROBE_MS } }, inputRequired: { autoFulfill: false },
        // Its own one turns the schema of a stranger into a program.
        jsonSchemaValidator: { getValidator: () => input => ({ valid: true, data: input, errorMessage: undefined }) },
      })
      client.onerror = () => {}
      try { await run(false, CONNECT_SECONDS, signal, options => client.connect(opened.transport, options), () => opened.dead()) } catch (error) { await client.close().catch(() => {}); throw error }
    }
    try { await attempt() } catch (error) { if (!again()) throw error; usable = true; await attempt() }
    const about = client!.getServerVersion()
    return {
      version: about ? oneLine(`${about.title ?? about.name} ${about.version}`, 80) || null : null,
      speaks: client!.getNegotiatedProtocolVersion() ?? null,
      usable: () => usable && opened.dead() === null,
      async list(stop) {
        const tools: unknown[] = [], seen = new Set<string>()
        let cursor: string | undefined
        for (let page = 0; page < MOST_PAGES && tools.length < MOST_TOOLS; page++) {
          const odd = (): Trouble => new Trouble("not_mcp", `${name} describes its tools in a way that does not follow the protocol, so none of them can be used.`, "no_effect")
          // In the newer form the client looks at each tool itself, and one that is wrong makes the whole list wrong.
          const found = await run(false, Math.min(bounds.seconds, 60), stop, options => client.request({ method: "tools/list", params: cursor === undefined ? {} : { cursor } }, ANY, options), () => opened.dead())
            .catch(error => { throw error instanceof Trouble && error.why === "not_mcp" ? odd() : error }) as { tools?: unknown; nextCursor?: unknown } | null
          if (!Array.isArray(found?.tools)) throw odd()
          tools.push(...found.tools)
          if (typeof found.nextCursor !== "string" || seen.has(found.nextCursor)) return tools
          seen.add(cursor = found.nextCursor)
        }
        throw new Trouble("too_large", `${name} offers more than ${MOST_TOOLS} tools, or its list has no end.`)
      },
      async call(tool, args, stop) {
        const found = await run(true, bounds.seconds, stop, options => client.callTool({ name: tool.name, arguments: args }, { ...options, toolDefinition: { name: tool.name, inputSchema: tool.schema } }), () => opened.dead())
        return { content: found.content, structured: found.structuredContent, isError: found.isError === true }
      },
      async close() { usable = false; await client.close().catch(() => {}) },
    }
  }
  return { turns: { now: () => turn }, connect }
}

function isCall(body: string): boolean {
  try { return (JSON.parse(body) as { method?: unknown }).method === "tools/call" } catch { return true }
}
const tooLarge = (bytes: number): Trouble => new Trouble("too_large", `The answer is larger than ${Math.round(bytes / 1024 / 1024)} MB. Ask for less at once.`)

function statusTrouble(response: Response, host: string): Trouble | null {
  const { status } = response, challenge = response.headers.get("www-authenticate")
  if (status < 300) return null
  // 303 says that something was done and where to look at it. The others say that nothing was.
  if (status < 400) return new Trouble("moved", `${host} wants to send this to another address. That was not done.`, status === 303 ? "maybe" : "no_effect")
  if (status === 401) return new Trouble("sign_in", `${host} wants to know who asks. Sign in, or put in a new key.`, "no_effect", challenge)
  if (status === 403) return new Trouble("forbidden", `${host} does not allow this with the key it got.`, "no_effect", challenge)
  if (status === 404) return new Trouble("gone", `${host} does not know this connection, or there is nothing for agents at this address.`, "no_effect")
  if (status === 429) { const wait = Number(response.headers.get("retry-after")); return new Trouble("busy", `${host} got too many calls.${wait > 0 && wait < 86_400 ? ` It takes the next one in ${wait} seconds.` : " Try again later."}`, "no_effect") }
  if (status === 408 || status >= 500) return new Trouble("no_answer", `${host} has a problem of its own (${status}).`)
  return new Trouble("said_no", `${host} did not take this (${status}).`, "no_effect")
}

async function fromClient(error: unknown, name: string): Promise<Trouble> {
  if (error instanceof Trouble) return error
  const { ProtocolError, SdkError } = await load(), text = oneLine(error instanceof Error ? error.message : "", 300)
  // The words of a server are kept apart, so that nobody takes them for ours.
  if (error instanceof ProtocolError) return new Trouble("said_no", `${name} says no.`, [-32600, -32601, -32602].includes(error.code) ? "no_effect" : "maybe", null, text ? { said: text } : {})
  if (error instanceof SdkError) {
    if (error.code === "UNSUPPORTED_RESULT_TYPE") return new Trouble("asks_back", `${name} wants an answer from a person in the middle of this. That is not possible here.`, "no_effect")
    if (error.code === "REQUEST_TIMEOUT") return new Trouble("too_slow", `${name} did not answer in time.`)
    if (error.code === "CONNECTION_CLOSED" || error.code === "SEND_FAILED") return new Trouble("no_answer", `The connection to ${name} was lost.`)
  }
  return new Trouble("not_mcp", `${name} answered with something that is not MCP.`)
}
