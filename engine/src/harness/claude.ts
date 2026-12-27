// Claude Code in print mode, with none of its own tools, settings, skills or
// memory. Messages go in and come out as lines of JSON, so a running session
// can be steered.

import { join } from "node:path"
import type { HarnessProvider } from "../contract.ts"
import type { Clock } from "../tools/clock.ts"
import { createProgram, type Dialect, factoryName, type ProgramOptions, type Reading, tokenVariable, toolPrefix } from "./program.ts"

export function claudeProvider(options: ProgramOptions): HarnessProvider {
  return createProgram(
    {
      id: "claude",
      speaks: ["anthropic"],
      signsIn: true,
      tellsCost: true,
      steer: true,
      harmless: [],
      // With a folder of its own everything is in there, also on Linux, where it could not add files next to a sign-in in the home folder.
      own: ({ HOME = "", CLAUDE_CONFIG_DIR }) => (CLAUDE_CONFIG_DIR ? [CLAUDE_CONFIG_DIR] : [".claude.json", ".claude/.credentials.json", "Library/Keychains"].map((name) => join(HOME, name))),
      async launch(spec, gateway, dir) {
        const system = join(dir, "system.md")
        const servers = join(dir, "tools.json")
        const { facts } = gateway ?? {}
        await Bun.write(system, spec.system)
        // The token itself is only in the environment; the file names the variable.
        await Bun.write(servers, JSON.stringify({ mcpServers: { daychain: { type: "http", url: spec.tools.url, headers: { Authorization: `Bearer \${${tokenVariable}}` } } } }))
        return {
          command: [
            ...options.command,
            "-p",
            ...["--input-format", "stream-json", "--output-format", "stream-json", "--replay-user-messages", "--include-partial-messages", "--verbose"],
            ...["--tools", "", "--strict-mcp-config", "--mcp-config", servers, "--allowedTools", `${toolPrefix}*`, "--permission-mode", "dontAsk"],
            ...["--setting-sources", "", "--disable-slash-commands", "--no-session-persistence", "--no-chrome"],
            ...["--system-prompt-file", system],
            // It counts by the prices of its own maker, so for another provider only the engine holds the limit.
            ...(spec.pick.provider ? [] : ["--max-budget-usd", String(spec.limits.usd)]),
            ...(spec.pick.model === "" ? [] : ["--model", spec.pick.model]),
            ...(spec.pick.effort === "" ? [] : ["--effort", spec.pick.effort]),
          ],
          env: {
            [tokenVariable]: spec.tools.token,
            ...(gateway === undefined ? {} : { ANTHROPIC_BASE_URL: gateway.url, ...(gateway.signs === "x-api-key" && gateway.key ? { ANTHROPIC_API_KEY: gateway.key } : { ANTHROPIC_AUTH_TOKEN: gateway.key ?? "none" }) }),
            // It would use a small model of its own maker for some errands, which another provider need not have.
            ...(spec.pick.provider ? { ANTHROPIC_DEFAULT_HAIKU_MODEL: spec.pick.model, ANTHROPIC_SMALL_FAST_MODEL: spec.pick.model } : {}),
            ...(facts?.contextTokens ? { CLAUDE_CODE_AUTO_COMPACT_WINDOW: String(facts.contextTokens) } : {}),
            ...(facts?.outputTokens ? { CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(facts.outputTokens) } : {}),
            CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
            DISABLE_AUTOUPDATER: "1",
            // Factory tools are declared in full; finding extra ones goes through tool_search on the server.
            ENABLE_TOOL_SEARCH: "false",
            MCP_TOOL_TIMEOUT: String(30 * 60_000),
            // The engine changes to another model itself, so a dead one must not eat the session's time.
            CLAUDE_CODE_MAX_RETRIES: "3",
          },
          input: userLine(spec.brief),
        }
      },
      dialect: () => claudeDialect(options.clock),
    },
    options,
  )
}

const userLine = (text: string) => `${JSON.stringify({ type: "user", message: { role: "user", content: text } })}\n`

export function claudeDialect(clock: Clock): Dialect {
  const running = new Map<string, { name: string; at: number }>()
  let paid = 0
  let input = { fresh: 0, cached: 0 }

  const init = (message: Record<string, any>): Reading[] => {
    const own = (message["tools"] as string[]).filter((name) => factoryName(name) === null)
    if (own.length > 0) return [{ type: "unlocked", detail: `Claude Code started with tools of its own: ${own.join(", ")}.` }]
    const server = (message["mcp_servers"] as { name: string; status: string }[]).find((one) => one.name === "daychain")
    return server?.status === "connected" ? [] : [{ type: "unlocked", detail: "Claude Code could not reach the factory's tools." }]
  }

  const stream = (event: Record<string, any>): Reading[] => {
    if (event["type"] === "content_block_delta" && event["delta"]?.type === "text_delta") return [{ type: "text", delta: event["delta"].text }]
    if (event["type"] === "message_start") {
      const usage = event["message"]?.usage ?? {}
      input = { fresh: (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0), cached: usage.cache_read_input_tokens ?? 0 }
      const { model } = event["message"] ?? {}
      return typeof model === "string" && model !== "" ? [{ type: "model", name: model }] : []
    }
    // Sent once at the end of every reply, with the final number of written tokens.
    if (event["type"] === "message_delta") return [{ type: "usage", ...input, output: event["usage"]?.output_tokens ?? 0, cost: 0 }]
    return []
  }

  const blocks = (message: Record<string, any>): Record<string, any>[] => (Array.isArray(message["message"]?.content) ? message["message"].content : [])

  const result = (message: Record<string, any>): Reading[] => {
    const total = Number(message["total_cost_usd"] ?? 0)
    const readings: Reading[] = total > paid ? [{ type: "usage", fresh: 0, cached: 0, output: 0, cost: total - paid }] : []
    paid = Math.max(paid, total)
    const detail = String(message["result"] ?? message["errors"]?.[0] ?? message["subtype"] ?? "").slice(0, 2000)
    if (message["subtype"] === "error_max_budget_usd") return [...readings, { type: "final", why: "limit", detail: "The spending limit of this session was reached." }]
    if (message["api_error_status"] || message["terminal_reason"] === "api_error") return [...readings, { type: "final", why: "unavailable", detail }]
    return [...readings, { type: "final", why: message["is_error"] ? "crash" : "final", detail }]
  }

  return {
    read(message) {
      switch (message["type"]) {
        case "system":
          return message["subtype"] === "init" ? init(message) : []
        case "stream_event":
          return stream(message["event"] ?? {})
        case "assistant": {
          const calls = blocks(message).filter((block) => block["type"] === "tool_use")
          for (const call of calls) running.set(call["id"], { name: call["name"], at: clock.now() })
          return []
        }
        case "user": {
          if (message["isReplay"] === true) return [{ type: "heard" }]
          return blocks(message)
            .filter((block) => block["type"] === "tool_result")
            .map((block): Reading => {
              const call = running.get(block["tool_use_id"])
              running.delete(block["tool_use_id"])
              return { type: "tool", name: factoryName(call?.name ?? "") ?? call?.name ?? "unknown", ok: block["is_error"] !== true, ms: call === undefined ? 0 : clock.now() - call.at }
            })
        }
        case "result":
          return result(message)
        default:
          return []
      }
    },
    steer: userLine,
    interrupt: `${JSON.stringify({ type: "control_request", request_id: "stop", request: { subtype: "interrupt" } })}\n`,
  }
}
