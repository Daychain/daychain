// Checks that a model program really has no tools of its own. Flags and
// documentation are not proof, so the program is started once against a model
// endpoint on loopback that we own, and the tools it offers there are read.
// This costs nothing and needs no sign-in.

import type { Grant } from "../contract.ts"
import type { Connection } from "../route/sources.ts"
import type { Clock } from "../tools/clock.ts"
import { s } from "../tools/schema.ts"
import { createToolServer } from "../tools/server.ts"

/** Where a program finds its models. What is left out, the program does in its own way. */
export type Gateway = Pick<Connection, "url" | "key"> & Partial<Pick<Connection, "speaks" | "signs" | "facts">>

const probeGrant: Grant = { attempt: 0, actor: "system", role: "explorer", task: null, tools: ["probe"], write: [], deny: [], source: false, run: "none", sayTo: "none", memory: "none" }

/**
 * Says what is wrong with the lock, or null when the only tools offered to the
 * model are the factory's. `harmless` names built-in tools that cannot touch anything.
 */
export async function lockFault(o: { clock: Clock; harmless: string[]; converse(gateway: Gateway, tools: { url: string; token: string }): Promise<string> }): Promise<string | null> {
  const offered = new Set<string>()
  let asked = false
  const model = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const body: unknown = await request.json().catch(() => null)
      const answer = sayOk(new URL(request.url).pathname)
      if (answer === null || request.method !== "POST") return new Response("{}", { status: 404 })
      asked = true
      toolNames(body, "", offered)
      return new Response(answer, { headers: { "content-type": "text/event-stream" } })
    },
  })
  const server = createToolServer({
    core: [{ name: "probe", hint: "Not used.", schema: s.object({}), effect: "read", run: async () => ({ ok: true, text: "", more: null }) }],
    deferred: [],
    record: () => {},
    over: () => false,
    clock: o.clock,
  })
  const session = server.open(probeGrant, null)
  try {
    const said = await o.converse({ url: `http://127.0.0.1:${model.port}`, key: "probe" }, session)
    if (!asked) return `It did not get as far as asking a model. ${said}`.trim()
    const ours = [...offered].filter((name) => /^mcp__daychain(__|\/)probe$/.test(name))
    const own = [...offered].filter((name) => !ours.includes(name) && !o.harmless.includes(name))
    if (own.length > 0) return `It still offers the model tools of its own: ${own.join(", ")}.`
    if (ours.length === 0) return "It did not offer the factory's tools to the model."
    return null
  } finally {
    await Promise.all([server.stop(), model.stop(true)])
  }
}

/** Collects every tool in a request, wherever it is nested: some programs send tools inside messages or in groups. */
export function toolNames(value: unknown, group: string, into: Set<string>): void {
  if (Array.isArray(value)) return value.forEach((item) => toolNames(item, group, into))
  if (typeof value !== "object" || value === null) return
  for (const [key, inner] of Object.entries(value)) {
    if (key !== "tools" || !Array.isArray(inner)) {
      toolNames(inner, group, into)
      continue
    }
    for (const tool of inner as Record<string, any>[]) {
      const name = String(tool["name"] ?? tool["function"]?.name ?? tool["type"] ?? "unnamed")
      const full = group === "" || group === "functions" ? name : `${group}/${name}`
      if (Array.isArray(tool["tools"])) toolNames({ tools: tool["tools"] }, full, into)
      else into.add(full)
    }
  }
}

const events = (list: [string, Record<string, unknown>][]) => list.map(([name, data]) => `event: ${name}\ndata: ${JSON.stringify({ type: name, ...data })}\n\n`).join("")

/** "ok" in the three ways model endpoints stream an answer. */
function sayOk(path: string): string | null {
  if (path.endsWith("/messages"))
    return events([
      ["message_start", { message: { id: "m", type: "message", role: "assistant", model: "probe", content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } } }],
      ["content_block_start", { index: 0, content_block: { type: "text", text: "" } }],
      ["content_block_delta", { index: 0, delta: { type: "text_delta", text: "ok" } }],
      ["content_block_stop", { index: 0 }],
      ["message_delta", { delta: { stop_reason: "end_turn" }, usage: { output_tokens: 1 } }],
      ["message_stop", {}],
    ])
  if (path.endsWith("/responses"))
    return events([
      ["response.created", { response: { id: "r" } }],
      ["response.output_item.done", { output_index: 0, item: { type: "message", role: "assistant", id: "i", content: [{ type: "output_text", text: "ok" }] } }],
      ["response.completed", { response: { id: "r", usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } }],
    ])
  if (path.endsWith("/chat/completions")) {
    const chunk = (delta: object, finish: string | null) => `data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", choices: [{ index: 0, delta, finish_reason: finish }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } })}\n\n`
    return `${chunk({ role: "assistant", content: "ok" }, null)}${chunk({}, "stop")}data: [DONE]\n\n`
  }
  return null
}
