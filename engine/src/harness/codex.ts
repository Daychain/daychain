// Codex in non-interactive mode. Its shell and patch tools can only be removed
// by editing its model catalog, so the lock is measured again for every model.

import { existsSync } from "node:fs"
import { join } from "node:path"
import type { HarnessProvider } from "../contract.ts"
import type { Clock } from "../tools/clock.ts"
import type { Facts } from "../route/sources.ts"
import { askProgram, createProgram, type Dialect, keyVariable, type Price, type ProgramOptions, type Reading, tokenVariable } from "./program.ts"

export type CodexOptions = ProgramOptions & {
  /**
   * A Codex folder of the engine's own, with its own sign-in. A personal one
   * would send the owner's private instructions along with every request.
   */
  home: string
}

type Setup = { off: string[]; catalog: string }

/** Codex tells the model by itself that its sandbox is read-only, and it is: the work goes through our tools. Some models then stop before they begin. */
const NOT_READ_ONLY = "Your program may say that its own folder or sandbox is read-only. That is about the machine it runs on and not about your task: `edit` and `write` change the files of the project, and they work. If you were not given them, your part changes no files."

export function codexProvider(options: CodexOptions): HarnessProvider {
  const env = { ...options.env, HOME: options.home, CODEX_HOME: options.home }
  const setup = async (): Promise<Setup> => {
    const ask = async (...args: string[]) => {
      const answer = await askProgram(options, [options.home], args, env)
      if (answer === null) throw new Error(`"codex ${args.join(" ")}" failed.`)
      return answer
    }
    return { off: defaultFeatures(await ask("features", "list")), catalog: lockedCatalog(await ask("debug", "models")) }
  }
  return createProgram(
    {
      id: "codex",
      speaks: ["openai"],
      signsIn: true,
      tellsCost: false,
      steer: false,
      // They only reach the servers in our own configuration, and ours offers no resources.
      harmless: ["list_mcp_resources", "list_mcp_resource_templates", "read_mcp_resource", "message_user/request_user_input"],
      own: () => [options.home],
      async objection() {
        if (!existsSync(options.home)) return "Give the engine its own Codex folder and sign in there."
        const personal = ["AGENTS.md", "AGENTS.override.md"].find((name) => existsSync(join(options.home, name)))
        return personal === undefined ? null : `Its folder contains ${personal}, which would be sent with every request. Give the engine its own Codex folder and sign in there.`
      },
      async launch(spec, gateway, dir) {
        const { off, catalog } = await setup(), { facts } = gateway ?? {}
        await Bun.write(join(dir, "system.md"), `${spec.system.trimEnd()}\n\n${NOT_READ_ONLY}\n`)
        await Bun.write(join(dir, "models.json"), withModel(catalog, spec.pick.model, facts ?? null))
        const settings: Record<string, string> = {
          model_instructions_file: text(join(dir, "system.md")),
          model_catalog_json: text(join(dir, "models.json")),
          web_search: text("disabled"),
          approval_policy: text("never"),
          "mcp_servers.daychain": `{url=${text(spec.tools.url)},bearer_token_env_var=${text(tokenVariable)},required=true,tool_timeout_sec=1800,default_tools_approval_mode=${text("approve")}}`,
          ...(spec.pick.effort === "" ? {} : { model_reasoning_effort: text(spec.pick.effort) }),
          ...(gateway === undefined ? {} : { model_provider: text("gateway"), "model_providers.gateway": `{name="gateway",base_url=${text(gateway.url)},${gateway.key === null ? "" : `env_key=${text(keyVariable)},`}wire_api="responses"}` }),
          ...(facts?.contextTokens ? { model_context_window: String(facts.contextTokens) } : {}),
        }
        return {
          command: [
            ...options.command,
            ...["exec", "--json", "--ephemeral", "--skip-git-repo-check", "--ignore-user-config", "--ignore-rules", "--sandbox", "read-only"],
            ...off.flatMap((name) => ["--disable", name]),
            ...(spec.pick.model === "" ? [] : ["--model", spec.pick.model]),
            ...Object.entries(settings).flatMap(([key, value]) => ["-c", `${key}=${value}`]),
            "-",
          ],
          env: { HOME: options.home, CODEX_HOME: options.home, [tokenVariable]: spec.tools.token, ...(gateway?.key ? { [keyVariable]: gateway.key } : {}) },
          input: spec.brief,
        }
      },
      dialect: (spec) => codexDialect(options.clock, options.price?.(spec.pick.model) ?? null),
    },
    options,
  )
}

/** JSON text is also valid TOML text. */
const text = (value: string) => JSON.stringify(value)

/** Every feature that is on by default, so that a new one in a new version is switched off too. */
export function defaultFeatures(list: string): string[] {
  return list
    .split("\n")
    .map((line) => line.trim().split(/\s{2,}/))
    .filter(([, stage, on]) => on === "true" && stage !== "removed")
    .map(([name]) => name!)
}

/** Codex takes most built-in tools from this list, per model. */
export function lockedCatalog(raw: string): string {
  const catalog = JSON.parse(raw) as { models: Record<string, unknown>[] }
  const locked = { shell_type: "disabled", apply_patch_tool_type: null, tool_mode: null, multi_agent_version: null, node_repl_disabled: true, supports_search_tool: false, experimental_supported_tools: [], include_skills_usage_instructions: false, include_plugin_usage_instructions: false, include_apps_usage_instructions: false }
  return JSON.stringify({ ...catalog, models: catalog.models.map((model) => ({ ...model, ...locked })) })
}

/**
 * A model that Codex does not know would get tools of its own by default. It is added to the list like the others, with nothing
 * that only the models of its maker understand.
 */
export function withModel(catalog: string, model: string, facts: Facts | null): string {
  const { models, ...rest } = JSON.parse(catalog) as { models: Record<string, unknown>[] }, like = models[0]
  if (model === "" || like === undefined || models.some((known) => known["slug"] === model)) return catalog
  const context = facts?.contextTokens ?? 32_000
  const plain = {
    slug: model, display_name: model, description: "", visibility: "list", default_reasoning_level: null, supported_reasoning_levels: ["low", "medium", "high"].map((effort) => ({ effort, description: effort })), supports_reasoning_effort_updates: false,
    additional_speed_tiers: [], service_tiers: [], upgrade: null, availability_nux: null, model_messages: null, support_verbosity: false, default_verbosity: null, supports_image_detail_original: false, use_responses_lite: false, comp_hash: null,
    context_window: context, max_context_window: context, input_modalities: facts?.pictures ? ["text", "image"] : ["text"], supports_experimental_context: false, node_repl_auto_review_required: false, multi_agent_reasoning_effort: null,
  }
  return JSON.stringify({ ...rest, models: [...models, { ...like, ...plain }] })
}

export function codexDialect(clock: Clock, price: Price | null): Dialect {
  const started = new Map<string, number>()
  let last = ""
  const read = (message: Record<string, any>): Reading[] => {
    const item = (message["item"] ?? {}) as Record<string, any>
    switch (message["type"]) {
      case "item.started":
        started.set(item["id"], clock.now())
        return foreign(item)
      case "item.completed": {
        const wrong = foreign(item)
        if (wrong.length > 0) return wrong
        if (item["type"] === "agent_message") {
          last = String(item["text"] ?? "")
          return [{ type: "text", delta: last }]
        }
        if (item["type"] !== "mcp_tool_call") return []
        const ms = clock.now() - (started.get(item["id"]) ?? clock.now())
        // Tokens are only reported at the end, so each call is counted as one reply until then.
        return [{ type: "tool", name: String(item["tool"]), ok: item["status"] === "completed" && item["result"]?.is_error !== true && item["error"] == null, ms }, { type: "usage", fresh: 0, cached: 0, output: 0, cost: 0 }]
      }
      case "turn.completed": {
        const usage = message["usage"] ?? {}
        const cached = usage.cached_input_tokens ?? 0
        const fresh = Math.max(0, (usage.input_tokens ?? 0) - cached)
        const output = usage.output_tokens ?? 0
        const cost = price === null ? 0 : (fresh * price.fresh + cached * price.cached + output * price.output) / 1e6
        return [{ type: "usage", fresh, cached, output, cost }, { type: "final", why: "final", detail: last.slice(0, 2000) }]
      }
      case "turn.failed":
        return [{ type: "final", why: "unavailable", detail: String(message["error"]?.message ?? "Codex could not finish the turn.").slice(0, 2000) }]
      default:
        return []
    }
  }
  return { read, steer: null, interrupt: null }
}

const quiet = new Set(["agent_message", "reasoning", "todo_list", "error"])
/** Two built-in tools that cannot be taken out. Without a server they ask all that are connected, and that is ours alone, because the account's apps are switched off. */
const listing = new Set(["list_mcp_resources", "list_mcp_resource_templates"])

/** Any other kind of item means Codex acted by itself. */
function foreign(item: Record<string, any>): Reading[] {
  const call = item["type"] === "mcp_tool_call", { server, tool } = item
  if (call ? server === "daychain" || (server === "codex" && listing.has(tool)) : quiet.has(String(item["type"]))) return []
  return [{ type: "unlocked", detail: `Codex used something of its own: ${item["type"]}${call ? ` ${String(tool).slice(0, 60)} of ${String(server).slice(0, 60)}` : ""}.` }]
}
