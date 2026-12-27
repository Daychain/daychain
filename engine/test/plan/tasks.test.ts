import { expect, test } from "bun:test"
import type { EngineAction, Kernel, Profile, TaskSpec } from "../../src/contract"
import { overlaps as overlap } from "../../src/core/globs"
import { specFaults } from "../../src/core/rules"
import { pathFault } from "../../src/plan/paths"
import { changePlan, createTasks, inOrder, lintPlan, planTasks, type PlanChange, type PlanTask, type TaskDraft } from "../../src/plan/tasks"
import { contractOf, four, pick, profile, rules, scripted, spec, task } from "./helpers"

const all = four.map(a => a.id)
const lint = (...plan: PlanTask[]): string[] => lintPlan(plan, rules())
const one = (over: Partial<TaskSpec>): string[] => lint(task("T1", over))
/** A second task that shares nothing with the first. */
const side = (over: Partial<TaskSpec> = {}, id = "T2"): PlanTask => task(id, { paths: [`src/${id}.ts`], testPaths: [`test/${id}.test.ts`], fulfils: ["VAL-ADD-001"], ...over })

test("patterns that could match one path overlap", () => {
  for (const [a, b] of [["src/a.ts", "src/a.ts"], ["src/**", "src/x/y.ts"], ["src/**/a.ts", "src/a.ts"], ["src/*.ts", "src/a.*"], ["src/{a,b}.ts", "src/b.ts"], ["src/[ab].ts", "src/a.ts"], ["src/A.ts", "src/a.ts"], ["src/**", "src/**/*.test.ts"], ["app/[id]/page.ts", "app/[id]/page.ts"]] as const) {
    expect([a, b, overlap(a, b)]).toEqual([a, b, true]); expect(overlap(b, a)).toBe(true)
  }
  for (const [a, b] of [["src/a.ts", "src/b.ts"], ["src/*.ts", "src/x/a.ts"], ["src/**", "test/a.ts"], ["src/a*", "src/b*"], ["src/{a,b}.ts", "src/c.ts"], ["src", "src/a.ts"]] as const) {
    expect([a, b, overlap(a, b)]).toEqual([a, b, false]); expect(overlap(b, a)).toBe(false)
  }
})

test("paths stay inside the repository and start with a name", () => {
  for (const bad of ["", "/etc/x", "~/x", "../x", "src/../../x", "src/", "./src/a.ts", "src//a.ts", ".git/config", "src/.GIT/x", "**", "*.ts", "**/x.ts", "{a,b}/x", "src\\x", "src/a\0"]) expect([bad, pathFault(bad) !== null]).toEqual([bad, true])
  for (const fine of ["src/a.ts", "src/**", "package.json", "src/*.ts", ".github/x.yml"]) expect(pathFault(fine)).toBeNull()
})

test("a plan that keeps the rules has no faults", () => {
  expect(lint(task("T1"), side({ depends: ["T1"], read: ["src/list.ts", "README.md"] }))).toEqual([])
})

test("a task that passes here is not refused by the kernel", () => {
  for (const { spec } of [task("T1"), side({ depends: ["T1"], read: ["src/**"] })]) expect(specFaults(spec, contractOf(), () => true, profile as Profile)).toEqual([])
})

test("coverage goes both ways", () => {
  expect(one({ fulfils: all.slice(1) })).toEqual(["VAL-LIST-001 is not fulfilled by any task"])
  expect(one({ fulfils: [...all, "VAL-NO-001"] })).toEqual(["T1: VAL-NO-001 is not in the contract"])
  expect(lint(task("T1"), side({ fulfils: [] }))).toEqual(["T2: a feature must fulfil at least one assertion"])
  expect(lint(task("T1"), side({ fulfils: [], kind: "chore", testPaths: [] }))).toEqual(["T2: is a chore that nothing depends on and that fulfils nothing; leave it out"])
  expect(lint(task("T1", { depends: ["T2"] }), side({ fulfils: [], kind: "chore", testPaths: [] }))).toEqual([])
  // A canceled task covers nothing, a merged one still does.
  expect(lint(task("T1", {}, "canceled"))).toHaveLength(4)
  expect(lint(task("T1", {}, "done"))).toEqual([])
})

test("tasks that run side by side cannot write the same file", () => {
  expect(lint(task("T1"), side({ paths: ["src/*.ts"] }))).toEqual(['T1 and T2 both write "src/list.ts" at the same time; give them separate files or make one depend on the other'])
  expect(lint(task("T1"), side({ paths: ["src/*.ts"], depends: ["T1"] }))).toEqual([])
  expect(lint(task("T1"), side({ depends: ["T1"] }), side({ paths: ["src/list.ts"], depends: ["T2"] }, "T3"))).toEqual([])
  expect(lint(task("T1", { paths: ["src/index.ts", "src/list.ts"] }), side({ paths: ["src/index.ts"] }))).toEqual([])
  expect(lint(task("T1", {}, "done"), side({ paths: ["src/list.ts"] }))).toEqual([])
})

test("a coder never owns tests, of its own task or of another, in any order", () => {
  expect(one({ paths: ["src/list.ts", "test/**"] })).toEqual(['T1: "test/list.test.ts" is both test and code; the coder may not write the tests that judge it'])
  expect(lint(task("T1"), side({ paths: ["test/list.test.ts"], depends: ["T1"] }))).toEqual(['T2: may write "test/list.test.ts", which are the tests of T1'])
  expect(lint(task("T1", { paths: ["test/T2.test.ts"] }), side({ depends: ["T1"] }))).toEqual(['T1: may write "test/T2.test.ts", which are the tests of T2'])
  // Whatever the task calls itself: who makes an agreed behaviour true is judged by somebody else's tests.
  for (const kind of ["feature", "chore"] as const) {
    expect(one({ kind, testPaths: [] })).toEqual(["T1: needs testPaths, because its tests are written first by another agent"])
    expect(specFaults(spec({ kind, testPaths: [] }), contractOf(), () => true, profile as Profile).join()).toContain("testPaths")
  }
})

test("what the tests need is made by whoever writes them, or before", () => {
  const files = ["src/index.ts", "README.md", "cli/test/help.ts", "cli/test/list.test.ts"], over = (first: Partial<TaskSpec>, ...more: PlanTask[]): string[] => lintPlan([task("T1", first), ...more], rules({ files }))
  const late = 'T1: path "cli/test/slow-output.ts" belongs to the tests, and they are written before the coder begins. Put it under testPaths, helpers and samples too, and name under paths the files of the product that the task may have to change'
  expect(over({ paths: ["cli/test/slow-output.ts"], testPaths: ["cli/test/output.test.ts"] })).toEqual([late])
  expect(over({ paths: ["src/list.ts"], testPaths: ["cli/test/output.test.ts", "cli/test/slow-output.ts"] })).toEqual([])
  expect(over({ paths: ["src/list.ts", "src/other.test.ts"] })).toHaveLength(1)
  // A folder of the product that is only called like that.
  expect(over({ paths: ["src/tests/list.ts"] })).toEqual([])
  // Groundwork without tests of its own may make helpers for the tasks after it.
  expect(over({}, side({ kind: "chore", fulfils: [], testPaths: [], paths: ["cli/test/slow.ts"] }), side({ depends: ["T2"], goal: "Print the list through cli/test/slow.ts and stop after five lines of it." }, "T3"))).toEqual([])
  expect(over({ goal: "Print the list through cli/test/slow.ts, which keeps the reader waiting, see src/new.ts." })).toEqual(['T1: names "cli/test/slow.ts", which its tests need, which does not exist and which no earlier task makes; put it under testPaths'])
  expect(over({ goal: "Print the list as cli/test/help.ts does, and see https://example.com/test/x.test.ts for more of it." })).toEqual([])
})

test("locked files, the engine's own profile and promises are out of reach", () => {
  expect(one({ paths: ["LICENSE"] })).toEqual(['T1: path "LICENSE" is locked; no agent may change it'])
  expect(one({ paths: [".daychain/project.yaml"] })).toEqual(['T1: path ".daychain/project.yaml" is locked; no agent may change it'])
  expect(one({ testPaths: [".daychain/*"] })).toEqual(['T1: path ".daychain/*" is locked; no agent may change it'])
  expect(one({ paths: ["docs/**"] })).toEqual(['T1: path "docs/**" holds promises to customers; only a person may change it'])
  for (const path of ["AGENTS.md", "app/CLAUDE.md", ".agents/skills/x.md"]) expect(one({ paths: [path] })).toEqual([`T1: path "${path}" holds the instructions every agent follows; only a person may change it`])
  expect(one({ paths: ["../x"] })).toEqual(['T1: path "../x" leaves the repository'])
})

test("the check exists, the size is limited, and reading needs something to read", () => {
  expect(one({ check: "toString" })).toEqual(['T1: check "toString" does not exist; choose from test, types'])
  expect(one({ paths: Array.from({ length: 9 }, (_, i) => `src/${i}.ts`) })).toEqual(["T1: names more than 8 paths; split it"])
  const eight = Array.from({ length: 8 }, (_, i) => `src/${i}.ts`)
  expect(one({ paths: eight })).toEqual([])
  expect(one({ testPaths: eight.map(p => `test/${p}`) })).toEqual([])
  expect(one({ testPaths: [...eight, "src/8.ts"].map(p => `test/${p}`) })).toEqual(["T1: names more than 8 paths; split it"])
  expect(one({ read: ["../secret"] })).toEqual(['T1: read "../secret" leaves the repository'])
  expect(one({ fulfils: [...all, "VAL-ADD-001"] })).toEqual(["T1: lists an assertion twice"])
  expect(one({ paths: [] })).toEqual(["T1: has no paths to write"])
  expect(one({ accept: ["Handles errors gracefully"] })).toEqual(['T1: "handles errors" in an acceptance point cannot be checked', 'T1: "gracefully" in an acceptance point cannot be checked'])
  // Seen with a real planner: no coder and no reviewer has a browser, so this task could never be accepted.
  expect(one({ accept: ["Before accepting T1, the reviewer must run the build on a browser-capable review runner and capture video at 390 pixels."] })[0]).toStartWith('T1: "the reviewer must run" in an acceptance point asks for something that nobody')
  expect(one({ accept: ["Browser evidence at 390 pixels is handed in."] })[0]).toContain('"Browser evidence"')
  expect(one({ accept: ["A reviewer can approve a video, and the page shows a screenshot of it in the browser."] })).toEqual([])
  expect(one({ read: ["src/none.ts"] })).toEqual(['T1: reads "src/none.ts", which does not exist and is not made by a task it depends on'])
  expect(lint(task("T1", { read: ["src/T2.ts"] }), side())[0]).toContain('reads "src/T2.ts"')
  const many = Array.from({ length: 13 }, (_, i) => ({ ...(four[0] as typeof four[number]), id: `VAL-M-0${10 + i}`, title: `m${i}` }))
  expect(lintPlan([task("T1", { fulfils: many.map(a => a.id) })], rules({ contract: contractOf(many) }))).toEqual(["T1: fulfils 13 assertions; split it so that each task has at most 12"])
  expect(lintPlan([task("T1", { fulfils: many.slice(1).map(a => a.id) })], rules({ contract: contractOf(many.slice(1)) }))).toEqual([])
  expect(lint(...Array.from({ length: 40 }, (_, i) => side({ fulfils: all }, `T${i}`)))).toEqual([])
  expect(lint(...Array.from({ length: 41 }, (_, i) => side({ fulfils: all }, `T${i}`)))).toEqual(["41 tasks; at most 40"])
})

test("dependencies exist and never form a circle", () => {
  expect(lint(task("T1", { depends: ["T9"] }))).toEqual(["T1: depends on T9, which is not in the plan"])
  expect(lint(task("T1", { depends: ["T1"] }))).toEqual(["T1: waits for itself through its dependencies"])
  expect(lint(task("T1", { depends: ["T3"] }), side({ depends: ["T1"] }), side({ depends: ["T2"] }, "T3"))).toEqual(["T1", "T2", "T3"].map(id => `${id}: waits for itself through its dependencies`))
})

test("fixes name what they repair, other kinds do not; titles and ids are unique", () => {
  expect(lint(task("T1"), side({ kind: "fix", fixOf: "T1" }))).toEqual([])
  expect(lint(task("T1"), side({ kind: "fix" }))).toEqual(["T2: a fix must name the task it repairs"])
  expect(lint(task("T1"), side({ kind: "fix", fixOf: "T9" }))).toEqual(["T2: a fix must name the task it repairs"])
  expect(lint(task("T1"), side({ fixOf: "T1" }))).toEqual(["T2: only a fix may name a task it repairs"])
  expect(lint(task("T1", { title: "Show it" }), side({ title: "Show it." }))).toEqual(["T2: has the same title as T1"])
  expect(lint(task("T1"), task("T1"))).toEqual(["two tasks have the same id"])
})

// ── Planning ─────────────────────────────────────────────────────────────────

const draft = (key: string, over: Partial<TaskSpec> = {}): TaskDraft => { const { fixOf: _, ...rest } = spec({ title: `Work on ${key}`, ...over }); return { key, kickoff: "Start with the empty list, please.", ...rest } }
const goal = { id: "G1", title: "A list", body: "Keep a list" }
const run = (models: ReturnType<typeof scripted>, over = {}, planners = [pick("cheap"), pick("strong")]) => planTasks({ models }, { goal, rules: rules(over), planners })

test("a plan with faults is corrected in place, by a stronger model from the second correction on", async () => {
  const wrong = draft("T1", { check: "nope" })
  const models = scripted({ tasks: [wrong, draft("T2", { paths: ["src/b.ts"], testPaths: ["test/b.test.ts"] })] }, { tasks: [{ ...wrong, check: "none" }], remove: [] }, { tasks: [draft("T1")], remove: ["T2"] })
  const plan = await run(models)
  expect(plan).toMatchObject({ ok: true, rounds: 3 })
  expect(plan.ok && plan.tasks.map(t => [t.id, t.status, t.spec.fixOf])).toEqual([["T1", "todo", null]])
  expect(plan.lintFaults).toEqual(['T1: check "nope" does not exist; choose from test, types', 'T1: check "none" does not exist; choose from test, types'])
  expect(models.asked.map(a => a.pick.model)).toEqual(["cheap", "cheap", "strong"])
})

test("a plan that stays wrong is not used", async () => {
  const wrong = { tasks: [draft("T1", { check: "nope" })], remove: [] }
  expect(await run(scripted({ tasks: wrong.tasks }, wrong, wrong, wrong))).toMatchObject({ ok: false, why: "unusable", rounds: 4 })
})

test("tasks need this goal's own contract, untouched since it was frozen", async () => {
  const models = scripted({ tasks: [draft("T1")] }), touched = contractOf()
  touched.assertions = touched.assertions.slice(1)
  expect(await run(models, { contract: touched })).toMatchObject({ ok: false, why: "not_frozen" })
  expect(await run(models, { contract: { ...contractOf(), goal: "G2" } })).toMatchObject({ ok: false, why: "not_frozen" })
  expect(models.asked.length).toBe(0)
})

test("an outage while planning is reported as such", async () => {
  expect(await run(scripted(new Error("503")))).toMatchObject({ ok: false, why: "infra", detail: "503" })
  expect(await run(scripted({ tasks: [draft("T1", { check: "nope" })] }, new Error("503")))).toMatchObject({ ok: false, why: "infra", rounds: 1 })
})

test("keys used twice are sent back before anything is overwritten", async () => {
  const models = scripted({ tasks: [draft("T1"), draft("T1")] }, { tasks: [draft("T1")] })
  expect((await run(models)).ok).toBe(true)
  expect(models.asked[1]?.prompt).toContain("the key T1 is used twice")
})

test("the kernel gets parents first, with real ids in place of keys", async () => {
  const seen: EngineAction[] = []
  const kernel: Kernel = { run: async action => { seen.push(action); return { ok: true, note: "", needsPerson: false, id: `real-${seen.length}` } } }
  const plan = [side({ depends: ["T1"] }), task("T1")]
  expect(inOrder(plan).map(t => t.id)).toEqual(["T1", "T2"])
  expect(await createTasks(kernel, "G1", plan, "system")).toEqual({ ok: true, note: "", ids: { T1: "real-1", T2: "real-2" } })
  expect(seen[1]).toMatchObject({ kind: "task.create", goal: "G1", spec: { depends: ["real-1"] } })
  const refusing: Kernel = { run: async () => ({ ok: false, note: "paused", needsPerson: false, id: null }) }
  const silent: Kernel = { run: async () => ({ ok: true, note: "no id", needsPerson: false, id: null }) }
  expect((await createTasks(silent, "G1", plan, "system")).ok).toBe(false)
  expect(await createTasks(refusing, "G1", plan, "system")).toMatchObject({ ok: false, note: "T1 was not created: paused" })
})

// ── Changing ─────────────────────────────────────────────────────────────────

const plan = [task("T1"), side({ depends: ["T1"] })]
let made = 0
const change = (c: PlanChange, from = plan) => { made = 0; return changePlan(from, c, rules(), { newId: () => `N${++made}`, actor: "agent:rescuer-1", now: 9 }) }
const faults = (c: PlanChange, from = plan): string[] => { const r = change(c, from); return r.ok ? [] : r.faults }

test("a repair changes the fields given and records why", () => {
  expect(change({ way: "repair", task: "T1", spec: { paths: ["src/list.ts", "src/row.ts"] }, why: "It could not write row.ts" })).toMatchObject({
    ok: true, add: [], cancel: [], update: [{ id: "T1", spec: { paths: ["src/list.ts", "src/row.ts"], title: "Work on T1" } }],
    decision: { class: "scope", by: "agent:rescuer-1", task: "T1", why: "It could not write row.ts", summary: "Changed T1: paths" },
  })
  expect(faults({ way: "repair", task: "T1", spec: { check: "test" }, why: "x" })).toEqual(["the repaired task is the same as the old one"])
})

test("an old plan that breaks a newer rule elsewhere can still be repaired, but not where it breaks it", () => {
  const files = ["cli/test/list.test.ts"], old = task("T1", { paths: ["cli/test/slow.ts"], fulfils: ["VAL-ADD-001"] }), plan = [old, side({ fulfils: all })], change = (id: string) => changePlan(plan, { way: "repair", task: id, spec: { accept: ["Another point to look at"] }, why: "The point was wrong." }, rules({ files }), { newId: () => "T9", actor: "agent:rescuer-1", now: 1 })
  expect(change("T2").ok).toBe(true)
  expect(change("T1")).toMatchObject({ ok: false, faults: [expect.stringContaining('path "cli/test/slow.ts" belongs to the tests')] })
})

test("no change may leave an assertion without a task", () => {
  expect(faults({ way: "repair", task: "T1", spec: { fulfils: ["VAL-LIST-001"] }, why: "x" })).toEqual(["VAL-LIST-002 is not fulfilled by any task", "VAL-LIST-003 is not fulfilled by any task"])
  expect(faults({ way: "drop", task: "T1", why: "x" })).toEqual(["VAL-LIST-001 is not fulfilled by any task", "VAL-LIST-002 is not fulfilled by any task", "VAL-LIST-003 is not fulfilled by any task"])
  expect(faults({ way: "split", task: "T1", into: [draft("A", { fulfils: ["VAL-LIST-001"] }), draft("B", { fulfils: ["VAL-LIST-002"], depends: ["A"] })], why: "x" })).toEqual(["VAL-LIST-003 is not fulfilled by any task"])
})

test("a dropped task hands its place in the order to its parents", () => {
  const three = [task("T1"), side({ depends: ["T1"] }), side({ depends: ["T2"] }, "T3")]
  expect(change({ way: "drop", task: "T2", why: "T3 does it" }, three)).toMatchObject({ ok: true, cancel: ["T2"], update: [{ id: "T3", spec: { depends: ["T1"] } }], decision: { summary: "Dropped T2: Work on T2" } })
})

test("after a split everything that waited, waits for all parts", () => {
  const into = [draft("A", { fulfils: all.slice(0, 2) }), draft("B", { fulfils: all.slice(2), depends: ["A"], kind: "chore" })]
  expect(change({ way: "split", task: "T1", into, why: "too big" })).toMatchObject({
    ok: true, cancel: ["T1"], update: [{ id: "T2", spec: { depends: ["N1", "N2"] } }],
    add: [{ id: "N1", spec: { depends: [], kind: "feature" } }, { id: "N2", spec: { depends: ["N1"], kind: "feature" } }],
    decision: { summary: "Split T1 into N1, N2" },
  })
  expect(faults({ way: "split", task: "T1", into: into.slice(0, 1), why: "x" })).toEqual(["a split needs at least two tasks"])
  expect(faults({ way: "split", task: "T1", into: [draft("A"), draft("A")], why: "x" })).toEqual(["the key A is used twice"])
})

test("merged, canceled and unknown tasks are left alone", () => {
  expect(faults({ way: "drop", task: "T1", why: "x" }, [task("T1", {}, "done")])).toEqual(["T1 is already merged; repair it with a new task"])
  expect(faults({ way: "drop", task: "T1", why: "x" }, [task("T1", {}, "canceled")])).toEqual(["T1 is not in the plan"])
  expect(faults({ way: "drop", task: "T9", why: "x" })).toEqual(["T9 is not in the plan"])
  expect(profile.limits.scopeGrowth).toBe(0.5)
})
