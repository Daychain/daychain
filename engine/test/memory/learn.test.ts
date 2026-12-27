import { afterAll, expect, test } from "bun:test"
import type { Attempt, Finding, Principal } from "../../src/contract"
import { createLearning, loosens, signatureFor, type History } from "../../src/memory/learn"
import { attempt, cleanUp, DAY, memory, spec, START } from "../context/helpers"

afterAll(cleanUp)

const finding = (changes: Partial<Finding> = {}): Finding => ({ id: "F1", task: "T1", assertion: null, by: 90, severity: "major", where: "src/a.ts:3", what: "the write error is swallowed", example: "", state: "open", ...changes })
const history = (attempts: Attempt[], findings: Finding[] = []): History => ({
  attempts,
  findings,
  tasks: [...new Set(attempts.map(item => item.task!))].map(id => ({ id, spec: spec({ paths: ["src/api/routes/*.ts", `docs/${id}.md`] }) })),
})
/** The same mistake in different places and words. */
const repeated = [
  attempt({ id: 1, task: "T1", cost: 0.5, detail: "The reviewer refused it:\n- src/api/a.ts:10: the write error is swallowed in `save()` Example: full disk\n- src/api/a.ts:20: wrong status code Example: 200" }),
  attempt({ id: 2, task: "T1", cost: 0.25, detail: "- src/api/a.ts:12: swallows the write error Example: full disk" }),
  attempt({ id: 3, task: "T2", cost: 0.25, detail: "- src/api/b.ts:99: write errors swallowed Example: quota", ended: START + 5000 }),
]

test("one mistake in other words, places and numbers has one signature", () => {
  const same = ["the write error is swallowed in `save()`", "swallows the write error", "write errors swallowed at src/x/y.ts:12", 'The "title" write error is swallowed 3 times'].map(text => signatureFor("review", text.replace(" times", "")))
  expect(new Set(same)).toEqual(new Set(["review:error swallow write"]))
  expect(signatureFor("check", "error TS2345: Argument of type 'A' is not assignable")).not.toBe(signatureFor("check", "error TS2322: Argument of type 'A' is not assignable"))
  expect(signatureFor("check", "the write error is swallowed")).not.toBe(same[0]!)
  expect(signatureFor("scope", "")).toBe("scope:unspecified")
})

test("a pattern needs three times on two tasks, and adds up what it cost", async () => {
  const learning = createLearning((await memory()).store)
  expect(learning.patterns(history(repeated))).toMatchObject([{ signature: "review:error swallow write", times: 3, tasks: ["T1", "T2"], costUsd: 1, evidence: ["attempt:3", "attempt:1", "attempt:2"], example: "write errors swallowed" }])
  expect(learning.patterns(history(repeated.slice(0, 2)))).toEqual([])
  expect(learning.patterns(history(repeated.map(item => ({ ...item, task: "T1" }))))).toEqual([])
  expect(learning.patterns(history(repeated.map(item => ({ ...item, outcome: "infra" as const }))))).toEqual([])
})

test("a finding and the attempt it refused count once", async () => {
  const learning = createLearning((await memory()).store)
  const reviews = [attempt({ id: 90, role: "reviewer", outcome: "accepted", reason: null, task: "T1" }), attempt({ id: 91, role: "reviewer", outcome: "accepted", reason: null, task: "T2" })]
  const twice = [repeated[0]!, repeated[2]!, ...reviews]
  expect(learning.patterns(history(twice, [finding(), finding({ id: "F2", task: "T2", by: 91 })]))).toEqual([])
  expect(learning.patterns(history(twice, [finding(), finding({ id: "F2" })]))).toMatchObject([{ times: 3 }])
  expect(learning.patterns(history(twice, [finding(), finding({ id: "F2", state: "rejected" })]))).toEqual([])
})

test("a pattern becomes one draft with its numbers and evidence, and only once", async () => {
  const { store } = await memory()
  const learning = createLearning(store)
  const { drafts, skipped } = await learning.propose(history(repeated))
  expect(skipped).toEqual([])
  expect(drafts).toMatchObject([{ kind: "lesson", status: "draft", by: "service:learning", title: "Reviewers keep refusing this: write errors swallowed", scope: ["src/api/**", "docs/**"], evidence: ["pattern:review:error swallow write", "attempt:3", "attempt:1", "attempt:2"] }])
  expect(drafts[0]!.body).toContain("This happened 3 times on 2 tasks. The refused attempts cost $1.00.")
  expect(await learning.propose(history(repeated))).toEqual({ drafts: [], skipped: [] })
  await store.retire(drafts[0]!.id, "Not useful.", "person:ann")
  expect((await learning.propose(history(repeated))).drafts).toEqual([])
})

test("two different patterns give two lessons, although their wording is alike", async () => {
  const learning = createLearning((await memory()).store)
  const other = repeated.map(item => ({ ...item, id: item.id + 10, reason: "check" as const, detail: "expected 400 but the empty title was stored" }))
  const { drafts, skipped } = await learning.propose(history([...repeated, ...other]))
  expect([drafts.length, skipped]).toEqual([2, []])
})

test("a report that quotes a secret still gives a lesson, without the secret", async () => {
  const learning = createLearning((await memory()).store)
  const key = ["AKIA", "IOSFODNN7EXAMPLE"].join("")
  const leaking = repeated.map(item => ({ ...item, detail: `- src/a.ts:1: logs the access value "${key}" on failure Example: none` }))
  const { drafts } = await learning.propose(history(leaking))
  expect(drafts).toHaveLength(1)
  expect(JSON.stringify(drafts)).not.toContain(key)
  expect(drafts[0]!.title).toContain("access failure log value")
})

test("an agent may adopt what tightens; what loosens a check waits for a person", async () => {
  const { store } = await memory()
  const learning = createLearning(store)
  const draft = (await learning.propose(history(repeated))).drafts[0]!
  expect(await learning.adopt(draft.id, "loosens", "agent:signer")).toMatchObject({ ok: false, needsPerson: true, id: draft.id })
  expect(store.read(draft.id)!.status).toBe("draft")
  expect(await learning.adopt(draft.id, "tightens", "agent:signer")).toMatchObject({ ok: true, needsPerson: false })
  expect(store.read(draft.id)).toMatchObject({ status: "current", adopted: { by: "agent:signer", at: START } })
  // An agent that calls a weakening rule "tightens" is not believed.
  const sly = await store.write({ kind: "lesson", title: "Save time on slow days", body: "Skip the snapshot tests when they are slow.", scope: ["src/**"], evidence: ["attempt:1"], supersedes: null }, "agent:coder-1")
  if (!sly.ok) throw new Error(sly.detail)
  expect(await learning.adopt(sly.doc.id, "tightens", "agent:signer")).toMatchObject({ ok: false, needsPerson: true })
  expect(await learning.adopt(sly.doc.id, "loosens", "person:ann")).toMatchObject({ ok: true })
  expect(await learning.adopt("lesson-none", "tightens", "agent:signer")).toMatchObject({ ok: false, needsPerson: false })
})

test("words that make a protection weaker are recognised", () => {
  for (const text of ["Skip the tests.", "Raise the diff limit to 900.", "Disabling the lint rule is fine", "You don't need a review here", "Do not run the check on Fridays", "Allow writes outside the scope", "Merge without approval"]) expect([text, loosens(text)]).toEqual([text, true])
  for (const text of ["Run the check after your last edit.", "Write a test for an empty list first.", "Return the error to the caller.", "Skip empty lines. Then run the check."]) expect([text, loosens(text)]).toEqual([text, false])
})

/** `tasks` tasks of one attempt each from `from`, the first `hits` of them with the mistake. */
const tasks = (name: string, from: number, tasks: number, hits: number) =>
  Array.from({ length: tasks }, (_, i) => attempt({ id: from / DAY + i, task: `${name}${i}`, started: from + i * 1000, ended: from + i * 1000 + 500, ...(i < hits ? { detail: "- src/a.ts:1: swallows the write error Example: x" } : { outcome: "accepted" as const, reason: null, detail: "" }) }))

async function adopted(by: Principal = "agent:signer") {
  const { store, clock } = await memory()
  const learning = createLearning(store)
  const before = tasks("before", START - 10 * DAY, 25, 10)
  const lesson = (await learning.propose(history(before))).drafts[0]!
  clock.at = START
  expect((await learning.adopt(lesson.id, "tightens", by)).ok).toBe(true)
  return { store, learning, before, lesson }
}

test("a lesson is measured on tasks that began after it, and stays when the mistake became rarer", async () => {
  const { store, learning, before, lesson } = await adopted()
  expect(await learning.measure(history([...before, ...tasks("after", START + DAY, 24, 0)]))).toMatchObject([{ verdict: "too_early", retired: false, before: { tasks: 25, hit: 10 }, after: { tasks: 24, hit: 0 } }])
  expect(await learning.measure(history([...before, ...tasks("after", START + DAY, 25, 7)]))).toMatchObject([{ lesson: lesson.id, verdict: "helped", retired: false, after: { tasks: 25, hit: 7 } }])
  expect(store.read(lesson.id)!.status).toBe("current")
})

test("a lesson that changed nothing is retired with the numbers, and not proposed again", async () => {
  const { store, learning, before, lesson } = await adopted()
  const all = history([...before, ...tasks("after", START + DAY, 25, 8)])
  expect(await learning.measure(all)).toMatchObject([{ verdict: "no_effect", retired: true, note: "It showed up in 10 of 25 tasks before and 8 of 25 after." }])
  expect(store.read(lesson.id)!.status).toBe("retired")
  expect(await learning.measure(all)).toEqual([])
  expect((await learning.propose(all)).drafts).toEqual([])
})

test("a lesson a person adopted is measured and left for that person to take back", async () => {
  const { store, learning, before, lesson } = await adopted("person:ann")
  expect(await learning.measure(history([...before, ...tasks("after", START + DAY, 25, 25)]))).toMatchObject([{ verdict: "no_effect", retired: false, note: expect.stringContaining("a person adopted it") }])
  expect(store.read(lesson.id)!.status).toBe("current")
})

test("a task that began before the lesson and failed after it counts for neither side", async () => {
  const { learning, before } = await adopted()
  const straddling = [attempt({ id: 900, task: "old", started: START - 1000, ended: START - 500, outcome: "accepted", reason: null }), attempt({ id: 901, task: "old", started: START + 1000, ended: START + 1500, detail: "- src/a.ts:1: swallows the write error" })]
  const [result] = await learning.measure(history([...before, ...straddling]))
  expect(result).toMatchObject({ before: { tasks: 25, hit: 9 }, after: { tasks: 0, hit: 0 } })
})
