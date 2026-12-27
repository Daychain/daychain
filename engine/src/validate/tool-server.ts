// The tools of one session as MCP over HTTP on loopback, which is how every
// harness reaches its tools. The browser, the evidence and the rules stay in
// this process.

import { createHash, randomBytes, timingSafeEqual } from "node:crypto"
import type { SessionSpec } from "../contract.ts"
import type { Answer } from "./surfaces/surface.ts"

const mostRequestBytes = 1024 * 1024
/** A call can take a while. Signs of life keep the program from giving up on it. */
const quietMs = 5_000
const protocolVersion = "2025-06-18"

export type ToolList = {
  tools: { name: string; description: string; schema: Record<string, unknown> }[]
  call(name: string, args: unknown): Promise<Pick<Answer, "ok" | "text" | "image">>
}

export type ToolServer = SessionSpec["tools"] & { close(): Promise<void> }

/**
 * Serves one program. The first one that introduces itself with the token gets
 * a name that has to come with everything it asks after that. Nobody else can
 * introduce themselves any more, so whoever finds the token later has no use for it.
 */
export function openToolServer(list: ToolList): ToolServer {
  const token = randomBytes(32).toString("base64url")
  let guest: string | null = null
  let open = true
  let queue: Promise<unknown> = Promise.resolve()
  const http = Bun.serve({ hostname: "127.0.0.1", port: 0, idleTimeout: 60, maxRequestBodySize: mostRequestBytes, fetch: handle, error: () => refuse(500, "The tool server failed.") })

  async function handle(request: Request): Promise<Response> {
    // A page in a browser could reach this port under a name of its own.
    if (request.headers.get("host") !== `127.0.0.1:${http.port}` || request.headers.has("origin")) return refuse(403, "Only the program that was started for this may call here.")
    if (!same(request.headers.get("authorization") ?? "", `Bearer ${token}`)) return refuse(401, "This token is not valid.")
    if (request.method !== "POST") return refuse(405, "Only POST is supported.")
    let message: { id?: unknown; method?: unknown; params?: any }
    try {
      message = (await request.json()) as typeof message
    } catch {
      return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "This is not valid JSON." } }, { status: 400 })
    }
    const { id, method, params } = message ?? {}
    const result = (value: object) => ({ jsonrpc: "2.0", id, result: value })
    if (method === "initialize") {
      if (guest !== null) return refuse(403, "Somebody already uses these tools.")
      guest = randomBytes(32).toString("base64url")
      return Response.json(result({ protocolVersion: params?.protocolVersion ?? protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "daychain", version: "1" } }), { headers: { "mcp-session-id": guest } })
    }
    if (guest === null || !same(request.headers.get("mcp-session-id") ?? "", guest)) return refuse(403, "Introduce yourself first.")
    // Notifications have no id and get no answer.
    if (id === undefined || id === null) return new Response(null, { status: 202 })
    switch (method) {
      case "ping":
        return Response.json(result({}))
      case "tools/list":
        return Response.json(result({ tools: list.tools.map((tool) => ({ name: tool.name, description: tool.description, inputSchema: tool.schema })) }))
      case "tools/call": {
        // One at a time, in the order they came, because each action depends on the one before.
        const called = queue.then(() => call(String(params?.name), params?.arguments ?? {}))
        queue = called
        return stream(called.then(result))
      }
      default:
        return Response.json({ jsonrpc: "2.0", id, error: { code: -32601, message: "This method does not exist here." } })
    }
  }

  async function call(name: string, args: unknown): Promise<object> {
    if (!open) return { content: [{ type: "text", text: "This session has ended." }], isError: true }
    try {
      const { ok, text, image } = await list.call(name, args)
      const picture = image === undefined ? [] : [{ type: "image", data: Buffer.from(image).toString("base64"), mimeType: "image/png" }]
      return { content: [{ type: "text", text }, ...picture], isError: !ok }
    } catch {
      return { content: [{ type: "text", text: "The tool failed by itself. This says nothing about the product." }], isError: true }
    }
  }

  return {
    url: `http://127.0.0.1:${http.port}/mcp`,
    token,
    async close() {
      open = false
      await http.stop(true)
    },
  }
}

/** Answers when the work is done, and shows until then that somebody is at it. */
function stream(work: Promise<object>): Response {
  let beat: ReturnType<typeof setInterval>
  let left = false
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (text: string) => void (left || controller.enqueue(new TextEncoder().encode(text)))
      beat = setInterval(() => send(": still working\n\n"), quietMs)
      void work.then((message) => {
        clearInterval(beat)
        send(`event: message\ndata: ${JSON.stringify(message)}\n\n`)
        if (!left) controller.close()
      })
    },
    cancel() {
      left = true
      clearInterval(beat)
    },
  })
  return new Response(body, { headers: { "content-type": "text/event-stream", "cache-control": "no-store" } })
}

const refuse = (status: number, message: string) => new Response(message, { status })

/** Takes as long for a near miss as for anything else. */
function same(given: string, wanted: string): boolean {
  const digest = (text: string) => createHash("sha256").update(text).digest()
  return timingSafeEqual(digest(given), digest(wanted))
}
