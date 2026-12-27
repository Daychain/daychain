import { describe, expect, test } from "bun:test"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { join, relative } from "node:path"
import { PACKAGE_FILES, SKILLS } from "../../api/contract"
import { all, commandName, isBuilt } from "../../api/operations"
import { tools } from "../../api/operations/tools"
import { packMcpb } from "../src/mcpb"
import { iconBytes, marketplace, packageFiles, skills, version } from "../src/package"
import { wayCommands } from "../src/commands"

const root = join(import.meta.dir, "../package"), text = (content: string | Uint8Array): string => (typeof content === "string" ? content : Buffer.from(content).toString("latin1"))
const files = (folder: string): string[] => readdirSync(folder).flatMap(name => (name === ".DS_Store" ? [] : statSync(join(folder, name)).isDirectory() ? files(join(folder, name)) : [relative(root, join(folder, name))]))
const general = packageFiles({ command: "daychain", version }), here = packageFiles({ command: "/opt/my apps/daychain", version, as: "codex" })

describe("the package", () => {
  test("what is in the repository is what the source makes", () => {
    expect(files(root).sort()).toEqual(Object.keys(general).sort())
    for (const [path, content] of Object.entries(general)) expect([path, readFileSync(join(root, path)).equals(Buffer.from(content as string))]).toEqual([path, true])
    const market = marketplace("./integrations/package")
    expect(readFileSync(join(root, "../marketplace.json"), "utf8")).toBe(market[".claude-plugin/marketplace.json"] as string)
    expect(readFileSync(join(root, "../marketplace.codex.json"), "utf8")).toBe(market[".agents/plugins/marketplace.json"] as string)
  })
  test("everything that was agreed is in it, and no folder with programs", () => {
    for (const path of PACKAGE_FILES) expect(Object.keys(general)).toContain(path)
    expect(Object.keys(skills).sort()).toEqual([...SKILLS].sort())
    expect(Object.keys(general).filter(path => path.startsWith("bin/"))).toEqual([])
  })
  test("no sign-in, and in the public one no path of any computer", () => {
    for (const [path, content] of Object.entries({ ...general, ...marketplace("./x") })) if (path !== "icon.png") { expect(text(content)).not.toMatch(/dcp_|dcr_|Bearer|token"/); expect(text(content)).not.toContain(homedir()); expect([path, /\/Users\/|\/opt\/|\/Volumes\//.test(text(content))]).toEqual([path, false]) }
  })
  test("the three names of the servers say the same", () => {
    for (const made of [general, here]) {
      const [a, b, c] = [".mcp.json", "mcp.json", "mcp_config.json"].map(path => JSON.parse(text(made[path]!)).mcpServers.daychain)
      expect([b.command, b.args, c.command, c.args]).toEqual([a.command, a.args, a.command, a.args])
    }
    expect(JSON.parse(text(here[".mcp.json"]!)).mcpServers.daychain).toEqual({ type: "stdio", command: "/opt/my apps/daychain", args: ["mcp", "--as", "codex"] })
  })
  test("the commands for a session are quiet when Daychain is not there, also with a space in its path", () => {
    for (const made of [general, here]) for (const line of [JSON.parse(text(made["hooks/hooks.json"]!)).hooks.SessionStart[0].hooks[0].command, JSON.parse(text(made["monitors/monitors.json"]!))[0].command]) {
      const ran = Bun.spawnSync(["/bin/sh", "-c", line], { env: { PATH: "/usr/bin:/bin" } })
      expect([ran.exitCode, ran.stdout.toString(), ran.stderr.toString()]).toEqual([0, "", ""])
    }
  })
  // The whole schemas were checked by hand when this was written. This keeps out what they do not allow, because one unknown name refuses the file.
  test("only the fields that agent-plugins.org knows", () => {
    expect(Object.keys(JSON.parse(text(general["plugin.json"]!))).filter(key => !["$schema", "name", "version", "displayName", "description", "author", "homepage", "repository", "license", "keywords", "extensions"].includes(key))).toEqual([])
    expect(Object.keys(JSON.parse(text(general["mcp.json"]!)))).toEqual(["$schema", "mcpServers"])
  })
})

describe("the skills", () => {
  const commands = new Set([...wayCommands().flatMap(way => [way.name, ...(way.short ? [way.short] : [])]), ...all.map(([name]) => commandName(name)), "init", "result"]), toolNames = tools.map(tool => tool.name), operations = new Set<string>(all.map(([name]) => name))
  for (const [name, content] of Object.entries(skills)) test(name, () => {
    const head = /^---\nname: (.+)\ndescription: (.+)\n---\n/.exec(content)!
    // All clients read these two. Others are errors in some of them.
    expect(head[1]).toBe(name)
    expect(head[2]!.length).toBeLessThan(1_024); expect(head[2]).toContain("Use it when"); expect(head[2]).not.toMatch(/: |[<>]/)
    expect(content.split("\n").length).toBeLessThan(150)
    // Each says why it wants something.
    expect(content.match(/\*Why /g)?.length ?? content.match(/\bbecause\b|\bWhy\b/g)?.length ?? 0).toBeGreaterThan(0)
    // Every command that it names is there, with these options.
    for (const [, command, rest] of content.matchAll(/(?:`|\n {0,3})daychain ([a-z][a-z-]*(?::[a-z-]+)?)([^`\n]*)/g)) {
      expect([...commands]).toContain(command!)
      for (const [, option] of rest!.matchAll(/ --([a-z-]+)/g)) expect(Object.keys(wayCommands().find(way => way.name === command || way.short === command)?.options ?? { version: 0 })).toContain(option!)
    }
    for (const [word] of content.matchAll(/`([a-z]+_[a-z]+)`/g)) { const plain = word.replaceAll("`", ""); expect([...toolNames, ...Object.keys(tools.reduce((fields, tool) => ({ ...fields, ...tool.in.properties }), {}))]).toContain(plain) }
    for (const [word] of content.replace(/```[\s\S]*?```/g, "").matchAll(/\b(?:calls|goals|tasks|attempts|decisions|spending|records|work|asks)\.[a-z_]+\b/g)) expect([word, operations.has(word)]).toEqual([word, true])
  })
  test("the example for several things at once is a call that the factory takes", async () => {
    const { fault, operation } = await import("../../api/operations"), example = JSON.parse(/```json\n([\s\S]*?)```/.exec(skills["find-out-why"])![1]!)
    expect(fault(operation("calls.read").in, example)).toBeNull()
    for (const step of example.steps) { const it = operation(step.call); expect(isBuilt(it)).toBe(true); const input = { ...step.input, ...(step.input.task ? { task: "T1" } : {}) }; expect(fault(it.in, input)).toBeNull() }
  })
})

describe("the file for Claude Desktop", () => {
  test("a zip that others can read, the same bytes every time", async () => {
    const make = (): Uint8Array => packMcpb({ command: "/opt/daychain", version, icon: iconBytes() }), bytes = make()
    expect(Buffer.from(make()).equals(Buffer.from(bytes))).toBe(true)
    const file = join(import.meta.dir, `../test/.daychain-${process.pid}.mcpb`)
    await Bun.write(file, bytes)
    try {
      const list = Bun.spawnSync(["/usr/bin/unzip", "-t", file])
      expect([list.exitCode, list.stdout.toString()]).toEqual([0, expect.stringContaining("No errors detected")])
      const manifest = JSON.parse(Bun.spawnSync(["/usr/bin/unzip", "-p", file, "manifest.json"]).stdout.toString())
      expect(manifest).toMatchObject({ manifest_version: "0.3", version, server: { mcp_config: { args: ["${__dirname}/start.mjs", "/opt/daychain"] } } })
      expect(Bun.spawnSync(["/usr/bin/unzip", "-p", file, "icon.png"]).stdout.equals(Buffer.from(iconBytes()))).toBe(true)
    } finally { await Bun.file(file).delete() }
  })
  test("its script passes the pipes on, and says it when Daychain is not there", async () => {
    const { program, throwaway } = await import("./help"), { home, env, done } = throwaway(), start = join(import.meta.dir, "../claude-desktop/start.mjs"), node = Bun.which("node")!
    try {
      const command = program(home, "elsewhere", 'echo "args: $*"; cat')
      const ran = Bun.spawnSync([node, start, command], { env: env as Record<string, string>, stdin: Buffer.from('{"id":1}\n') })
      expect(ran.stdout.toString()).toBe('args: mcp --as claude-desktop\n{"id":1}\n')
      if (!["/opt/homebrew/bin/daychain", "/usr/local/bin/daychain", "/Applications/Daychain.app/Contents/MacOS/daychain"].some(path => { try { return statSync(path).isFile() } catch { return false } })) {
        const gone = Bun.spawnSync([node, start], { env: { ...env, PATH: "/usr/bin:/bin" } as Record<string, string> })
        expect([gone.exitCode, gone.stderr.toString()]).toEqual([1, expect.stringContaining("was not found on this computer")])
      }
    } finally { done() }
  })
})
