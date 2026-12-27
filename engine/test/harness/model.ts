// A model endpoint that plays a written part, in the three formats the real
// programs speak. It lets the tests drive the installed programs without a
// sign-in, without cost and with the same outcome every time.

export type Turn = { call: string; args: unknown } | { text: string } | { hang: true } | { status: number; message: string }
export type Asked = { path: string; body: any; auth: string; /** The other way to send a key. */ key: string }

/** `turns` may also answer what was really asked. With `serves` it is a whole provider: it lists its models and wants its key. */
export function playedModel(turns: Turn[] | ((asked: Asked, at: number) => Turn), serves?: { models: object[] | null; key?: string; /** Which header it takes. Left out: any. */ signs?: "bearer" | "x-api-key" }) {
  const asked: Asked[] = [], listed: Asked[] = []
  const hung: ReadableStreamDefaultController<Uint8Array>[] = []
  let at = 0
  const http = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    idleTimeout: 60,
    async fetch(request) {
      const { pathname } = new URL(request.url)
      const kind = pathname.endsWith("/messages") ? "claude" : pathname.endsWith("/responses") ? "codex" : pathname.endsWith("/chat/completions") ? "pi" : null
      const sent = { path: pathname, body: request.method === "POST" ? await request.json() : null, auth: request.headers.get("authorization") ?? "", key: request.headers.get("x-api-key") ?? "" }
      const signed = !serves?.key || (serves.signs !== "x-api-key" && sent.auth === `Bearer ${serves.key}`) || (serves.signs !== "bearer" && sent.key === serves.key)
      if (serves && request.method === "GET" && pathname.endsWith("/models")) {
        listed.push(sent)
        // A careless provider repeats the key it was sent.
        return !signed ? new Response(`wrong key ${sent.auth} ${sent.key}`, { status: 401 }) : serves.models ? Response.json({ object: "list", data: serves.models }) : new Response("", { status: 404 })
      }
      if (kind === null || request.method !== "POST") return new Response("{}", { status: 404 })
      asked.push(sent)
      const turn: Turn = !signed ? { status: 401, message: `wrong key ${sent.auth} ${sent.key}` } : typeof turns === "function" ? turns(sent, at++) : turns[at++] ?? { text: "Nothing more to do." }
      if ("status" in turn) return Response.json({ type: "error", error: { type: "authentication_error", message: turn.message } }, { status: turn.status })
      const parts = formats[kind](turn, at)
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          for (const part of parts) controller.enqueue(new TextEncoder().encode(part))
          if ("hang" in turn) hung.push(controller)
          else controller.close()
        },
      })
      return new Response(stream, { headers: { "content-type": "text/event-stream" } })
    },
  })
  return { url: `http://127.0.0.1:${http.port}`, asked, listed, stop: () => http.stop(true) }
}

const use = { input_tokens: 100, output_tokens: 10 }
const events = (list: [string, object][]) => list.map(([name, data]) => `event: ${name}\ndata: ${JSON.stringify({ type: name, ...data })}\n\n`)

type Played = Exclude<Turn, { status: number }>

const formats: Record<"claude" | "codex" | "pi", (turn: Played, id: number) => string[]> = {
  claude(turn, id) {
    const start: [string, object] = ["message_start", { message: { id: `m${id}`, type: "message", role: "assistant", model: "played", content: [], stop_reason: null, usage: { ...use, cache_read_input_tokens: 1000 } } }]
    if ("hang" in turn) return events([start])
    const [block, delta, reason] =
      "call" in turn
        ? [{ type: "tool_use", id: `t${id}`, name: `mcp__daychain__${turn.call}`, input: {} }, { type: "input_json_delta", partial_json: JSON.stringify(turn.args) }, "tool_use"]
        : [{ type: "text", text: "" }, { type: "text_delta", text: turn.text }, "end_turn"]
    return events([start, ["content_block_start", { index: 0, content_block: block }], ["content_block_delta", { index: 0, delta }], ["content_block_stop", { index: 0 }], ["message_delta", { delta: { stop_reason: reason }, usage: { output_tokens: 10 } }], ["message_stop", {}]])
  },
  codex(turn, id) {
    if ("hang" in turn) return events([["response.created", { response: { id: `r${id}` } }]])
    const item =
      "call" in turn
        ? { type: "function_call", id: `f${id}`, call_id: `c${id}`, namespace: "mcp__daychain", name: turn.call, arguments: JSON.stringify(turn.args) }
        : { type: "message", role: "assistant", id: `i${id}`, content: [{ type: "output_text", text: turn.text }] }
    return events([["response.created", { response: { id: `r${id}` } }], ["response.output_item.done", { output_index: 0, item }], ["response.completed", { response: { id: `r${id}`, usage: { ...use, total_tokens: 110 } } }]])
  },
  pi(turn, id) {
    const chunk = (delta: object, finish: string | null) => `data: ${JSON.stringify({ id: `c${id}`, object: "chat.completion.chunk", choices: [{ index: 0, delta, finish_reason: finish }], usage: { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 } })}\n\n`
    if ("hang" in turn) return [chunk({ role: "assistant", content: "" }, null)]
    if ("call" in turn) return [chunk({ role: "assistant", tool_calls: [{ index: 0, id: `t${id}`, type: "function", function: { name: `mcp__daychain__${turn.call}`, arguments: JSON.stringify(turn.args) } }] }, null), chunk({}, "tool_calls"), "data: [DONE]\n\n"]
    return [chunk({ role: "assistant", content: turn.text }, null), chunk({}, "stop"), "data: [DONE]\n\n"]
  },
}
