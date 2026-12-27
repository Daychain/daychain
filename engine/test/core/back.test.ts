// Work that goes back to its maker, work that a person takes over for a while, and work that is taken out of the product again.

import { expect, test } from "bun:test"
import type { ActionResult, EngineAction, Patch, Principal } from "../../src/contract"
import { nextWork, programFor } from "../../src/core"
import { parsePatch } from "../../src/git/patch"
import { PERSON, routeOf, validation, world, type World } from "./helpers"

const DESK = programFor("desk", "ana"), OTHERS = programFor("desk", "ben"), HOUR = 3_600_000
const say = (w: World, action: EngineAction, actor: Principal = PERSON, prepared = {}): Promise<ActionResult> => w.kernel.run(action, actor, { prepared })
const no = (result: ActionResult, about: string | RegExp): void => { expect(result.ok).toBe(false); expect(result.note).toMatch(about) }
const next = (w: World): string[] => nextWork({ store: w.store, flow: w.flow, profile: w.profile, now: w.now(), freeMb: 100_000, choose: () => routeOf(), goesOn: true, terms: () => ({ dollars: true, slots: null }) } as never).start.map(start => start.task ?? start.goal)
const added = (path: string, line = "one"): Patch => parsePatch(`diff --git a/${path} b/${path}\nnew file mode 100644\nindex 0000000000000000000000000000000000000000..1111111111111111111111111111111111111111\n--- /dev/null\n+++ b/${path}\n@@ -0,0 +1 @@\n+${line}\n`)
const both = (...patches: Patch[]): Patch => parsePatch(patches.map(patch => patch.text).join(""))

// ── Sent back ────────────────────────────────────────────────────────────────

test("a change that is sent back reaches its maker with every remark, and whoever judged it is stopped", async () => {
  const w = world(), { tasks: [task] } = await w.running([{}])
  no(await say(w, { kind: "change.refuse", task: task!, note: "No." }), "no change yet")
  w.until(task!, "review")
  const lease = w.journal.begin(w.start(task!)), seen = w.store.change(task!, "code")!
  no(await say(w, { kind: "change.refuse", task: task!, digest: "old", note: "No." }), "newer change")
  no(await say(w, { kind: "change.refuse", task: task!, note: " " }), "Say what is wrong")
  no(await say(w, { kind: "change.refuse", task: task!, note: "", remarks: [{ file: "a", line: 0, text: "x" }] }), "A remark names")
  expect(w.journal.holds(lease)).toBe(true)
  const long = "The total is wrong with tax. ".repeat(120).trim(), sent = await say(w, { kind: "change.refuse", task: task!, digest: seen.patch.digest, note: "Close, but not yet.", remarks: [{ file: "src/list.ts", line: 4, text: long }, { file: "src/list.ts", line: 9, text: "This name says nothing." }] })
  expect(sent.note).toContain("your note and 2 remarks")
  expect(w.journal.holds(lease)).toBe(false)
  expect(w.stopped.map(item => item.attempt)).toEqual([lease.attempt!])
  expect(w.store.task(task!)).toMatchObject({ stage: "code", status: "in_progress", tries: 1 })
  // Nothing of it is cut: the maker reads it with the attempt that was refused.
  const { outcome, reason, detail } = w.store.attempt(seen.attempt)!
  expect([outcome, reason]).toEqual(["refused", "review"])
  for (const part of ["Close, but not yet.", long, "src/list.ts, line 9: This name says nothing."]) expect(detail).toContain(part)
  // It is past that point now, so the same wish again is refused, and nothing is counted twice.
  no(await say(w, { kind: "change.refuse", task: task!, note: "No." }), "not finished")
  expect(w.store.change(task!, "code")!.patch.digest).toBe(seen.patch.digest)
})

test("a program sends back too, and that is one of the tries", async () => {
  const w = world(), { tasks: [task] } = await w.running([{}])
  w.until(task!, "merge")
  expect((await say(w, { kind: "change.refuse", task: task!, note: "The empty list is missing." }, DESK)).ok).toBe(true)
  expect(w.store.task(task!)).toMatchObject({ stage: "code" })
  expect(w.store.task(task!)!.tries).toBeGreaterThan(0)
  w.until(task!, "merged")
  no(await say(w, { kind: "change.refuse", task: task!, note: "No." }), "already done")
})

// ── Taken over by a person ───────────────────────────────────────────────────

const lies = { taken: { branch: "daychain-T1", commit: "c0" } }

test("nobody begins on a piece that somebody has, and it is free again after its time", async () => {
  const w = world(), { goal, tasks: [a, b] } = await w.running([{ paths: ["a.ts"] }, { paths: ["b.ts"] }]), lease = w.journal.begin(w.start(a!))
  no(await say(w, { kind: "work.take", piece: a!, until: w.now() + 100 * HOUR }, PERSON, lies), "at most 72 hours")
  const taken = await say(w, { kind: "work.take", piece: a!, until: w.now() + 4 * HOUR, note: "I know this part." }, PERSON, lies)
  expect(taken.note).toContain("was stopped")
  expect(w.stopped.map(item => item.attempt)).toEqual([lease.attempt!])
  expect(next(w)).toEqual([b!])
  expect(() => w.journal.begin(w.start(a!))).toThrow()
  no(await say(w, { kind: "work.take", piece: a!, until: w.now() + HOUR }, OTHERS, lies), "ana has")
  no(await say(w, { kind: "work.take", piece: goal, until: w.now() + HOUR }, OTHERS, lies), "ana has")
  no(await say(w, { kind: "work.return", piece: a!, note: "" }, OTHERS), "not you")
  // Taking it again is asking for more time, for the person and for their own program.
  expect((await say(w, { kind: "work.take", piece: a!, until: w.now() + 6 * HOUR }, DESK, lies)).ok).toBe(true)
  expect(w.store.taken()).toHaveLength(1)
  w.clock.now += 5 * HOUR
  expect(next(w)).toEqual([b!])
  w.clock.now += 2 * HOUR
  expect(w.store.taken()).toEqual([])
  expect(next(w).toSorted()).toEqual([a!, b!].toSorted())
})

test("what is brought back is checked and judged like any other work, and tests in it are where a tester begins", async () => {
  const w = world(), { tasks: [task] } = await w.running([{ paths: ["src/a.ts"], testPaths: ["test/a.test.ts"] }])
  w.until(task!, "code")
  await say(w, { kind: "work.take", piece: task!, until: w.now() + HOUR }, PERSON, lies)
  no(await say(w, { kind: "work.return", piece: task!, note: "" }, PERSON, { begun: { base: "c0", patch: both(added("src/a.ts"), added("src/z.ts")) } }), "src/z.ts")
  expect(w.store.taken()).toHaveLength(1)
  const back = await say(w, { kind: "work.return", piece: task!, note: "The rounding was the point." }, DESK, { begun: { base: "c0", patch: added("src/a.ts") } })
  expect(back.note).toContain("checked and reviewed like all work")
  expect(w.store.task(task!)).toMatchObject({ stage: "check", status: "in_progress" })
  expect(w.store.taken()).toEqual([])
  expect(w.store.attempt(w.store.change(task!, "code")!.attempt)).toMatchObject({ outcome: "accepted", pick: { harness: "person" } })
  expect(w.store.messagesOn(task!).at(-1)!.body).toBe("The rounding was the point.")
  // Twice is once.
  no(await say(w, { kind: "work.return", piece: task!, note: "" }, PERSON, { begun: { base: "c0", patch: added("src/a.ts") } }), "given back already")
  expect((await say(w, { kind: "work.return", piece: task!, note: "" })).ok).toBe(true)
  w.until(task!, "review")

  // With tests of its own, somebody else writes the ones that judge it, and goes on from these.
  await say(w, { kind: "work.take", piece: task!, until: w.now() + HOUR }, PERSON, lies)
  await say(w, { kind: "work.return", piece: task!, note: "" }, PERSON, { begun: { base: "c0", patch: both(added("src/a.ts", "two"), added("test/a.test.ts")) } })
  expect(w.store.task(task!)!.stage).toBe("tests")
  expect(w.store.begun(w.store.task(task!)!.goal, task!)!.patch.files.map(file => file.path)).toEqual(["test/a.test.ts"])
  w.step(task!)
  expect(w.store.begun(w.store.task(task!)!.goal, task!)).toBeNull()
})

test("work comes back after its time only when nobody went on with it, and a person may free what somebody left", async () => {
  const w = world(), { tasks: [a, b] } = await w.running([{ paths: ["src/a.ts"] }, { paths: ["src/b.ts"] }]), patch = (path: string) => ({ begun: { base: "c0", patch: added(path) } })
  for (const piece of [a!, b!]) await say(w, { kind: "work.take", piece, until: w.now() + HOUR }, PERSON, lies)
  w.clock.now += 2 * HOUR
  w.step(b!)
  expect((await say(w, { kind: "work.return", piece: a!, note: "" }, PERSON, patch("src/a.ts"))).ok).toBe(true)
  no(await say(w, { kind: "work.return", piece: b!, note: "" }, PERSON, patch("src/b.ts")), "worked on since")
  await say(w, { kind: "work.take", piece: b!, until: w.now() + HOUR }, OTHERS, lies)
  expect((await say(w, { kind: "work.return", piece: b!, note: "" }, PERSON)).ok).toBe(true)
  expect(next(w)).toContain(b!)
  no(await say(w, { kind: "work.return", piece: "T99", note: "" }), "Nobody has taken")
})

test("a whole goal is taken, and what comes back goes to the tasks whose files it changes", async () => {
  const w = world(), { goal, tasks: [a, b] } = await w.running([{ paths: ["src/a.ts"], testPaths: ["test/a.test.ts"] }, { paths: ["src/b.ts"], testPaths: ["test/b.test.ts"] }])
  w.until(a!, "code"); w.until(b!, "code")
  await say(w, { kind: "work.take", piece: goal, until: w.now() + HOUR }, PERSON, lies)
  expect(next(w)).toEqual([])
  no(await say(w, { kind: "work.take", piece: a!, until: w.now() + HOUR }, OTHERS, lies), "ana has")
  no(await say(w, { kind: "work.return", piece: goal, note: "" }, PERSON, { begun: { base: "c0", patch: both(added("src/a.ts"), added("src/none.ts")) } }), "no open task")
  expect(w.store.change(a!, "code")).toBeNull()
  const back = await say(w, { kind: "work.return", piece: goal, note: "" }, PERSON, { begun: { base: "c0", patch: both(added("src/a.ts"), added("src/b.ts")) } })
  expect(back.ids).toEqual([a!, b!])
  expect([w.store.task(a!)!.stage, w.store.task(b!)!.stage]).toEqual(["check", "check"])
})

test("work that a goal begins with is kept for its planner and for its makers", async () => {
  const w = world(), made = await say(w, { kind: "goal.create", title: "Half of it", body: "", budgetUsd: 5, origin: null, base: { branch: "mine" } }, DESK, { begun: { base: "c0", patch: added("src/a.ts") } })
  expect(w.store.begun(made.id!)).toMatchObject({ by: DESK, base: "c0" })
  no(await say(w, { kind: "goal.create", title: "Half of it", body: "", budgetUsd: 5, origin: null, base: { branch: "mine" } }), "could not read")
})

// ── Taken out again ──────────────────────────────────────────────────────────

test("a merge that is undone has a change of its own, and the old one stays", async () => {
  const w = world(), { goal, tasks: [task, later] } = await w.running([{ paths: ["src/a.ts"], testPaths: ["test/a.test.ts"] }, { paths: ["src/b.ts"] }]), undo = { kind: "change.undo", task: task!, note: "Customers did not like it." } as const, reverse = { reverse: { base: "c9", patch: both(added("src/a.ts", "zero"), added("test/a.test.ts", "zero")), conflicts: [] } }
  no(await say(w, undo, PERSON, reverse), "not merged")
  w.until(task!, "merged")
  expect(await say(w, undo, DESK, reverse)).toMatchObject({ ok: false, needsPerson: true })
  const lease = w.journal.begin(w.start(later!)), done = await say(w, undo, PERSON, reverse), back = w.store.goal(done.id!)!, [change] = w.store.tasks(back.id)
  expect(done.note).toContain("with a change of its own")
  expect(back).toMatchObject({ state: "running", by: PERSON, origin: { kind: "commit", ref: w.store.task(task!)!.commit } })
  expect(change).toMatchObject({ stage: "check", status: "in_progress" })
  expect(w.store.change(change!.id, "code")!.patch.files.map(file => file.path)).toEqual(["src/a.ts"])
  expect(w.store.change(change!.id, "tests")!.patch.files.map(file => file.path)).toEqual(["test/a.test.ts"])
  expect(w.journal.holds(lease)).toBe(true)
  // Asked for once more it is the same one.
  expect((await say(w, undo, PERSON, reverse)).id).toBe(back.id)
  expect(w.store.goals()).toHaveLength(2)
  // It goes through check, review and merge as any other, and is then shown to be so.
  w.until(change!.id, "merged")
  expect(w.store.goal(back.id)!.state).toBe("validating")
  w.goalStep(back.id, "validate", { kind: "ok", run: { ...validation({ "VAL-UNDO-001": "pass" }), evidence: [{ id: "e-VAL-UNDO-001", kind: "command", assertion: "VAL-UNDO-001", file: "x.txt", sha256: "0", bytes: 1, at: 1, note: "" }] } })
  expect(w.store.goal(back.id)!.state).toBe("done")
  expect(w.store.task(task!)!.status).toBe("done")
  expect(w.store.goal(goal)!.id).toBe(goal)
})

test("what later work changed too is a goal for a planner, and one that was cancelled may be asked for again", async () => {
  const w = world(), { tasks: [task] } = await w.running([{}]), undo = { kind: "change.undo", task: task!, note: "" } as const, reverse = { reverse: { base: "c1", patch: added("src/list.ts"), conflicts: ["src/list.ts"] } }
  w.until(task!, "merged")
  const first = await say(w, undo, PERSON, reverse)
  expect(first.note).toContain("planner")
  expect(w.store.goal(first.id!)).toMatchObject({ state: "draft" })
  expect(w.store.goal(first.id!)!.body).toContain("src/list.ts")
  await say(w, { kind: "goal.cancel", goal: first.id!, note: "" })
  expect((await say(w, undo, PERSON, reverse)).id).not.toBe(first.id)
  no(await say(w, { ...undo, task: "T99" }), "no task")
})
