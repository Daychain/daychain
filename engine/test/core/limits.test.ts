// Limits of money, time and patience, as the core keeps them.

import { afterAll, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { nextWork, type Result } from "../../src/core"
import { patchOf, PERSON, profileOf, routeOf, T0, validation, world, type World } from "./helpers"

const folder = mkdtempSync(join(tmpdir(), "daychain-limits-"))
afterAll(() => rmSync(folder, { recursive: true, force: true }))

const usd = (amount: number) => ({ fresh: 0, cached: 0, output: 0, usd: amount, billing: "metered" as const })
const spend = (w: World, goal: string, task: string, amount: number): number => {
  const id = w.store.addAttempt({ goal, task, stage: "code", role: "coder", seat: `coder-${Math.random()}`, route: routeOf() })
  w.store.spend(id, usd(amount)); w.store.endAttempt(id, "refused", "check", "")
  return id
}
const next = (w: World) => nextWork({ store: w.store, flow: w.flow, profile: w.profile, now: w.clock.now, freeMb: 100_000, choose: () => routeOf() })
const answer = (w: World, option: "yes" | "no" | "stop") => w.kernel.run({ kind: "question.answer", question: w.store.questions("open")[0]!.id, option: option as "yes", text: "" }, PERSON)

test("the day begins at midnight where the owner lives, also when the machine is set to another zone", () => {
  const file = join(folder, "zone.db"), clock = { now: Date.UTC(2026, 5, 15, 9, 59) }
  const first = world({ file, clock }); first.store.setSetting("zone", "Pacific/Kiritimati"); first.store.close()
  const w = world({ file, clock }), goal = w.store.addGoal({ title: "A", body: "", budgetUsd: 1, by: PERSON, origin: null })
  const spent = (): void => { const id = w.store.addAttempt({ goal, task: null, stage: "plan", role: "planner", seat: "planner-1", route: routeOf() }); w.store.spend(id, usd(1)); w.store.endAttempt(id, "accepted", null, "") }
  spent()
  expect(w.store.spentToday()).toBe(1)
  // Fourteen hours ahead of UTC, midnight is at ten in the morning.
  clock.now = Date.UTC(2026, 5, 15, 10, 1)
  expect(w.store.spentToday()).toBe(0)
  spent()
  // A clock that jumped forward and was set back does not make its money disappear.
  clock.now = Date.UTC(2026, 5, 14, 12)
  expect(w.store.spentToday()).toBe(2)
  w.store.close()
})

test("a pause that was written while the clock was wrong does not last for years", async () => {
  const w = world(), { tasks: [task] } = await w.running()
  w.clock.now = T0 + 10 * 365 * 86_400_000
  w.step(task!, { kind: "infra", detail: "The gateway does not answer.", cause: "model" })
  expect(w.store.task(task!)!.held).not.toBeNull()
  w.clock.now = T0 + 60_000
  expect(w.store.task(task!)!.held).toBeNull()
  expect(next(w).start.map(start => start.task)).toEqual([task!])
})

test("a task that used up its budget is set aside, its judging money is kept apart, and a person's retry gives it a new one", async () => {
  const w = world({ profile: profileOf("budgets: { taskUsd: 2 }\nautonomy: { plan: auto, change: auto, merge: auto }") }), { goal, tasks: [task, other] } = await w.running([{}, { paths: ["src/b.ts"] }])
  spend(w, goal, task!, 1.6)
  expect(next(w)).toMatchObject({ spent: [task], start: [{ task: other }] })
  // What is left still pays for judging a finished change.
  w.store.setTask(task!, { stage: "review" }, "test")
  expect(next(w).start.map(start => start.task)).toContain(task!)
  w.store.setTask(task!, { stage: "code" }, "test")
  w.kernel.outOfTaskBudget(task!)
  expect(w.store.task(task!)).toMatchObject({ parked: true, reason: expect.stringContaining("$1.60 of $2") })
  expect(w.store.questions()).toEqual([])
  w.until(other!, "merged")
  expect(w.store.goal(goal)!.state).toBe("validating")
  expect((await w.kernel.run({ kind: "task.retry", task: task!, note: "Try it once more." }, PERSON)).ok).toBe(true)
  w.clock.now += 1000
  expect(w.store.spentOnTask(task!)).toBe(0)
  expect(next(w).start.map(start => start.task)).toContain(task!)
})

test("a step that usually costs more than a whole day may cost runs on an empty day, and a person is asked once about the limit", async () => {
  const w = world({ profile: profileOf("budgets: { dayUsd: 1, taskUsd: 5 }\nautonomy: { plan: auto }") }), { goal, tasks: [task] } = await w.running()
  for (const amount of [1.5, 0.1]) {
    w.clock.now += 86_400_000
    const id = w.store.addAttempt({ goal, task: null, stage: "code", role: "coder", seat: "coder-9", route: routeOf() })
    w.store.spend(id, usd(amount)); w.store.endAttempt(id, "accepted", null, "")
  }
  expect(next(w)).toMatchObject({ start: [], overDay: 1.5 })
  w.kernel.capTooLow(1.5); w.kernel.capTooLow(1.5)
  expect(w.store.questions("open")).toMatchObject([{ class: "spend_limit", question: "Raise the daily spending limit from $1 to $3?" }])
  await answer(w, "no")
  w.kernel.capTooLow(1.5)
  expect(w.store.questions("open")).toEqual([])
  // Nothing is spent on the next day yet, so waiting longer would never help. The session gets the whole day as its limit.
  w.clock.now += 86_400_000
  expect(next(w)).toMatchObject({ start: [{ task, reserveUsd: 1 }], overDay: null })
})

test("a model that fails here but works elsewhere sends the task to a rescuer; one that works nowhere only waits, and not for ever", async () => {
  const w = world(), { tasks } = await w.running([{}, { paths: ["src/b.ts"] }, { paths: ["src/c.ts"] }]), [task, other] = tasks as [string, string, string]
  const broken: Result = { kind: "infra", detail: "The answer could not be read.", cause: "model" }
  const fail = (id: string): void => { w.clock.now += 3_600_000; w.step(id, broken) }
  fail(task); fail(task)
  w.step(other)
  fail(task)
  expect(w.store.task(task)).toMatchObject({ stage: "rescue", parked: false, reason: expect.stringContaining("failed 3 times in a row") })
  for (let n = 0; n < 8; n++) fail(tasks[2]!)
  expect(w.store.task(tasks[2]!)!.stage).toBe("code")
  fail(tasks[2]!)
  expect(w.store.task(tasks[2]!)!.stage).toBe("rescue")
})

test("trying the product ends with exceptions when nobody can do it, and the answer names every behaviour in full", async () => {
  const ids = Array.from({ length: 40 }, (_, n) => `VAL-LONG-NAME-${100 + n}`)
  const w = world(), { goal, tasks: [task] } = await w.running([{ fulfils: ids }], ids)
  w.until(task!, "merged")
  for (let n = 0; w.store.goal(goal)!.state === "validating"; n++) {
    if (n > 12) throw new Error("It never ends.")
    w.clock.now += 3_600_000
    w.goalStep(goal, "validate", { kind: "infra", detail: "The browser does not start.", cause: "model" })
  }
  expect(w.store.goal(goal)!.state).toBe("done_with_exceptions")
  for (const id of ids) expect(w.store.goal(goal)!.reason).toContain(id)
})

test("proof counts only for the behaviour it was made for", async () => {
  const w = world(), { goal, tasks: [task] } = await w.running()
  w.until(task!, "merged")
  const run = validation({ "VAL-1": "pass" })
  w.goalStep(goal, "validate", { kind: "ok", run: { ...run, evidence: run.evidence.map(item => ({ ...item, assertion: null })) } })
  expect(w.store.goal(goal)!.state).not.toBe("done")
})

test("no computers for anybody holds nobody back afterwards", async () => {
  const w = world(), { tasks: [task] } = await w.running()
  for (let n = 0; n < 5; n++) w.step(task!, { kind: "infra", detail: "Docker does not answer.", cause: "outage" })
  expect(w.store.task(task!)).toMatchObject({ stage: "code", parked: false, held: null, heldTries: 0, tries: 0 })
})

test("a lower limit and a goal that is finished early end the sessions they concern", async () => {
  const w = world(), { goal, tasks: [task] } = await w.running(), lease = w.journal.begin(w.start(task!))
  w.store.spend(lease.attempt!, usd(3))
  await w.kernel.run({ kind: "cap.set", dayUsd: 5 }, PERSON)
  expect(w.stopped).toEqual([])
  await w.kernel.run({ kind: "cap.set", dayUsd: 2 }, PERSON)
  expect(w.stopped.map(item => item.attempt)).toEqual([lease.attempt!])
  expect(w.store.goal(goal)!.state).toBe("running")
  const again = w.journal.begin(w.start(task!))
  w.kernel.outOfBudget(goal)
  await answer(w, "stop")
  expect(w.stopped.map(item => item.attempt)).toEqual([lease.attempt!, again.attempt!])
})

test("a change that is a person's decision for several reasons names each with all its files, and the approval is on record for each", async () => {
  const licences = Array.from({ length: 30 }, (_, n) => `packages/part-${n}/LICENSE`), paths = ["src/a.ts", "docs/promises.md", "AGENTS.md", ...licences]
  const w = world({ profile: profileOf("limits: { scopeGrowth: 1 }\npaths: { promises: [docs/promises.md] }\nautonomy: { plan: auto, change: auto, merge: auto }") })
  const { tasks: [task] } = await w.running([{ paths: ["src/a.ts", "docs/promises.md", "AGENTS.md", "packages/**"] }]), patch = patchOf(paths)
  w.step(task!, { kind: "ok", patch, base: "c0" }); w.step(task!); w.step(task!)
  const [question] = w.store.questions("open")
  expect(question!.class).toBe("legal")
  for (const path of paths.slice(1)) expect(question!.advice).toContain(path)
  await answer(w, "yes")
  const made = w.store.decisions(0).filter(decision => decision.task === task && decision.by === PERSON)
  expect(made.map(decision => decision.class).toSorted()).toEqual(["direction", "legal", "promise"])
  for (const decision of made) expect(decision.why).toContain(patch.digest.slice(0, 16))
  expect(made.find(decision => decision.class === "legal")!.why).toContain(licences.at(-1)!)
})
