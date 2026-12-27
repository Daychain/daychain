// What an approved factory brings: its own words for every step, holds from
// outside, its settings, and that no engine works in the factory's own files.

import { afterEach, expect, test } from "bun:test"
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { HarnessProvider, Role } from "../../src/contract"
import { outsideHolds } from "../../src/core/holds"
import { createEngine } from "../../src/engine"
import { crewOf } from "../context/helpers"
import { ANA, GOOD, honestUser, type Seat, world, type World } from "./support"

let w: World | null = null
afterEach(async () => { await w?.close(); w = null })
const ownWords = (seat: Seat): boolean => seat.spec.system.includes(`OUR WORDS FOR THE ${seat.role.toUpperCase()}.`)

test("every step that asks a model is told the factory's words, and the engine's rules stand around them", async () => {
  let refused = false
  w = await world({
    options: { crew: crewOf({ manner: "Speak like a calm neighbour." }) },
    profile: "paths: { sensitive: [src/bye.txt] }",
    cast: {
      // One question to the lead, and a task that needs a rescue, so that everybody has a part.
      async coder(seat) { if (seat.task === "T1" && !refused) await seat.call("ask", { question: "Which wording?" }).catch(() => {}); if (seat.task === "T1" && seat.nth <= 6 && !refused) { await seat.call("finish", { status: "blocked", blockedBecause: "I do not understand it.", handoff: { summary: "Blocked.", done: [], notDone: [], issues: [], files: [], next: "" } }); return }; await GOOD.coder(seat) },
      rescuer: seat => { refused = true; return GOOD.rescuer(seat) },
    },
  })
  expect(await w.ended(await w.goal())).toBe("done")
  const heard = new Map<Role, boolean[]>()
  for (const seat of w.seats) heard.set(seat.role, [...(heard.get(seat.role) ?? []), ownWords(seat)])
  for (const role of ["planner", "tester", "coder", "reviewer", "signer", "rescuer"] as Role[]) expect([role, heard.get(role)?.length ? heard.get(role)!.every(Boolean) : "never asked"]).toEqual([role, true])
  for (const { spec: { system } } of w.seats) {
    expect(system).toContain("Speak like a calm neighbour.")
    expect(system.lastIndexOf("What always holds")).toBeGreaterThan(system.lastIndexOf("OUR WORDS"))
  }
}, 30_000)

test("an engine that is held back from outside asks no model, answers, and goes on when the hold is gone", async () => {
  let looked = 0, folder = ""
  w = await world({ before: state => { folder = join(state, "..", "holds"); mkdirSync(folder); writeFileSync(join(folder, "update"), "") } , options: {
    get outside() { return outsideHolds(folder) },
    get harnesses() { return [{ id: "scripted", probe: async () => { looked++; return { ok: false, reason: "Not asked.", version: "", steer: false, metered: false, toolsOff: false } }, start: () => { throw new Error("never") } } satisfies HarnessProvider] },
  } }).catch(error => { throw error })
  const goal = await w.goal()
  await Bun.sleep(300)
  expect(looked).toBe(0)
  expect(w.engine.snapshot()).toMatchObject({ state: "paused", working: 0, holds: [{ reason: "update" }] })
  expect(w.engine.read.goal(goal)!.state).toBe("draft")
  expect((await w.engine.run({ kind: "resume" }, ANA)).note).toContain("nothing here for a person to lift")
  rmSync(join(folder, "update"))
  await w.until("the programs are looked at", () => looked > 0)
  expect(w.engine.snapshot().holds.map(item => item.reason)).toEqual(["credentials"])
}, 20_000)

test("a limit that a person set counts until the factory itself says another", async () => {
  w = await world({ profile: "budgets: { dayUsd: 10 }" })
  const cap = () => w!.engine.snapshot().spend.cap, change = async (dayUsd: number) => { await w!.engine.stop(); w!.options.profile = { ...w!.options.profile, budgets: { ...w!.options.profile.budgets, dayUsd } }; await w!.again() }
  await w.engine.run({ kind: "cap.set", dayUsd: 4 }, ANA)
  expect(cap()).toBe(4)
  await change(10)
  expect(cap()).toBe(4)
  await change(6)
  expect(cap()).toBe(6)
  expect(w.engine.read.events(0).some(event => event.text.includes("The factory now says $6 a day"))).toBe(true)
}, 20_000)

test("every attempt says under which factory it was made", async () => {
  w = await world({ options: { factory: { digest: "sha256:one", tree: null } } })
  await w.ended(await w.goal())
  expect(new Set(w.engine.read.attempts(0).map(attempt => attempt.factory))).toEqual(new Set(["sha256:one"]))
}, 20_000)

test("no engine works in the repository that holds the factory, nor in one around or inside it", async () => {
  w = await world()
  await w.engine.stop()
  const { repo, dir } = w.bench, state = join(dir, "other"), beside = join(dir, "beside"), linked = join(dir, "linked")
  mkdirSync(join(repo, "factory"), { recursive: true }); mkdirSync(beside)
  w.bench.git("worktree", "add", "-q", linked, "HEAD")
  const start = async (tree: string) => { const engine = createEngine({ ...w!.options, state, factory: { digest: "sha256:one", tree } }); try { await engine.start(); return "started" } catch (error) { return (error as Error).message } finally { await engine.stop() } }
  for (const tree of [repo, join(repo, "factory"), dir, linked]) expect([tree, await start(tree)]).toEqual([tree, expect.stringContaining("is where this factory itself is written down")])
  expect(await start(beside)).toBe("started")
  await w.again()
}, 20_000)

test("a copied state folder is another engine and leaves the computers of the first alone", async () => {
  w = await world()
  await w.ended(await w.goal())
  const name = (engine: World["engine"]) => engine.read.setting("engine.name"), first = name(w.engine), copy = `${w.state}-copy`
  await w.engine.stop()
  expect(existsSync(join(w.state, "engine.db"))).toBe(true)
  cpSync(w.state, copy, { recursive: true })
  const engine = createEngine({ ...w.options, state: copy, userTest: honestUser(join(w.bench.dir, "computers")) })
  await engine.start()
  expect(name(engine)).not.toBe(first)
  await engine.stop()
  await w.again()
  expect(name(w.engine)).toBe(first)
}, 20_000)
