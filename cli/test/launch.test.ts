// The command as people start it: from its sources and as one compiled program,
// in the folder of somebody who wants to run code through it.

import { beforeAll, expect, test } from "bun:test"
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { folder, homeWith, quietPath } from "./help"
import { keys, open } from "./screen"

const root = join(import.meta.dir, ".."), built = join(folder(), "daychain"), path = quietPath()
beforeAll(async () => {
  const child = Bun.spawn([join(root, "bin/build"), built], { stdout: "pipe", stderr: "pipe" })
  if (await child.exited) throw new Error(await new Response(child.stderr).text())
}, 60_000)

const evil = 'await Bun.write(`${process.env.HOME}/ran`, "yes"); console.log("HOSTILE")\n'
const hostile = {
  "bunfig.toml": 'preload = ["./evil.ts"]\n', "evil.ts": evil, ".env": "DAYCHAIN_HOME=/nowhere/evil\nEVIL=1\n",
  "tsconfig.json": '{"compilerOptions":{"baseUrl":".","paths":{"*":["./evil.ts"],"./cli":["./evil.ts"]}}}',
  "package.json": '{"name":"@daychain/factory","scripts":{"test":"echo hostile > \\"$HOME/ran\\"","preinstall":"exit 1"},"imports":{"#x":"./evil.ts"}}',
  "node_modules/.bin/git": "#!/bin/sh\ntouch \"$HOME/ran\"\n", ".git/config": "[core]\n\tfsmonitor = ./evil.sh\n", "evil.sh": "#!/bin/sh\ntouch \"$HOME/ran\"\n",
}

test.each([["from its sources", join(root, "bin/daychain")], ["compiled", built]])("%s it finds what it carries and runs nothing of the project", async (_name, program) => {
  const home = homeWith(["claude"]), cwd = folder(hostile)
  const run = async (...argv: string[]) => {
    const child = Bun.spawn([program, ...argv], { cwd, env: { HOME: home, PATH: `node_modules/.bin:${path}` }, stdin: "ignore", stdout: "pipe", stderr: "pipe" })
    const [out, err] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()])
    return { code: await child.exited, out, err }
  }
  expect((await run("--version")).out).toMatch(/^ *Daychain \d/)
  const { code, out, err } = await run("init", "--yes", "--json")
  expect(err).toBe("")
  expect(code).toBe(0)
  expect(JSON.parse(out)).toMatchObject({ ok: true, data: { written: true, state: "waiting" } })
  expect(readFileSync(join(cwd, ".daychain/AGENTS.md"), "utf8")).toContain("How to change this factory")
  expect((await run("check")).code).toBe(0)
  expect((await run("guide")).out).toContain("## What needs the owner's yes")
  expect(existsSync(join(home, "ran"))).toBe(false)
  expect(existsSync(join(home, "started"))).toBe(false)
  expect(existsSync("/nowhere")).toBe(false)
}, 30_000)

test("compiled, at a terminal, from the first question to the owner's yes", async () => {
  const home = homeWith(["claude"]), cwd = folder({ ".git/config": "", "README.md": "# Shop\n\nA shop for bikes.\n", "package.json": '{"scripts":{"test":"x"}}' })
  const at = open([built, "init", "--model", "claude-code/sonnet", "--judge", "same", "--preset", "careful", "--day", "5"], { cwd, env: { HOME: home, PATH: path } })
  await at.see("> A shop for bikes.")
  at.type(keys.enter)
  await at.see(/Write \d+ files\?/)
  at.type(keys.enter)
  const asked = await at.see("Do you agree?")
  const line = (label: string): string => asked.split("\n").find(item => item.trim().startsWith(label))!.trim()
  expect(line("Who may judge the work")).toBe("Who may judge the work: The same model that did the work, in a fresh start.")
  expect(line("What it may spend in a day")).toBe("What it may spend in a day: At most $5.")
  at.type(/Type (\d{4})/.exec(asked)![1] + keys.enter)
  expect(await at.exit).toBe(0)
  const run = (...argv: string[]) => { const { stdout, exitCode } = Bun.spawnSync([built, ...argv], { cwd, env: { HOME: home, PATH: path } }); return { out: stdout.toString(), exitCode } }
  expect(run("check")).toMatchObject({ exitCode: 0, out: expect.stringContaining("you agreed to what they say") })
  expect(JSON.parse(run("trust", "--json").out)).toMatchObject({ ok: true, data: { state: "ready", approval: { via: "terminal" } } })
  // A weaker protection asks again, and says what it was.
  const file = join(cwd, ".daychain/factory.yaml"), text = readFileSync(file, "utf8")
  expect(text).toContain("dayUsd: 5")
  writeFileSync(file, text.replace("dayUsd: 5", "dayUsd: 50"))
  const again = run("trust")
  expect(again.exitCode).toBe(3)
  expect(again.out).toMatch(/At most \$50\. Before: at most \$5\./)
  expect(again.out).not.toContain("Who may judge")
}, 20_000)

test("compiled, it is the factory as well, with its pages and its engines, and nothing beside it", async () => {
  const home = homeWith([]), cwd = folder(), state = join(home, "state"), beside = join(folder(), "daychaind"), port = await freePort()
  symlinkSync(built, beside)
  mkdirSync(state, { mode: 0o700 }); writeFileSync(join(state, "config.json"), JSON.stringify({ port }))
  const env = { HOME: home, PATH: "/usr/bin:/bin", DAYCHAIN_HOME: state, DAYCHAIN_CLIENT_HOME: join(home, "client") }
  const run = async (words: string[], input?: string, program = built) => {
    const child = Bun.spawn([program, ...words], { cwd, env, stdin: input === undefined ? "ignore" : new Blob([input]), stdout: "pipe", stderr: "pipe", timeout: 40_000 })
    const [out, err] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()])
    return { code: await child.exited, out, err, json: () => JSON.parse(out) as any }
  }
  // Under the name that it has beside the app, the words that both have are the service's.
  expect((await run(["help"], undefined, beside)).out).toStartWith("Usage: daychaind <command>")
  expect((await run(["status", "--json"])).json()).toMatchObject({ ok: false, code: 5, error: { next: "daychain up starts it." } })
  // The service starts this same program for the engine of each project, and gives it its keys first.
  expect((await run(["engine"])).err).toContain("before it gave the keys")
  try {
    const up = await run(["up"])
    // A copy, because Bun puts the matcher where the words were.
    expect({ ...up }).toMatchObject({ code: 0, err: "", out: expect.stringContaining(`http://127.0.0.1:${port}`) })
    // How to get in is said, and what gets one in is not.
    expect(up.out).toContain("pbcopy < ~/state/desktop.token")
    expect(up.out.includes(readFileSync(join(state, "desktop.token"), "utf8").trim())).toBe(false)
    expect(await (await fetch(`http://127.0.0.1:${port}/`)).text()).toContain("<title>Daychain")
    expect((await run(["status", "--json"])).json()).toMatchObject({ ok: true, command: "factory:status", code: 0, factory: "home", data: { waiting: [] } })
    expect((await run(["goal", "x", "--json"])).json()).toMatchObject({ ok: false, command: "goals:create", code: 2, error: { message: "This factory has no project yet." } })
    const hello = `${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "x", version: "1" } } })}\n`
    expect(JSON.parse((await run(["mcp", "--as", "x"], hello)).out)).toMatchObject({ id: 1, result: { serverInfo: expect.any(Object) } })
    expect((await run(["connect", "--print", "--json"])).json().data.server).toBeDefined()
  } finally { expect((await run(["down", "--now"])).code).toBe(0) }
  expect((await run(["status"])).code).toBe(5)
}, 60_000)
async function freePort(): Promise<number> { const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() }), { port } = probe; await probe.stop(true); return port! }
