// The way from the model of a running answer back into the factory: the same door that programs of people use, on an address that only this computer
// reaches, with a key that is made for one answer and is worth nothing after it.

import { createHash, randomBytes } from "node:crypto"
import { LIMITS, type Rpc } from "../../../api/contract"
import type { Name } from "../../../api/operations"
import { makeDoor } from "../../../api/src/mcp/door"
import { CODE, fault, isThing, plain } from "../../../api/src/mcp/protocol"
import type { Hands, Wish } from "./hands"

export type Turn = { hands: Hands; project: string; who: string; can(name: Name): boolean; /** Ends with the answer. */ signal: AbortSignal }
export type ToolDoor = {
  url: string
  open(turn: Turn): { token: string; close(): void }
  close(): Promise<void>
}

const METHODS = new Set(["initialize", "server/discover", "ping", "tools/list", "tools/call"])
const hash = (token: string): string => createHash("sha256").update(token).digest("hex")
const say = (status: number, message: Rpc | null): Response => new Response(message && JSON.stringify(message), { status, headers: { "cache-control": "no-store", ...(message ? { "content-type": "application/json" } : {}) } })

/** What the model hears when its call became a card: that nothing happened, and what the person sees. */
export const cardWords = (wishes: Wish[]): string => [
  "Nothing was changed. This is for the person to decide, so a card with it stands under your answer now:",
  ...wishes.flatMap(({ would, costs }) => [...would, ...(costs ? [costs] : [])].map(line => `- ${line}`)),
  "", "Next: tell the person in a sentence what the card does and why you would or would not say yes. Do not say that it was done.",
].join("\n")

export function openToolDoor(o: { version: string; name(): string; now(): number }): ToolDoor {
  const turns = new Map<string, Turn>(), secret = randomBytes(32)

  async function answer(request: Request): Promise<Response> {
    const turn = turns.get(hash(/^Bearer (\S{20,200})$/i.exec(request.headers.get("authorization") ?? "")?.[1] ?? ""))
    if (!turn || turn.signal.aborted) return say(401, fault(undefined, CODE.request, "This answer is over. Its tools no longer answer."))
    if (request.method !== "POST" || new URL(request.url).pathname !== "/mcp") return say(405, null)
    const text = await request.text()
    if (text.length > LIMITS.bodyBytes) return say(413, fault(undefined, CODE.request, "A message this long is not taken."))
    let message: Rpc
    try { message = JSON.parse(text) } catch { return say(400, fault(undefined, CODE.parse, "This is no JSON.")) }
    if (!isThing(message) || message.jsonrpc !== "2.0") return say(400, fault(undefined, CODE.request, "One JSON-RPC 2.0 message, please."))
    if (message.id === undefined || message.id === null || message.method === undefined) return say(202, null)

    // Only its tools. What a program offers its model besides, for lists of files for example, would be a tool that nobody gave it.
    if (!METHODS.has(message.method)) return say(200, fault(message.id, CODE.method, "Only tools are here."))

    const name = o.name(), { client, cards } = turn.hands.one(), door = makeDoor(
      { factories: async () => [{ name, client, isDefault: true }], projectHere: async () => turn.project, signedOut: async () => null, version: o.version },
      { secret, who: turn.who, stays: false, now: o.now, can: turn.can },
    )
    let end: Rpc | null = null
    try { await door.handle(message, it => { if (it.id === message.id && !it.method) end = it }, { signal: AbortSignal.any([request.signal, turn.signal]), session: plain(request.headers.get("mcp-protocol-version")) }) } finally { door.close() }
    const given = end as Rpc | null
    if (!given) return say(200, fault(message.id, CODE.inside, "Stopped."))
    // What it has to know about its work here is in its own instructions already, and written for this place.
    if (isThing(given.result) && isThing(given.result.capabilities)) { const { instructions: _, ...hello } = given.result; return say(200, { ...given, result: { ...hello, capabilities: { tools: {} } } }) }
    if (message.method !== "tools/call" || !isThing(given.result)) return say(200, given)
    // In the text itself and not beside it: some programs hand their model only the first part of an answer.
    const said: unknown[] = cards.length ? [{ type: "text", text: cardWords(cards) }] : Array.isArray(given.result.content) ? given.result.content : [], first = said.findIndex(part => isThing(part) && part.type === "text"), ledger = turn.hands.ledger()
    const content = first < 0 ? [...said, { type: "text", text: ledger }] : said.map((part, i) => (i === first ? { type: "text", text: `${(part as { text: string }).text}\n\n${ledger}` } : part))
    return say(200, { ...given, result: { ...given.result, ...(cards.length ? { isError: false } : {}), content } })
  }

  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, idleTimeout: 60, maxRequestBodySize: LIMITS.bodyBytes, fetch: answer, error: () => say(500, null) })
  return {
    url: `http://127.0.0.1:${server.port}/mcp`,
    open(turn) { const token = randomBytes(32).toString("base64url"), key = hash(token); turns.set(key, turn); return { token, close: () => void turns.delete(key) } },
    async close() { turns.clear(); await server.stop(true) },
  }
}
