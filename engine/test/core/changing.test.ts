// Goals, agreements and tasks that somebody changes, also while an agent is working on them at that moment.

import { expect, test } from "bun:test"
import type { ActionResult, Assertion, EngineAction, Principal } from "../../src/contract"
import { contractDigest, nextWork, programFor, snapshot } from "../../src/core"
import { proposalOf } from "../../src/core/agreement"
import { assertion, patchOf, PERSON, profileOf, routeOf, spec, validation, world, type World } from "./helpers"

const DESK = programFor("desk", "ana"), say = (w: World, action: EngineAction, actor: Principal = PERSON): Promise<ActionResult> => w.kernel.run(action, actor)
const usd = (amount: number) => ({ fresh: 0, cached: 0, output: 0, usd: amount, billing: "metered" as const })
const no = (result: ActionResult, about: string | RegExp): void => { expect(result.ok).toBe(false); expect(result.note).toMatch(about) }
/** Everything that may start now, in the order in which it does. */
const next = (w: World): string[] => nextWork({ store: w.store, flow: w.flow, profile: w.profile, now: w.now(), freeMb: 100_000, choose: () => routeOf(), goesOn: true, terms: () => ({ dollars: true, slots: null }) } as never).start.map(start => start.task ?? start.goal)

// ── Goals ────────────────────────────────────────────────────────────────────

test("new words for a goal that nobody agreed to yet are planned anew, and a planner at work is stopped", async () => {
  const w = world(), made = await say(w, { kind: "goal.create", title: "A list", body: "Of plants.", budgetUsd: 5, origin: null }), goal = made.id!
  const lease = w.journal.begin({ goal, task: null, stage: "plan", role: "planner", route: routeOf(), reserveUsd: 0.05, writes: [] })
  expect((await say(w, { kind: "goal.change", goal, title: "A catalogue" })).ok).toBe(true)
  expect(w.store.goal(goal)).toMatchObject({ title: "A catalogue", body: "Of plants.", state: "draft" })
  expect(w.stopped.map(item => item.attempt)).toEqual([lease.attempt!])
  expect(w.journal.holds(lease)).toBe(false)
  // With a list that nobody agreed to: the list is written again, and its tasks go.
  w.freeze(goal, ["VAL-1"])
  const draft = (await w.add(goal)).id!
  expect((await say(w, { kind: "goal.change", goal, body: "Of plants and trees." }, DESK)).ok).toBe(true)
  expect(w.store.task(draft)!.status).toBe("canceled")
  expect(w.kernel.sentBack(goal)).toContain("changed after this list")
  // Said again it is nothing new, and what does not make sense is refused.
  expect((await say(w, { kind: "goal.change", goal, body: "Of plants and trees." })).note).toContain("already")
  no(await say(w, { kind: "goal.change", goal, title: " " }), "title")
  no(await say(w, { kind: "goal.change", goal: "G99", title: "x" }), "no goal")
})

test("what was agreed stays when a person changes the words of a goal that has begun", async () => {
  const w = world(), { goal, tasks: [task] } = await w.running([{}]), lease = w.journal.begin(w.start(task!)), digest = w.store.contract(goal)!.digest
  expect(await say(w, { kind: "goal.change", goal, title: "Another name" }, DESK)).toMatchObject({ ok: false, needsPerson: true })
  expect((await say(w, { kind: "goal.change", goal, title: "Another name" })).note).toContain("What was agreed stays")
  expect(w.store.goal(goal)).toMatchObject({ title: "Another name", state: "running" })
  expect(w.store.contract(goal)!.digest).toBe(digest)
  expect(w.journal.holds(lease)).toBe(true)
})

test("a budget goes up by a person, never below what is spent, and lets a goal go on that had used it up", async () => {
  const w = world(), { goal, tasks: [task] } = await w.running([{}], ["VAL-1"], 1)
  const lease = w.journal.begin(w.start(task!))
  w.store.spend(lease.attempt!, usd(0.9))
  w.journal.settle(lease, { kind: "stopped", detail: "The budget of the goal is used up" })
  w.kernel.outOfBudget(goal)
  expect(w.store.goal(goal)!.state).toBe("paused")
  expect(w.store.questions()).toHaveLength(1)
  no(await say(w, { kind: "goal.change", goal, budgetUsd: 0.5 }), /spent/)
  expect((await say(w, { kind: "goal.change", goal, budgetUsd: 20 }, DESK)).needsPerson).toBe(true)
  expect((await say(w, { kind: "goal.change", goal, budgetUsd: 20 })).ok).toBe(true)
  expect(w.store.goal(goal)).toMatchObject({ state: "running", budgetUsd: 20 })
  expect(w.store.questions()).toHaveLength(0)
  // Less is for a program too.
  expect((await say(w, { kind: "goal.change", goal, budgetUsd: 10 }, DESK)).ok).toBe(true)
})

test("goals get their turn in the order that somebody gave them", async () => {
  const w = world({ profile: profileOf("autonomy: { plan: auto, change: auto, merge: auto }\nlimits: { slots: 1 }") }), a = await w.running([{ paths: ["a.ts"] }]), b = await w.running([{ paths: ["b.ts"] }]), c = await w.running([{ paths: ["c.ts"] }])
  expect(next(w)).toEqual([a.tasks[0]!])
  expect((await say(w, { kind: "goal.move", goal: c.goal, position: 1 })).note).toContain("number 1 of 3")
  expect(next(w)).toEqual([c.tasks[0]!])
  expect((await say(w, { kind: "goal.move", goal: b.goal, position: 2 }, DESK)).ok).toBe(true)
  expect(w.store.goals().toSorted((x, y) => x.position - y.position).map(goal => goal.id)).toEqual([c.goal, b.goal, a.goal])
  expect((await say(w, { kind: "goal.move", goal: b.goal, position: 2 })).note).toContain("already")
  no(await say(w, { kind: "goal.move", goal: b.goal, position: 0 }), "whole number")
  // Again and again between the same two: numbers between them run out, and it still works.
  for (let n = 0; n < 70; n++) { const [, second, third] = w.store.goals().toSorted((x, y) => x.position - y.position); expect((await say(w, { kind: "goal.move", goal: third!.id, position: 2 })).ok).toBe(true); expect(w.store.goals().toSorted((x, y) => x.position - y.position)[1]!.id).toBe(third!.id); expect(second!.id).not.toBe(third!.id) }
  await say(w, { kind: "goal.cancel", goal: a.goal, note: "" })
  no(await say(w, { kind: "goal.move", goal: a.goal, position: 1 }), "already canceled")
})

test("a held goal finishes the step that runs and starts no other, and the rest goes on", async () => {
  const w = world(), a = await w.running([{ paths: ["a.ts"] }, { paths: ["b.ts"] }]), b = await w.running([{ paths: ["c.ts"] }]), lease = w.journal.begin(w.start(a.tasks[0]!))
  expect((await say(w, { kind: "goal.pause", goal: a.goal, note: "The text comes tomorrow." })).note).toContain("One step".toLowerCase().slice(4))
  expect(w.stopped).toEqual([])
  expect(next(w)).toEqual([b.tasks[0]!])
  w.journal.settle(lease, { kind: "ok", patch: patchOf(["a.ts"]), base: "c0" })
  expect(w.store.task(a.tasks[0]!)!.stage).toBe("check")
  expect(next(w)).toEqual([b.tasks[0]!])
  expect(snapshot(w.store, w.flow, w.profile, true).goals.find(goal => goal.id === a.goal)).toMatchObject({ state: "paused", paused: { by: PERSON, why: "The text comes tomorrow." } })
  // The kernel refuses it too, not only the choice of work.
  expect(() => w.journal.begin(w.start(a.tasks[1]!))).toThrow()
  expect((await say(w, { kind: "goal.pause", goal: a.goal, note: "" })).note).toContain("held already")
  expect((await say(w, { kind: "goal.resume", goal: a.goal })).ok).toBe(true)
  expect(next(w)).toContain(a.tasks[0]!)
  expect((await say(w, { kind: "goal.resume", goal: a.goal })).note).toContain("Nobody holds")
  no(await say(w, { kind: "goal.pause", goal: "G9", note: "" }), "no goal")
})

test("a goal that waits for something else than a person's hold says what for", async () => {
  const w = world(), { goal } = await w.running([{}], ["VAL-1"], 1)
  w.kernel.outOfBudget(goal)
  no(await say(w, { kind: "goal.resume", goal }), /another reason/)
  await say(w, { kind: "goal.pause", goal, note: "" })
  expect((await say(w, { kind: "goal.resume", goal })).note).toContain("still waits")
})

test("finishing accepts what is there: work stops, open tasks go, and what is missing is on the record", async () => {
  const w = world(), { goal, tasks } = await w.running([{ paths: ["a.ts"] }, { paths: ["b.ts"], fulfils: ["VAL-2"] }], ["VAL-1", "VAL-2"])
  w.until(tasks[0]!, "merge")
  const landing = w.journal.begin(w.start(tasks[0]!))
  w.journal.intent(landing, "land")
  no(await say(w, { kind: "goal.finish", goal, note: "Enough." }), "being merged")
  w.journal.settle(landing, { kind: "ok", commit: "c1" })
  const lease = w.journal.begin(w.start(tasks[1]!))
  expect(await say(w, { kind: "goal.finish", goal, note: "Enough." }, DESK)).toMatchObject({ needsPerson: true })
  const ended = await say(w, { kind: "goal.finish", goal, note: "Enough." })
  expect(ended.note).toContain("1 task of it is merged")
  expect(w.store.goal(goal)!.state).toBe("done_with_exceptions")
  expect(next(w)).toEqual([])
  expect(w.stopped.map(item => item.attempt)).toEqual([lease.attempt!])
  no(await say(w, { kind: "goal.finish", goal, note: "" }), "already done")
  // Nobody but a person takes that back.
  expect(await say(w, { kind: "task.retry", task: tasks[1]!, note: "" }, DESK)).toMatchObject({ needsPerson: true })
  no(await say(w, { kind: "task.retry", task: tasks[1]!, note: "" }, "agent:orchestrator-1"), "by hand")
  expect((await say(w, { kind: "task.retry", task: tasks[1]!, note: "" })).ok).toBe(true)
  expect(w.store.goal(goal)!.state).toBe("running")
})

// ── What was agreed ──────────────────────────────────────────────────────────

const other = (id: string, behaviour: string): Assertion => ({ ...assertion(id), behaviour })

test("who does it and how the world is stay with a point that comes back without them", async () => {
  const w = world(), goal = (await say(w, { kind: "goal.create", title: "Book", body: "", budgetUsd: 10, origin: null })).id!, of: Assertion = { ...assertion("VAL-1"), who: "your customers", given: { now: "Tuesday 08:30" } }, { who, given, ...plain } = of
  const digest = contractDigest({ goal, version: 1, assertions: [of] })
  expect(w.kernel.freeze({ goal, version: 1, assertions: [of], digest }, [], "agent:planner-1").note).toContain("is frozen")
  // An app shows who does it with a capital. That is no other point.
  for (const same of [plain, { ...plain, who: "Your customers" }]) expect((await say(w, { kind: "contract.propose", goal, assertions: [same], note: "" })).note).toContain("already")
  await say(w, { kind: "contract.propose", goal, assertions: [{ ...plain, behaviour: "Something else is seen." }, { ...assertion("VAL-2"), who: "you" }], note: "" })
  expect(proposalOf(w.store, goal)!.assertions).toEqual([{ ...of, behaviour: "Something else is seen." }, { ...assertion("VAL-2"), who: "you" }])
  await say(w, { kind: "contract.propose", goal, assertions: [{ ...of, given: { now: "Friday 17:00" } }], note: "" })
  expect(proposalOf(w.store, goal)!.assertions[0]!.given).toEqual({ now: "Friday 17:00" })
})

test("another list counts only once a person agreed to exactly that one", async () => {
  const w = world(), { goal, tasks: [task] } = await w.running([{}]), first = w.store.contract(goal)!, lease = w.journal.begin(w.start(task!))
  expect((await say(w, { kind: "contract.propose", goal, assertions: [...first.assertions, assertion("VAL-2")], note: "It needs both." }, DESK)).note).toContain("1 new")
  expect(w.store.contract(goal)!.digest).toBe(first.digest)
  expect(w.journal.holds(lease)).toBe(true)
  const seen = proposalOf(w.store, goal)!
  expect(snapshot(w.store, w.flow, w.profile, true).proposed).toEqual([{ goal, digest: seen.digest, by: DESK, note: "It needs both.", at: w.now(), what: "1 new" }])
  // Somebody proposes another one in the meantime: what was looked at is not what would be agreed to.
  await say(w, { kind: "contract.propose", goal, assertions: [...first.assertions, assertion("VAL-3")], note: "" }, DESK)
  no(await say(w, { kind: "contract.agree", goal, digest: seen.digest }), "not what you saw")
  expect(await say(w, { kind: "contract.agree", goal, digest: proposalOf(w.store, goal)!.digest }, DESK)).toMatchObject({ needsPerson: true })
  expect((await say(w, { kind: "contract.propose", goal, assertions: first.assertions, note: "" })).note).toContain("already")
  no(await say(w, { kind: "contract.propose", goal, assertions: [], note: "" }), /./)
  expect(w.store.contracts(goal)).toHaveLength(1)
})

test("agreeing to more in the middle of the work leaves what runs alone, and only the new part is planned", async () => {
  const w = world(), { goal, tasks } = await w.running([{ paths: ["a.ts"] }]), lease = w.journal.begin(w.start(tasks[0]!)), first = w.store.contract(goal)!
  await say(w, { kind: "contract.propose", goal, assertions: [...first.assertions, assertion("VAL-2")], note: "Also this." })
  const agreed = await say(w, { kind: "contract.agree", goal, digest: proposalOf(w.store, goal)!.digest })
  expect(agreed.note).toContain("Version 2")
  expect(w.store.contract(goal)).toMatchObject({ version: 2, digest: contractDigest({ goal, version: 2, assertions: [...first.assertions, assertion("VAL-2")] }) })
  expect(w.journal.holds(lease)).toBe(true)
  expect(w.kernel.more(goal)).toEqual({ tasks: [tasks[0]!], open: ["VAL-2"] })
  expect(proposalOf(w.store, goal)).toBeNull()
  expect(snapshot(w.store, w.flow, w.profile, true).proposed).toEqual([])
  // What runs is stored although the goal is being planned again.
  w.journal.settle(lease, { kind: "ok", patch: patchOf(["a.ts"]), base: "c0" })
  expect(w.store.task(tasks[0]!)!.stage).toBe("check")
  const added = await w.add(goal, { paths: ["b.ts"], fulfils: ["VAL-2"] })
  expect(added.ok).toBe(true)
  w.goalStep(goal, "plan", { kind: "ok" })
  expect(w.store.goal(goal)!.state).toBe("running")
  expect(w.kernel.more(goal)).toBeNull()
  expect(w.store.task(tasks[0]!)!.stage).toBe("check")
  // Said again with the list that counts now: nothing new.
  expect((await say(w, { kind: "contract.agree", goal, digest: w.store.contract(goal)!.digest })).ok).toBe(true)
  no(await say(w, { kind: "contract.agree", goal, digest: first.digest }), "not what you saw")
})

test("a changed behaviour has its work made again, and one that nobody wants any more takes its task along", async () => {
  const w = world(), { goal, tasks } = await w.running([{ paths: ["a.ts"] }, { paths: ["b.ts"], fulfils: ["VAL-2"] }, { paths: ["c.ts"], fulfils: ["VAL-1", "VAL-2"] }], ["VAL-1", "VAL-2"])
  w.until(tasks[0]!, "review")
  const reviewing = w.journal.begin(w.start(tasks[0]!)), second = w.journal.begin(w.start(tasks[1]!))
  await say(w, { kind: "contract.propose", goal, assertions: [other("VAL-1", "A person sees two lists.")], note: "" })
  expect((await say(w, { kind: "contract.agree", goal, digest: proposalOf(w.store, goal)!.digest })).note).toContain("The tasks that are there take care of it")
  expect(w.stopped.map(item => item.attempt).sort()).toEqual([reviewing.attempt!, second.attempt!].sort())
  expect(w.store.task(tasks[0]!)).toMatchObject({ stage: "tests", status: "in_progress" })
  expect(w.store.task(tasks[1]!)!.status).toBe("canceled")
  expect(w.store.task(tasks[2]!)!.spec.fulfils).toEqual(["VAL-1"])
  expect(w.store.messagesOn(tasks[0]!).at(-1)!.body).toContain("two lists")
  expect(w.store.goal(goal)!.state).toBe("running")
  // The change that was made is still there to go on from.
  expect(w.store.change(tasks[0]!, "code")).not.toBeNull()
})

test("a behaviour that is merged and then changed gets a new task, and nothing is agreed while a change is being merged", async () => {
  const w = world(), { goal, tasks } = await w.running([{ paths: ["a.ts"] }, { paths: ["b.ts"], fulfils: ["VAL-2"] }], ["VAL-1", "VAL-2"])
  w.until(tasks[0]!, "merge")
  const landing = w.journal.begin(w.start(tasks[0]!))
  w.journal.intent(landing, "land")
  await say(w, { kind: "contract.propose", goal, assertions: [other("VAL-1", "A person sees two lists."), assertion("VAL-2")], note: "" })
  const { digest } = proposalOf(w.store, goal)!
  no(await say(w, { kind: "contract.agree", goal, digest }), "being merged")
  w.journal.settle(landing, { kind: "ok", commit: "c1" })
  expect((await say(w, { kind: "contract.agree", goal, digest })).ok).toBe(true)
  expect(w.kernel.more(goal)).toMatchObject({ open: ["VAL-1"] })
  expect(w.store.goal(goal)!.state).toBe("contract")
})

test("an agreement before any work replaces the plan, and one that waits for a yes is answered with it", async () => {
  const w = world({ profile: profileOf("autonomy: { plan: ask, change: auto, merge: auto }") }), goal = await w.goal(["VAL-1"]), task = (await w.add(goal)).id!
  w.goalStep(goal, "plan", { kind: "ok" })
  expect(w.store.goal(goal)!.state).toBe("planned")
  await say(w, { kind: "contract.propose", goal, assertions: [assertion("VAL-1"), assertion("VAL-2")], note: "" }, DESK)
  expect((await say(w, { kind: "contract.agree", goal, digest: proposalOf(w.store, goal)!.digest })).ok).toBe(true)
  expect(w.store.goal(goal)!.state).toBe("contract")
  expect(w.store.task(task)!.status).toBe("canceled")
  expect(w.store.questions()).toHaveLength(0)
  // It is agreed already, so the plan is not asked about again.
  await w.add(goal, { fulfils: ["VAL-1", "VAL-2"] })
  w.goalStep(goal, "plan", { kind: "ok" })
  expect(w.store.goal(goal)!.state).toBe("running")
})

test("a goal is not done before what was agreed later is true as well", async () => {
  const w = world(), { goal, tasks } = await w.running([{ paths: ["a.ts"] }])
  await say(w, { kind: "contract.propose", goal, assertions: [assertion("VAL-1"), assertion("VAL-2")], note: "" })
  await say(w, { kind: "contract.agree", goal, digest: proposalOf(w.store, goal)!.digest })
  const more = (await w.add(goal, { paths: ["b.ts"], fulfils: ["VAL-2"] })).id!
  w.goalStep(goal, "plan", { kind: "ok" })
  w.store.setTask(more, { stage: "code" }, "The tests are written.")
  w.until(tasks[0]!, "merged")
  expect(w.store.goal(goal)!.state).toBe("running")
  w.until(more, "merged")
  expect(w.store.goal(goal)!.state).toBe("validating")
  w.goalStep(goal, "validate", { kind: "ok", run: validation({ "VAL-1": "pass", "VAL-2": "pass" }) })
  expect(w.store.goal(goal)!.state).toBe("done")
})

// ── Tasks ────────────────────────────────────────────────────────────────────

test("a task that asks for something else is made again from its tests, and whoever made it is stopped", async () => {
  const w = world(), { tasks: [task] } = await w.running([{}]), lease = w.journal.begin(w.start(task!)), was = w.store.task(task!)!.spec
  expect((await say(w, { kind: "task.change", task: task!, spec: { ...was, goal: "Show the list, newest first." } }, DESK)).note).toContain("was stopped")
  expect(w.journal.holds(lease)).toBe(false)
  expect(w.stopped).toHaveLength(1)
  expect(w.store.task(task!)).toMatchObject({ stage: "tests", spec: { goal: "Show the list, newest first." } })
  expect((await say(w, { kind: "task.change", task: task!, spec: w.store.task(task!)!.spec })).note).toContain("already")
  // What breaks the rules changes nothing, and nobody is stopped for it.
  const running = w.journal.begin(w.start(task!))
  no(await say(w, { kind: "task.change", task: task!, spec: { ...was, check: "nothing-like-it" } }), /nothing-like-it|check/)
  expect(w.journal.holds(running)).toBe(true)
  expect(w.stopped).toHaveLength(1)
  no(await say(w, { kind: "task.change", task: "T99", spec: was }), "no task")
  no(await say(w, { kind: "task.change", task: task!, spec: null as never }), /./)
  expect(w.journal.holds(running)).toBe(true)
})

test("a change that is being merged is not touched any more", async () => {
  const w = world(), { tasks: [task] } = await w.running([{}])
  w.until(task!, "merge")
  const lease = w.journal.begin(w.start(task!)), was = w.store.task(task!)!.spec
  w.journal.intent(lease, "land")
  for (const action of [{ kind: "task.change", task: task!, spec: { ...was, goal: "Other." } }, { kind: "task.split", task: task!, into: [was, was] }, { kind: "change.refuse", task: task!, note: "No." }, { kind: "work.take", piece: task!, until: w.now() + 1000 }] as EngineAction[]) no(await say(w, action), "being merged")
  expect(w.journal.holds(lease)).toBe(true)
})

test("the parts of a split task take its place in the row", async () => {
  const w = world(), { goal, tasks: [first, big, last] } = await w.running([{ paths: ["a.ts"] }, { paths: ["b.ts", "c.ts"], testPaths: ["test/bc.test.ts"], fulfils: ["VAL-1", "VAL-2"] }, { paths: ["d.ts"] }], ["VAL-1", "VAL-2"])
  await say(w, { kind: "task.depend", task: big!, on: [first!] })
  await say(w, { kind: "task.depend", task: last!, on: [big!] })
  const lease = w.journal.begin(w.start(first!))
  const parts = [spec({ title: "The one", paths: ["b.ts"], fulfils: ["VAL-1"] }), spec({ title: "The other", paths: ["c.ts"], fulfils: ["VAL-2"], depends: ["#1"] })]
  // A behaviour that no part takes over would be lost.
  no(await say(w, { kind: "task.split", task: big!, into: [parts[0]!, { ...parts[1]!, fulfils: ["VAL-1"] }] }), "VAL-2")
  expect(w.store.task(big!)!.status).toBe("todo")
  const split = await say(w, { kind: "task.split", task: big!, into: parts }, DESK), [one, two] = split.ids!
  expect(split.ok).toBe(true)
  expect(w.store.task(big!)!.status).toBe("canceled")
  expect(w.store.task(one!)!.spec).toMatchObject({ title: "The one", depends: [first!] })
  expect(w.store.task(two!)!.spec.depends.toSorted()).toEqual([first!, one!].toSorted())
  expect(w.store.task(last!)!.spec.depends.toSorted()).toEqual([one!, two!].toSorted())
  expect(w.journal.holds(lease)).toBe(true)
  expect(w.store.goal(goal)!.state).toBe("running")
  no(await say(w, { kind: "task.split", task: one!, into: [parts[0]!] }), "2 to")
  no(await say(w, { kind: "task.split", task: big!, into: parts }), "already canceled")
})

test("a task waits for others from its next step on, and never in a circle", async () => {
  const w = world(), { tasks: [a, b] } = await w.running([{ paths: ["a.ts"] }, { paths: ["b.ts"] }]), lease = w.journal.begin(w.start(b!))
  expect((await say(w, { kind: "task.depend", task: b!, on: [a!] }, DESK)).note).toContain("finishes")
  expect(w.journal.holds(lease)).toBe(true)
  w.journal.settle(lease, { kind: "ok", patch: patchOf(["b.ts"]), base: "c0" })
  expect(next(w)).toEqual([a!])
  no(await say(w, { kind: "task.depend", task: a!, on: [b!] }), "circle")
  no(await say(w, { kind: "task.depend", task: a!, on: ["T77"] }), "T77")
  no(await say(w, { kind: "task.depend", task: a!, on: [a!] }), /./)
  expect((await say(w, { kind: "task.depend", task: b!, on: [] })).ok).toBe(true)
  expect(next(w).toSorted()).toEqual([a!, b!].toSorted())
})

test("a task is given to a model that may write code, as long as somebody is left to judge it", async () => {
  const w = world({ profile: profileOf("autonomy: { plan: auto, change: auto, merge: auto }") }), { tasks: [task] } = await w.running([{}])
  const big = w.profile.roles.senior[0]!
  no(await say(w, { kind: "task.assign", task: task!, pick: { harness: "h", model: "nobody", effort: "low" } }), "not set for writing code")
  const given = await say(w, { kind: "task.assign", task: task!, pick: big }, DESK)
  if (given.ok) { expect(w.store.task(task!)!.pick).toEqual(big); expect((await say(w, { kind: "task.assign", task: task!, pick: big })).note).toContain("already") } else expect(given.note).toContain("nobody is left to judge")
  expect((await say(w, { kind: "task.assign", task: task!, pick: null })).ok).toBe(true)
  expect(w.store.task(task!)!.pick).toBeNull()
})
