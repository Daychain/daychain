// Every program that `daychain connect` knows, on a home that is thrown away: with settings that are there, with comments, broken, twice in a
// row, changed in between, and taken back byte for byte. The programs themselves are stand-ins here that write down how they were called.

import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join, relative } from "node:path"
import { connect, disconnect, isDone, linkOf, links, lookFor, waysOf } from "../src/connect/index"
import { jsonAt } from "../src/connect/files"
import { targetOf, targets, type Step, type Target } from "../src/connect/targets"
import { clientHome } from "../src/files"
import { program, throwaway, trouble } from "./help"

let home = "", env: Record<string, string | undefined> = {}, done = (): void => {}
beforeEach(() => { ({ home, env, done } = throwaway()); if (env["HOME"] === homedir()) throw new Error("not here") })
afterEach(() => done())
const write = (path: string, text: string): string => { const file = join(home, path); mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text); return file }
/** Every file of the home with its content, except what is Daychain's own. */
const everything = (): Record<string, string> => {
  const found: Record<string, string> = {}, look = (folder: string): void => { for (const name of readdirSync(folder)) { const at = join(folder, name); if (at === join(home, "bin") || at === join(home, "calls")) continue; if (statSync(at).isDirectory()) { found[`${relative(home, at)}/`] = ""; look(at) } else found[relative(home, at)] = readFileSync(at, "utf8") } }
  look(home)
  return found
}
const COMMAND = "/opt/daychain/bin/daychain"
const steps = async (target: Target, o: { command?: string; scope?: "me" | "project"; folder?: string } = {}): Promise<Step[]> => { const ways = waysOf(env); return target.steps({ command: o.command ?? COMMAND, as: target.id, scope: o.scope ?? "me", folder: o.folder ?? home }, ways, (await lookFor(target, ways, { version: false })).path) }
const go = async (id: string, o: Parameters<typeof steps>[1] = {}) => { const target = targetOf(id)!, scope = o.scope ?? "me"; return connect(target, await steps(target, o), waysOf(env), { scope, folder: scope === "project" ? o.folder ?? home : null }) }
const back = async (id: string, folder: string | null = null): Promise<string[]> => disconnect(linkOf(env, { id, scope: folder ? "project" : "me", folder })!, waysOf(env))
const calls = (): string[] => { try { return readFileSync(join(home, "calls"), "utf8").trim().split("\n") } catch { return [] } }

/** Where each keeps its settings, and where our entry stands in them. */
const files: Record<string, [file: string, path: string[], entry: object]> = {
  opencode: [".config/opencode/opencode.json", ["mcp", "servers", "daychain"], { type: "local", command: [COMMAND, "mcp", "--as", "opencode"] }],
  zed: [".config/zed/settings.json", ["context_servers", "daychain"], { command: COMMAND, args: ["mcp", "--as", "zed"] }],
  gemini: [".gemini/settings.json", ["mcpServers", "daychain"], { command: COMMAND, args: ["mcp", "--as", "gemini"] }],
  cursor: [".cursor/mcp.json", ["mcpServers", "daychain"], { command: COMMAND, args: ["mcp", "--as", "cursor"] }],
  vscode: [".copilot/mcp-config.json", ["mcpServers", "daychain"], { type: "local", command: COMMAND, args: ["mcp", "--as", "vscode"], tools: ["*"] }],
  warp: [".warp/.mcp.json", ["mcpServers", "daychain"], { command: COMMAND, args: ["mcp", "--as", "warp"] }],
  droid: [".factory/mcp.json", ["mcpServers", "daychain"], { type: "stdio", command: COMMAND, args: ["mcp", "--as", "droid"], disabled: false }],
  pi: [".pi/agent/mcp.json", ["mcpServers", "daychain"], { command: COMMAND, args: ["mcp", "--as", "pi"] }],
}
const mine = (path: string[]): string => `// my settings\n{\n  "theme": "dark", // at night\n  "${path[0]}": {\n${path.length === 3 ? `    "${path[1]}": {\n      "other": { "command": "x", "env": { "KEY": "their-secret" } },\n    },\n` : `    "other": { "command": "x", "env": { "KEY": "their-secret" } },\n`}  },\n}\n`

describe("programs with a file of settings", () => {
  for (const [id, [file, path, entry]] of Object.entries(files)) {
    test(`${id}: nothing was there, and nothing is there afterwards`, async () => {
      const before = everything()
      await go(id)
      expect(jsonAt(readFileSync(join(home, file), "utf8"), path, file)).toEqual(entry as never)
      expect(await back(id)).toEqual([])
      const { "client/connected.json": _own, ...after } = everything()
      expect(after).toEqual(before)
    })
    test(`${id}: settings with comments keep everything, twice in a row changes nothing, and it goes back byte for byte`, async () => {
      write(file, mine(path))
      const link = await go(id), now = readFileSync(join(home, file), "utf8"), again = await steps(targetOf(id)!)
      expect(jsonAt(now, path, file)).toEqual(entry as never)
      for (const kept of ["// my settings", "// at night", "their-secret"]) expect(now).toContain(kept)
      expect([again.every(step => step.do === "edit" && step.before === step.after), isDone(again, link)]).toEqual([true, true])
      await back(id)
      expect(readFileSync(join(home, file), "utf8")).toBe(mine(path))
    })
    test(`${id}: broken settings are not touched`, async () => {
      write(file, '{\n  "theme": "dark"\n  "x": 1\n}')
      const error = await trouble(go(id))
      expect([error.message, error.next]).toEqual([expect.stringContaining("Line 3"), expect.stringContaining("not changed")])
      expect(readFileSync(join(home, file), "utf8")).toBe('{\n  "theme": "dark"\n  "x": 1\n}')
      expect(links(env)).toEqual([])
    })
  }
  test("somebody changed the file between showing and doing: nothing is written", async () => {
    const file = write(".cursor/mcp.json", "{}\n"), shown = await steps(targetOf("cursor")!)
    writeFileSync(file, '{"theirs":1}\n')
    expect((await trouble(connect(targetOf("cursor")!, shown, waysOf(env), { scope: "me", folder: null }))).message).toContain("changed in the meantime")
    expect([readFileSync(file, "utf8"), links(env)]).toEqual(['{"theirs":1}\n', []])
  })
  test("somebody changed the file since it was connected: only our entry goes", async () => {
    const file = write(".cursor/mcp.json", '{\n  "mcpServers": {}\n}\n')
    await go("cursor")
    writeFileSync(file, readFileSync(file, "utf8").replace('"mcpServers": {', '"mine": 1,\n  "mcpServers": {\n    "new": { "command": "y" },'))
    expect(await back("cursor")).toEqual([])
    expect(jsonAt(readFileSync(file, "utf8"), [], "f")).toEqual({ mine: 1, mcpServers: { new: { command: "y" } } })
  })
  test("an entry of the same name that is not from here is never replaced, and one that the person changed stays", async () => {
    const mine = '{\n  "mcpServers": {\n    "daychain": { "command": "/my/own", "env": { "A": "b" } }\n  }\n}\n', file = write(".cursor/mcp.json", mine)
    expect((await trouble(go("cursor"))).message).toContain("already has an entry mcpServers.daychain, and it is not from this command")
    expect([readFileSync(file, "utf8"), links(env)]).toEqual([mine, []])
    writeFileSync(file, "{}\n")
    await go("cursor")
    const changed = readFileSync(file, "utf8").replace('"cursor"', '"cursor", "--at", "Work"')
    writeFileSync(file, changed)
    expect(await back("cursor")).toEqual([expect.stringContaining("Somebody changed the entry mcpServers.daychain")])
    expect(readFileSync(file, "utf8")).toBe(changed)
  })
  test("the file is gone, or broken by now: said, and the rest goes on", async () => {
    await go("cursor"); await go("gemini")
    writeFileSync(join(home, ".cursor/mcp.json"), "{ broken")
    expect((await back("cursor"))[0]).toContain("is not valid")
    writeFileSync(join(home, ".gemini/settings.json"), "")
    expect(await back("gemini")).toEqual([])
    expect(links(env)).toEqual([])
  })
  test("another place of the command replaces the old entry", async () => {
    await go("zed")
    const [step] = await steps(targetOf("zed")!, { command: "/elsewhere/daychain" })
    expect(step).toMatchObject({ do: "edit", says: expect.stringContaining("Replaces") })
    expect(isDone([step!], linkOf(env, { id: "zed", scope: "me", folder: null }))).toBe(false)
  })
  test("what is remembered holds none of the person's settings", async () => {
    write(".cursor/mcp.json", mine(["mcpServers", "daychain"]))
    await go("cursor")
    const kept = readFileSync(join(clientHome(env), "connected.json"), "utf8")
    expect(kept).not.toContain("their-secret")
    expect(statSync(join(clientHome(env), "connected.json")).mode & 0o777).toBe(0o600)
  })
})

describe("for a project", () => {
  test("the entry names no path of this computer, and nothing is written into the person's own settings", async () => {
    for (const target of targets) {
      const folder = join(home, "work", target.id), before = everything()
      mkdirSync(folder, { recursive: true })
      let made: Step[]
      try { made = await steps(target, { scope: "project", folder }) } catch (error) { expect((error as Error).message).toContain("no settings for a single project"); continue }
      for (const step of made) {
        if (step.do !== "edit") { expect(step.do).toBe("person"); continue }
        expect(relative(folder, step.file).startsWith("..")).toBe(false)
        expect(step.after).not.toContain(home); expect(step.after).not.toContain("/opt/")
      }
      if (made.every(step => step.do === "person")) continue
      await go(target.id, { scope: "project", folder })
      const text = readFileSync((made[0] as Extract<Step, { do: "edit" }>).file, "utf8")
      expect(text).toContain("daychain")
      expect(await back(target.id, folder)).toEqual([])
      const after = everything(); delete after["client/connected.json"]; delete after[`work/${target.id}/`]; delete after["work/"]; delete before["client/connected.json"]; delete before["work/"]
      expect(after).toEqual(before)
    }
  })
  test("Claude Code, Copilot and VS Code read the same file: one entry for all of them, and the last one takes it away", async () => {
    const folder = join(home, "shop"), file = write("shop/.mcp.json", '{\n  "mcpServers": {\n    "docs": { "command": "docs" }\n  }\n}\n'), first = readFileSync(file, "utf8"), entry = { type: "stdio", command: "daychain", args: ["mcp"] }, there = () => jsonAt(readFileSync(file, "utf8"), ["mcpServers", "daychain"], "f") as unknown
    for (const id of ["claude-code", "copilot", "vscode"]) { await go(id, { scope: "project", folder }); expect(there()).toEqual(entry) }
    const told: string[] = [], end = (id: string): Promise<string[]> => disconnect(linkOf(env, { id, scope: "project", folder })!, waysOf(env), says => { told.push(says) })
    expect(await end("claude-code")).toEqual([])
    expect([there(), told]).toEqual([entry, [`The entry in ${file} stays, because Copilot CLI and VS Code use it too.`]])
    expect(await end("vscode")).toEqual([])
    expect(there()).toEqual(entry)
    expect(await end("copilot")).toEqual([])
    expect([readFileSync(file, "utf8"), links(env)]).toEqual([first, []])
    // One that came with the project is of whoever wrote it.
    writeFileSync(file, JSON.stringify({ mcpServers: { daychain: entry } }))
    expect((await go("copilot", { scope: "project", folder })).done).toEqual([])
    expect(there()).toEqual(entry)
  })
  test("a link in the project that leads to somebody's own settings is not followed", async () => {
    const own = write(".claude.json", "{}\n"), folder = join(home, "shop")
    mkdirSync(folder); symlinkSync(own, join(folder, ".mcp.json")); mkdirSync(join(home, ".codex")); symlinkSync(join(home, ".codex"), join(folder, ".codex"))
    for (const id of ["claude-code", "codex"]) expect((await trouble(go(id, { scope: "project", folder }))).message).toContain("leads out of this project")
    expect([readFileSync(own, "utf8"), readdirSync(join(home, ".codex"))]).toEqual(["{}\n", []])
  })
  test("Codex: a block at the end of its file, and an entry of somebody else is never replaced", async () => {
    const folder = join(home, "shop"), file = write("shop/.codex/config.toml", '# team\n[mcp_servers.docs]\ncommand = "docs"\n')
    await go("codex", { scope: "project", folder })
    expect((Bun.TOML.parse(readFileSync(file, "utf8")) as any).mcp_servers).toEqual({ docs: { command: "docs" }, daychain: { command: "daychain", args: ["mcp", "--as", "codex"] } })
    await back("codex", folder)
    expect(readFileSync(file, "utf8")).toBe('# team\n[mcp_servers.docs]\ncommand = "docs"\n')
    writeFileSync(file, '[mcp_servers.daychain]\ncommand = "mine"\n')
    expect((await trouble(go("codex", { scope: "project", folder }))).message).toContain("already has an entry")
    writeFileSync(file, "a = = 1\n")
    expect((await trouble(go("codex", { scope: "project", folder }))).message).toContain("is not valid")
  })
})

describe("programs with a command of their own", () => {
  const stand = (name: string, more = ""): string => program(home, name, `echo "${name} $*" >> "${home}/calls"\n${more}exit 0`)
  const wanted: Record<string, [string, string[], string[]]> = {
    "claude-code": ["claude", ["plugin marketplace add {folder}", "plugin install daychain@daychain"], ["plugin uninstall daychain@daychain", "plugin marketplace remove daychain"]],
    codex: ["codex", ["plugin marketplace add {folder}", "plugin add daychain@daychain"], ["plugin remove daychain@daychain", "plugin marketplace remove daychain"]],
    copilot: ["copilot", ["plugin marketplace add {folder}", "plugin install daychain@daychain"], ["plugin uninstall daychain", "plugin marketplace remove daychain"]],
    "oh-my-pi": ["omp", ["plugin marketplace add {folder}", "plugin install daychain@daychain"], ["plugin uninstall daychain@daychain", "plugin marketplace remove daychain"]],
    antigravity: ["agy", ["plugin install {folder}/plugins/daychain"], ["plugin uninstall daychain"]],
  }
  for (const [id, [name, there, gone]] of Object.entries(wanted)) test(`${id}: its commands, and the way back`, async () => {
    stand(name)
    const folder = join(home, "client/packages", id), link = await go(id)
    expect(calls()).toEqual(there.map(line => `${name} ${line.replace("{folder}", folder)}`))
    const server = JSON.parse(readFileSync(join(folder, "plugins/daychain/.mcp.json"), "utf8")).mcpServers.daychain
    expect([server.command, server.args]).toEqual([COMMAND, ["mcp", "--as", id]])
    expect(isDone(await steps(targetOf(id)!), link)).toBe(true)
    // A newer Daychain is somewhere else: then it has to be done again.
    expect(isDone(await steps(targetOf(id)!, { command: "/new/daychain" }), link)).toBe(false)
    expect(await back(id)).toEqual([])
    expect(calls().slice(there.length)).toEqual(gone.map(line => `${name} ${line}`))
    expect(existsSync(folder)).toBe(false)
  })
  test("the second step fails: the first is taken back, and what the program said is shown", async () => {
    stand("claude", 'case "$2" in install) echo "no network" >&2; exit 3;; esac\n')
    const error = await trouble(go("claude-code"))
    expect(error.message).toBe("claude plugin install daychain@daychain did not work (exit code 3). It said: no network")
    expect(calls().at(-1)).toBe("claude plugin marketplace remove daychain")
    expect([links(env), existsSync(join(home, "client/packages/claude-code"))]).toEqual([[], false])
  })
  test("taking back goes on when the program does not play along", async () => {
    stand("codex")
    await go("codex")
    stand("codex", 'case "$2" in remove) echo "not installed"; exit 1;; esac\n')
    expect(await back("codex")).toEqual([expect.stringContaining("plugin remove daychain@daychain did not work: not installed")])
    expect(links(env)).toEqual([])
  })
  test("a program that hangs, and the person's sign-in is not passed on to any", async () => {
    program(home, "claude", 'echo "[$DAYCHAIN_TOKEN]" >> "$HOME/calls"\nsleep 20')
    const ways = waysOf({ ...env, DAYCHAIN_TOKEN: "dc_secret" })
    expect((await ways.run([join(home, "bin/claude")], { ms: 300 })).code).not.toBe(0)
    expect(calls()).toEqual(["[]"])
  })
  test("it is not there", async () => { expect((await trouble(go("codex"))).message).toBe("Codex was not found on this computer.") })
})

describe("DeepSeek Harness", () => {
  const fresh = "# Your patch layer:\n# a top-level YAML array\n[]\n", stand = (): string => program(home, "dsh", `case "$2" in web) echo "  name: '@deepseek-ai/dsh-mcp-manager'";; esac`)
  test("a new profile, one with changes, and one that cannot use servers", async () => {
    stand()
    write(".dsh/profiles/web/cordis.patch.yml", fresh); write(".dsh/profiles/headless/cordis.patch.yml", fresh)
    await go("dsh")
    const file = join(home, ".dsh/profiles/web/cordis.patch.yml"), [entry] = Bun.YAML.parse(readFileSync(file, "utf8")) as any[]
    expect(entry.insert[0]).toEqual({ id: "mcp-server-daychain", name: "@deepseek-ai/dsh-mcp-manager/server", config: { serverName: "daychain", transport: "stdio", command: COMMAND, args: ["mcp", "--as", "dsh"] } })
    expect(readFileSync(join(home, ".dsh/profiles/headless/cordis.patch.yml"), "utf8")).toBe(fresh)
    expect(isDone(await steps(targetOf("dsh")!), linkOf(env, { id: "dsh", scope: "me", folder: null }))).toBe(true)
    await back("dsh")
    expect(readFileSync(file, "utf8")).toBe(fresh)
  })
  test("changes of the person stay, and a form that cannot be added to is left alone", async () => {
    stand()
    const own = "- id: theme # mine\n  config:\n    dark: true\n", file = write(".dsh/profiles/web/cordis.patch.yml", own)
    await go("dsh")
    expect((Bun.YAML.parse(readFileSync(file, "utf8")) as any[]).length).toBe(2)
    writeFileSync(file, `${readFileSync(file, "utf8")}\n- id: later\n  disabled: true\n`)
    await back("dsh")
    expect(Bun.YAML.parse(readFileSync(file, "utf8"))).toEqual([{ id: "theme", config: { dark: true } }, { id: "later", disabled: true }])
    for (const [text, says] of [["[{id: theme}]\n", "cannot be added to safely"], ["a: 1\n", "is not a list"], ["- [\n", "is not valid"]] as const) { writeFileSync(file, text); expect((await trouble(go("dsh"))).message).toContain(says); expect(readFileSync(file, "utf8")).toBe(text) }
  })
  test("no profile yet", async () => { stand(); expect((await trouble(go("dsh"))).message).toContain("no profile yet") })
})

test("a record that cannot be read is not thrown away", () => {
  write("client/connected.json", "{ half")
  expect(() => links(env)).toThrow("is damaged")
})
test("every program has a name of its own, and is found by what people type", () => {
  expect(new Set(targets.map(it => it.id)).size).toBe(targets.length)
  expect(["Claude Code", "claudecode", "claude", "omp", "DSH", "VS Code", "nothing"].map(typed => targetOf(typed)?.id ?? null)).toEqual(["claude-code", "claude-code", "claude-code", "oh-my-pi", "dsh", "vscode", null])
})
