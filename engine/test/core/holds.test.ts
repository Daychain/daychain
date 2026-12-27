import { afterEach, expect, test } from "bun:test"
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { HoldReason } from "../../src/contract"
import { createJournal, HEARTBEAT_MS, MERGED, nextWork, snapshot } from "../../src/core"
import { hold, nothingOutside, outsideHolds } from "../../src/core/holds"
import { BOSS, patchOf, PERSON, profileOf, routeOf, world, type World } from "./helpers"

const folders: string[] = []
afterEach(() => { for (const folder of folders.splice(0)) { chmodSync(folder, 0o700); rmSync(folder, { recursive: true, force: true }) } })
const holdsFolder = (...names: string[]): string => { const folder = mkdtempSync(join(tmpdir(), "daychain-holds-")); folders.push(folder); for (const name of names) writeFileSync(join(folder, name), ""); return folder }

const seen = (w: World, outside = nothingOutside) => snapshot(w.store, w.flow, w.profile, false, outside)
const reasons = (w: World, outside = nothingOutside): HoldReason[] => seen(w, outside).holds.map(item => item.reason)
const started = (w: World, outside = nothingOutside) => nextWork({ store: w.store, flow: w.flow, profile: w.profile, now: w.now(), freeMb: 8192, choose: () => routeOf(), outside }).start

// ── From outside ─────────────────────────────────────────────────────────────

test("a file in the folder holds everything back, whatever its name, and also a folder that cannot be read", async () => {
  const w = world()
  await w.running()
  expect(started(w)).toHaveLength(1)
  for (const [names, found] of [[[], []], [["update"], ["update"]], [["restored"], ["restored"]], [["moved"], ["moved"]], [["something-newer"], ["update"]], [["update", "restored"], ["restored", "update"]]] as [string[], HoldReason[]][]) {
    const outside = outsideHolds(holdsFolder(...names))
    expect([names, reasons(w, outside), started(w, outside).length]).toEqual([names, found, found.length ? 0 : 1])
  }
  expect(seen(w, outsideHolds(holdsFolder("something-newer"))).holds[0]!.why).toContain("something-newer")
  expect(reasons(w, outsideHolds(join(holdsFolder(), "never-made")))).toEqual([])
  const closed = holdsFolder()
  chmodSync(closed, 0)
  expect(reasons(w, outsideHolds(closed))).toEqual(["update"])
})

test("a person lifts what was put back, never an update or a move, and the file of an update stays", async () => {
  const folder = holdsFolder("update", "restored"), w = world({ outside: outsideHolds(folder) })
  await w.running()
  for (const lifts of [["update"], ["restored", "update"], ["moved"], ["nonsense"], "restored", [], ["person"]]) expect([lifts, (await w.kernel.run({ kind: "resume", lifts: lifts as HoldReason[] }, PERSON)).ok]).toEqual([lifts, false])
  expect((await w.kernel.run({ kind: "resume", lifts: ["restored"] }, BOSS)).ok).toBe(false)
  expect(existsSync(join(folder, "restored"))).toBe(true)
  const done = await w.kernel.run({ kind: "resume", lifts: ["restored"] }, PERSON)
  expect([done.ok, existsSync(join(folder, "restored")), existsSync(join(folder, "update"))]).toEqual([true, false, true])
  expect(done.note).toContain("being updated")
  expect(w.store.events(0).at(-1)).toMatchObject({ text: `Resumed by ${PERSON}, who lifted: restored` })
  expect(started(w, outsideHolds(folder))).toEqual([])
})

// ── Each for itself ──────────────────────────────────────────────────────────

test("a person's pause outlives everything that ends something else", async () => {
  const w = world()
  await w.running()
  await w.kernel.run({ kind: "pause" }, PERSON)
  w.kernel.halt("credentials", "No key."); w.kernel.halt("environment", "No Docker.")
  expect(reasons(w)).toEqual(["person", "credentials", "environment"])
  w.kernel.recovered("credentials"); w.kernel.recovered("environment")
  w.clock.now += 3 * 86_400_000
  await w.kernel.run({ kind: "cap.set", dayUsd: 100 }, PERSON)
  expect(reasons(w)).toEqual(["person"])
  expect(started(w)).toEqual([])
  expect((await w.kernel.run({ kind: "resume" }, BOSS)).ok).toBe(false)
  expect(reasons(w)).toEqual(["person"])
})

test("resuming lifts what a person can lift and nothing that has to end by itself", async () => {
  const w = world()
  await w.running()
  await w.kernel.run({ kind: "pause" }, PERSON)
  w.kernel.halt("credentials", "No key.")
  const done = await w.kernel.run({ kind: "resume" }, PERSON)
  expect(done).toMatchObject({ ok: true })
  expect(done.note).toContain("work still waits. No key.")
  expect(reasons(w)).toEqual(["credentials"])
  w.kernel.recovered("credentials")
  expect([reasons(w), started(w).length]).toEqual([[], 1])
})

test("more than one hold for a person is lifted only by naming all of them, exactly as they are now", async () => {
  const w = world()
  await w.running()
  w.store.setSetting(MERGED, "abc")
  await w.kernel.run({ kind: "pause" }, PERSON)
  expect((await w.kernel.run({ kind: "resume", lifts: ["person", "integrity"] }, PERSON)).note).toContain("has changed")
  w.kernel.halt("integrity", "The branch was moved.")
  // Whoever pressed Continue before the second one appeared has not seen it.
  expect((await w.kernel.run({ kind: "resume", lifts: ["person"] }, PERSON)).note).toContain("has changed")
  expect((await w.kernel.run({ kind: "resume" }, PERSON)).note).toContain("More than one thing")
  expect([reasons(w), w.store.setting(MERGED)]).toEqual([["integrity", "person"], "abc"])
  expect((await w.kernel.run({ kind: "resume", lifts: ["person", "integrity"] }, PERSON)).ok).toBe(true)
  expect([reasons(w), w.store.setting(MERGED)]).toEqual([[], null])
})

test("a held factory still says what it does, and steps that run may finish", async () => {
  const w = world(), { tasks: [task] } = await w.running(), lease = w.journal.begin(w.start(task!)), outside = { look: () => [hold("update", "Held.", 5)], lift: () => {} }
  expect(seen(w, outside)).toMatchObject({ state: "paused", working: 1, holds: [{ reason: "update", why: "Held.", since: 5, lifts: "server:update" }] })
  w.journal.settle(lease, { kind: "ok", patch: patchOf(["src/list.ts"]), base: "c0" })
  expect([seen(w, outside).working, w.store.task(task!)!.stage, started(w, outside)]).toEqual([0, "check", []])
})

// ── After a restart ──────────────────────────────────────────────────────────

test("a holder that another process took the number of is not alive, nor one whose heartbeat lies in the future", async () => {
  const w = world(), file = { store: w.store, flow: w.flow, now: w.now }, first = createJournal({ ...file, boot: "one", pid: 7, started: "monday" })
  first.takeOver(() => false)
  const next = createJournal({ ...file, boot: "two", pid: 8, started: "tuesday" }), asked: unknown[] = []
  expect(() => next.takeOver((pid, start) => { asked.push([pid, start]); return true })).toThrow("process 7")
  expect(asked).toEqual([[7, "monday"]])
  next.takeOver((_, start) => start !== "monday")
  // The clock was set back while the machine was off. Without a mark the record cannot be believed.
  createJournal({ ...file, boot: "old", pid: 9 }).takeOver(() => false)
  w.clock.now -= 10 * HEARTBEAT_MS
  createJournal({ ...file, boot: "three", pid: 10, started: "x" }).takeOver(() => true)
  w.clock.now -= 10 * HEARTBEAT_MS
  expect(() => createJournal({ ...file, boot: "four", pid: 11, started: "y" }).takeOver(() => true)).toThrow("process 10")
})

test("the day ends at midnight in the chosen zone, and the choice stays", async () => {
  const folder = holdsFolder(), file = join(folder, "engine.db"), clock = { now: Date.parse("2026-06-15T14:30:00Z") }
  const spent = async (w: World): Promise<number> => w.store.spentToday()
  const w = world({ file, clock, zone: "Asia/Tokyo" }), { goal, tasks } = await w.running(), use = (at: World, usd: number) => at.store.spend(attempt, { fresh: 0, cached: 0, output: 0, usd, billing: "metered" })
  const attempt = w.store.addAttempt({ goal, task: tasks[0]!, stage: "code", role: "coder", seat: "coder-1", route: routeOf() })
  use(w, 3)
  expect(await spent(w)).toBe(3)
  clock.now += 45 * 60_000
  expect(await spent(w)).toBe(0)
  w.store.close()
  const again = world({ file, clock })
  expect(again.store.setting("zone")).toBe("Asia/Tokyo")
  again.store.close()
  const other = world({ file, clock, zone: "UTC" })
  // Another zone never begins a day with an unused limit: what counted a moment ago still does.
  expect([other.store.setting("zone"), await spent(other)]).toEqual(["UTC", 0])
  use(other, 2)
  other.store.close()
  // In Auckland the new day began at noon.
  const moved = world({ file, clock, zone: "Pacific/Auckland" })
  expect(await spent(moved)).toBe(2)
  moved.store.close()
})

// ── What needs a test ────────────────────────────────────────────────────────

const strict = { ...profileOf(), paths: { ...profileOf().paths, untested: ["docs/**", "**/*.md"] } }

test("only the paths that need no test may change without one", async () => {
  const w = world({ profile: strict }), goal = await w.goal()
  const add = (paths: string[], testPaths: string[]) => w.add(goal, { paths, testPaths, ...(testPaths.length ? {} : { fulfils: [], kind: "chore" as const }) })
  expect((await add(["src/a.ts", "README.md"], [])).note).toContain("It changes src/a.ts without tests")
  expect((await add(["src/a.ts"], ["test/a.test.ts"])).ok).toBe(true)
  expect((await add(["README.md", "docs/a.txt"], [])).ok).toBe(true)
  // A factory that says nothing about it keeps leaving this to the planner.
  const loose = world(), other = await loose.goal()
  expect((await loose.add(other, { paths: ["src/a.ts"], testPaths: [], fulfils: [], kind: "chore" })).ok).toBe(true)
})

test("a pattern that reached further than it said is refused by what really changed", async () => {
  const w = world({ profile: strict }), { tasks: [task] } = await w.running([{ paths: ["src/**"], testPaths: [], fulfils: [], kind: "chore" }, { paths: ["lib/b.ts"] }])
  w.step(task!, { kind: "ok", patch: patchOf(["src/readme.md"]), base: "c0" })
  expect(w.store.task(task!)!.stage).toBe("check")
  const other = world({ profile: strict }), { tasks: [bad] } = await other.running([{ paths: ["src/**"], testPaths: [], fulfils: [], kind: "chore" }, { paths: ["lib/b.ts"] }])
  other.step(bad!, { kind: "ok", patch: patchOf(["src/list.ts"]), base: "c0" })
  expect(other.store.task(bad!)).toMatchObject({ stage: "code", tries: 1 })
  expect(other.store.attemptsOf(bad!).at(-1)!.detail).toContain("changed src/list.ts")
})

test("a goal that names no budget gets the factory's", async () => {
  const w = world({ profile: { ...profileOf(), budgets: { ...profileOf().budgets, goalUsd: 7 } } }), create = (more = {}) => w.kernel.run({ kind: "goal.create", title: "A list", body: "", origin: null, ...more }, PERSON)
  expect([w.store.goal((await create()).id!)!.budgetUsd, w.store.goal((await create({ budgetUsd: 3 })).id!)!.budgetUsd]).toEqual([7, 3])
  expect((await world().kernel.run({ kind: "goal.create", title: "A list", body: "", origin: null }, PERSON)).note).toContain("budget above $0")
})
