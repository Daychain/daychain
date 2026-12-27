// A small engine without models, computers or git, with a clock the test turns.

import type { Principal, Assertion, Patch, Profile, Recipe, Role, Route, TaskSpec, ValidationRun } from "../../src/contract"
import { contractDigest, createFlow, createJournal, createKernel, openStore, parseProfile, type Lease, type Result, type Start } from "../../src/core"
import type { Outside } from "../../src/core/holds"

export const PERSON: Principal = "person:ana"
export const BOSS: Principal = "agent:orchestrator-1"

export const recipe: Recipe = {
  image: "example", workdir: "/work", setup: [], services: [], checks: { test: ["npm", "test"], all: ["npm", "run", "all"] }, env: {}, secrets: [], allowHosts: [],
  limits: { memoryMb: 512, cpus: 1, pids: 256, minutes: 30 },
}

export const profileOf = (yaml = ""): Profile => parseProfile(`
name: Example
gate: all
roles:
  default: [{ harness: h, model: small }]
  senior: [{ harness: h, model: big }]
${yaml || "autonomy: { plan: auto, change: auto, merge: auto }"}
`, "/repo", recipe)

export const assertion = (id: string): Assertion => ({ id, title: `Title of ${id}`, behaviour: `A person sees ${id}.`, surface: "web", requires: ["screenshot"] })
/** Its tests are named after what it writes, so that two tasks only meet where their paths do. */
export const spec = (over: Partial<TaskSpec> = {}): TaskSpec => ({
  title: "Add a list", goal: "Show the list.", accept: ["The list is shown."], paths: ["src/list.ts"], testPaths: [`test/of/${[over.paths ?? "src/list.ts"].join("+").replace(/[^\w.+-]+/g, "_")}.test.ts`], read: [], check: "test", fulfils: ["VAL-1"], depends: [], kind: "feature", difficulty: 1, fixOf: null, ...over,
})
export const patchOf = (paths: string[], lines = 1): Patch => ({ text: paths.join("\n"), files: paths.map(path => ({ path, added: lines, removed: 0 })), digest: `${paths.join("+")}#${lines}` })
export const routeOf = (model = "small"): Route => ({ pick: { harness: "h", model, effort: "low" }, p: 0.5, n: 0, source: "only", why: "test" })

let runs = 0
export function validation(verdicts: Record<string, "pass" | "fail" | "unproven">, proof = true): ValidationRun {
  const ids = Object.keys(verdicts)
  return {
    id: `run-${++runs}`, revision: "r", startedAt: 1, endedAt: 2, model: "m", cost: 0, discovered: [],
    verdicts: ids.map(id => ({ assertion: id, result: verdicts[id]!, observed: `Looked at ${id}.`, evidence: [`e-${id}`] })),
    evidence: proof ? ids.map(id => ({ id: `e-${id}`, kind: "screenshot", assertion: id, file: `${id}.png`, sha256: "0", bytes: 1, at: 1, note: "" })) : [],
  }
}

export const T0 = new Date(2026, 5, 15, 12).getTime()

export function world(o: { profile?: Profile; file?: string; boot?: string; clock?: { now: number }; outside?: Outside; zone?: string } = {}) {
  const clock = o.clock ?? { now: T0 }, now = () => clock.now, profile = o.profile ?? profileOf()
  const store = openStore(o.file ?? ":memory:", now, o.zone), flow = createFlow({ store, profile, now })
  const sent: { attempt: number; text: string }[] = [], stopped: { attempt: number; why: string }[] = []
  const sessions = {
    fail: "", send: async (attempt: number, text: string) => { if (sessions.fail) throw new Error(sessions.fail); sent.push({ attempt, text }) },
    stop: async (attempt: number, why: string) => { stopped.push({ attempt, why }) },
  }
  const kernel = createKernel({ store, profile, flow, now, sessions, ...(o.outside ? { outside: o.outside } : {}) }), journal = createJournal({ store, flow, boot: o.boot ?? "boot-1", pid: 1, now })
  journal.takeOver(() => false)

  const freeze = (goal: string, ids: string[], actor: Principal = "agent:planner-1") => {
    const contract = { goal, version: (store.contract(goal)?.version ?? 0) + 1, assertions: ids.map(assertion) }
    return kernel.freeze({ ...contract, digest: contractDigest(contract) }, [{ class: "scope", by: actor, summary: "s", why: "because", task: null }], actor)
  }
  const goal = async (ids = ["VAL-1"], budgetUsd = 100): Promise<string> => {
    const made = await kernel.run({ kind: "goal.create", title: "A list", body: "", budgetUsd, origin: null }, PERSON)
    freeze(made.id!, ids)
    return made.id!
  }
  const add = async (goalId: string, over: Partial<TaskSpec> = {}, actor: Principal = "agent:planner-1") => kernel.run({ kind: "task.create", goal: goalId, spec: spec(over) }, actor)
  /** A goal whose plan is approved. Returns the ids of the goal and its tasks. */
  const running = async (specs: Partial<TaskSpec>[] = [{}], ids = ["VAL-1"], budgetUsd = 100): Promise<{ goal: string; tasks: string[] }> => {
    const goalId = await goal(ids, budgetUsd), tasks: string[] = []
    for (const item of specs) { const made = await add(goalId, item); if (!made.ok) throw new Error(made.note); tasks.push(made.id!) }
    const approved = await kernel.run({ kind: "plan.approve", goal: goalId, note: "" }, PERSON)
    if (!approved.ok) throw new Error(approved.note)
    // Most tests are about what happens from the code on, so the tests count as written unless a test names its own.
    for (const [index, id] of tasks.entries()) if (!specs[index]!.testPaths && !store.task(id)!.spec.depends.length) store.setTask(id, { stage: "code" }, "The tests are written.")
    return { goal: goalId, tasks }
  }

  const start = (task: string, over: Partial<Start> = {}): Start => {
    const row = store.task(task)!, stage = row.stage === "ready" ? (row.spec.testPaths.length ? "tests" : "code") : row.stage, role: Role | null = flow.roleOf(row, stage)
    return { goal: row.goal, task, stage, role, route: role && routeOf(role === "senior" ? "big" : "small"), reserveUsd: role ? 0.05 : 0, writes: [], ...over }
  }
  /** Runs the task's next step with this result. */
  const step = (task: string, result?: Result): Lease => {
    const work = start(task), lease = journal.begin(work), row = store.task(task)!
    const good: Result = work.stage === "tests" ? { kind: "ok", patch: patchOf(row.spec.testPaths), base: "c0" } : work.stage === "code" ? { kind: "ok", patch: patchOf(row.spec.paths), base: "c0" } : work.stage === "check" ? { kind: "ok", base: "c0" } : work.stage === "merge" ? { kind: "ok", commit: `commit-of-${task}` } : { kind: "ok" }
    journal.settle(lease, result ?? good)
    return lease
  }
  /** Runs good steps until the task reaches this stage. */
  const until = (task: string, stage: string): void => { for (let n = 0; store.task(task)!.stage !== stage; n++) { if (n > 10) throw new Error(`${task} never reached ${stage}`); step(task) } }
  const goalStep = (goalId: string, stage: "plan" | "validate", result: Result): Lease => {
    const lease = journal.begin({ goal: goalId, task: null, stage, role: stage === "plan" ? "planner" : "user_tester", route: routeOf(), reserveUsd: 0.05, writes: [] })
    journal.settle(lease, result)
    return lease
  }
  return { clock, now, profile, store, flow, kernel, journal, sessions, sent, stopped, freeze, goal, add, running, start, step, until, goalStep }
}
export type World = ReturnType<typeof world>
