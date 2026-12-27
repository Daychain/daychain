// The pi coding agent in RPC mode, without any of its own tools. It has no
// sign-in here: every model comes from a provider or from the one gateway.

import { join } from "node:path"
import type { HarnessProvider } from "../contract.ts"
import type { Facts } from "../route/sources.ts"
import type { Clock } from "../tools/clock.ts"
import { createProgram, type Dialect, factoryName, keyVariable, type ProgramOptions, type Reading, tokenVariable, toolPrefix } from "./program.ts"

/** What it is told about a model that nobody described. A provider of the profile always comes with facts. */
const UNKNOWN: Facts = { contextTokens: 200_000, outputTokens: 8_000, pictures: false, price: null }
/** It shortens a conversation when this little is left, which would be all the time in a small window. */
const SPARE_TOKENS = 16_384, KEPT_TOKENS = 20_000

export function piProvider(options: ProgramOptions): HarnessProvider {
  return createProgram(
    {
      id: "pi",
      speaks: ["openai", "anthropic"],
      signsIn: false,
      tellsCost: false,
      steer: true,
      // It passes on every piece of an answer as it comes, also of the thinking.
      silentMs: 5 * 60_000,
      harmless: [],
      own: () => [],
      async launch(spec, gateway, dir) {
        if (gateway === undefined) throw new Error("pi has no sign-in of its own, so it needs a provider.")
        const model = spec.pick.model || "probe", facts = gateway.facts ?? UNKNOWN
        const price = facts.price ?? options.price?.(spec.pick.model) ?? { fresh: 0, cached: 0, output: 0 }
        const context = facts.contextTokens ?? UNKNOWN.contextTokens!
        const agent = join(dir, "agent")
        // "direct" declares the tools themselves; otherwise pi hides them behind a script tool of its own.
        await Bun.write(join(agent, "mcp.json"), JSON.stringify({ autoEnableCodemode: false, mcpServers: { daychain: { url: spec.tools.url, headers: { Authorization: `Bearer \${${tokenVariable}}` }, exposure: "direct", timeout: 1800 } } }))
        await Bun.write(join(agent, "settings.json"), JSON.stringify({ compaction: { reserveTokens: Math.min(SPARE_TOKENS, Math.floor(context / 4)), keepRecentTokens: Math.min(KEPT_TOKENS, Math.floor(context / 4)) } }))
        await Bun.write(
          join(agent, "models.json"),
          JSON.stringify({
            providers: {
              gateway: {
                baseUrl: gateway.url,
                api: gateway.speaks === "anthropic" ? "anthropic-messages" : "openai-completions",
                apiKey: `$${keyVariable}`,
                ...(gateway.speaks === "anthropic" && gateway.signs !== "x-api-key" ? { authHeader: true } : {}),
                models: [{ id: model, reasoning: spec.pick.effort !== "", input: facts.pictures ? ["text", "image"] : ["text"], contextWindow: context, maxTokens: facts.outputTokens ?? UNKNOWN.outputTokens, cost: { input: price.fresh, output: price.output, cacheRead: price.cached, cacheWrite: price.fresh } }],
              },
            },
          }),
        )
        return {
          command: [
            ...options.command,
            ...["--mode", "rpc", "--no-session", "--offline", "--agent-dir", agent, "--model", `gateway/${model}`, "--system-prompt", spec.system],
            ...["--no-builtin-tools", "--tools", `${toolPrefix}*`, "--no-extensions", "--extension", "builtin:mcp"],
            ...["--no-skills", "--no-prompt-templates", "--no-themes", "--no-context-files", "--no-approve"],
            ...(spec.pick.effort === "" ? [] : ["--thinking", spec.pick.effort]),
          ],
          env: { HOME: dir, PI_OFFLINE: "1", [tokenVariable]: spec.tools.token, [keyVariable]: gateway.key ?? "none" },
          input: `${JSON.stringify({ id: "brief", type: "prompt", message: spec.brief })}\n`,
        }
      },
      dialect: () => piDialect(options.clock),
    },
    options,
  )
}

export function piDialect(clock: Clock): Dialect {
  const started = new Map<string, number>()
  let last: Record<string, any> = {}
  const read = (message: Record<string, any>): Reading[] => {
    switch (message["type"]) {
      case "message_update": {
        const event = message["assistantMessageEvent"] ?? {}
        return event.type === "text_delta" ? [{ type: "text", delta: String(event.delta) }] : []
      }
      case "message_end": {
        const said = (message["message"] ?? {}) as Record<string, any>
        if (said["role"] === "user") return [{ type: "heard" }]
        if (said["role"] !== "assistant") return []
        last = said
        const usage = said["usage"] ?? {}, other = said["responseModel"]
        // It names the model only when another one answered than was asked for.
        return [...(typeof other === "string" && other !== "" ? [{ type: "model" as const, name: other }] : []), { type: "usage", fresh: (usage.input ?? 0) + (usage.cacheWrite ?? 0), cached: usage.cacheRead ?? 0, output: usage.output ?? 0, cost: usage.cost?.total ?? 0 }]
      }
      case "tool_execution_start":
        started.set(message["toolCallId"], clock.now())
        return factoryName(String(message["toolName"])) === null ? [{ type: "unlocked", detail: `pi used a tool of its own: ${message["toolName"]}.` }] : []
      case "tool_execution_end": {
        const from = started.get(message["toolCallId"]) ?? clock.now()
        started.delete(message["toolCallId"])
        return [{ type: "tool", name: factoryName(String(message["toolName"])) ?? String(message["toolName"]), ok: message["isError"] !== true, ms: clock.now() - from }]
      }
      case "extension_ui_request":
        // pi goes on without its servers, and then the model could only guess.
        return String(message["message"]).startsWith("MCP servers need attention") ? [{ type: "unlocked", detail: "pi could not reach the factory's tools." }] : []
      case "response":
        return message["success"] === false && message["command"] === "prompt" ? [{ type: "final", why: "unavailable", detail: String(message["error"] ?? "pi refused the brief.") }] : []
      case "agent_settled": {
        const failed = last["stopReason"] === "error"
        const words = ((last["content"] ?? []) as Record<string, any>[]).map((part) => part["text"] ?? "").join("")
        return [{ type: "final", why: failed ? "unavailable" : "final", detail: String(failed ? (last["errorMessage"] ?? "The model could not be reached.") : words).slice(0, 2000) }]
      }
      default:
        return []
    }
  }
  return { read, busy: () => started.size > 0, steer: (text) => `${JSON.stringify({ type: "prompt", message: text, streamingBehavior: "steer" })}\n`, interrupt: `${JSON.stringify({ type: "abort" })}\n` }
}
