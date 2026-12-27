// Another answer than the first, a question that is taken back, and findings that somebody settles, also while work goes on.

import { expect, test } from "bun:test"
import type { ActionResult, EngineAction, Finding, Principal } from "../../src/contract"
import { programFor } from "../../src/core"
import { PERSON, validation, world, type World } from "./helpers"

const DESK = programFor("desk", "ana"), say = (w: World, action: EngineAction, actor: Principal = PERSON, once: string | null = null): Promise<ActionResult> => w.kernel.run(action, actor, { once })
const no = (result: ActionResult, about: string | RegExp): void => { expect(result.ok).toBe(false); expect(result.note).toMatch(about) }
const OPTIONS = [{ key: "a", label: "Yes", leadsTo: "We use it." }, { key: "b", label: "No", leadsTo: "We write our own." }]
const ask = (w: World, task: string, question = "Which list comes first?", about: "direction" | "legal" = "direction"): string => w.kernel.ask({ class: about, task, goal: null, question, advice: "The newest.", options: OPTIONS }, "agent:coder-1").id!
const answer = (w: World, question: string, option: "a" | "b") => say(w, { kind: "question.answer", question, option, text: "" })

// ── Another answer ───────────────────────────────────────────────────────────

test("a person changes an answer as long as nobody began anything with it, and whoever works is told", async () => {
  const w = world(), { goal, tasks: [task] } = await w.running(), lease = w.journal.begin(w.start(task!)), question = ask(w, task!)
  no(await say(w, { kind: "question.correct", question, option: "b", text: "" }), "Nobody answered")
  w.clock.now += 1000
  await answer(w, question, "a")
  expect(await say(w, { kind: "question.correct", question, option: "b", text: "" }, DESK)).toMatchObject({ ok: false, needsPerson: true })
  no(await say(w, { kind: "question.correct", question, option: "c", text: "" }), "Choose one of: a, b")
  no(await say(w, { kind: "question.correct", question, option: null, text: " " }), "empty")
  w.clock.now += 1000
  const changed = await say(w, { kind: "question.correct", question, option: "b", text: "Ours is short." }, PERSON, "k1")
  expect(changed).toMatchObject({ ok: true, id: question })
  expect(w.store.answers(goal, task!)).toMatchObject([{ question: { answer: "No. Ours is short." } }])
  expect(w.sent.at(-1)).toMatchObject({ attempt: lease.attempt!, text: expect.stringMatching(/another one now: No\. Ours is short\. Before it was: Yes/) })
  expect(w.store.messagesOn(task!).at(-1)!.body).toContain("What was done by the first answer does not count")
  // The same call once more does it once, and the same answer once more says so.
  const events = w.store.cursor()
  expect(await say(w, { kind: "question.correct", question, option: "b", text: "Ours is short." }, PERSON, "k1")).toEqual(changed)
  expect(w.store.cursor()).toBe(events)
  expect((await say(w, { kind: "question.correct", question, option: "b", text: "Ours is short." })).note).toContain("already")
  // What the agent hands in now was made while the answer changed, so it is made again.
  w.journal.settle(lease, { kind: "ok", patch: { text: "x", files: [{ path: "src/list.ts", added: 1, removed: 0 }], digest: "d" }, base: "c0" })
  expect(w.store.task(task!)!.stage).toBe("code")
})

test("an answer that work was built on stays, and so does one that was carried out at once", async () => {
  const w = world(), { goal, tasks: [task] } = await w.running(), question = ask(w, task!)
  await answer(w, question, "a")
  w.clock.now += 1000
  w.step(task!)
  no(await say(w, { kind: "question.correct", question, option: "b", text: "" }), /went on with the first answer.*Send its change back/)
  // While a step runs it is no different.
  const other = ask(w, task!, "And the oldest?")
  await answer(w, other, "a")
  w.clock.now += 1000
  w.journal.begin(w.start(task!))
  no(await say(w, { kind: "question.correct", question: other, option: "b", text: "" }), "went on with the first answer")
  w.kernel.outOfBudget(goal)
  const money = w.store.questions().find(found => found.class === "spend_limit")!
  await say(w, { kind: "question.answer", question: money.id, option: money.options[0]!.key, text: "" })
  no(await say(w, { kind: "question.correct", question: money.id, option: money.options[1]!.key, text: "" }), "carried out at once")
  no(await say(w, { kind: "question.correct", question: "Q99", option: null, text: "x" }), "no question Q99")
})

test("nothing is changed for work that is over", async () => {
  const w = world(), { tasks: [task] } = await w.running(), question = ask(w, task!)
  await answer(w, question, "a")
  await say(w, { kind: "task.cancel", task: task!, note: "Not needed." })
  no(await say(w, { kind: "question.correct", question, option: "b", text: "" }), `${task} is over`)
})

// ── Taking a question back ───────────────────────────────────────────────────

test("a question that nobody needs any more goes back to whoever asked it", async () => {
  const w = world(), { tasks: [task] } = await w.running(), lease = w.journal.begin(w.start(task!)), question = ask(w, task!), legal = ask(w, task!, "May we use this font?", "legal")
  expect(await say(w, { kind: "question.withdraw", question, note: "" }, DESK)).toMatchObject({ ok: false, needsPerson: true })
  expect((await say(w, { kind: "question.withdraw", question, note: "It is only a sketch." })).note).toContain("chooses, and says what")
  expect(w.store.question(question)).toMatchObject({ state: "withdrawn" })
  expect(w.sent.at(-1)).toMatchObject({ attempt: lease.attempt!, text: expect.stringMatching(/Nobody answers .*It is only a sketch\. Choose what an experienced engineer/) })
  // Asked again it is not put to a person again, and withdrawn twice is withdrawn once.
  expect(w.kernel.ask({ class: "direction", task: task!, goal: null, question: "which list comes first", advice: "The newest.", options: OPTIONS }, "agent:coder-1")).toMatchObject({ ok: false, note: expect.stringContaining("It is only a sketch.") })
  expect((await say(w, { kind: "question.withdraw", question, note: "" })).ok).toBe(true)
  no(await say(w, { kind: "question.correct", question, option: "a", text: "" }), "was withdrawn")
  // An agent does not decide about the law because nobody else did.
  const other = ask(w, task!, "May we copy the icons?", "legal")
  expect((await say(w, { kind: "question.withdraw", question: other, note: "" })).note).toContain("does not need it")
  expect(w.sent.at(-1)!.text).toContain("Take a way that does not need it")
  await answer(w, legal, "a")
  no(await say(w, { kind: "question.withdraw", question: legal, note: "" }), "answered already")
})

test("a program takes back only what it may answer, and nobody takes back what work waits for", async () => {
  const w = world(), made = await say(w, { kind: "goal.create", title: "A list", body: "", budgetUsd: 5, origin: null }, DESK), goal = made.id!
  w.freeze(goal, ["VAL-1"])
  const task = (await w.add(goal)).id!
  await say(w, { kind: "plan.approve", goal, note: "" })
  const way = ask(w, task), legal = ask(w, task, "May we use this font?", "legal")
  expect((await say(w, { kind: "question.withdraw", question: way, note: "" }, DESK)).ok).toBe(true)
  expect(await say(w, { kind: "question.withdraw", question: legal, note: "" }, DESK)).toMatchObject({ ok: false, needsPerson: true })
  w.kernel.outOfBudget(goal)
  const money = w.store.questions().find(found => found.class === "spend_limit")!
  no(await say(w, { kind: "question.withdraw", question: money.id, note: "" }), "Work waits for this answer")
  // Where one answer leaves everything as it is, taking it back does the same, and it is not asked once more.
  w.kernel.capTooLow(500)
  const cap = w.store.questions().find(found => found.id !== money.id && found.class === "spend_limit")!
  expect(await say(w, { kind: "question.withdraw", question: cap.id, note: "" })).toMatchObject({ ok: true, note: expect.stringContaining("Everything stays as it is") })
  w.kernel.capTooLow(500)
  expect(w.store.questions().filter(found => found.class === "spend_limit").map(found => found.id)).toEqual([money.id])
})

// ── Findings ─────────────────────────────────────────────────────────────────

/** A change that a reviewer sent back for these. */
function sentBack(w: World, task: string, findings: Partial<Finding>[]): string[] {
  w.until(task, "review")
  const lease = w.journal.begin(w.start(task)), goal = w.store.task(task)!.goal
  const ids = findings.map(over => w.store.addFinding(goal, { id: "", task, assertion: null, by: lease.attempt!, severity: "major", where: "src/list.ts:1", what: "It sorts the wrong way.", example: "b before a", state: "open", ...over }))
  w.journal.settle(lease, { kind: "refused", reason: "review", detail: "It sorts the wrong way." })
  expect(w.store.task(task)!.stage).toBe("code")
  return ids
}

test("a finding that is no fault lets the change go on as it is, through the checks and the review", async () => {
  const w = world(), { tasks: [task] } = await w.running(), [one, two] = sentBack(w, task!, [{}, { what: "It forgets the last line." }]), made = w.store.change(task!, "code")!
  const lease = w.journal.begin(w.start(task!))
  expect(await say(w, { kind: "finding.settle", finding: one!, state: "rejected", note: "" }, DESK)).toMatchObject({ ok: false, needsPerson: true })
  no(await say(w, { kind: "finding.settle", finding: "F99", state: "fixed", note: "" }), "no finding F99")
  no(await say(w, { kind: "finding.settle", finding: one!, state: "open" as never, note: "" }), "fixed")
  // One of two: whoever works on it hears of it and goes on with the other.
  expect((await say(w, { kind: "finding.settle", finding: one!, state: "rejected", note: "Newest first is right." })).note).toContain(`One more holds ${task} up`)
  expect(w.sent.at(-1)).toMatchObject({ attempt: lease.attempt!, text: expect.stringContaining("Newest first is right.") })
  const last = await say(w, { kind: "finding.settle", finding: two!, state: "rejected", note: "" }, PERSON, "k2")
  expect(last.note).toContain("goes on as it was")
  expect(w.stopped.map(item => item.attempt)).toEqual([lease.attempt!])
  expect(w.store.task(task!)).toMatchObject({ stage: "check", status: "in_progress", tries: 0 })
  expect(w.store.change(task!, "code")!.patch.digest).toBe(made.patch.digest)
  expect(w.store.attempt(made.attempt)).toMatchObject({ outcome: "accepted" })
  // Nothing twice, and it is judged once more.
  const cursor = w.store.cursor()
  expect(await say(w, { kind: "finding.settle", finding: two!, state: "rejected", note: "" }, PERSON, "k2")).toEqual(last)
  expect((await say(w, { kind: "finding.settle", finding: two!, state: "rejected", note: "" })).note).toContain("already")
  expect(w.store.cursor()).toBe(cursor)
  w.step(task!)
  expect(w.store.task(task!)!.stage).toBe("review")
})

test("a judge at work is stopped when what it was told to look at is settled; one that was sent back by a person stays there", async () => {
  const w = world(), { tasks: [task] } = await w.running(), [one] = sentBack(w, task!, [{}])
  w.until(task!, "review")
  const review = w.journal.begin(w.start(task!))
  expect((await say(w, { kind: "finding.settle", finding: one!, state: "rejected", note: "" })).note).toContain("judged again without it")
  expect(w.stopped.map(item => item.attempt)).toEqual([review.attempt!])
  expect(w.store.task(task!)!.stage).toBe("review")

  const [two] = sentBack(w, task!, [{ what: "Another thing." }])
  w.until(task!, "review")
  expect((await say(w, { kind: "change.refuse", task: task!, digest: w.store.change(task!, "code")!.patch.digest, note: "Use fewer words." })).ok).toBe(true)
  expect(w.store.task(task!)!.stage).toBe("code")
  expect((await say(w, { kind: "finding.settle", finding: two!, state: "fixed", note: "" })).ok).toBe(true)
  expect(w.store.task(task!)!.stage).toBe("code")
})

test("a program settles what is minor, and a goal whose last trouble is settled is done", async () => {
  const w = world(), { goal, tasks: [task] } = await w.running(), minor = w.store.addFinding(goal, { id: "", task: task!, assertion: null, by: 1, severity: "minor", where: "x", what: "A long name.", example: "", state: "open" })
  expect((await say(w, { kind: "finding.settle", finding: minor, state: "fixed", note: "" }, DESK)).ok).toBe(true)
  for (let n = 0; w.store.task(task!)!.status !== "done"; n++) { if (n > 10) throw new Error("never"); w.step(task!) }
  const apart = w.store.addFinding(goal, { id: "", task: null, assertion: null, by: 1, severity: "major", where: "x", what: "The two parts disagree.", example: "", state: "open" })
  for (let n = 0; w.store.goal(goal)!.state !== "done_with_exceptions"; n++) {
    if (n > 6) throw new Error(`It is ${w.store.goal(goal)!.state}: ${w.store.goal(goal)!.reason}`)
    for (const row of w.store.tasks(goal)) if (row.status !== "done" && row.status !== "canceled") await say(w, { kind: "task.cancel", task: row.id, note: "" })
    if (w.store.goal(goal)!.state === "validating" || w.store.goal(goal)!.state === "running") w.goalStep(goal, "validate", { kind: "ok", run: validation({ "VAL-1": "pass" }) } as never)
  }
  expect((await say(w, { kind: "finding.settle", finding: apart, state: "rejected", note: "They are meant to." })).note).toContain("done")
  expect(w.store.goal(goal)!.state).toBe("done")
})
