// A whole engine whose goals, agreements, tasks and changes somebody handles while it works.

import { afterEach, expect, test } from "bun:test"
import { join } from "node:path"
import type { ActionResult, EngineAction, Principal } from "../../src/contract"
import { programFor } from "../../src/core"
import { proposalOf } from "../../src/core/agreement"
import { serve, type Served } from "../../src/serve"
import { systemClock } from "../../src/tools/clock"
import { ANA, ASSERTIONS, contentOf, finish, GOOD, type Seat, taskDraft, world, type World } from "./support"

let w: World, served: Served | null = null
afterEach(async () => { await served?.stop(); served = null; await w.close() })
const DESK = programFor("desk", "ana"), HOUR = 3_600_000
const act = async (action: EngineAction, actor: Principal = ANA): Promise<ActionResult> => { const result = await w.engine.run(action, actor); if (!result.ok) throw new Error(result.note); return result }
const task = (id = "T1") => w.engine.read.task(id)!
/** A door that somebody opens. Whoever waits at it is at work meanwhile. */
const gate = () => { let open = (): void => {}; const wait = new Promise<void>(resolve => { open = resolve }); return { wait, open: () => open() } }

test("work that is handed over is where the planner and the coder begin", async () => {
  const briefs: Record<string, string> = {}, keep = (name: "plan" | "contract") => (seat: Seat) => { briefs[name] = seat.spec.brief; return GOOD[name](seat) }
  w = await world({ cast: { contract: keep("contract"), plan: keep("plan"), async coder(seat) {
    briefs[seat.task!] = JSON.stringify(await seat.call("read", { path: "src/greet.txt" }))
    await GOOD.coder(seat)
  } } })
  w.bench.git("checkout", "-q", "-b", "half", "agents"); w.bench.commit("half", { "src/greet.txt": "hello = Hello, A\n" }); w.bench.git("checkout", "-q", "main")
  const made = await act({ kind: "goal.create", title: "Greet people", body: "It greets.", budgetUsd: 20, origin: null, base: { branch: "half" } }, DESK)
  // The branch may go. The engine has what it needs.
  w.bench.git("branch", "-q", "-D", "half")
  expect(await w.ended(made.id!)).toBe("done")
  for (const name of ["plan", "contract"]) { expect(briefs[name]).toContain("Somebody began with this already"); expect(briefs[name]).toContain("src/greet.txt") }
  expect(briefs.T1).toMatch(/hello = Hello, A(?!na)/)
  expect(w.file("src/greet.txt")).toBe(contentOf("src/greet.txt").trimEnd())
  expect(await w.engine.run({ kind: "goal.create", title: "x", body: "", budgetUsd: 5, origin: null, base: { branch: "half" } }, ANA)).toMatchObject({ ok: false, note: expect.stringContaining("no branch") })
}, 40_000)

test("a person takes a task from an agent, works on the branch, and it is checked and judged like the rest", async () => {
  const at = gate(), reviewed: string[] = []
  w = await world({ cast: { async coder(seat) { if (seat.task === "T1" && seat.nth === 1) await at.wait; await GOOD.coder(seat) }, reviewer(seat) { reviewed.push(seat.task!); return GOOD.reviewer(seat) } } })
  const goal = await w.goal()
  await w.until("a coder is at work", () => w.engine.read.leaseOf("T1")?.stage === "code")
  expect(await w.engine.would({ kind: "work.take", piece: "T1", until: w.engine.read.goal(goal)!.created + 60 * HOUR }, ANA)).toMatchObject({ ok: true })
  expect(w.bench.git("branch", "--list", "daychain-*")).toBe("")
  const taken = await act({ kind: "work.take", piece: "T1", until: w.options.clock.now() + 60 * HOUR })
  expect(taken.note).toContain("The agent that worked on it was stopped")
  at.open()
  const [lies] = w.engine.read.taken()
  expect(lies).toMatchObject({ piece: "T1", by: ANA, branch: "daychain-T1" })
  // The accepted tests are on it already.
  expect(w.bench.git("show", "daychain-T1:test/greet.test")).toContain("Hello, Ana")
  w.bench.git("checkout", "-q", "daychain-T1"); w.bench.commit("by hand", { "src/greet.txt": contentOf("src/greet.txt") }); w.bench.git("checkout", "-q", "main")
  expect(w.engine.read.leaseOf("T1")).toBeNull()
  expect((await act({ kind: "work.return", piece: "T1", note: "Done at my desk." })).note).toContain("checked and reviewed")
  expect(await w.ended(goal)).toBe("done")
  expect(reviewed.toSorted()).toEqual(["T1", "T2"])
  expect(w.file("src/greet.txt")).toBe(contentOf("src/greet.txt").trimEnd())
  expect(w.bench.git("log", "--format=%(trailers:key=Model,valueonly)", "main..agents")).toContain("ana")
  expect(w.engine.read.attemptsOf("T1").filter(attempt => attempt.role === "coder").map(attempt => attempt.pick.harness)).toEqual(["scripted", "person"])
}, 40_000)

test("a change that a person sends back is made again by somebody who has read all of it", async () => {
  const at = gate(), briefs: string[] = [], long = `${"The stranger is greeted too shortly. ".repeat(90)}THE-END`
  w = await world({ cast: { async coder(seat) {
    if (seat.task !== "T1") return GOOD.coder(seat)
    briefs.push(seat.spec.brief)
    if (seat.nth === 1) return GOOD.coder(seat)
    await seat.call("write", { path: "src/greet.txt", content: `${contentOf("src/greet.txt")}note = done\n` })
    await finish(seat, "I went through every remark.")
  }, async reviewer(seat) { if (seat.task === "T1" && seat.nth === 1) await at.wait; return GOOD.reviewer(seat) } } })
  const goal = await w.goal()
  await w.until("a reviewer is at work", () => w.engine.read.leaseOf("T1")?.stage === "review")
  await act({ kind: "change.refuse", task: "T1", note: "", remarks: [{ file: "src/greet.txt", line: 2, text: long }] })
  at.open()
  expect(await w.ended(goal)).toBe("done")
  expect(briefs[1]).toContain(long)
  expect(briefs[1]).toContain("src/greet.txt, line 2")
  expect(w.file("src/greet.txt")).toContain("note = done")
}, 40_000)

test("a merge is taken back with a change of its own, through the same gate, and the old one stays in the history", async () => {
  w = await world({})
  const goal = await w.goal()
  expect(await w.ended(goal)).toBe("done")
  const before = w.bench.git("log", "--format=%H", "agents").split("\n"), undone = await act({ kind: "change.undo", task: "T1", note: "Nobody liked it." }), twice = await act({ kind: "change.undo", task: "T1", note: "" })
  expect(twice.id).toBe(undone.id)
  await w.until("it is out", () => w.engine.read.tasks(undone.id!)[0]?.status === "done")
  expect(w.file("src/greet.txt")).toBeNull()
  expect(w.file("test/greet.test")).toBeNull()
  expect(w.file("src/base.txt")).toBe("name = Greeter")
  expect(w.file("src/bye.txt")).toBe(contentOf("src/bye.txt").trimEnd())
  const after = w.bench.git("log", "--format=%H", "agents").split("\n")
  expect(after.slice(-before.length)).toEqual(before)
  expect(after.length).toBeGreaterThan(before.length)
  expect(w.engine.read.attemptsOf(w.engine.read.tasks(undone.id!)[0]!.id).map(attempt => attempt.role)).toContain("reviewer")
}, 40_000)

test("what is agreed later is planned by itself while the rest goes on", async () => {
  const at = gate(), planning = gate(), plans: string[] = [], greet = ASSERTIONS.filter(({ id }) => id.includes("GREET"))
  w = await world({ cast: {
    async contract(seat) { await planning.wait; return GOOD.contract(seat) },
    plan(seat) { plans.push(seat.spec.brief); return { tasks: [taskDraft(plans.length === 1 ? "greet" : "bye")] } }, async coder(seat) { if (seat.task === "T1") await at.wait; await GOOD.coder(seat) },
  } })
  const goal = await w.goal()
  await w.until("a planner is at work", () => w.engine.read.leases().length > 0)
  // A person writes the list, so nobody has to write one any more.
  await act({ kind: "contract.propose", goal, assertions: greet, note: "Only the greeting." }, DESK)
  await act({ kind: "contract.agree", goal, digest: proposalOf(w.engine.read, goal)!.digest })
  planning.open()
  await w.until("a coder is at work", () => w.engine.read.leaseOf("T1")?.stage === "code")
  await act({ kind: "contract.propose", goal, assertions: ASSERTIONS, note: "It says goodbye as well." }, DESK)
  await act({ kind: "contract.agree", goal, digest: proposalOf(w.engine.read, goal)!.digest })
  expect(w.engine.read.leaseOf("T1")?.stage).toBe("code")
  await w.until("the new part is planned", () => w.engine.read.tasks(goal).length === 2)
  at.open()
  expect(await w.ended(goal)).toBe("done")
  expect(plans).toHaveLength(2)
  expect(plans[1]).toContain("T1")
  expect(plans[1]!.split("# Frozen assertions")[1]!.split("# Checks")[0]).not.toContain(greet[0]!.id)
  expect(w.file("src/bye.txt")).toBe(contentOf("src/bye.txt").trimEnd())
  expect(w.engine.read.contracts(goal)).toHaveLength(2)
}, 40_000)

test("a call that comes again after the engine was started anew does nothing twice", async () => {
  w = await world({ cast: { async contract(seat) { await new Promise(() => {}); return GOOD.contract(seat) } } })
  const create: EngineAction = { kind: "goal.create", title: "Greet people", body: "", budgetUsd: 20, origin: null }, first = await w.engine.run(create, DESK, { once: "call-00000001" })
  await w.engine.stop(); await w.again()
  expect(await w.engine.run(create, DESK, { once: "call-00000001" })).toEqual(first)
  expect(w.engine.read.goals()).toHaveLength(1)
}, 40_000)

test("the model that somebody named writes the code, from the next step on, and another one judges it", async () => {
  const testing = gate()
  w = await world({ cast: { async tester(seat) { await testing.wait; await GOOD.tester(seat) } } })
  const goal = await w.goal(), medium = { harness: "scripted", model: "medium", effort: "" }
  await w.until("testers are at work", () => w.engine.read.leases().length === 2)
  await act({ kind: "task.assign", task: "T1", pick: { ...medium, effort: task().pick?.effort ?? "" } }, DESK)
  testing.open()
  expect(await w.ended(goal)).toBe("done")
  const by = (id: string, role: string): string[] => w.engine.read.attemptsOf(id).filter(attempt => attempt.role === role).map(attempt => attempt.pick.model)
  expect([by("T1", "coder"), by("T2", "coder")]).toEqual([["medium"], ["small"]])
  expect(by("T1", "reviewer")).toEqual(["judge"])
}, 40_000)

// ── Over the bare socket ─────────────────────────────────────────────────────

test("over the bare socket a program is a program, whoever it says it works for", async () => {
  w = await world({ profile: "autonomy: { plan: ask, change: ask, merge: ask }" })
  const socket = join(w.state, "engine.sock"); served = await serve(w.engine, { socket, clock: systemClock() })
  const post = async (body: object): Promise<{ status: number; body: ActionResult }> => { const answer = await fetch("http://engine/actions", { method: "POST", unix: socket, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); return { status: answer.status, body: await answer.json() as ActionResult } }
  const program = (action: object, more: object = {}) => post({ actor: "program:desk", for: "person:ana", action, ...more })
  const goal = (await program({ kind: "goal.create", title: "Greet people", body: "It greets.", budgetUsd: 20, origin: null }, { once: "socket-call-1" })).body.id!, foreign = (await post({ actor: "person:ana", action: { kind: "goal.create", title: "Hers", body: "It greets.", budgetUsd: 20, origin: null } })).body.id!
  expect((await program({ kind: "goal.create", title: "Greet people", body: "It greets.", budgetUsd: 20, origin: null }, { once: "socket-call-1" })).body.id).toBe(goal)
  expect(w.engine.read.goal(goal)!.by).toBe(DESK)
  await w.until("the plans wait for a person", () => [goal, foreign].every(id => w.engine.read.goal(id)!.state === "planned"))
  const [question] = w.engine.read.questions(), digest = w.engine.read.contract(goal)!.digest, cap = w.engine.snapshot().spend.cap, before = JSON.stringify([w.engine.read.goals(), w.engine.read.questions(), w.engine.read.decisions(0)])
  for (const action of [
    { kind: "plan.approve", goal, note: "" }, { kind: "contract.agree", goal, digest }, { kind: "goal.finish", goal, note: "" }, { kind: "goal.cancel", goal: foreign, note: "" }, { kind: "goal.change", goal, budgetUsd: 1000 }, { kind: "cap.set", dayUsd: cap + 1 }, { kind: "autonomy.set", checkpoint: "merge", mode: "auto" },
    { kind: "question.answer", question: question!.id, option: "yes", text: "" }, { kind: "change.undo", task: "T1", note: "" }, { kind: "memory.write", doc: { kind: "lesson", title: "Write short texts", body: "People read them on a phone.", scope: [], evidence: ["commit:abcdef1"], supersedes: null } },
  ]) for (const more of [{}, { try: true }]) {
    const { status, body } = await program(action, more)
    expect([action.kind, status, body.ok, body.needsPerson]).toEqual([action.kind, 200, false, true])
  }
  // The way in which a service from before said it gives no more.
  expect((await post({ actor: "person:desk.for.ana", action: { kind: "plan.approve", goal, note: "" } })).body.needsPerson).toBe(true)
  expect(JSON.stringify([w.engine.read.goals(), w.engine.read.questions(), w.engine.read.decisions(0)])).toBe(before)
  for (const body of [{ actor: "program:desk", action: { kind: "pause" } }, { actor: "program:desk", for: "program:x", action: { kind: "pause" } }, { actor: "program:desk.for.ana", for: "person:ana", action: { kind: "pause" } }, { actor: "person:ana", for: "person:ben", action: { kind: "pause" } }, { actor: "agent:coder-1", action: { kind: "pause" } }, { actor: "system", action: { kind: "pause" } }, { actor: "person:ana", yes: "program:desk", action: { kind: "pause" } }, { actor: "person:ana", once: "x", action: { kind: "pause" } }]) expect((await post(body)).status).toBe(400)
  expect((await post({ actor: "person:ana", try: true, action: { kind: "pause" } })).body.ok).toBe(true)
  expect(w.engine.snapshot().state).toBe("running")
  // With the yes of a person it is done, and the record names both.
  expect((await program({ kind: "plan.approve", goal, note: "" }, { yes: "person:ana" })).body.ok).toBe(true)
  expect(w.engine.look.commands({ limit: 1 })[0]).toMatchObject({ by: DESK, kind: "plan.approve", ok: true, action: { yes: "person:ana" } })
}, 40_000)
