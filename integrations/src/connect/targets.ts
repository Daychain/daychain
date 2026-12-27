// The programs that can work with a factory from outside, one entry each. An entry says how to find the program, what has to change for it, and
// how to ask it whether it sees the tools. Nothing here changes anything: index.ts does what the steps say.

import { existsSync, readdirSync } from "node:fs"
import { join } from "node:path"
import type { ConnectStep, ConnectTarget } from "../../../api/contract"
import type { Json } from "../../../api/operations"
import { clientHome, type Env, homeOf } from "../files"
import { type Files, iconBytes, marketplace, NAME, packageFiles, version } from "../package"
import { packMcpb } from "../mcpb"
import { Trouble, usage } from "../trouble"
import { jsonAt, putBlock, putJson, readSettings, staysIn } from "./files"
import { editOf } from "./links"

/** `put` writes a folder of our own, which is not somebody's settings. */
export type Step = Exclude<ConnectStep, { do: "edit" }> | (Extract<ConnectStep, { do: "edit" }> & { /** Where the entry stands, in a JSON file, and what it says. */ path?: string[]; entry?: Json; /** The lines of a block. */ lines?: string[]; /** The project that the file belongs to. */ root?: string }) | { do: "put"; folder: string; files: Files; says: string }
export type Ran = { code: number; out: string }
/** What an entry may use of the computer. Tests give their own. */
export type Ways = { env: Env; run(command: string[], o?: { ms?: number; folder?: string }): Promise<Ran> }
type Wish = { command: string; as: string; scope: "me" | "project"; folder: string }
export type Target = Pick<ConnectTarget, "id" | "name" | "kind" | "hints"> & {
  /** The package with skills, or only the tools. */
  gives: "package" | "tools"
  /** Whether it was done with the program itself, in a home of its own, when this was written. The others follow its documentation. */
  tried: boolean
  /** The names of its command. */
  commands: string[]
  /** It is there when this is there, also without a command. */
  apps?: (env: Env) => string[]
  steps(wish: Wish, ways: Ways, found: string | null): Promise<Step[]>
  check?(ways: Ways, found: string | null): Promise<{ ok: boolean; says: string }>
}

const config = (env: Env): string => env["XDG_CONFIG_HOME"] || join(homeOf(env), ".config")
const mac = (env: Env, name: string): string[] => (process.platform === "darwin" ? [`/Applications/${name}.app`, join(homeOf(env), "Applications", `${name}.app`)] : [])
const args = (as: string): string[] => ["mcp", "--as", as]
export const ownFolder = (env: Env, id: string): string => join(clientHome(env), "packages", id)

const taken = (file: string, what: string): Trouble => new Trouble(`${file} already has an entry ${what}, and it is not from this command.`, "It was not changed. Take that entry out first if this one should take its place.")
/** One entry in a JSON file. One of the same name that somebody else wrote is never replaced. */
function entry(env: Env, file: string, path: string[], value: Json, name: string, root?: string): Step {
  if (root !== undefined) staysIn(file, root)
  const before = readSettings(file), had = before === null ? undefined : jsonAt(before, path, file)
  if (had !== undefined && !Bun.deepEquals(had, value) && !Bun.deepEquals(had, editOf(env, { file, path })?.entry)) throw taken(file, path.join("."))
  const after = had !== undefined && Bun.deepEquals(had, value) ? before! : putJson(before, path, value, file)
  return { do: "edit", file, before, after, path, entry: value, ...(root === undefined ? {} : { root }), says: had !== undefined && after !== before ? `Replaces the entry ${path.join(".")} in the settings of ${name}` : `Adds the entry ${path.join(".")} to the settings of ${name}` }
}
const noProject = (name: string): Trouble => usage(`${name} has no settings for a single project that several people can share.`, "Leave out --project to connect it for you.")
/** In a project the entry is for everybody who works on it: no path of this computer in it. */
const shared = (as: string): { command: string; args: string[] } => ({ command: NAME, args: args(as) })
/** Several programs read this file of a project. So it names none of them, and each says itself what it is. */
const forSeveral = (env: Env, folder: string): Step => entry(env, join(folder, ".mcp.json"), ["mcpServers", NAME], { type: "stdio", command: NAME, args: ["mcp"] }, "this project", folder)

/** The package, as it is for one program on this computer. */
function put(env: Env, wish: Wish, name: string, without: string[] = []): { step: Step; folder: string; inside: string } {
  const folder = ownFolder(env, wish.as), at = `plugins/${NAME}`, files = Object.entries(packageFiles({ command: wish.command, version, as: wish.as })).filter(([path]) => !without.some(part => path.startsWith(part)))
  return { step: { do: "put", folder, files: { ...marketplace(`./${at}`), ...Object.fromEntries(files.map(([path, content]) => [`${at}/${path}`, content])) }, says: `Puts the package for ${name} into Daychain's own folder` }, folder, inside: join(folder, at) }
}
const need = (found: string | null, name: string): string => { if (!found) throw new Trouble(`${name} was not found on this computer.`, "Install it first, or see the settings with --print."); return found }

/** Programs that take a package from a folder with their own command. */
const byPackage = (it: Pick<Target, "id" | "name" | "kind" | "commands" | "hints"> & { add?: string; install?: string; remove?: string; project?: (env: Env, folder: string, as: string) => Step; listed: string[]; sees(out: string): boolean }): Target => ({
  id: it.id, name: it.name, kind: it.kind, commands: it.commands, ...(it.hints ? { hints: it.hints } : {}), gives: "package", tried: true,
  async steps(wish, { env }, found) {
    if (wish.scope === "project") { if (!it.project) throw noProject(it.name); return [it.project(env, wish.folder, wish.as)] }
    const program = need(found, it.name), { step, folder } = put(env, wish, it.name), whole = `${NAME}@${NAME}`
    return [
      step,
      { do: "run", command: [program, "plugin", "marketplace", "add", folder], undo: [program, "plugin", "marketplace", "remove", NAME], says: `Tells ${it.name} about that folder` },
      { do: "run", command: [program, "plugin", it.install ?? "install", whole], undo: [program, "plugin", it.remove ?? "uninstall", it.id === "copilot" ? NAME : whole], says: `Installs the package in ${it.name}` },
    ]
  },
  async check({ run }, found) {
    const { code, out } = await run([need(found, it.name), "plugin", ...it.listed])
    return code === 0 && it.sees(out) ? { ok: true, says: `${it.name} has the package` } : { ok: false, says: `${it.name} does not list the package.` }
  },
})

/** Programs that take one entry in a file of their own. */
const byEntry = (it: Pick<Target, "id" | "name" | "commands" | "hints" | "apps"> & { tried?: boolean; file(env: Env): string; project?: string; path?: string[]; value?(server: { command: string; args: string[] }): Json }): Target => ({
  id: it.id, name: it.name, kind: "agent", commands: it.commands, ...(it.apps ? { apps: it.apps } : {}), ...(it.hints ? { hints: it.hints } : {}), gives: "tools", tried: it.tried ?? false,
  async steps(wish, { env }) {
    const project = wish.scope === "project"
    if (project && !it.project) throw noProject(it.name)
    const server = project ? shared(wish.as) : { command: wish.command, args: args(wish.as) }
    if (project && it.project === ".mcp.json") return [forSeveral(env, wish.folder)]
    return [entry(env, project ? join(wish.folder, it.project!) : it.file(env), [...(it.path ?? ["mcpServers"]), NAME], it.value?.(server) ?? server, project ? "this project" : it.name, project ? wish.folder : undefined)]
  },
  async check({ env }) { const file = it.file(env), text = readSettings(file); return text !== null && jsonAt(text, [...(it.path ?? ["mcpServers"]), NAME], file) !== undefined ? { ok: true, says: `The entry is in ${file}` } : { ok: false, says: `The entry is not in ${file}.` } },
})
const json = (out: string): unknown => { try { return JSON.parse(out.slice(Math.max(0, out.search(/[[{]/)))) } catch { return null } }

const DSH = /^[\w.-]{1,80}$/
export const targets: Target[] = [
  byPackage({
    id: "claude-code", name: "Claude Code", kind: "claude-code", commands: ["claude"], listed: ["list", "--json"],
    sees: out => { const found = json(out); return Array.isArray(found) && found.some(item => (item as { id?: string; enabled?: boolean }).id === `${NAME}@${NAME}` && (item as { enabled?: boolean }).enabled !== false) },
    project: forSeveral,
    hints: ({ command }) => [{ title: "A line at the bottom of Claude Code, with what runs and what waits. Put this into ~/.claude/settings.json", text: `"statusLine": { "type": "command", "command": ${JSON.stringify(`${command} statusline`)} }` }],
  }),
  byPackage({
    id: "codex", name: "Codex", kind: "codex", commands: ["codex"], install: "add", remove: "remove", listed: ["list", "--json"], sees: out => out.includes(`${NAME}@${NAME}`),
    project(_env, folder, as) {
      const file = join(folder, ".codex/config.toml")
      staysIn(file, folder)
      const before = readSettings(file), server = shared(as), lines = [`[mcp_servers.${NAME}]`, `command = ${JSON.stringify(server.command)}`, `args = ${JSON.stringify(server.args)}`]
      const toml = (text: string): { mcp_servers?: Record<string, unknown> } => { try { return Bun.TOML.parse(text) as { mcp_servers?: Record<string, unknown> } } catch (error) { throw new Trouble(`${file} is not valid: ${(error as Error).message}`, "It was not changed. Correct it, then run the command again.") } }
      const ours = before?.includes("# daychain: end"), after = putBlock(before, lines, file)
      if (!ours && toml(before ?? "").mcp_servers?.[NAME]) throw taken(file, `mcp_servers.${NAME}`)
      toml(after)
      return { do: "edit", file, before, after, lines, root: folder, says: `Adds the entry mcp_servers.${NAME} to the settings of this project` }
    },
  }),
  byPackage({ id: "copilot", name: "Copilot CLI", kind: "agent", commands: ["copilot"], listed: ["list"], sees: out => /daychain@daychain[^\n]*enabled/.test(out), project: forSeveral }),
  {
    id: "antigravity", name: "Antigravity", kind: "agent", commands: ["agy"], gives: "package", tried: true,
    async steps(wish, { env }, found) {
      if (wish.scope === "project") return [entry(env, join(wish.folder, ".agents/mcp_config.json"), ["mcpServers", NAME], shared(wish.as), "this project", wish.folder)]
      // It reads the commands for a session from another place and in another form, so they are left out.
      const program = need(found, "Antigravity"), { step, inside } = put(env, wish, "Antigravity", ["hooks/", "monitors/"])
      return [step, { do: "run", command: [program, "plugin", "install", inside], undo: [program, "plugin", "uninstall", NAME], says: "Installs the package in Antigravity" }]
    },
    async check({ run }, found) { const { code, out } = await run([need(found, "Antigravity"), "plugin", "list", "--json"]), list = json(out); return code === 0 && Array.isArray(list) && list.some(item => (item as { name?: string }).name === NAME) ? { ok: true, says: "Antigravity has the package" } : { ok: false, says: "Antigravity does not list the package." } },
  },
  {
    id: "claude-desktop", name: "Claude Desktop", kind: "claude", commands: [], apps: env => mac(env, "Claude"), gives: "tools", tried: false,
    async steps(wish, { env }) {
      if (wish.scope === "project") throw noProject("Claude Desktop")
      const folder = ownFolder(env, wish.as), file = `${NAME}.mcpb`
      return [
        { do: "put", folder, files: { [file]: packMcpb({ command: wish.command, version, as: wish.as, icon: iconBytes() }) }, says: "Puts one file for Claude Desktop into Daychain's own folder" },
        { do: "open", url: join(folder, file), says: "Opens it in Claude Desktop, which shows what it is and asks whether to install it" },
      ]
    },
  },
  {
    id: "claude-web", name: "Claude on the web, phone and Cowork", kind: "claude", commands: [], gives: "tools", tried: false,
    async steps() { return [{ do: "person", says: "Claude's own servers have to reach your factory, so it needs an address on the internet. Open https://claude.ai/customize/connectors, add a custom connector, and give it that address with /mcp at the end. Then sign in on the page of your factory." }] },
  },
  {
    id: "chatgpt", name: "ChatGPT", kind: "agent", commands: [], gives: "tools", tried: false,
    async steps() { return [{ do: "person", says: "ChatGPT's own servers have to reach your factory, so it needs an address on the internet. In the settings of ChatGPT, turn on the developer mode for plugins, make one from the address of your factory with /mcp at the end, and sign in on the page of your factory." }] },
  },
  byEntry({
    id: "opencode", name: "OpenCode", commands: ["opencode"], tried: true, project: "opencode.json", path: ["mcp", "servers"],
    file: env => { const folder = join(config(env), "opencode"); return [join(folder, "opencode.jsonc"), join(folder, "opencode.json")].find(existsSync) ?? join(folder, "opencode.json") },
    value: ({ command, args }) => ({ type: "local", command: [command, ...args] }),
  }),
  byPackage({ id: "oh-my-pi", name: "Oh My Pi", kind: "agent", commands: ["omp"], listed: ["list"], sees: out => out.includes(`${NAME}@${NAME}`) }),
  byEntry({ id: "zed", name: "Zed", commands: ["zed"], tried: true, apps: env => mac(env, "Zed"), project: ".zed/settings.json", path: ["context_servers"], file: env => join(process.platform === "darwin" ? join(homeOf(env), ".config") : config(env), "zed/settings.json") }),
  {
    id: "dsh", name: "DeepSeek Harness", kind: "agent", commands: ["dsh"], gives: "tools", tried: true,
    async steps(wish, { env, run }, found) {
      if (wish.scope === "project") throw noProject("DeepSeek Harness")
      const program = need(found, "DeepSeek Harness"), home = join(env["DSH_HOME"] || join(homeOf(env), ".dsh"), "profiles"), steps: Step[] = []
      let profiles: string[]
      try { profiles = readdirSync(home).filter(name => DSH.test(name) && existsSync(join(home, name, "cordis.patch.yml"))).sort() } catch { profiles = [] }
      for (const profile of profiles) {
        // Only where something is there that starts such servers.
        if (!(await run([program, "--profile", profile, "--dump-config"])).out.includes("'@deepseek-ai/dsh-mcp-manager'")) continue
        const file = join(home, profile, "cordis.patch.yml"), before = readSettings(file)!
        steps.push({ do: "edit", file, before, ...putPatch(before, file, wish), says: `Adds the server ${NAME} to the profile ${profile} of DeepSeek Harness` })
      }
      if (!steps.length) throw new Trouble("DeepSeek Harness has no profile yet that can use tools of other programs.", "Start it once with dsh web, then run this command again.")
      return steps
    },
  },
  byEntry({ id: "gemini", name: "Gemini CLI", commands: ["gemini"], project: ".gemini/settings.json", file: env => join(homeOf(env), ".gemini/settings.json") }),
  byEntry({ id: "cursor", name: "Cursor", commands: ["cursor", "cursor-agent"], apps: env => mac(env, "Cursor"), project: ".cursor/mcp.json", file: env => join(homeOf(env), ".cursor/mcp.json") }),
  byEntry({ id: "vscode", name: "VS Code", commands: ["code"], apps: env => mac(env, "Visual Studio Code"), project: ".mcp.json", file: env => join(env["COPILOT_HOME"] || join(homeOf(env), ".copilot"), "mcp-config.json"), value: server => ({ type: "local", ...server, tools: ["*"] }) }),
  byEntry({ id: "warp", name: "Warp", commands: ["warp", "warp-terminal"], apps: env => mac(env, "Warp"), project: ".warp/.mcp.json", file: env => join(homeOf(env), ".warp/.mcp.json") }),
  byEntry({ id: "droid", name: "Droid", commands: ["droid"], project: ".factory/mcp.json", file: env => join(homeOf(env), ".factory/mcp.json"), value: server => ({ type: "stdio", ...server, disabled: false }) }),
  byEntry({ id: "pi", name: "pi", commands: ["pi"], project: ".pi/mcp.json", file: env => join(homeOf(env), ".pi/agent/mcp.json") }),
]

/** A profile's changes are a list. A new one is an empty list, written as []. */
function putPatch(before: string, file: string, wish: Wish): { after: string; lines: string[] } {
  const listOf = (text: string): unknown[] => {
    let found
    try { found = Bun.YAML.parse(text) } catch (error) { throw new Trouble(`${file} is not valid: ${(error as Error).message}`, "It was not changed. Correct it, then run the command again.") }
    if (found !== null && found !== undefined && !Array.isArray(found)) throw new Trouble(`${file} is not a list.`, "It was not changed. Correct it, then run the command again.")
    return (found as unknown[] | null) ?? []
  }
  const block = ["- insert:", `    - id: mcp-server-${NAME}`, "      name: '@deepseek-ai/dsh-mcp-manager/server'", "      config:", `        serverName: ${NAME}`, "        transport: stdio", `        command: ${JSON.stringify(wish.command)}`, `        args: ${JSON.stringify(args(wish.as))}`]
  const had = listOf(before), ours = before.includes("# daychain: end"), after = putBlock(had.length ? before : before.replace(/^\[\s*\][ \t]*\r?\n?/m, ""), block, file)
  if (!ours && had.some(item => JSON.stringify(item).includes(`"mcp-server-${NAME}"`))) throw taken(file, `mcp-server-${NAME}`)
  let now
  try { now = Bun.YAML.parse(after) } catch {}
  if (!Array.isArray(now) || now.length !== had.length + (ours ? 0 : 1)) throw new Trouble(`${file} is written in a form that cannot be added to safely.`, `It was not changed. Put this in by hand:\n${block.join("\n")}`)
  return { after, lines: block }
}

export const targetOf = (typed: string): Target | null => {
  const plain = typed.toLowerCase().replace(/[^a-z0-9]+/g, "")
  return targets.find(it => it.id.replaceAll("-", "") === plain || it.name.toLowerCase().replace(/[^a-z0-9]+/g, "") === plain || it.commands.includes(typed.toLowerCase())) ?? null
}
/** For every program that is not in the table. */
export const anyClient = (command: string, as: string): string => JSON.stringify({ mcpServers: { [NAME]: { command, args: args(as) } } }, null, 2)
