import { expect, test } from "bun:test"
import { backoff, LeaseLost, type Result } from "../../src/core"
import { patchOf, PERSON, profileOf, routeOf, validation, world, type World } from "./helpers"

const refused = (reason: "review" | "check" | "scope" | "blocked" | "no_handoff" | "gate" = "review", detail = "It is wrong."): Result => ({ kind: "refused", reason, detail })
const answer = (w: World, option: string) => w.kernel.run({ kind: "question.answer", question: w.store.questions()[0]!.id, option, text: "" }, PERSON)

// ── A task ───────────────────────────────────────────────────────────────────

test("a task walks from tests to merged, each step in one go", async () => {
  const w = world(), { goal, tasks: [task] } = await w.running([{ testPaths: ["test/list.test.ts"] }]), seen: string[] = []
  while (w.store.task(task!)!.status !== "done") { const lease = w.step(task!); seen.push(`${lease.stage}>${w.store.task(task!)!.stage}:${w.store.task(task!)!.status}`) }
  expect(seen).toEqual(["tests>code:in_progress", "code>check:in_progress", "check>review:in_review", "review>merge:in_review", "merge>merged:done"])
  expect(w.store.task(task!)!.commit).toBe(`commit-of-${task}`)
  expect(w.store.attempts(0).map(attempt => [attempt.seat, attempt.outcome])).toEqual([["tester-1", "accepted"], ["coder-1", "accepted"], ["reviewer-1", "accepted"]])
  expect(w.store.goal(goal)!.state).toBe("validating")
  expect(w.store.leases()).toEqual([])
})

test("what really changed is checked against the task, whatever the agent says", async () => {
  const w = world({ profile: profileOf("autonomy: { plan: auto }\npaths: { locked: [legal/**] }\nlimits: { diffLines: 10, attemptsPerModel: 20 }") }), { tasks: [task] } = await w.running([{ paths: ["src/*.ts"], testPaths: ["src/list.test.ts"] }])
  const last = () => w.store.attempts(0).at(-1)!
  w.step(task!, { kind: "ok", patch: patchOf(["src/list.ts"]), base: "c0" })
  expect([w.store.task(task!)!.stage, last().reason]).toEqual(["tests", "scope"])
  w.step(task!)
  for (const [paths, lines, reason, text] of [
    [[], 0, "scope", "Nothing was changed"], [["src/deep/x.ts"], 1, "scope", "outside the task"], [["src/a.ts", "src/list.test.ts"], 1, "scope", "src/list.test.ts"], [["src/a.ts", "legal/x"], 1, "scope", "No agent may change: legal/x"],
    [[".Daychain/project.yaml"], 1, "scope", "No agent may change"], [["../x.ts"], 1, "scope", "No agent may change"], [["src/a.ts", "src/b.ts"], 6, "too_large", "12 lines and the limit is 10"],
  ] as const) {
    w.step(task!, { kind: "ok", patch: patchOf([...paths], lines), base: "c0" })
    expect([last().outcome, last().reason as string, last().detail.includes(text) || last().detail]).toEqual(["refused", reason, true])
    expect(w.store.change(task!, "code")).toBeNull()
    // Two such refusals in a row send the task to a rescuer.
    if (w.store.task(task!)!.stage === "rescue") w.step(task!, { kind: "ok" })
    expect(w.store.task(task!)!.stage).toBe("code")
    w.store.setTask(task!, { rescues: 0 }, "test")
  }
  w.step(task!, { kind: "ok", patch: patchOf(["src/a.ts"], 10), base: "c0" })
  expect(w.store.task(task!)!.stage).toBe("check")
})

test("refused work goes back to the coder, and the attempt that made it is marked", async () => {
  const w = world(), { tasks: [task] } = await w.running()
  w.until(task!, "review")
  w.step(task!, refused("review", "The empty list crashes."))
  expect(w.store.task(task!)).toMatchObject({ stage: "code", status: "in_progress", tries: 1, reason: "Sent back (review): The empty list crashes." })
  expect(w.store.attempts(0).map(attempt => [attempt.role, attempt.outcome, attempt.reason])).toEqual([["coder", "refused", "review"], ["reviewer", "accepted", null]])
  w.step(task!); w.step(task!, refused("check"))
  expect(w.store.task(task!)!.tries).toBe(2)
  expect(w.store.costs("coder", "small")).toHaveLength(2)
})

test("tries run out from coder to senior to rescuer, and then the task is set aside without asking anyone", async () => {
  const w = world({ profile: profileOf("autonomy: { plan: auto, change: auto, merge: auto }\nlimits: { attemptsPerModel: 2, rescueRounds: 1 }") }), { goal, tasks } = await w.running([{ testPaths: ["test/list.test.ts"] }, { paths: ["src/b.ts"] }, { paths: ["src/c.ts"], depends: ["T1"] }]), task = tasks[0]!
  w.step(task)
  const roles: string[] = []
  for (let n = 0; !w.store.task(task)!.parked; n++) {
    if (n > 40) throw new Error("It never ends.")
    const lease = w.step(task, w.store.task(task)!.stage === "rescue" ? { kind: "ok", note: "Look at the sort." } : refused("check"))
    roles.push(w.store.attempt(lease.attempt!)!.role)
  }
  expect(roles).toEqual(["coder", "coder", "senior", "senior", "rescuer", "coder", "coder", "senior", "senior"])
  expect(w.store.task(task)).toMatchObject({ parked: true, status: "todo", stage: "rescue" })
  expect(w.store.task(task)!.reason).toContain("Set aside. Every try and rescue failed")
  expect(w.store.questions()).toEqual([])
  expect(w.flow.blocked().get(task)).toContain("Set aside")
  expect(w.store.goal(goal)!.state).toBe("running")
  w.until(tasks[1]!, "merged")
  // The third task waits for the one that was set aside, so nothing else can run: see what holds.
  expect(w.store.goal(goal)!.state).toBe("validating")
  w.goalStep(goal, "validate", { kind: "ok", run: validation({ "VAL-1": "pass" }) })
  expect(w.store.goal(goal)).toMatchObject({ state: "done_with_exceptions" })
  expect(w.store.goal(goal)!.reason).toContain("T1 was set aside")
  expect((await w.kernel.run({ kind: "task.retry", task, note: "" }, "system")).note).toContain("only a person")
  expect((await w.kernel.run({ kind: "task.retry", task, note: "Sort by date." }, PERSON)).ok).toBe(true)
  expect(w.store.task(task)).toMatchObject({ parked: false, stage: "code", tries: 0, rescues: 0, reason: "Try again: Sort by date." })
  expect(w.store.goal(goal)!.state).toBe("running")
})

test("a task that is itself in the way goes to a rescuer after the second time", async () => {
  const w = world(), { tasks: [task] } = await w.running()
  w.step(task!, refused("blocked", "There is no list to change."))
  expect(w.store.task(task!)!.stage).toBe("code")
  w.step(task!, refused("scope", "It needs another file."))
  expect(w.store.task(task!)!.stage).toBe("rescue")
})

test("the same refusal twice does not start the same step a third time", async () => {
  const more = () => world({ profile: profileOf("autonomy: { plan: auto }\nlimits: { attemptsPerModel: 5 }") }), at = (w: World, task: string) => w.store.task(task)!
  let w = more(), { tasks: [task] } = await w.running([{ testPaths: ["test/a.ts"] }])
  w.step(task!, refused("check", "The tests pass already after 12 ms."))
  expect(at(w, task!).stage).toBe("tests")
  w.step(task!, refused("check", "The tests pass already after 15 ms."))
  expect(at(w, task!).stage).toBe("rescue")
  // Two different faults are two steps forward.
  w = more(); task = (await w.running([{ testPaths: ["test/a.ts"] }])).tasks[0]
  w.step(task!, refused("check", "The tests pass already.")); w.step(task!, refused("check", "A helper is missing."))
  expect(at(w, task!)).toMatchObject({ stage: "tests", tries: 2 })
  // Code goes to the next model first: it may see what this one does not.
  w = more(); task = (await w.running()).tasks[0]
  w.step(task!, refused("check", "Two rows are missing.")); w.step(task!, refused("check", "Two rows are missing."))
  expect(at(w, task!)).toMatchObject({ stage: "code", tries: 5 })
  expect(w.store.attempt(w.step(task!).attempt!)!.role).toBe("senior")
})

test("a rescuer can have the tests written again", async () => {
  const w = world(), { tasks: [task] } = await w.running([{ testPaths: ["test/a.ts"] }])
  w.step(task!)
  w.step(task!, refused("blocked")); w.step(task!, refused("blocked"))
  w.step(task!, { kind: "ok", restart: "tests" })
  expect(w.store.task(task!)).toMatchObject({ stage: "tests", rescues: 1, tries: 0 })
})

test("a judge without a verdict says nothing about the work", async () => {
  const w = world(), { tasks: [task] } = await w.running()
  w.until(task!, "review")
  for (let n = 0; n < 2; n++) {
    w.step(task!, refused("no_handoff", "No usable answer."))
    expect(w.store.task(task!)).toMatchObject({ stage: "review", tries: 0 })
  }
  expect(w.store.attempts(0).map(attempt => [attempt.role, attempt.outcome])).toEqual([["coder", "accepted"], ["reviewer", "refused"], ["reviewer", "refused"]])
  w.step(task!, refused("no_handoff"))
  expect(w.store.task(task!)!.stage).toBe("rescue")
})

test("trouble outside the task holds only that task, longer each time, and uses up no tries", async () => {
  const w = world(), { tasks } = await w.running([{}, { paths: ["src/b.ts"] }]), task = tasks[0]!, waits: number[] = []
  for (let n = 0; n < 8; n++) {
    w.step(task, { kind: "infra", detail: "The gateway does not answer.", cause: "model" })
    const row = w.store.task(task)!
    expect(row).toMatchObject({ stage: "code", tries: 0, held: { tries: n + 1, why: "The gateway does not answer." } })
    waits.push((row.held!.retryAt - w.clock.now) / 1000)
    w.clock.now = row.held!.retryAt
  }
  expect(waits).toEqual([30, 60, 120, 240, 480, 960, 1800, 1800])
  expect(backoff(1000)).toBe(1800_000)
  expect(w.store.task(tasks[1]!)!.held).toBeNull()
  w.step(task)
  expect(w.store.task(task)).toMatchObject({ held: null, heldTries: 0 })
})

test("a step that reports success without its result is a bug and changes nothing", async () => {
  const w = world(), { tasks: [task] } = await w.running(), lease = w.journal.begin(w.start(task!))
  expect(() => w.journal.settle(lease, { kind: "ok" })).toThrow("without a change")
  expect(w.journal.holds(lease)).toBe(true)
  expect(w.store.attempt(lease.attempt!)!.outcome).toBe("running")
})

// ── A goal ───────────────────────────────────────────────────────────────────

test("a planning session ends in an approved plan or starts again from the frozen contract", async () => {
  const w = world(), goal = await w.goal(["VAL-1", "VAL-2"])
  await w.add(goal)
  w.goalStep(goal, "plan", { kind: "ok" })
  expect(w.store.goal(goal)).toMatchObject({ state: "contract", tries: 1 })
  expect(w.store.goal(goal)!.reason).toContain("VAL-2")
  expect(w.store.tasks(goal)[0]!.status).toBe("canceled")
  await w.add(goal, { fulfils: ["VAL-1", "VAL-2"] })
  w.goalStep(goal, "plan", { kind: "ok" })
  expect(w.store.goal(goal)).toMatchObject({ state: "running", planned: 1 })
})

test("a plan that could not be used is made again at once; trouble outside waits", async () => {
  const w = world(), goal = await w.goal()
  w.goalStep(goal, "plan", refused("no_handoff", "Two tasks write the same file."))
  expect(w.store.goal(goal)).toMatchObject({ held: null, tries: 1, reason: "Two tasks write the same file." })
  w.goalStep(goal, "plan", { kind: "infra", cause: "environment", detail: "The model did not answer." })
  expect(w.store.goal(goal)!.held).not.toBeNull()
  expect(w.store.goal(goal)!.tries).toBe(1)
})

test("a goal nobody can plan is paused with a reason, and a note starts it again", async () => {
  const w = world(), goal = await w.goal()
  for (let n = 0; n < 3; n++) w.goalStep(goal, "plan", refused("no_handoff", "No tasks came back."))
  expect(w.store.goal(goal)!.state).toBe("paused")
  expect(w.store.goal(goal)!.reason).toContain("No usable plan after 3 tries")
  expect(w.store.questions()).toEqual([])
  await w.kernel.run({ kind: "plan.reject", goal, note: "Start with the list." }, PERSON)
  expect(w.store.goal(goal)).toMatchObject({ state: "contract", tries: 0 })
})

const finishAll = (w: World, goal: string): void => { for (const task of w.store.tasks(goal)) if (task.status !== "canceled" && task.status !== "done") w.until(task.id, "merged") }

test("a goal is done only when every agreed behaviour passed with the agreed proof", async () => {
  const w = world(), { goal } = await w.running([{ fulfils: ["VAL-1", "VAL-2"] }], ["VAL-1", "VAL-2"])
  finishAll(w, goal)
  // No proof, and one behaviour not looked at.
  w.goalStep(goal, "validate", { kind: "ok", run: validation({ "VAL-1": "pass" }, false) })
  expect(w.store.goal(goal)!.state).toBe("validating")
  expect(w.store.goal(goal)!.reason).toBe("Not proven yet: VAL-1, VAL-2.")
  expect(w.store.goal(goal)!.held).not.toBeNull()
  w.goalStep(goal, "validate", { kind: "ok", run: validation({ "VAL-1": "pass", "VAL-2": "pass" }) })
  expect(w.store.goal(goal)).toMatchObject({ state: "done", reason: "All 2 agreed behaviours are confirmed." })
  expect(w.store.validations(goal)).toHaveLength(2)
  expect(w.store.validations(goal)[1]!.evidence).toHaveLength(2)
})

test("proof that belongs to another behaviour does not count", async () => {
  const w = world(), { goal } = await w.running([{ fulfils: ["VAL-1", "VAL-2"] }], ["VAL-1", "VAL-2"]), run = validation({ "VAL-1": "pass", "VAL-2": "pass" })
  finishAll(w, goal)
  run.verdicts[1]!.evidence = ["e-VAL-1"]
  w.goalStep(goal, "validate", { kind: "ok", run })
  expect(w.store.goal(goal)!.reason).toBe("Not proven yet: VAL-2.")
})

test("a behaviour that never gets proven ends the goal with that exception", async () => {
  const w = world(), { goal } = await w.running()
  finishAll(w, goal)
  for (let n = 0; n < 3; n++) w.goalStep(goal, "validate", { kind: "ok", run: validation({ "VAL-1": "unproven" }) })
  expect(w.store.goal(goal)!.state).toBe("done_with_exceptions")
  expect(w.store.goal(goal)!.reason).toContain("VAL-1 (not proven)")
})

test("what nobody can try is not tried again with the same means; what was only not seen yet is", async () => {
  const w = world(), { goal } = await w.running([{ fulfils: ["VAL-1", "VAL-2"] }], ["VAL-1", "VAL-2"]), cannot = "It needs a moment in the past."
  const seen = (result: "pass" | "unproven") => { const run = validation({ "VAL-1": "unproven", "VAL-2": result }); run.verdicts[0]!.cannot = cannot; return run }
  finishAll(w, goal)
  w.goalStep(goal, "validate", { kind: "ok", run: seen("unproven") })
  expect(w.store.goal(goal)).toMatchObject({ state: "validating", reason: "Not proven yet: VAL-2." })
  w.goalStep(goal, "validate", { kind: "ok", run: seen("pass") })
  expect(w.store.goal(goal)!.state).toBe("done_with_exceptions")
  expect(w.store.goal(goal)!.reason).toBe("Finished with exceptions. Nobody can try: \"Title of VAL-1\" (VAL-1). VAL-1 (nobody can try it, and no test of the project shows it): Looked at VAL-1.")
  expect(w.store.questions()).toEqual([])
})

test("what the project's own tests show instead counts, with their output as proof, and is on record once", async () => {
  const w = world(), { goal } = await w.running([{ fulfils: ["VAL-1", "VAL-2"] }], ["VAL-1", "VAL-2"]), about = () => w.store.decisions(0).filter(item => item.summary.startsWith("The project's own tests show"))
  const byTests = (second: "pass" | "unproven") => { const run = validation({ "VAL-1": "pass", "VAL-2": second }); run.verdicts[0]!.by = "tests"; run.evidence[0]!.kind = "command"; return run }
  finishAll(w, goal)
  const without = byTests("pass")
  without.evidence[0]!.kind = "screenshot"
  w.goalStep(goal, "validate", { kind: "ok", run: without })
  expect(w.store.goal(goal)!.reason).toBe("Not proven yet: VAL-1.")
  w.goalStep(goal, "validate", { kind: "ok", run: byTests("unproven") })
  w.goalStep(goal, "validate", { kind: "ok", run: byTests("pass") })
  expect(w.store.goal(goal)).toMatchObject({ state: "done", reason: "All 2 agreed behaviours are confirmed. The project's own tests show VAL-1, because nobody can try that here." })
  expect(about()).toMatchObject([{ by: "system", class: "engineering", summary: `The project's own tests show VAL-1 of ${goal}`, why: "Looked at VAL-1." }])
})

test("a failed behaviour becomes one repair for the task that made it, and passing closes the finding", async () => {
  const w = world(), { goal, tasks } = await w.running([{ fulfils: ["VAL-1", "VAL-2"], testPaths: ["test/a.ts"] }, { fulfils: ["VAL-3"], paths: ["src/c.ts"] }], ["VAL-1", "VAL-2", "VAL-3"])
  finishAll(w, goal)
  w.goalStep(goal, "validate", { kind: "ok", run: validation({ "VAL-1": "fail", "VAL-2": "fail", "VAL-3": "pass" }) })
  const fixes = w.store.tasks(goal).filter(task => task.spec.kind === "fix")
  expect(fixes).toHaveLength(1)
  expect(fixes[0]!.spec).toMatchObject({ fixOf: tasks[0]!, fulfils: ["VAL-1", "VAL-2"], paths: ["src/list.ts"], testPaths: ["test/a.ts"] })
  expect(fixes[0]!.spec.goal).toContain("Seen: Looked at VAL-1.")
  expect(w.store.goal(goal)!.state).toBe("running")
  expect(w.store.findings(goal, "open").map(finding => finding.assertion)).toEqual(["VAL-1", "VAL-2"])
  finishAll(w, goal)
  w.goalStep(goal, "validate", { kind: "ok", run: validation({ "VAL-1": "pass", "VAL-2": "pass", "VAL-3": "pass" }) })
  expect(w.store.goal(goal)!.state).toBe("done")
  expect(w.store.findings(goal, "open")).toEqual([])
})

test("repairs that never help go to a rescuer, then end with an exception and no question", async () => {
  const w = world({ profile: profileOf("autonomy: { plan: auto, change: auto, merge: auto }\nlimits: { fixRounds: 2, rescueRounds: 1, scopeGrowth: 10 }") }), { goal } = await w.running(), started: string[] = []
  for (let n = 0; w.store.goal(goal)!.state !== "done_with_exceptions"; n++) {
    if (n > 10) throw new Error("It never ends.")
    finishAll(w, goal)
    w.goalStep(goal, "validate", { kind: "ok", run: validation({ "VAL-1": "fail" }) })
    const fresh = w.store.tasks(goal).at(-1)!
    if (fresh.status === "todo") started.push(fresh.stage)
  }
  expect(started).toEqual(["ready", "ready", "rescue"])
  expect(w.store.goal(goal)!.reason).toContain("VAL-1 (does not hold)")
  expect(w.store.questions()).toEqual([])
})

test("the engine's own repairs never ask a person; more work from an agent does, and refusing it closes the goal", async () => {
  const w = world(), { goal } = await w.running(), failing = (): void => { finishAll(w, goal); w.goalStep(goal, "validate", { kind: "ok", run: validation({ "VAL-1": "fail" }) }) }
  failing()
  failing()
  expect(w.store.tasks(goal)).toHaveLength(3)
  expect(w.store.goal(goal)!.state).toBe("running")
  expect(w.store.questions()).toEqual([])

  expect(await w.add(goal, { paths: ["src/more.ts"] })).toMatchObject({ ok: false, needsPerson: true })
  expect(w.store.goal(goal)!.state).toBe("paused")
  expect(w.store.questions()).toMatchObject([{ class: "direction" }])
  await answer(w, "keep")
  failing()
  expect(w.store.goal(goal)!.state).toBe("done_with_exceptions")
  expect(w.store.goal(goal)!.reason).toContain("VAL-1 (does not hold)")
})

test("a goal that used up its own budget asks one money question and continues where it was", async () => {
  const w = world(), { goal, tasks: [task] } = await w.running([{}], ["VAL-1"], 3), lease = w.journal.begin(w.start(task!))
  w.store.spend(lease.attempt!, { fresh: 0, cached: 0, output: 0, usd: 3, billing: "metered" })
  w.journal.settle(lease, { kind: "ok", patch: patchOf(["src/list.ts"]), base: "c0" })
  expect(w.store.goal(goal)!.state).toBe("paused")
  expect(w.store.questions()).toMatchObject([{ class: "spend_limit", goal }])
  w.kernel.outOfBudget(goal)
  expect(w.store.questions()).toHaveLength(1)
  // The finished work is kept.
  expect(w.store.task(task!)!.stage).toBe("check")
  await answer(w, "more")
  expect(w.store.goal(goal)).toMatchObject({ state: "running", budgetUsd: 6 })
})

test("stopping at the budget lists what is missing", async () => {
  const w = world(), { goal } = await w.running()
  w.kernel.outOfBudget(goal)
  await answer(w, "stop")
  expect(w.store.goal(goal)!.state).toBe("done_with_exceptions")
  expect(w.flow.blocked().size).toBe(1)
})

// ── The journal ──────────────────────────────────────────────────────────────

test("one task has one worker, one goal one planner, the branch one merge, and one file one writer", async () => {
  const w = world(), { tasks } = await w.running([{ paths: ["src/**"] }, { paths: ["src/a.ts"] }, { paths: ["b.ts"] }, { paths: ["c.ts"] }]), [a, b, c, d] = tasks as [string, string, string, string]
  w.journal.begin(w.start(a, { writes: ["src/**"] }))
  expect(() => w.journal.begin(w.start(a))).toThrow("being worked on already")
  expect(() => w.journal.begin(w.start(b, { writes: ["src/a.ts"] }))).toThrow("the same files")
  w.until(c, "merge"); w.until(d, "merge")
  w.journal.begin(w.start(c))
  expect(() => w.journal.begin(w.start(d))).toThrow()
  expect(() => w.journal.begin({ ...w.start(b), stage: "review" })).toThrow('not ready for the step "review"')
  const goal = await w.goal(), plan = { goal, task: null, stage: "plan" as const, role: "planner" as const, route: routeOf(), reserveUsd: 0, writes: [] }
  w.journal.begin(plan)
  expect(() => w.journal.begin(plan)).toThrow("being worked on already")
  expect(() => w.journal.begin({ ...plan, goal: "G1" })).toThrow("not ready")
})

test("steps follow each other: one at a time, and only a started one can finish", async () => {
  const w = world(), { tasks: [task] } = await w.running(), lease = w.journal.begin(w.start(task!))
  expect(() => w.journal.done(lease, "session")).toThrow("never started")
  w.journal.intent(lease, "prepare")
  expect(() => w.journal.intent(lease, "session")).toThrow('"prepare" is not finished')
  w.journal.done(lease, "prepare", { computer: "c1" })
  w.journal.intent(lease, "session")
  w.journal.settle(lease, { kind: "stopped", detail: "test" })
  expect(w.store.steps(lease.id).map(step => [step.step, step.state, step.data])).toEqual([["prepare", "done", { computer: "c1" }], ["session", "void", null]])
  expect(() => w.journal.intent(lease, "session")).toThrow(LeaseLost)
})

test("the same few agents work, and two at once have different names", async () => {
  const w = world(), { tasks } = await w.running([{}, { paths: ["b.ts"] }, { paths: ["c.ts"] }])
  const [first, second] = [w.journal.begin(w.start(tasks[0]!)), w.journal.begin(w.start(tasks[1]!))]
  w.journal.settle(first, { kind: "stopped", detail: "" })
  const third = w.journal.begin(w.start(tasks[2]!))
  expect([first, second, third].map(lease => w.store.attempt(lease.attempt!)!.seat)).toEqual(["coder-1", "coder-2", "coder-1"])
})
