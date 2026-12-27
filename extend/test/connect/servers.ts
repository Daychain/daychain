// Made-up servers in both forms of the protocol. They are functions, so a test can
// call them directly, put them behind a port, or run them as a program (program.ts).

export const NEW = "2026-07-28", OLD = "2025-11-25"
export type Form = "new" | "old"
type Json = Record<string, any>
export type Message = { jsonrpc: "2.0"; id?: number | string; method?: string; params?: Json; result?: unknown; error?: unknown }

export const TOOLS: Json[] = [
  { name: "find", description: "Finds something.", inputSchema: { $schema: "https://json-schema.org/draft/2020-12/schema", type: "object", properties: { words: { type: "string" } }, required: ["words"] }, annotations: { readOnlyHint: true } },
  { name: "save", description: "Saves a comment.", inputSchema: { type: "object", properties: { body: { type: "string" } }, required: ["body"] } },
  { name: "wipe", description: "Deletes all of it.", inputSchema: { type: "object" }, annotations: { destructiveHint: true } },
]

export type Stand = { form: Form; tools?: Json[] | ((cursor: string | undefined) => Json); call?: (params: Json) => Json | Promise<Json>; /** Every message that came, and how often. */ got: Message[] }
export const stand = (form: Form, more: Partial<Stand> = {}): Stand => ({ form, got: [], ...more })
export const words = (text: string): Json => ({ content: [{ type: "text", text }] })

/** The answer of a server that does what it should. Null for a message that wants none. */
export async function answer(at: Stand, message: Message): Promise<Message | null> {
  at.got.push(message)
  const { id, method, params = {} } = message, modern = at.form === "new", say = (result: Json): Message => ({ jsonrpc: "2.0", id: id!, result: modern ? { resultType: "complete", ...result } : result }), no = (code: number, text: string): Message => ({ jsonrpc: "2.0", id: id!, error: { code, message: text } })
  if (id === undefined) return null
  if (modern && method === "server/discover") return say({ supportedVersions: [NEW], capabilities: { tools: {} }, ttlMs: 0, cacheScope: "private", _meta: { "io.modelcontextprotocol/serverInfo": { name: "stand-in", version: "2.0" } } })
  if (!modern && method === "initialize") return say({ protocolVersion: OLD, capabilities: { tools: {} }, serverInfo: { name: "stand-in", version: "1.0" } })
  if (method === "tools/list") return say({ ...(modern ? { ttlMs: 0, cacheScope: "private" } : {}), ...(typeof at.tools === "function" ? at.tools(params["cursor"]) : { tools: at.tools ?? TOOLS }) })
  if (method === "tools/call") return say(await (at.call ?? (({ name, arguments: args }) => words(`${name} got ${JSON.stringify(args)}`)))(params))
  return no(-32601, "Method not found")
}

const isCall = (message: Message): boolean => message.method === "tools/call"
export type Served = Stand & { /** What came over the wire, in order. */ requests: { method: string; headers: Headers; message: Message | null }[]; serve(request: Request): Promise<Response> }
/** `call` replaces the whole HTTP answer to a tools/call, `every` that to any message. Undefined: the usual one. */
export function served(form: Form, more: Partial<Stand> & { stream?: boolean; every?: (request: Request, message: Message) => Response | undefined | Promise<Response | undefined>; wire?: (request: Request, message: Message) => Response | Promise<Response> } = {}): Served {
  const { stream = false, every, wire, ...rest } = more, at = stand(form, rest) as Served
  at.requests = []
  at.serve = async request => {
    const message = request.method === "POST" ? await request.clone().json() as Message : null
    at.requests.push({ method: request.method, headers: new Headers(request.headers), message })
    if (!message) return new Response(null, { status: 405 })
    const own = await every?.(request, message) ?? (wire && isCall(message) ? await wire(request, message) : undefined)
    if (own) return own
    const made = await answer(at, message), session: Record<string, string> = form === "old" && message.method === "initialize" ? { "mcp-session-id": "s-1" } : {}
    if (!made) return new Response(null, { status: 202 })
    if (form === "new" && "error" in made && (made.error as Json)["code"] === -32601) return Response.json(made, { status: 404 })
    return stream ? new Response(`event: message\ndata: ${JSON.stringify(made)}\n\n`, { headers: { "content-type": "text/event-stream", ...session } }) : Response.json(made, { headers: session })
  }
  return at
}

export const event = (message: unknown): string => `event: message\ndata: ${JSON.stringify(message)}\n\n`
export const events = (body: string | ReadableStream): Response => new Response(body, { headers: { "content-type": "text/event-stream" } })
/** Sends the same bytes for ever. `sent.bytes` says how many were taken. */
export function endless(piece: string, sent = { bytes: 0 }): { body: ReadableStream<Uint8Array>; sent: { bytes: number } } {
  const part = new TextEncoder().encode(piece)
  return { sent, body: new ReadableStream({ pull(out) { sent.bytes += part.length; out.enqueue(part) } }) }
}
