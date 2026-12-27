import { afterAll, expect, test } from "bun:test"
import { PERSON, profileOf } from "../core/helpers"
import { cleanUp, looking } from "./support"

afterAll(cleanUp)
const NOTHING = [{ kind: "nothing", id: null }]
const pause = (w: ReturnType<typeof looking>) => w.kernel.run({ kind: "pause" }, PERSON)

test("work that is over or goes on waits for nothing", async () => {
  const w = looking(), { goal, tasks: [a = "", b = ""] } = await w.running([{ paths: ["src/a.ts"] }, { paths: ["src/b.ts"] }])
  w.until(a, "merged")
  expect(w.look.why(a)).toEqual({ id: a, says: `${a} is merged.`, waitsFor: NOTHING, next: "Nothing is left to do for it." } as never)
  const lease = w.journal.begin(w.start(b))
  expect(w.look.why(b)).toMatchObject({ says: "Its code is being written by coder-1.", waitsFor: NOTHING })
  // It is not in the list either: that has only what does not go on.
  expect(w.look.waiting({ limit: 10 })).toEqual([])
  w.journal.settle(lease, { kind: "stopped", detail: "No reason." })
  expect(w.look.waiting({ limit: 10 }).map(item => item.id)).toEqual([b])
  await w.kernel.run({ kind: "task.cancel", task: b, note: "Not needed." }, PERSON)
  expect(w.look.why(b)).toMatchObject({ says: expect.stringContaining("was cancelled. Not needed."), waitsFor: NOTHING })
  expect(w.look.why(goal)!.waitsFor).toEqual(NOTHING as never)
  for (const id of ["T99", "G99", "T", "x", "", "T1; DROP TABLE task"]) expect(w.look.why(id)).toBeNull()
  w.close()
})

test("a task that waits for another names it, and says when that one was set aside", async () => {
  const w = looking(), goal = await w.goal(), first = (await w.add(goal, { paths: ["src/a.ts"] })).id!, second = (await w.add(goal, { paths: ["src/b.ts"], depends: [first] })).id!
  // Before the plan is approved it is the goal that is not that far.
  w.journal.settle(w.journal.begin({ goal, task: null, stage: "plan", role: "planner", route: null as never, reserveUsd: 0, writes: [] }), { kind: "ok" })
  expect(w.look.why(second)).toEqual({ id: second, says: `${second} waits until ${first} is merged.`, waitsFor: [{ kind: "task", id: first }], next: "Nothing has to be done. It goes on by itself." })
  expect(w.look.why(goal)).toMatchObject({ says: `${goal} waits until its tasks are done: ${first}, ${second}.`, waitsFor: [{ kind: "task", id: first }, { kind: "task", id: second }] })
  w.store.setTask(first, { parked: true, stage: "rescue", reason: "Set aside. Every try failed." }, "Set aside")
  expect(w.look.why(first)).toMatchObject({ says: "Set aside. Every try failed.", waitsFor: [{ kind: "hold", id: first }], next: expect.stringContaining(`Have ${first} tried again`) })
  expect(w.look.why(second)).toMatchObject({ says: expect.stringContaining(`${first} was set aside`), waitsFor: [{ kind: "task", id: first }], next: `Have ${first} tried again, or cancel it.` })
  w.close()
})

test("what waits for a person names the question", async () => {
  const w = looking({ profile: profileOf("autonomy: { plan: ask, change: ask, merge: auto }") }), goal = await w.goal(), task = (await w.add(goal)).id!
  w.goalStep(goal, "plan", { kind: "ok" })
  const [plan] = w.store.questions()
  for (const id of [goal, task]) expect(w.look.why(id)).toMatchObject({ waitsFor: [{ kind: "question", id: plan!.id }], next: `${plan!.id} needs an answer from a person.` })
  await w.kernel.run({ kind: "question.answer", question: plan!.id, option: "yes", text: "" }, PERSON)
  w.until(task, "merge")
  const [change] = w.store.questions()
  expect(w.look.why(task)).toMatchObject({ says: expect.stringContaining("waits for a person's answer: Do you approve this change"), waitsFor: [{ kind: "question", id: change!.id }] })
  w.close()
})

test("a pause after a failure says when it ends", async () => {
  const w = looking(), { tasks: [task = ""] } = await w.running()
  w.step(task, { kind: "infra", detail: "The model did not answer.", cause: "model" })
  expect(w.look.why(task)).toEqual({ id: task, says: "The last try did not work: The model did not answer.", waitsFor: [{ kind: "hold", id: task }], next: "It is tried again by itself in 30 seconds." })
  w.clock.now += 31_000
  expect(w.look.why(task)).toMatchObject({ says: `${task} is ready. It starts when the engine looks again, in a moment.`, waitsFor: NOTHING })
  w.close()
})

test("what only the scheduler knows comes from its last look, and is not told any more once the engine is held", async () => {
  const w = looking(), { tasks } = await w.running([{ paths: ["src/a.ts"] }, { paths: ["src/b.ts"] }])
  w.seek(() => "No coder model answers.")
  expect(w.look.waiting({ limit: 10 })).toEqual(tasks.map(id => ({ id, says: "No coder model answers.", waitsFor: [{ kind: "model", id: null }], next: expect.stringContaining("when a model for it can be used again") })))
  await pause(w)
  const held = w.look.waiting({ limit: 10 })
  expect(held).toEqual(tasks.map(id => ({ id, says: "Paused by ana.", waitsFor: [{ kind: "hold", id: "person" }], next: "Resume to continue." })))
  w.close()
})

test("a held engine still tells what each task waits for besides that", async () => {
  const w = looking({ profile: profileOf("budgets: { dayUsd: 5 }\nautonomy: { plan: auto, change: auto, merge: auto }") }), { goal, tasks: [a = "", b = ""] } = await w.running([{ paths: ["src/a.ts"] }, { paths: ["src/b.ts"], depends: ["T1"] }])
  await pause(w)
  w.kernel.halt("credentials", "No model program is signed in.")
  expect(w.look.why(b)).toEqual({
    id: b, says: `Paused by ana. No model program is signed in. ${b} waits until ${a} is merged.`, waitsFor: [{ kind: "hold", id: "person" }, { kind: "hold", id: "credentials" }, { kind: "task", id: a }],
    next: "Resume to continue. Once that is put right, work goes on by itself. Nothing has to be done. It goes on by itself.",
  })
  await w.kernel.run({ kind: "resume" }, PERSON); w.kernel.recovered("credentials")
  const attempt = w.store.addAttempt({ goal, task: a, stage: "code", role: "coder", seat: "coder-9", route: { pick: { harness: "h", model: "m", effort: "" }, p: 1, n: 0, source: "only", why: "" } })
  w.store.spend(attempt, { billing: "metered", fresh: 1, cached: 0, output: 1, usd: 5 })
  expect(w.look.why(a)).toMatchObject({ says: expect.stringContaining("Today's limit of $5 is used up"), waitsFor: [{ kind: "limit", id: "day" }] })
  w.close()
})

test("a long row comes in parts, also when the last one of a part is done by the time the next is read", async () => {
  const w = looking(), { tasks } = await w.running(Array.from({ length: 9 }, (_, n) => ({ paths: [`src/${n}.ts`] })))
  await w.kernel.run({ kind: "task.move", task: tasks[8]!, position: 0 }, PERSON)
  const order = [tasks[8]!, ...tasks.slice(0, 8)], first = w.look.waiting({ limit: 4 }).map(item => item.id)
  expect(first).toEqual(order.slice(0, 4))
  w.until(first[3]!, "merged")
  expect(w.look.waiting({ limit: 4, after: first[3]! }).map(item => item.id)).toEqual(order.slice(4, 8))
  expect(w.look.waiting({ limit: 4, after: order[7]! }).map(item => item.id)).toEqual(order.slice(8))
  expect(w.look.waiting({ limit: 4, after: "nothing" })).toEqual([])
  w.close()
})
