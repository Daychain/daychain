// The agents' door on the service itself, for programs that are somewhere else: one address, POST /mcp. No sessions: every message brings its
// sign-in and, with the newest protocol, everything else as well. The answer is plain JSON. Only when the client wants to hear how it goes on, or
// listens for changes, does it get a stream.

import { randomBytes } from "node:crypto"
import { LIMITS, MCP, type Caller, type Client, type Inside, type MakePart, type Options, type Peer, type Rpc } from "../../contract"
import { CallError, NeedsPerson, problem } from "../../ends"
import type { Input, Name, Output } from "../../operations"
import { addressOf } from "../oauth/where"
import { makeDoor } from "./door"
import { canOf, CODE, fault, isThing, META, plain, RpcFault, VERSIONS } from "./protocol"

/** What stands in the address bar of a page has to be one of ours. A program sends no Origin at all. */
export function originFits(request: Request, inside: Pick<Inside, "addresses">): boolean {
  const origin = request.headers.get("origin")
  if (origin === null) return true
  if (!URL.canParse(origin)) return false
  const { hostname, origin: whole } = new URL(origin)
  return ["localhost", "127.0.0.1", "[::1]"].includes(hostname) || inside.addresses().some(address => URL.canParse(address) && new URL(address).origin === whole)
}

/** The same client as everybody has, without a line in between. */
export function clientInside(inside: Inside, caller: Caller): Client {
  const any = (name: string, input: unknown, options?: Options) => inside.api.call(caller, name, input, options)
  const data = async (name: string, input: unknown, options?: Options): Promise<unknown> => {
    const answer = await any(name, input, options)
    if (answer.got === "problem") throw new CallError(answer.problem)
    if (answer.got === "ask") throw new NeedsPerson(answer.ask)
    if (answer.got === "job") return answer.job
    if (answer.got !== "data") throw new Error(`${name} gives a ${answer.got}.`)
    return answer.data
  }
  return {
    where: inside.name(), any, close() {},
    ask: any as Client["ask"], call: data as Client["call"],
    async file(name, input, options) { const answer = await any(name, input, options); if (answer.got !== "file") throw answer.got === "problem" ? new CallError(answer.problem) : new Error(`${name} gives no file.`); return answer },
    send: () => Promise.reject(new CallError(problem("person-only", "Files are sent with the command and not by an agent."))) as Promise<Output<"files.send">>,
    async *follow(input: Input<"events.stream">, options) { const answer = await any("events.stream" satisfies Name, input, options); if (answer.got === "stream") yield* answer.events; else if (answer.got === "problem") throw new CallError(answer.problem) },
  }
}

const json = (status: number, message: Rpc | null, more: Record<string, string> = {}): Response => new Response(message ? JSON.stringify(message) : null, { status, headers: { ...(message ? { "content-type": "application/json" } : {}), "cache-control": "no-store", ...more } })
/** The status of a message that could not be answered. A client that speaks only the older form tells by it what it has met. */
const statusOf = (message: Rpc): number => (message.error?.code === CODE.method ? 404 : message.error && ([CODE.version, CODE.header, CODE.ability, CODE.request, CODE.parse] as number[]).includes(message.error.code) ? 400 : 200)

/** `=?base64?…?=` is for names that a header cannot carry as they are. */
function headerText(value: string): string | null {
  const coded = /^=\?base64\?([A-Za-z0-9+/]*={0,2})\?=$/.exec(value)
  if (!coded) return value
  try { return new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(coded[1]!, "base64")) } catch { return null }
}
const NAMED: Record<string, string> = { "tools/call": "name", "prompts/get": "name", "resources/read": "uri" }
/** The headers have to say the same as the message. Something in between may have read only the headers. */
function headersFit(request: Request, message: Rpc): string | null {
  const meta = isThing(message.params?._meta) ? message.params._meta : {}, version = meta[`${META}protocolVersion`], given = request.headers.get("mcp-protocol-version")
  if (version === undefined && given !== MCP.newest) return null
  if (given === null) return "The header MCP-Protocol-Version is missing."
  if (given !== version) return "MCP-Protocol-Version does not say the same as the message."
  // A version that nobody knows has its own answer. What it wants of the headers is unknown.
  if (version !== MCP.newest) return null
  if (request.headers.get("mcp-method") !== message.method) return "Mcp-Method does not say the same as the message."
  const field = NAMED[message.method ?? ""], name = request.headers.get("mcp-name")
  return field && (name === null || headerText(name) !== message.params?.[field]) ? "Mcp-Name does not say the same as the message." : null
}

/** The address of the door as the outside knows it. */
export const doorAddress = (inside: Pick<Inside, "addresses">, request: Request): string => `${addressOf(inside, request)}/mcp`

export const agentsPart: MakePart = inside => {
  const secret = randomBytes(32), open = new Set<AbortController>()
  /** Without a valid sign-in: where one gets one. */
  const signedOut = (request: Request, says: string): Response => {
    const at = new URL(doorAddress(inside, request))
    return json(401, fault(undefined, CODE.request, says), { "www-authenticate": `Bearer resource_metadata="${at.origin}/.well-known/oauth-protected-resource/mcp", scope="work"${request.headers.has("authorization") ? ", error=\"invalid_token\"" : ""}` })
  }

  async function fetch(request: Request, peer: Peer): Promise<Response | null> {
    if (new URL(request.url).pathname !== "/mcp") return null
    if (!originFits(request, inside)) return json(403, fault(undefined, CODE.request, "A page from somewhere else cannot call this."))
    if (request.method !== "POST") return json(405, null, { allow: "POST" })
    if (Number(request.headers.get("content-length") ?? 0) > LIMITS.bodyBytes) return json(413, fault(undefined, CODE.request, "A message this long is not taken."))
    const caller = await inside.callerOf(request, peer)
    if ("code" in caller) return caller.code === "signed-out" ? signedOut(request, caller.detail) : json(caller.status, fault(undefined, CODE.request, `${caller.detail} ${caller.next}`), caller.retry ? { "retry-after": String(caller.retry) } : {})
    if (caller.kind === "nobody") return signedOut(request, "This needs a sign-in.")
    // Otherwise the record could not tell a person from the agent that works for them.
    if (caller.kind === "person") return json(403, fault(undefined, CODE.request, "An agent needs a sign-in of its own, not that of a person. daychain connect makes one."))

    const text = await request.text()
    if (text.length > LIMITS.bodyBytes) return json(413, fault(undefined, CODE.request, "A message this long is not taken."))
    let message: Rpc
    try { message = JSON.parse(text) } catch { return json(400, fault(undefined, CODE.parse, "This is no JSON.")) }
    if (!isThing(message) || message.jsonrpc !== "2.0" || (message.method !== undefined && typeof message.method !== "string")) return json(400, fault(undefined, CODE.request, "One JSON-RPC 2.0 message, please."))
    if (message.method === undefined || message.id === undefined || message.id === null) return json(202, null)
    const unfit = headersFit(request, message)
    if (unfit) return json(400, fault(message.id, CODE.header, unfit))
    const said = request.headers.get("mcp-protocol-version")
    if (said && !VERSIONS.includes(said)) return json(400, fault(message.id, CODE.version, "Unsupported protocol version", { supported: VERSIONS, requested: said.slice(0, 100) }))

    const session = plain(said)
    let can
    try { can = canOf(message, session) } catch (error) { if (!(error instanceof RpcFault)) throw error; return json(400, fault(message.id, error.code, error.message, error.data)) }
    const client = clientInside(inside, caller), name = inside.name()
    const door = makeDoor({ factories: async () => [{ name, client, isDefault: true }], projectHere: async () => null, signedOut: async () => null, version: inside.version }, { secret, who: caller.program.id, stays: false, now: () => inside.now() })
    const streams = message.method === "subscriptions/listen" || (message.method === "tools/call" && can.progress !== null)
    peer.timeout(request, streams ? 0 : LIMITS.waitSeconds + 30)
    const stop = new AbortController(), signal = AbortSignal.any([request.signal, stop.signal])
    open.add(stop)
    if (!streams) {
      let end: Rpc | null = null
      try { await door.handle(message, it => { if (it.id === message.id && !it.method) end = it }, { signal, session }) } finally { open.delete(stop); door.close() }
      const answer = end ?? fault(message.id, CODE.inside, "Stopped.")
      return json(statusOf(answer), answer)
    }
    // A closed stream means that the client takes its call back.
    const encoder = new TextEncoder()
    let beat: ReturnType<typeof setInterval> | undefined
    const body = new ReadableStream<Uint8Array>({
      start(to) {
        const put = (chunk: string): void => { try { to.enqueue(encoder.encode(chunk)) } catch { stop.abort() } }
        beat = setInterval(() => put(": still here\n\n"), LIMITS.beatMs)
        void door.handle(message, it => put(`event: message\ndata: ${JSON.stringify(it)}\n\n`), { signal, session }).catch(() => {}).finally(() => { clearInterval(beat); open.delete(stop); door.close(); try { to.close() } catch { /* The client went first. */ } })
      },
      cancel() { clearInterval(beat); stop.abort() },
    })
    return new Response(body, { headers: { "content-type": "text/event-stream", "cache-control": "no-store", "x-accel-buffering": "no" } })
  }
  return { fetch, close() { for (const it of open) it.abort(); open.clear() } }
}
