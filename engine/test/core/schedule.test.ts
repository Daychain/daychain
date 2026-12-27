import { expect, test } from "bun:test"
import type { TaskSpec } from "../../src/contract"
import { nextWork, overlaps, reservation, schedule, type GoalRow, type Lease, type ScheduleInput, type Start, type TaskRow } from "../../src/core"
import { patchOf, profileOf, routeOf, spec, T0, world } from "./helpers"

const taskOf = (n: number, over: Partial<TaskRow> = {}, specs: Partial<TaskSpec> = {}): TaskRow => ({
  id: `T${n}`, goal: "G1", spec: spec({ paths: [`f${n}.ts`], testPaths: [], ...specs }), status: "todo", stage: "ready", reason: "", held: null, position: n, commit: null, updated: 0, tries: 0, rescues: 0, parked: false, heldTries: 0, heldWhy: null, heldSame: 0, ...over,
})
const goalOf = (over: Partial<GoalRow & { spentUsd: number }> = {}) => ({ id: "G1", title: "", body: "", state: "running" as const, reason: "", budgetUsd: 1000, by: "system" as const, origin: null, created: 0, planned: 1, closed: false, tries: 0, held: null, heldTries: 0, heldWhy: null, heldSame: 0, spentUsd: 0, ...over })
const leaseOf = (task: string, over: Partial<Lease> = {}): Lease => ({ id: 1, goal: "G1", task, stage: "code", attempt: 1, writes: [], reservedUsd: 0, started: 0, ...over })
const input = (over: Partial<ScheduleInput> = {}): ScheduleInput => ({
  now: T0, goals: [goalOf()], tasks: [], running: [], blocked: new Map(), shared: [], slots: 10, memory: { freeMb: 100_000, perJobMb: 512 }, budget: { capUsd: 1000, spentUsd: 0 }, taskUsd: 1000, spentOn: () => 0,
  roleOf: (_task, stage) => (stage === "check" || stage === "merge" ? null : "coder"), quote: () => ({ route: routeOf(), usd: 1 }), ...over,
})
const started = (over: Partial<ScheduleInput>): (string | null)[] => schedule(input(over)).start.map(start => start.task)
const why = (over: Partial<ScheduleInput>, id: string): string | undefined => schedule(input(over)).waiting.find(item => item.id === id)?.why

test("tests come before code, and work that is further along goes first", () => {
  const tasks = [taskOf(1), taskOf(2, {}, { testPaths: ["t2.ts"] }), taskOf(3, { stage: "code" }), taskOf(4, { stage: "review" }), taskOf(5, { stage: "merge" })]
  expect(schedule(input({ tasks })).start.map(start => [start.task, start.stage])).toEqual([["T5", "merge"], ["T4", "review"], ["T3", "code"], ["T1", "code"], ["T2", "tests"]])
})

test("writers never share a file, readers do, and shared files are free for all", () => {
  const same = { paths: ["src/**"] }
  expect(started({ tasks: [taskOf(1, {}, same), taskOf(2, {}, { paths: ["src/a.ts"] })] })).toEqual(["T1"])
  expect(started({ tasks: [taskOf(1, {}, same), taskOf(2, {}, { testPaths: ["src/a.test.ts"] })] })).toEqual(["T1"])
  expect(started({ tasks: [1, 2, 3].map(n => taskOf(n, { stage: "review" }, same)) })).toEqual(["T1", "T2", "T3"])
  expect(started({ tasks: [taskOf(1, {}, { paths: ["index.ts", "a.ts"] }), taskOf(2, {}, { paths: ["index.ts", "b.ts"] })], shared: ["index.ts"] })).toEqual(["T1", "T2"])
  expect(why({ tasks: [taskOf(2, {}, same)], running: [leaseOf("T1", { writes: ["src/x.ts"] })] }, "T2")).toBe("Waiting for other work on the same files.")
})

test("one merge at a time", () => {
  const tasks = [taskOf(1, { stage: "merge" }), taskOf(2, { stage: "merge" })]
  expect(started({ tasks })).toEqual(["T1"])
  expect(started({ tasks: [tasks[1]!], running: [leaseOf("T1", { stage: "merge" })] })).toEqual([])
})

test("dependencies, holds and blocks each hold only their own task", () => {
  const held = { why: "Gateway down.", retryAt: T0 + 1000, tries: 1 }
  const tasks = [taskOf(1, { held }), taskOf(2), taskOf(3, {}, { depends: ["T2"] }), taskOf(4, {}, { depends: ["T5", "T6"] }), taskOf(5, { status: "done", stage: "merged" }), taskOf(6, { status: "canceled" }), taskOf(7), taskOf(8, {}, { depends: ["T99"] })]
  const o = { tasks, blocked: new Map([["T7", "Set aside."]]) }
  expect(started(o)).toEqual(["T2", "T4"])
  expect([why(o, "T1"), why(o, "T3"), why(o, "T7")]).toEqual(["Gateway down. Trying again within a second.", "Waiting for T2.", "Set aside."])
})

test("a role without a model holds only the tasks that need it", () => {
  const quote: ScheduleInput["quote"] = (_role, _goal, task) => (task?.id === "T1" ? "No model answers for this role right now." : { route: routeOf(), usd: 1 })
  expect(started({ tasks: [taskOf(1), taskOf(2)], quote })).toEqual(["T2"])
  // The task without a model claims no files, or it would hold up others for as long as the model is away.
  expect(started({ tasks: [taskOf(1, {}, { paths: ["src/**"] }), taskOf(2, {}, { paths: ["src/a.ts"] })], quote })).toEqual(["T2"])
})

test("slots and free memory both limit how much runs", () => {
  const tasks = [1, 2, 3, 4].map(n => taskOf(n)), running = [leaseOf("T9")]
  expect(started({ tasks, slots: 2 })).toHaveLength(2)
  expect(started({ tasks, slots: 2, running })).toHaveLength(1)
  expect(started({ tasks, memory: { freeMb: 1024 + 1100, perJobMb: 512 } })).toHaveLength(2)
  // A job that just started has not taken its memory yet.
  expect(started({ tasks, running: [leaseOf("T9", { started: T0 - 1000 })], memory: { freeMb: 1024 + 1100, perJobMb: 512 } })).toHaveLength(1)
  expect(started({ tasks, running, memory: { freeMb: 100, perJobMb: 512 } })).toHaveLength(0)
  expect(started({ tasks, memory: { freeMb: 100, perJobMb: 512 } })).toHaveLength(1)
  expect(why({ tasks, slots: 1 }, "T2")).toBe("Waiting for a free slot.")
  expect(why({ tasks, memory: { freeMb: 1024 + 600, perJobMb: 512 } }, "T2")).toBe("Waiting for free memory.")
})

test("money set aside for running work counts, for the day and for the goal", () => {
  const tasks = [1, 2, 3, 4].map(n => taskOf(n)), running = [leaseOf("T9", { reservedUsd: 5 })]
  expect(started({ tasks, budget: { capUsd: 10, spentUsd: 7.5 } })).toHaveLength(2)
  expect(started({ tasks, running, budget: { capUsd: 10, spentUsd: 3.5 } })).toHaveLength(1)
  expect(started({ tasks, running, goals: [goalOf({ budgetUsd: 10, spentUsd: 3.5 })] })).toHaveLength(1)
  expect(schedule(input({ tasks, goals: [goalOf({ budgetUsd: 10, spentUsd: 9.5 })] }))).toMatchObject({ start: [], short: ["G1"] })
  expect(why({ tasks, budget: { capUsd: 10, spentUsd: 9.5 } }, "T1")).toBe("Too little is left of today's limit for this step.")
  // Checks and merges cost nothing and go on.
  expect(started({ tasks: [taskOf(1, { stage: "check" })], budget: { capUsd: 10, spentUsd: 9.5 } })).toEqual(["T1"])
})

test("with most of the day's money left, every slot fills", () => {
  const tasks = Array.from({ length: 20 }, (_, n) => taskOf(n + 1)), usd = reservation(Array.from({ length: 50 }, (_, n) => (n < 48 ? 0.08 : 2.4)), 5)
  expect(usd).toBe(0.08)
  expect(started({ tasks, slots: 16, budget: { capUsd: 50, spentUsd: 10 }, quote: () => ({ route: routeOf(), usd }) })).toHaveLength(16)
})

test("the reservation is what nine in ten sessions cost, with a floor and never above one task's budget", () => {
  expect(reservation([], 2)).toBe(0.05)
  expect(reservation([0.001, 0.002], 2)).toBe(0.05)
  expect(reservation([0.1, 0.4, 0.2], 2)).toBe(0.4)
  expect(reservation(Array.from({ length: 100 }, (_, n) => (n + 1) / 100), 2)).toBe(0.9)
  expect(reservation([9, 9, 9], 2)).toBe(2)
  expect(reservation([], 0.02)).toBe(0.02)
})

test("later work cannot overtake a task that waits for files or money", () => {
  const wide = taskOf(1, {}, { paths: ["src/**"] })
  expect(started({ tasks: [wide, taskOf(2, {}, { paths: ["src/a.ts"] }), taskOf(3)], running: [leaseOf("T9", { writes: ["src/b.ts"] })] })).toEqual(["T3"])
  const quote: ScheduleInput["quote"] = (_role, _goal, task) => ({ route: routeOf(), usd: task?.id === "T1" ? 5 : 1 })
  expect(started({ tasks: [taskOf(1), taskOf(2)], running: [leaseOf("T9", { reservedUsd: 6 })], budget: { capUsd: 10, spentUsd: 0 }, quote })).toEqual([])
  // Money that is really spent does not come back today, so others may use what is left.
  expect(started({ tasks: [taskOf(1), taskOf(2)], budget: { capUsd: 10, spentUsd: 6 }, quote })).toEqual(["T2"])
})

test("planning and validating start once per goal", () => {
  const goals = [goalOf({ id: "G1", state: "draft" }), goalOf({ id: "G2", state: "contract" }), goalOf({ id: "G3", state: "validating" }), goalOf({ id: "G4", state: "planned" }), goalOf({ id: "G5", state: "draft", held: { why: "x", retryAt: T0 + 1, tries: 1 } })]
  expect(schedule(input({ goals })).start.map(start => [start.goal, start.stage, start.role])).toEqual([["G1", "plan", "planner"], ["G2", "plan", "planner"], ["G3", "validate", "user_tester"]])
  expect(schedule(input({ goals, running: [leaseOf("", { goal: "G1", task: null, stage: "plan" })] })).start.map(start => start.goal)).toEqual(["G2", "G3"])
})

// ── Random worlds ────────────────────────────────────────────────────────────

function random(seed: number) {
  let state = seed
  const next = (n: number): number => (state = (state * 48271) % 2147483647) % n
  return { next, pick: <T>(items: readonly T[]): T => items[next(items.length)]!, chance: (percent: number) => next(100) < percent }
}
const PATHS = ["src/**", "src/a.ts", "src/b.ts", "src/*.ts", "src/x/**", "src/x/y.ts", "lib/{a,b}.ts", "lib/a.ts", "docs/*.md", "docs/a.md", "**/a.ts", "index.ts"]
const WRITES = new Set(["tests", "code", "merge"])

test("in any world: no two writers on one path, never over money, never over slots", () => {
  let starts = 0
  for (let seed = 1; seed <= 1500; seed++) {
    const r = random(seed), some = () => Array.from({ length: 1 + r.next(2) }, () => r.pick(PATHS))
    const tasks = Array.from({ length: 12 }, (_, n) => taskOf(n + 1, { goal: r.pick(["G1", "G2"]), stage: r.pick(["ready", "ready", "tests", "code", "check", "review", "sign", "merge", "rescue"] as const), position: r.next(50) }, { paths: some(), testPaths: r.chance(30) ? ["test/a.ts"] : [], depends: r.chance(20) ? [`T${1 + r.next(12)}`] : [] }))
    const cost = new Map(tasks.map(task => [task.id, r.next(400) / 100])), shared = r.chance(50) ? ["index.ts"] : []
    const world = input({
      tasks, shared, slots: 1 + r.next(8), memory: { freeMb: r.next(8000), perJobMb: 512 }, budget: { capUsd: r.next(20), spentUsd: r.next(10) },
      goals: [goalOf({ id: "G1", budgetUsd: 1 + r.next(15), spentUsd: r.next(8) }), goalOf({ id: "G2", budgetUsd: 1 + r.next(15), spentUsd: r.next(8) })], quote: (_role, _goal, task) => ({ route: routeOf(), usd: cost.get(task!.id)! }),
    })
    // Run several rounds; some work ends in between.
    for (let round = 0; round < 6; round++) {
      const result = schedule({ ...world, now: T0 + round * 61_000 })
      expect(schedule({ ...world, now: T0 + round * 61_000 })).toEqual(result)
      starts += result.start.length
      const running = [...world.running, ...result.start.map((start: Start, n) => ({ ...leaseOf(start.task!), id: round * 100 + n, goal: start.goal, stage: start.stage, writes: start.writes, reservedUsd: start.reserveUsd, started: T0 + round * 61_000 }))]
      expect(running.length).toBeLessThanOrEqual(Math.max(world.slots, world.running.length))
      expect(new Set(running.map(lease => lease.task)).size).toBe(running.length)
      expect(running.filter(lease => lease.stage === "merge").length).toBeLessThanOrEqual(1)
      const writers = running.filter(lease => WRITES.has(lease.stage)).map(lease => { const spec = tasks.find(task => task.id === lease.task)!.spec; return [...spec.paths, ...spec.testPaths].filter(path => !shared.includes(path)) })
      for (let a = 0; a < writers.length; a++) for (let b = 0; b < a; b++) if (writers[a]!.some(x => writers[b]!.some(y => overlaps(x, y)))) throw new Error(`Seed ${seed}: two writers on ${writers[a]} and ${writers[b]}`)
      if (result.start.some(start => start.reserveUsd > 0)) {
        expect(world.budget.spentUsd + running.reduce((sum, lease) => sum + lease.reservedUsd, 0)).toBeLessThanOrEqual(world.budget.capUsd + 1e-9)
        for (const goal of world.goals) if (result.start.some(start => start.goal === goal.id && start.reserveUsd > 0)) expect(goal.spentUsd + running.filter(lease => lease.goal === goal.id).reduce((sum, lease) => sum + lease.reservedUsd, 0)).toBeLessThanOrEqual(goal.budgetUsd + 1e-9)
      }
      expect(new Set([...result.start.map(start => start.task), ...result.waiting.map(item => item.id), ...world.running.map(lease => lease.task)]).size).toBe(tasks.length)
      world.running = running.filter(() => !r.chance(40))
    }
  }
  expect(starts).toBeGreaterThan(5000)
})

test("a ready task is never starved by a stream of new, smaller work", () => {
  for (let seed = 1; seed <= 60; seed++) {
    const r = random(seed), tasks = [taskOf(1, {}, { paths: ["src/x/y.ts"] }), taskOf(2, {}, { paths: ["src/a.ts"] }), taskOf(3, {}, { paths: ["src/**", "lib/**"] })]
    let running: { lease: Lease; until: number }[] = [], begun = -1
    for (let tick = 0; tick < 60 && begun < 0; tick++) {
      // Two new small tasks arrive all the time, on the very files the wide one needs.
      for (let n = 0; n < 2; n++) tasks.push(taskOf(tasks.length + 1, {}, { paths: [r.pick(["src/a.ts", "src/b.ts", "src/x/y.ts", "lib/a.ts"])] }))
      for (const item of running) if (item.until <= tick) tasks.find(task => task.id === item.lease.task)!.status = "done"
      running = running.filter(item => item.until > tick)
      const result = schedule(input({ now: T0 + tick * 61_000, tasks, running: running.map(item => item.lease), slots: 3, budget: { capUsd: 10, spentUsd: 0 }, quote: (_role, _goal, task) => ({ route: routeOf(), usd: task?.id === "T3" ? 8 : 1 }) }))
      for (const start of result.start) { running.push({ lease: leaseOf(start.task!, { writes: start.writes, reservedUsd: start.reserveUsd }), until: tick + 1 + r.next(4) }); if (start.task === "T3") begun = tick }
    }
    expect([seed, begun >= 0 && begun <= 12]).toEqual([seed, true])
  }
})

// ── From the database ────────────────────────────────────────────────────────

test("the next work comes from the store, with reservations from measured costs, and stops with the engine", async () => {
  const w = world({ profile: profileOf("autonomy: { plan: auto, change: auto, merge: ask }\nlimits: { slots: 5 }") }), { goal, tasks } = await w.running([{}, { paths: ["b.ts"] }, { paths: ["c.ts"] }]), [a, b, c] = tasks as [string, string, string]
  const next = () => nextWork({ store: w.store, flow: w.flow, profile: w.profile, now: w.clock.now, freeMb: 100_000, choose: role => (role === "reviewer" ? "No reviewer model answers." : routeOf()) })
  const lease = w.journal.begin(w.start(a))
  w.store.spend(lease.attempt!, { fresh: 0, cached: 0, output: 0, usd: 0.7, billing: "metered" })
  w.journal.settle(lease, { kind: "ok", patch: patchOf(["src/list.ts"]), base: "c0" })
  expect(next().start.map(start => [start.task, start.stage, start.reserveUsd])).toEqual([[a, "check", 0], [b, "code", 0.7], [c, "code", 0.7]])
  w.until(b, "review")
  expect(next().waiting).toContainEqual({ id: b, why: "No reviewer model answers." })
  w.until(c, "merge")
  expect(next().waiting.find(item => item.id === c)!.why).toContain("Waiting for a person to answer")
  for (const start of next().start) w.journal.begin(start)
  await w.kernel.run({ kind: "pause" }, "person:ana")
  expect(next()).toEqual({ start: [], waiting: [], short: [], spent: [], overDay: null })
  expect(w.store.goal(goal)!.state).toBe("running")
})

test("a round over 300 tasks stays well under the tick", async () => {
  const w = world({ profile: profileOf("autonomy: { plan: auto }\nlimits: { scopeGrowth: 1, slots: 8 }") }), goal = await w.goal()
  for (let n = 0; n < 300; n++) w.store.addTask(goal, spec({ paths: [`src/m${n}/**`, `test/m${n}/*.ts`] }))
  await w.kernel.run({ kind: "plan.approve", goal, note: "" }, "person:ana")
  const round = () => { const from = performance.now(), result = nextWork({ store: w.store, flow: w.flow, profile: w.profile, now: w.clock.now, freeMb: 100_000, choose: () => routeOf() }); return { ms: performance.now() - from, starts: result.start.length } }
  round()
  const rounds = [round(), round(), round()]
  expect(rounds[0]!.starts).toBe(8)
  expect(Math.min(...rounds.map(item => item.ms))).toBeLessThan(150)
  console.log(`one round over 300 tasks: ${Math.min(...rounds.map(item => item.ms)).toFixed(1)} ms`)
})

test("a provider that does one thing at a time gets one step, and the others go to other providers", () => {
  const at = (provider: string) => ({ ...routeOf(), pick: { ...routeOf().pick, provider } })
  const quote: ScheduleInput["quote"] = (_role, _goal, task) => (task?.id === "T3" ? { route: at("there"), usd: 1 } : { route: at("here"), usd: 0, slots: 1 })
  const tasks = [taskOf(1), taskOf(2), taskOf(3)]
  expect(started({ tasks, quote })).toEqual(["T1", "T3"])
  expect(why({ tasks, quote }, "T2")).toBe("Waiting for here, which does one thing at a time.")
  expect(started({ tasks, quote, busy: new Map([["here", 1]]) })).toEqual(["T3"])
  expect(why({ tasks, quote: () => ({ route: at("here"), usd: 0, slots: 2 }) }, "T3")).toBe("Waiting for here, which does 2 things at a time.")
  // It keeps its files, so that later work cannot overtake it.
  expect(started({ tasks: [taskOf(2, {}, { paths: ["src/**"] }), taskOf(3, {}, { paths: ["src/a.ts"] })], quote, busy: new Map([["here", 1]]) })).toEqual([])
})

test("a step that takes nothing from the limit in dollars starts when that is used up", () => {
  const quote: ScheduleInput["quote"] = (_role, _goal, task) => ({ route: routeOf(), usd: task?.id === "T1" ? 1 : 0 })
  expect(started({ tasks: [taskOf(1), taskOf(2)], quote, budget: { capUsd: 5, spentUsd: 5 } })).toEqual(["T2"])
})

test("what nobody asked for waits until everything that somebody asked for has its place", () => {
  const goals = [goalOf({ by: "service:improvements" }), goalOf({ id: "G2", by: "person:ana" })], tasks = [taskOf(1, { stage: "merge" }), taskOf(2, { goal: "G2" }), taskOf(3, { goal: "G2", stage: "review" })]
  expect(started({ goals, tasks })).toEqual(["T3", "T2", "T1"])
  expect(started({ goals, tasks, slots: 2 })).toEqual(["T3", "T2"])
  // A goal that was given later as well, and before it has a plan.
  expect(schedule(input({ goals: [goals[0]!, goalOf({ id: "G2", by: "person:ana", state: "draft" })], tasks: [tasks[0]!], slots: 1 })).start.map(start => start.goal)).toEqual(["G2"])
  // With nothing else to do it goes on.
  expect(started({ goals, tasks: [tasks[0]!] })).toEqual(["T1"])
})

test("what the factory makes for itself goes last, once at a time, and keeps to its own money", async () => {
  const own = { goal: "G9", role: "coder" as const }, mine = goalOf({ id: "G9", by: "service:grow", state: "done", budgetUsd: 1 }), asked = [taskOf(1), taskOf(2, { stage: "review" })]
  const starts = (over: Partial<ScheduleInput>) => schedule(input(over)).start.map(start => [start.goal, start.stage])
  expect(starts({ goals: [mine, goalOf()], tasks: asked, own })).toEqual([["G1", "review"], ["G1", "code"], ["G9", "grow"]])
  expect(starts({ goals: [mine, goalOf()], tasks: asked, own, slots: 2 })).toEqual([["G1", "review"], ["G1", "code"]])
  // Its goal is done, so without an order there is nothing to do for it.
  expect(starts({ goals: [mine] })).toEqual([])
  expect(starts({ goals: [mine], own, running: [leaseOf("T1", { goal: "G9", task: null, stage: "grow" })] })).toEqual([])
  expect(starts({ goals: [{ ...mine, spentUsd: 1 }], own, quote: () => ({ route: routeOf(), usd: 0.5 }) })).toEqual([])

  const w = world(), goal = w.store.addGoal({ title: "Own", body: "", budgetUsd: 0.03, by: "service:grow", origin: null })
  w.store.setGoal(goal, { state: "done" }, "Nobody has to do anything for it.")
  const next = (order: boolean) => nextWork({ store: w.store, flow: w.flow, profile: w.profile, now: w.clock.now, freeMb: 100_000, choose: () => "No model answers.", own: order ? { goal, role: "coder", usd: 0.03, choose: () => routeOf() } : null }).start
  expect(next(false)).toEqual([])
  const [start] = next(true)
  expect(start).toMatchObject({ goal, task: null, stage: "grow", role: "coder", reserveUsd: 0.03 })
  const lease = w.journal.begin(start!)
  expect(() => w.journal.begin(start!)).toThrow("being worked on already")
  expect(next(true)).toEqual([])
  w.journal.settle(lease, { kind: "ok" } as Parameters<typeof w.journal.settle>[1])
  // The goal stays as it was, and the plan step may still not start on a goal that is done.
  expect(w.store.goal(goal)!.state).toBe("done")
  expect(() => w.journal.begin({ ...start!, stage: "plan" })).toThrow("not ready")
})
