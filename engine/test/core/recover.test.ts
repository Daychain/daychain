import { afterAll, expect, test } from "bun:test"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createJournal, EngineBusy, HEARTBEAT_MS, leaseName, LeaseLost, nextWork, recover, type Lease, type Result } from "../../src/core"
import { patchOf, PERSON, profileOf, routeOf, spec, T0, validation, world, type World } from "./helpers"

const folder = mkdtempSync(join(tmpdir(), "recover-"))
afterAll(() => rmSync(folder, { recursive: true }))

class Crash extends Error {}

/** What outlives the engine: the branch, the computers, and a count of what was done. */
const OWNER = "engine-1"

type Outside = { commits: { task: string; attempt: number; commit: string }[]; computers: Set<string>; sessions: number; validations: number }
const outside = (): Outside => ({ commits: [], computers: new Set(), sessions: 0, validations: 0 })
const profile = profileOf("autonomy: { plan: auto, change: auto, merge: auto }\npaths: { sensitive: [src/b.ts] }\nlimits: { slots: 3, scopeGrowth: 5 }")

const recovery = (w: World, out: Outside) => recover({
  store: w.store, flow: w.flow, journal: w.journal, owner: OWNER, alive: () => false,
  landed: async (task, attempt) => out.commits.find(item => item.task === task && item.attempt === attempt)?.commit ?? null,
  sweep: async live => { for (const name of out.computers) if (!live.has(name)) out.computers.delete(name) },
})

/** Runs one goal from draft to done with pretend agents. `point` is called between every two steps and may end the process there. */
async function runEngine(w: World, out: Outside, goal: string, point: () => void): Promise<void> {
  const session = (lease: Lease): void => {
    w.journal.intent(lease, "session"); point()
    out.sessions++
    if (lease.attempt) w.store.spend(lease.attempt, { fresh: 10, cached: 0, output: 1, usd: 0.01, billing: "metered" })
    point(); w.journal.done(lease, "session"); point()
  }
  const work = async (lease: Lease): Promise<Result> => {
    const task = lease.task ? w.store.task(lease.task)! : null
    switch (lease.stage) {
      case "plan": {
        session(lease)
        if (!w.store.contract(goal)) { w.freeze(goal, ["VAL-1", "VAL-2"]); point() }
        const first = await w.add(goal, { testPaths: ["test/a.ts"] }); point()
        await w.add(goal, { title: "Second", fulfils: ["VAL-2"], paths: ["src/b.ts"], depends: [first.id!] }); point()
        return { kind: "ok" }
      }
      case "tests": case "code": {
        w.journal.intent(lease, "prepare"); point()
        out.computers.add(leaseName(OWNER, lease)); point()
        w.journal.done(lease, "prepare"); point()
        session(lease)
        w.journal.intent(lease, "collect"); point()
        out.computers.delete(leaseName(OWNER, lease)); point()
        return { kind: "ok", patch: patchOf(lease.stage === "tests" ? task!.spec.testPaths : task!.spec.paths), base: "c0" }
      }
      case "check": w.journal.intent(lease, "check"); point(); return { kind: "ok", base: "c0" }
      case "review": case "sign": session(lease); return { kind: "ok" }
      case "merge": {
        w.journal.intent(lease, "gate"); point(); w.journal.done(lease, "gate"); point()
        const attempt = w.store.change(lease.task!, "code")!.attempt, commit = `commit-${out.commits.length + 1}`
        w.journal.intent(lease, "land", { expected: out.commits.at(-1)?.commit ?? "base" }); point()
        out.commits.push({ task: lease.task!, attempt, commit }); point()
        return { kind: "ok", commit }
      }
      default: {
        session(lease)
        // The first look at the product finds one fault, so a repair runs through everything too.
        const result = validation({ "VAL-1": out.validations++ ? "pass" : "fail", "VAL-2": "pass" })
        return { kind: "ok", run: result }
      }
    }
  }
  for (let round = 0; w.store.goal(goal)!.state !== "done"; round++) {
    if (round > 60) throw new Error(`Stuck: ${JSON.stringify([w.store.goal(goal), w.store.tasks()])}`)
    const next = nextWork({ store: w.store, flow: w.flow, profile: w.profile, now: w.clock.now, freeMb: 100_000, choose: () => routeOf() })
    if (!next.start.length) { w.clock.now += 60_000; continue }
    const leases: Lease[] = []
    for (const start of next.start) { leases.push(w.journal.begin(start)); point() }
    for (const lease of leases) { w.journal.settle(lease, await work(lease)); point() }
  }
}

const verify = (w: World, out: Outside, goal: string): void => {
  const tasks = w.store.tasks(goal).filter(task => task.status !== "canceled")
  expect(tasks.map(task => [task.spec.title, task.status])).toEqual([["Add a list", "done"], ["Second", "done"], ["Repair: Title of VAL-1", "done"]])
  // Each task is on the branch exactly once, and the record names that commit.
  expect(out.commits.map(item => item.task).sort()).toEqual(tasks.map(task => task.id).sort())
  for (const task of tasks) expect(out.commits.find(item => item.task === task.id)!.commit).toBe(task.commit!)
  expect([w.store.leases().length, w.store.running().length, out.computers.size, w.store.questions().length]).toEqual([0, 0, 0, 0])
  for (const attempt of w.store.attempts(0)) expect(attempt.ended).not.toBeNull()
  // Every session that ran is paid for, also the ones that were lost.
  expect(w.store.spentTotal()).toBeCloseTo(out.sessions * 0.01, 1)
}

async function runWithCrashes(name: string, crashes: number[]): Promise<{ points: number; sessions: number; lost: number }> {
  const file = join(folder, `${name}.db`), out = outside(), clock = { now: T0 }
  let points = 0, w = world({ file, profile, clock })
  const goal = (await w.kernel.run({ kind: "goal.create", title: "A list", body: "", budgetUsd: 50, origin: null }, PERSON)).id!
  for (let boot = 1; ; boot++) {
    let here = 0
    const at = crashes[boot - 1]
    try { await runEngine(w, out, goal, () => { points++; if (++here === at) throw new Crash() }); break } catch (error) {
      if (!(error instanceof Crash)) throw error
    }
    w.store.close()
    clock.now += 1000
    w = world({ file, profile, clock, boot: `boot-${boot + 1}` })
    await recovery(w, out)
    expect(w.store.leases()).toEqual([])
    expect(w.store.running()).toEqual([])
    // A second look finds nothing left to do.
    expect(await recovery(w, out)).toEqual({ again: [], merged: [], unsure: [], leftovers: null })
  }
  verify(w, out, goal)
  const lost = w.store.attempts(0).filter(attempt => attempt.outcome === "infra").length
  w.store.close()
  return { points, sessions: out.sessions, lost }
}

const whole = await runWithCrashes("whole", [])

test("a kill between any two steps loses no work and repeats no merge", async () => {
  expect(whole.points).toBeGreaterThan(100)
  for (let at = 1; at <= whole.points; at++) {
    const result = await runWithCrashes(`at-${at}`, [at])
    // Only sessions that were running at that moment run again: at most one per slot.
    expect(result.sessions - whole.sessions).toBeLessThanOrEqual(1)
    expect(result.lost).toBeLessThanOrEqual(3)
  }
}, 60_000)

test("several kills in a row still end well", async () => {
  for (let seed = 1; seed <= 25; seed++) await runWithCrashes(`many-${seed}`, [(seed * 37) % 60 + 1, (seed * 17) % 40 + 1, (seed * 7) % 30 + 1, (seed * 3) % 20 + 1])
}, 60_000)

test("work that keeps ending with the engine waits longer each time instead of taking it down in a loop", async () => {
  const file = join(folder, "loop.db"), clock = { now: T0 }
  let w = world({ file, clock })
  const { tasks: [task] } = await w.running(), waits: (number | null)[] = []
  for (let boot = 2; boot < 6; boot++) {
    w.journal.begin(w.start(task!))
    w.store.close()
    w = world({ file, clock, boot: `boot-${boot}` })
    await recovery(w, outside())
    const held = w.store.task(task!)!.held
    waits.push(held && (held.retryAt - clock.now) / 1000)
    clock.now = held?.retryAt ?? clock.now
  }
  expect(waits).toEqual([null, 60, 120, 240])
  w.store.close()
})

test("a session that was cut off before it could say what it cost counts as what was set aside for it, once", async () => {
  const file = join(folder, "unpaid.db"), clock = { now: T0 }
  let w = world({ file, clock })
  const { tasks } = await w.running([{}, { paths: ["src/b.ts"] }, { paths: ["src/c.ts"] }])
  const [silent, paid, idle] = tasks.map(task => w.journal.begin({ ...w.start(task), reserveUsd: 0.5 }))
  for (const lease of [silent!, paid!]) w.store.allow(lease.id, 2)
  w.store.spend(silent!.attempt!, { fresh: 900, cached: 0, output: 9, usd: 0, billing: "metered" })
  w.store.spend(paid!.attempt!, { fresh: 900, cached: 0, output: 9, usd: 0.2, billing: "metered" })
  w.store.close()
  w = world({ file, clock, boot: "boot-2" })
  await recovery(w, outside())
  await recovery(w, outside())
  expect([silent, paid, idle].map(lease => w.store.spentBy(lease!.attempt!))).toEqual([0.5, 0.2, 0])
  w.store.close()
})

test("the merge itself is asked about by the commit it wrote down", async () => {
  const file = join(folder, "intended.db"), clock = { now: T0 }
  let w = world({ file, clock })
  const { tasks: [task] } = await w.running()
  w.until(task!, "merge")
  const lease = w.journal.begin(w.start(task!))
  w.journal.intent(lease, "land")
  w.journal.note(lease, "land", { commit: "c-77" })
  w.store.close()
  w = world({ file, clock, boot: "boot-2" })
  const asked: (string | null)[] = []
  await recover({ store: w.store, flow: w.flow, journal: w.journal, owner: OWNER, alive: () => false, sweep: async () => [], landed: async (_task, _attempt, commit) => { asked.push(commit); return commit } })
  expect(asked).toEqual(["c-77"])
  expect(w.store.task(task!)).toMatchObject({ status: "done", commit: "c-77" })
  w.store.close()
})

test("while the repository cannot say whether a merge happened, it is not repeated and other work continues", async () => {
  const file = join(folder, "unsure.db"), clock = { now: T0 }
  let w = world({ file, clock })
  const { tasks } = await w.running([{}, { paths: ["src/b.ts"] }]), task = tasks[0]!
  w.until(task, "merge")
  w.journal.intent(w.journal.begin(w.start(task)), "land")
  w.store.close()
  w = world({ file, clock, boot: "boot-2" })
  const deps = { store: w.store, flow: w.flow, journal: w.journal, owner: OWNER, alive: () => false, sweep: async () => [] }
  const first = await recover({ ...deps, landed: async () => { throw new Error("the disk is not mounted") } })
  expect(first.unsure).toEqual([{ task, why: "Checking whether the last merge went through: the disk is not mounted" }])
  // The old lease belongs to the engine that died. Nobody can settle it by guessing.
  expect(() => w.journal.settle(w.store.leaseOf(task)!, { kind: "infra", detail: "", cause: "model" })).toThrow(LeaseLost)
  const next = nextWork({ store: w.store, flow: w.flow, profile: w.profile, now: clock.now, freeMb: 100_000, choose: () => routeOf() })
  expect(next.start.map(start => start.task)).toEqual([tasks[1]!])
  expect((await recover({ ...deps, landed: async () => "abc" })).merged).toEqual([{ task, commit: "abc" }])
  expect(w.store.task(task)).toMatchObject({ status: "done", commit: "abc" })
  w.store.close()
})

test("a sweep takes only what this engine left behind", async () => {
  const w = world(), { tasks: [task] } = await w.running([{}])
  const live = leaseName(OWNER, w.journal.begin(w.start(task!)))
  const computers = new Set([live, `${OWNER}.lease-99`, "engine-2.lease-1", "engine-11.lease-1", "somebody-else"])
  // Works the way a driver does: it removes every computer whose lease is not in the set.
  await recover({ store: w.store, flow: w.flow, journal: w.journal, owner: OWNER, alive: () => false, landed: async () => null, sweep: async alive => { for (const name of computers) if (!alive.has(name)) computers.delete(name) } })
  expect([...computers]).toEqual([live, "engine-2.lease-1", "engine-11.lease-1", "somebody-else"])
})

test("a session without a lease of its own is closed after a restart", async () => {
  const w = world(), { goal, tasks: [task] } = await w.running([{}])
  const stray = w.store.addAttempt({ goal, task: task!, stage: "review", role: "reviewer", seat: "reviewer-1", route: routeOf() })
  const held = w.journal.begin(w.start(task!)).attempt!
  await recovery(w, outside())
  expect(w.store.attempt(stray)!.outcome).toBe("infra")
  expect(w.store.attempt(held)!.outcome).toBe("running")
})

test("computers that cannot be cleaned up do not stop the engine", async () => {
  const w = world()
  expect((await recover({ store: w.store, flow: w.flow, journal: w.journal, owner: OWNER, alive: () => false, landed: async () => null, sweep: async () => { throw new Error("Docker is not running") } })).leftovers).toBe("Docker is not running")
})

test("a process that is really killed inside a transaction leaves a record that can be trusted", async () => {
  const file = join(folder, "killed.db"), branch = join(folder, "branch")
  writeFileSync(branch, "")
  const child = Bun.spawn([process.execPath, join(import.meta.dir, "killed.ts"), file, branch], { stdout: "ignore", stderr: "pipe" })
  await child.exited
  expect([child.signalCode, await new Response(child.stderr).text()]).toEqual(["SIGKILL", ""])
  const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true } catch { return false } }
  const w = world({ file })
  // helpers.world() took over already; what counts is that the lease is still open and the task not merged.
  expect(w.store.task("T1")).toMatchObject({ stage: "merge", status: "in_review", commit: null })
  const landed = async (task: string, attempt: number): Promise<string | null> => readFileSync(branch, "utf8").split("\n").map(line => line.split(" ")).find(([t, a]) => t === task && Number(a) === attempt)?.[2] ?? null
  expect((await recover({ store: w.store, flow: w.flow, journal: w.journal, owner: OWNER, alive, landed, sweep: async () => [] })).merged).toEqual([{ task: "T1", commit: "commit-1" }])
  expect(w.store.task("T1")).toMatchObject({ status: "done", commit: "commit-1" })
  w.store.close()
})

test("two engines never write to one project", async () => {
  const w = world(), { tasks: [task] } = await w.running(), lease = w.journal.begin(w.start(task!))
  const other = createJournal({ store: w.store, flow: w.flow, boot: "boot-2", pid: 2, now: w.now })
  expect(() => other.takeOver(() => true)).toThrow(EngineBusy)
  expect(() => other.takeOver(() => true)).toThrow("process 1")
  expect(() => other.beat()).toThrow(LeaseLost)
  // A process that is gone is replaced at once, one that hangs after three missed heartbeats.
  w.clock.now += 2 * HEARTBEAT_MS
  w.journal.beat()
  w.clock.now += 3 * HEARTBEAT_MS - 1
  expect(() => other.takeOver(() => true)).toThrow(EngineBusy)
  w.clock.now += 1
  other.takeOver(() => true)
  // The first one wakes up again and finds that nothing it holds counts any more.
  expect(() => w.journal.beat()).toThrow(LeaseLost)
  expect(() => w.journal.intent(lease, "session")).toThrow(LeaseLost)
  expect(() => w.journal.settle(lease, { kind: "ok", patch: patchOf(["src/list.ts"]), base: "c0" })).toThrow(LeaseLost)
  expect(w.journal.holds(lease)).toBe(false)
  expect(() => w.journal.begin(w.start(task!))).toThrow(LeaseLost)
  expect(w.store.task(task!)!.stage).toBe("code")
})

test("half a plan from a killed planner is not built twice", async () => {
  const w = world(), goal = await w.goal(["VAL-1", "VAL-2"])
  w.journal.begin({ goal, task: null, stage: "plan", role: "planner", route: routeOf(), reserveUsd: 0, writes: [] })
  await w.add(goal, spec())
  const next = createJournal({ store: w.store, flow: w.flow, boot: "boot-2", pid: 2, now: w.now })
  await recover({ store: w.store, flow: w.flow, journal: next, owner: OWNER, alive: () => false, landed: async () => null, sweep: async () => [] })
  expect(w.store.tasks(goal).map(task => task.status)).toEqual(["canceled"])
  expect(w.store.contract(goal)!.version).toBe(1)
})
