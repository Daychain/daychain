// Plays a written part instead of asking a model, but through the real tool
// server over real HTTP. For tests, demonstrations and dry runs.

import type { HarnessProvider, SessionEvent, SessionSpec } from "../contract.ts"
import type { Clock } from "../tools/clock.ts"
import { createChannel } from "./channel.ts"

export type Actor = {
  spec: SessionSpec
  say(text: string): void
  /** Says that another model does the work than the one that was asked for. */
  answersAs(model: string): void
  tools(): Promise<string[]>
  call(name: string, args?: Record<string, unknown>): Promise<{ ok: boolean; text: string }>
  usage(use: { fresh?: number; cached?: number; output?: number; cost?: number }): void
  /** Messages sent to the session so far, oldest first. */
  heard: string[]
  /** Aborts when the session is stopped. */
  signal: AbortSignal
}

export type Script = (actor: Actor) => Promise<void>

export function scriptedProvider(script: Script, clock: Clock): HarnessProvider {
  return {
    id: "scripted",
    probe: async () => ({ ok: true, reason: "", version: "1", steer: true, metered: true, toolsOff: true }),
    start(spec) {
      const events = createChannel<SessionEvent>()
      const stopping = new AbortController()
      const heard: string[] = []
      const { promise: halted, resolve: halt } = Promise.withResolvers<string>()
      let id = 0, session: string | null = null, met: Promise<unknown> | null = null
      const rpc = async (method: string, params: object): Promise<Record<string, any>> => {
        const response = await fetch(spec.tools.url, {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${spec.tools.token}`, ...(session === null ? {} : { "mcp-session-id": session }) },
          body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
          signal: stopping.signal,
        })
        const text = await response.text()
        if (!response.ok) throw new Error(`the tool server refused: ${text}`)
        const message = JSON.parse(text.startsWith("{") ? text : text.split("\n").find((line) => line.startsWith("data: "))!.slice(6))
        if (message.error) throw new Error(message.error.message)
        session ??= response.headers.get("mcp-session-id")
        return message.result
      }
      // A program introduces itself before it uses a tool. The user tester's tools ask for it.
      const ask: typeof rpc = async (method, params) => { await (met ??= rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "script", version: "1" } })); return rpc(method, params) }
      const actor: Actor = {
        spec,
        heard,
        signal: stopping.signal,
        say: (delta) => events.push({ type: "text", delta }),
        answersAs: (name) => events.push({ type: "model", name }),
        usage: (use) => events.push({ type: "usage", fresh: 0, cached: 0, output: 0, cost: 0, ...use }),
        tools: async () => (await ask("tools/list", {}))["tools"].map((tool: { name: string }) => tool.name),
        async call(name, args = {}) {
          const at = clock.now()
          const result = await ask("tools/call", { name, arguments: args })
          events.push({ type: "tool", name, ok: !result["isError"], ms: clock.now() - at })
          return { ok: !result["isError"], text: (result["content"] as { text: string }[]).map(part => part.text).join("\n\n") }
        },
      }
      events.push({ type: "started" })
      const played = script(actor).then(
        (): SessionEvent => ({ type: "ended", why: "final", detail: "" }),
        (error: Error): SessionEvent => ({ type: "ended", why: "crash", detail: error.message }),
      )
      const stopped = halted.then((why): SessionEvent => ({ type: "ended", why: "stopped", detail: why }))
      const done = Promise.race([stopped, played]).then((end) => {
        events.push(end)
        events.close()
      })
      return {
        events,
        async send(text) {
          if (stopping.signal.aborted) throw new Error("This session is not running.")
          heard.push(text)
        },
        async stop(why) {
          halt(why)
          stopping.abort()
          await done
        },
      }
    },
  }
}
