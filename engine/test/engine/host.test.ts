// One engine put together from an approved factory, and the program that runs it.
// No model is asked and no computer is made here.

import { afterEach, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { apply, approve, look, setUp, withdraw } from "../../../factory/src/index"
import { exitCodeOf } from "../../bin/engine"
import type { Computer, EngineSnapshot, HarnessProvider } from "../../src/contract"
import { type Approved, commandsOf, type Host, openHost, secretsIn } from "../../src/host"
import { crewOf } from "../context/helpers"
import { bench, type Bench } from "../git/helpers"
import { profileFor, START } from "./support"

const ends: (() => unknown)[] = []
afterEach(async () => { for (const end of ends.splice(0).reverse()) await end() })
const folder = (): string => { const made = realpathSync(mkdtempSync(join(tmpdir(), "dc-host-"))); ends.push(() => rmSync(made, { recursive: true, force: true })); return made }

let asked = 0
const idle: HarnessProvider = { id: "scripted", probe: async () => { asked++; return { ok: false, reason: "Nobody signed in.", version: "", steer: false, metered: false, toolsOff: false } }, start: () => { throw new Error("never") } }
const approvedOn = (at: Bench, over: Partial<Approved> = {}): Approved => ({
  digest: "sha256:one", tree: "inside", manner: "", crew: crewOf().seats, budgets: { goalUsd: 7 },
  projects: [{ id: "acme/greeter", path: at.repo, profile: profileFor(at.repo), untested: ["**/*.md"] }], ...over,
})
const project = (): Bench => { const at = bench(START); ends.push(() => at.close()); return at }
async function open(at: Bench, over: Partial<Parameters<typeof openHost>[0]> = {}): Promise<Host & { ask(path: string): Promise<any> }> {
  const state = join(folder(), "engine"), socket = join(state, "engine.sock")
  const host = await openHost({ factory: approvedOn(at), tree: join(at.repo, ".daychain"), state, socket, home: folder(), env: { PATH: process.env.PATH }, room: { computersMb: 512, pool: "test-host" }, harnesses: () => [idle], ...over })
  ends.push(() => host.stop())
  return { ...host, ask: async path => (await fetch(`http://engine${path}`, { unix: over.socket ?? socket })).json() }
}

test("an engine starts from an approved factory, answers on a private socket and stops cleanly", async () => {
  const at = project(), home = folder(), state = join(home, "engine"), host = await open(at, { state, socket: join(state, "engine.sock"), zone: "Asia/Tokyo" })
  const seen: EngineSnapshot = await host.ask("/snapshot")
  expect(seen).toMatchObject({ name: "Greeter", working: 0, spend: { cap: 20 } })
  expect([statSync(state).mode & 0o777, statSync(join(state, "engine.sock")).mode & 0o777]).toEqual([0o700, 0o600])
  expect([host.engine.read.setting("zone"), host.engine.read.setting("factory")]).toEqual(["Asia/Tokyo", "sha256:one"])
  const made = await fetch("http://engine/actions", { unix: join(state, "engine.sock"), method: "POST", body: JSON.stringify({ actor: "person:ana", action: { kind: "goal.create", title: "Greet", body: "", origin: null } }) }).then(answer => answer.json()) as { id: string }
  expect(host.engine.read.goal(made.id)!.budgetUsd).toBe(7)
  await host.stop()
  expect(existsSync(join(state, "engine.sock"))).toBe(false)
}, 20_000)

test("it starts on hold: no program is looked at until the hold is gone, and one of its own stays apart from it", async () => {
  const at = project(), holds = folder()
  writeFileSync(join(holds, "restored"), "")
  asked = 0
  const host = await open(at, { holds }), reasons = async () => (await host.ask("/snapshot") as EngineSnapshot).holds.map(item => item.reason)
  await Bun.sleep(300)
  expect([asked, await reasons()]).toEqual([0, ["restored"]])
  host.hold("The factory was changed.")
  expect(await reasons()).toEqual(["restored", "update"])
  expect((await host.engine.run({ kind: "resume", lifts: ["restored"] }, "person:ana")).ok).toBe(true)
  expect([existsSync(join(holds, "restored")), await reasons(), asked]).toEqual([false, ["update"], 0])
  host.hold(null)
  for (let i = 0; i < 100 && !asked; i++) await Bun.sleep(50)
  expect([asked > 0, await reasons()]).toEqual([true, ["credentials"]])
}, 20_000)

test("what stands in the way is said plainly, and the exit code tells whether trying again can help", async () => {
  const at = project(), code = async (over: Partial<Parameters<typeof openHost>[0]>): Promise<[number, string]> => { try { await open(at, over); return [0, ""] } catch (error) { return [exitCodeOf(error), (error as Error).message] } }
  const with_ = (over: Partial<Approved["projects"][number]>) => ({ factory: approvedOn(at, { projects: [{ ...approvedOn(at).projects[0]!, ...over }] }) }), { recipe, ...rest } = profileFor(at.repo)
  for (const [over, says] of [
    [with_({ path: null }), "Nobody has said yet where acme/greeter is"], [with_({ path: "/nowhere/at/all" }), "does not exist"], [{ project: "acme/other" }, "has no project acme/other"],
    [{ factory: approvedOn(at, { projects: [approvedOn(at).projects[0]!, { ...approvedOn(at).projects[0]!, id: "acme/second" }] }) }, "Say which with --project: acme/greeter, acme/second"],
    [with_({ profile: { ...rest, recipe: { ...recipe, limits: { ...recipe.limits, memoryMb: 2048 } } } }), "needs 2048 MB of memory, and all computers together may use 512 MB"],
    [with_({ profile: { ...rest, recipe: { ...recipe, secrets: ["SHOP_KEY"] } } }), "needs SHOP_KEY to be tried out, and nobody gave it"],
    [{ factory: approvedOn(at, { tree: "separate" }), tree: at.repo }, "is where this factory itself is written down"],
  ] as [Partial<Parameters<typeof openHost>[0]>, string][]) expect(await code(over)).toEqual([78, expect.stringContaining(says)])
  await open(at)
  expect(await code({})).toEqual([75, expect.stringContaining("already works on this repository")])
}, 30_000)

test("secrets come from the folder of the service first, and only under a plain name", () => {
  const given = folder(), secret = secretsIn({ CREDENTIALS_DIRECTORY: given, HOUSE_KEY: "from outside", OTHER: "other" })
  writeFileSync(join(given, "secrets_HOUSE_KEY"), "from the folder\n")
  expect(["HOUSE_KEY", "OTHER", "NONE", "../secrets_HOUSE_KEY", ""].map(secret)).toEqual(["from the folder", "other", null, null, null])
})

test("a command-line product is used by the names its package gives its commands", async () => {
  const commands = (files: Record<string, string>) => commandsOf({ recipe: { workdir: "/work" }, readFile: async (path: string) => { const text = files[path.slice("/work/".length)]; if (text === undefined) throw new Error("no file"); return new TextEncoder().encode(text) } } as unknown as Computer)
  expect(await commands({ "package.json": '{ "name": "@acme/todo", "bin": "bin/todo.js" }', "bin/todo.js": "#!/usr/bin/env node\nrun()" })).toEqual({ todo: ["/usr/bin/env", "node", "/work/bin/todo.js"] })
  expect(await commands({ "package.json": '{ "bin": { "one": "one", "../x": "x", "two": "../two" } }', one: "binary" })).toEqual({ one: ["/work/one"] })
  for (const text of ["null", "[]", "{ broken", '{ "bin": 3 }']) expect(await commands({ "package.json": text })).toEqual({})
  expect(await commands({})).toEqual({})
})

// ── The program ──────────────────────────────────────────────────────────────

const program = join(import.meta.dir, "../../bin/engine.ts")
const start = (args: string[], env: Record<string, string> = {}) => {
  const child = Bun.spawn([process.execPath, program, ...args], { env: { PATH: process.env.PATH!, HOME: folder(), DAYCHAIN_PI: "/nowhere/pi", ...env }, stdout: "pipe", stderr: "pipe" })
  ends.push(async () => { child.kill("SIGKILL"); await child.exited })
  return { child, said: new Response(child.stdout).text(), complaint: new Response(child.stderr).text() }
}

describe("the program", () => {
  test("says in one go what is wrong with how it was started", async () => {
    const empty = folder(), written = folder()
    writeFileSync(join(written, "factory.yaml"), "name: [")
    for (const [args, says] of [[[], "Usage"], [[empty], "There is no factory.yaml"], [[empty, "--nonsense"], "--nonsense"], [[written, "--zone", "Mars/Base"], "not a time zone"], [[written, "--computers-mb", "lots"], "whole number"], [[written], "cannot be used as it is"]] as [string[], string][]) {
      const run = start([...args, "--home", folder()])
      expect([args.slice(1), await run.child.exited, await run.complaint]).toEqual([args.slice(1), 78, expect.stringContaining(says)])
    }
  }, 60_000)

  test("runs an approved factory, holds still when the yes is taken back, and ends on a signal", async () => {
    const at = project(), home = folder(), where = { tree: join(at.repo, ".daychain"), home }, state = join(home, "e"), socket = join(state, "s")
    mkdirSync(home, { recursive: true })
    const must = <T>(result: { ok: true; value: T } | { ok: false; problems: unknown }): T => { if (!result.ok) throw new Error(JSON.stringify(result.problems)); return result.value }
    const found = must(await look(at.repo, { check: "true", image: "node:26.15.0-bookworm-slim" })), choice = (model: string) => ({ harness: "pi", provider: "house", model, effort: "" })
    const args = [where.tree, "--home", home, "--state", state, "--socket", socket, "--computers-mb", "4096", "--pool", "test-host"]
    // Without a key nothing is asked of any model.
    const change = must(await setUp(where, found, { name: "Greeter", about: "", preset: "balanced", dayUsd: 3, maker: choice("one"), judge: choice("two"), providers: { house: { speaks: "openai", url: "http://127.0.0.1:9/v1", key: "HOUSE_KEY" } }, starter: null }))
    const applied = must(await apply(where, change))
    if (applied.state === "waiting") {
      const early = start(args)
      expect([await early.child.exited, await early.complaint]).toEqual([78, expect.stringContaining("Nobody has said yes")])
      must(await approve(where, { digest: applied.toApprove!, by: "person:ana", via: "terminal" }))
    }
    const run = start(args), snapshot = async (): Promise<EngineSnapshot | null> => fetch("http://engine/snapshot", { unix: socket }).then(answer => answer.json() as Promise<EngineSnapshot>, () => null)
    const until = async (reason: string) => { for (let i = 0; i < 150; i++) { const now = await snapshot(); if (now?.holds.some(item => item.why.includes(reason))) return now; await Bun.sleep(100) }; throw new Error(`Never: ${reason}. ${JSON.stringify((await snapshot())?.holds)}`) }
    expect((await until("/nowhere/pi is not installed")).name).toBe("Greeter")
    await withdraw(where)
    expect((await until("No factory is approved any more")).holds.map(item => item.reason)).toEqual(["update", "credentials"])
    run.child.kill("SIGTERM")
    expect(await run.child.exited).toBe(0)
    expect(existsSync(socket)).toBe(false)
    expect(await run.said).toContain("Stopped.")
  }, 60_000)
})
