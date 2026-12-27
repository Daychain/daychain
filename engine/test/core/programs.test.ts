// A program of a person is somebody of its own: it does much, decides nothing that is a person's, and leaves nothing behind when it may not.

import { expect, test } from "bun:test"
import type { EngineAction, Principal } from "../../src/contract"
import { isPerson, programFor, programOf, sameActor, snapshot, whoIs } from "../../src/core"
import { spec, PERSON, profileOf, routeOf, world, type World } from "./helpers"

const DESK = programFor("desk", "ana"), OTHER = programFor("scout", "ana"), asks = "autonomy: { plan: ask, change: ask, merge: ask }"
/** Everything on record besides the list of commands itself. */
const picture = (w: World): string => JSON.stringify([w.store.goals(), w.store.tasks(), w.store.questions(), w.store.decisions(0), w.store.messages(0), w.store.events(0), w.store.taken(), w.store.setting("cap"), w.store.setting("stop.person")])
const same = async (w: World, action: EngineAction, actor: Principal = DESK) => { const before = picture(w), result = await w.kernel.run(action, actor); expect(picture(w)).toBe(before); return result }

test("a program has a name of its own beside that of its person, and is never taken for that person", () => {
  expect(DESK).toBe("program:desk.for.ana")
  for (const actor of [DESK, "person:desk.for.ana"] as Principal[]) { expect(whoIs(actor)).toBe("program"); expect(isPerson(actor)).toBe(false); expect(programOf(actor)).toEqual({ program: "desk", person: "ana" }) }
  expect(sameActor(DESK, "person:desk.for.ana")).toBe(true)
  expect(sameActor(DESK, OTHER)).toBe(false)
  expect(whoIs("program:desk" as Principal)).toBeNull()
  expect(isPerson("person:ana")).toBe(true)
})

test("what is a person's is answered as such, and nothing happened", async () => {
  const w = world({ profile: profileOf(asks) }), { goal, tasks: [task] } = await w.running([{}]), draft = await w.goal(["VAL-1"])
  await w.add(draft)
  w.goalStep(draft, "plan", { kind: "ok" })
  expect(w.store.goal(draft)!.state).toBe("planned")
  const cap = w.flow.capUsd(), contract = w.store.contract(goal)!
  const wants: EngineAction[] = [
    { kind: "goal.cancel", goal, note: "" }, { kind: "goal.finish", goal, note: "Enough." }, { kind: "contract.agree", goal, digest: contract.digest }, { kind: "plan.approve", goal: draft, note: "" }, { kind: "goal.change", goal, budgetUsd: 10_000 },
    { kind: "goal.change", goal, title: "Something else" }, { kind: "cap.set", dayUsd: cap + 100 }, { kind: "autonomy.set", checkpoint: "merge", mode: "auto" }, { kind: "task.cancel", task: task!, note: "" }, { kind: "question.answer", question: w.store.questions()[0]!.id, option: "yes", text: "" },
  ]
  for (const action of wants) {
    const result = await same(w, action)
    expect([action.kind, result.ok, result.needsPerson]).toEqual([action.kind, false, true])
    expect(result.note).not.toContain("The question is open")
    expect(w.kernel.would(action, DESK)).toEqual(result)
  }
  // The same wishes of a person who says yes to exactly this, with the program's name beside it on the record.
  const raised = await w.kernel.run({ kind: "cap.set", dayUsd: cap + 100 }, DESK, { yes: PERSON })
  expect(raised.ok).toBe(true)
  expect(w.flow.capUsd()).toBe(cap + 100)
  expect(w.store.decisions(0).at(-1)!.by).toBe(PERSON)
  expect((await w.kernel.run({ kind: "cap.set", dayUsd: cap + 200 }, DESK, { yes: OTHER })).ok).toBe(false)
  expect((await w.kernel.run({ kind: "cap.set", dayUsd: cap + 200 }, "agent:coder-1", { yes: PERSON })).ok).toBe(false)
})

test("a question that is there for the engine's own reasons is named, and a program's wish makes no second one", async () => {
  const w = world({ profile: profileOf(asks) }), { tasks: [task] } = await w.running([{}])
  w.until(task!, "merge")
  const [question] = w.store.questions()
  const asked = await same(w, { kind: "change.approve", task: task!, note: "" })
  expect(asked).toMatchObject({ ok: false, needsPerson: true })
  if (question) expect(asked.id).toBe(question.id)
})

test("a program does the work of a factory: it begins goals, ends its own, moves and hands out", async () => {
  const w = world(), made = await w.kernel.run({ kind: "goal.create", title: "Its own", body: "", budgetUsd: 5, origin: null }, DESK), { goal, tasks } = await w.running([{ paths: ["a.ts"] }, { paths: ["b.ts"] }])
  expect(w.store.goal(made.id!)!.by).toBe(DESK)
  for (const action of [
    { kind: "goal.move", goal, position: 1 }, { kind: "goal.pause", goal, note: "" }, { kind: "goal.resume", goal }, { kind: "task.move", task: tasks[1]!, position: 0 }, { kind: "task.depend", task: tasks[1]!, on: [tasks[0]!] },
    { kind: "contract.propose", goal, assertions: [...w.store.contract(goal)!.assertions, { ...w.store.contract(goal)!.assertions[0]!, id: "VAL-2", title: "Another" }], note: "" }, { kind: "cap.set", dayUsd: 1 }, { kind: "pause" }, { kind: "resume" }, { kind: "goal.cancel", goal: made.id!, note: "" },
  ] as EngineAction[]) expect([action.kind, (await w.kernel.run(action, DESK)).ok]).toEqual([action.kind, true])
  // Another program of the same person is somebody else.
  const again = await w.kernel.run({ kind: "goal.create", title: "Again", body: "", budgetUsd: 5, origin: null }, DESK)
  expect(await same(w, { kind: "goal.cancel", goal: again.id!, note: "" }, OTHER)).toMatchObject({ needsPerson: true })
  // A goal that a person let it begin is still its own.
  const allowed = await w.kernel.run({ kind: "goal.create", title: "Allowed", body: "", budgetUsd: 5, origin: null }, DESK, { yes: PERSON })
  expect(w.store.goal(allowed.id!)!.by).toBe(DESK)
  expect((await w.kernel.run({ kind: "goal.cancel", goal: allowed.id!, note: "" }, DESK)).ok).toBe(true)
})

test("what a person stopped a person lets go on, and a program lifts only its own pause", async () => {
  const w = world(), { goal } = await w.running([{}])
  await w.kernel.run({ kind: "pause" }, PERSON)
  expect(await same(w, { kind: "resume" })).toMatchObject({ ok: false, needsPerson: true })
  // Pausing once more does not make the pause a program's.
  await w.kernel.run({ kind: "pause" }, DESK)
  expect((await same(w, { kind: "resume" })).needsPerson).toBe(true)
  await w.kernel.run({ kind: "resume" }, PERSON)
  await w.kernel.run({ kind: "pause" }, DESK)
  expect((await same(w, { kind: "resume" }, OTHER)).needsPerson).toBe(true)
  expect((await w.kernel.run({ kind: "resume" }, DESK)).ok).toBe(true)
  await w.kernel.run({ kind: "goal.pause", goal, note: "Wait for the text." }, PERSON)
  expect((await same(w, { kind: "goal.resume", goal })).needsPerson).toBe(true)
  await w.kernel.run({ kind: "goal.resume", goal }, PERSON)
  await w.kernel.run({ kind: "goal.pause", goal, note: "" }, OTHER)
  expect((await w.kernel.run({ kind: "goal.resume", goal }, DESK)).ok).toBe(true)
})

test("more of what failed again and again is a person's to pay for", async () => {
  const w = world(), { goal, tasks: [task] } = await w.running([{}]), fix = (n: number) => ({ kind: "fix" as const, fixOf: task!, title: `Repair ${n}`, paths: [`fix${n}.ts`] })
  w.store.setTask(task!, { parked: true, reason: "Set aside" }, "Set aside")
  expect(await same(w, { kind: "task.retry", task: task!, note: "" })).toMatchObject({ needsPerson: true })
  // Repairs of one behaviour, as often as they may be.
  for (let n = 0; n < w.profile.limits.fixRounds; n++) expect((await w.add(goal, fix(n), PERSON)).ok).toBe(true)
  expect(await same(w, { kind: "task.create", goal, spec: spec(fix(99)) })).toMatchObject({ needsPerson: true })
})

test("a program answers about the way to go of what it began, and nothing else", async () => {
  const w = world(), made = await w.kernel.run({ kind: "goal.create", title: "Its own", body: "", budgetUsd: 5, origin: null }, DESK), foreign = await w.goal(["VAL-1"])
  const ask = (goal: string, kind: "direction" | "legal" = "direction") => w.store.addQuestion({ class: kind, goal, task: null, question: `Which one for ${goal}, ${kind}?`, advice: "", options: [] }, `x:${goal}:${kind}`, {})
  const mine = ask(made.id!), law = ask(made.id!, "legal"), theirs = ask(foreign)
  for (const question of [law, theirs]) expect((await same(w, { kind: "question.answer", question, option: null, text: "The first." })).needsPerson).toBe(true)
  expect((await w.kernel.run({ kind: "question.answer", question: mine, option: null, text: "The first." }, DESK)).ok).toBe(true)
})

test("asking what would happen changes nothing, for anybody", async () => {
  const w = world(), { goal, tasks: [task] } = await w.running([{}])
  w.until(task!, "code")
  const lease = w.journal.begin(w.start(task!)), before = picture(w), commands = w.store.commands?.length
  for (const actor of [PERSON, DESK]) for (const action of [{ kind: "goal.cancel", goal, note: "" }, { kind: "pause" }, { kind: "task.cancel", task: task!, note: "" }, { kind: "goal.create", title: "New", body: "", origin: null, budgetUsd: 3 }, { kind: "agent.message", attempt: lease.attempt!, text: "Hello" }, { kind: "task.move", task: task!, position: 9 }] as EngineAction[]) w.kernel.would(action, actor)
  expect(picture(w)).toBe(before)
  expect(w.sent).toEqual([])
  expect(w.stopped).toEqual([])
  expect(w.store.leaseOf(task!)?.id).toBe(lease.id)
  expect(commands).toBe(w.store.commands?.length)
  expect(w.kernel.would({ kind: "agent.message", attempt: 99, text: "Hello" }, PERSON).ok).toBe(false)
  expect(w.kernel.would({ kind: "nothing" } as never, PERSON).note).toContain("no command")
})

test("a call with a name happens once, however often it comes, and one that was refused may come again", async () => {
  const w = world(), create = { kind: "goal.create", title: "Once", body: "", budgetUsd: 5, origin: null } as const
  const first = await w.kernel.run(create, DESK, { once: "call-0001" }), second = await w.kernel.run(create, DESK, { once: "call-0001" })
  expect(second).toEqual(first)
  expect(w.store.goals()).toHaveLength(1)
  expect((await w.kernel.run(create, DESK, { once: "call-0002" })).id).not.toBe(first.id)
  const bad = { ...create, title: "" }
  expect((await w.kernel.run(bad, DESK, { once: "call-0003" })).ok).toBe(false)
  expect((await w.kernel.run(create, DESK, { once: "call-0003" })).ok).toBe(true)
})

test("the snapshot says the branch, the usual budget, what is set aside and what somebody has", async () => {
  const w = world(), { tasks: [task] } = await w.running([{}])
  w.store.setTask(task!, { parked: true }, "Set aside")
  await w.kernel.run({ kind: "work.take", piece: task!, until: w.now() + 3_600_000 }, DESK, { prepared: { taken: { branch: "daychain-T1", commit: "c0" } } })
  const seen = snapshot(w.store, w.flow, w.profile, true)
  expect(seen).toMatchObject({ branch: w.profile.branch, goalUsd: w.profile.budgets.goalUsd ?? null, can: ["programs", "settle"] })
  expect(seen.tasks.find(item => item.id === task)!.parked).toBe(true)
  expect(seen.taken).toMatchObject([{ piece: task, by: DESK, branch: "daychain-T1" }])
  expect(routeOf().source).toBe("only")
})
