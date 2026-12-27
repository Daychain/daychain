// What becomes of a question an agent puts to a person.

import { expect, test } from "bun:test"
import type { DecisionClass } from "../../src/contract"
import { PERSON, world, type World } from "./helpers"

const OPTIONS = [{ key: "a", label: "Yes", leadsTo: "We use it." }, { key: "b", label: "No", leadsTo: "We write our own." }]
const ask = (w: World, task: string, question = "May we use the library under this licence?", about: DecisionClass = "legal") =>
  w.kernel.ask({ class: about, task, goal: null, question, advice: "Write our own.", options: OPTIONS }, "agent:coder-1")
const say = (w: World, question: string, option: "a" | "b") => w.kernel.run({ kind: "question.answer", question, option, text: "" }, PERSON)

test("a second, different question is asked too; the same one is not asked twice", async () => {
  const w = world(), { tasks: [task] } = await w.running()
  const first = ask(w, task!), other = ask(w, task!, "May we keep the e-mail addresses?", "data_policy"), more = ask(w, task!, "May we copy the icons?")
  expect(new Set([first.id, other.id, more.id]).size).toBe(3)
  expect(ask(w, task!, "may we use the library under this licence").id).toBe(first.id)
  await say(w, first.id!, "b")
  expect(ask(w, task!)).toMatchObject({ ok: false, needsPerson: false, note: "A person answered this already: No" })
})

test("an answer stands in the thread and on record, and a change made before it is made again", async () => {
  const w = world(), { goal, tasks: [task] } = await w.running()
  const lease = w.journal.begin(w.start(task!)), question = ask(w, task!)
  w.clock.now += 1000
  w.journal.settle(lease, { kind: "ok", patch: { text: "x", files: [{ path: "src/list.ts", added: 1, removed: 0 }], digest: "d" }, base: "c0" })
  expect(w.store.task(task!)!.stage).toBe("check")
  w.clock.now += 1000
  await say(w, question.id!, "b")
  expect(w.store.task(task!)).toMatchObject({ stage: "code", status: "in_progress", tries: 0 })
  expect(w.store.messagesOn(task!).at(-1)).toMatchObject({ from: PERSON, kind: "decision", body: expect.stringContaining("is: No") })
  expect(w.store.answers(goal, task!)).toMatchObject([{ question: { id: question.id, answer: "No" } }])
  // Made with the answer known, so it goes on this time.
  w.clock.now += 1000
  w.step(task!)
  expect(w.store.task(task!)!.stage).toBe("check")
})

test("an answer that comes while the change is made or judged counts as well", async () => {
  const w = world(), { tasks: [task] } = await w.running(), code = w.journal.begin(w.start(task!)), first = ask(w, task!)
  w.clock.now += 1000
  await say(w, first.id!, "b")
  expect(w.sent).toMatchObject([{ attempt: code.attempt!, text: expect.stringContaining("is: No") }])
  w.journal.settle(code, { kind: "ok", patch: { text: "x", files: [{ path: "src/list.ts", added: 1, removed: 0 }], digest: "d" }, base: "c0" })
  expect(w.store.task(task!)!.stage).toBe("code")

  w.clock.now += 1000
  w.until(task!, "review")
  const review = w.journal.begin(w.start(task!)), second = ask(w, task!, "May we copy the icons?")
  await say(w, second.id!, "b")
  expect(w.stopped.map(item => item.attempt)).toEqual([review.attempt!])
  expect(w.store.task(task!)!.stage).toBe("code")
})

test("only what a tester asked itself has the tests written again", async () => {
  const w = world(), { tasks: [task] } = await w.running([{ testPaths: ["test/list.test.ts"] }])
  const tests = w.journal.begin(w.start(task!)), asked = ask(w, task!)
  w.journal.settle(tests, { kind: "ok", patch: { text: "x", files: [{ path: "test/list.test.ts", added: 1, removed: 0 }], digest: "d" }, base: "c0" })
  w.clock.now += 1000
  await say(w, asked.id!, "b")
  expect(w.store.task(task!)!.stage).toBe("tests")
  w.clock.now += 1000
  w.step(task!)
  w.clock.now += 1000
  const code = w.journal.begin(w.start(task!)), later = ask(w, task!, "May we copy the icons?")
  await say(w, later.id!, "b")
  w.journal.settle(code, { kind: "refused", reason: "check", detail: "It fails." })
  expect(w.store.task(task!)!.stage).toBe("code")
})
