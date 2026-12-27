// The way from a call to a project and back: a real engine over its socket, and the demo project that the service keeps itself.

import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import type { Answer } from "../contract"
import { fault, operation, type Input, type Name, type Output } from "../operations"
import { GOOD } from "../../engine/test/engine/support"
import { DEMO, GREETER, startStand, type Inner } from "./stand"
import { createStorePort } from "../src/ports/store"

let s: Inner, open = (): void => {}, held = true
const gate = new Promise<void>(done => { open = done })
beforeAll(async () => {
  s = await startStand({ engine: { profile: "autonomy: { plan: ask, change: ask, merge: auto }", cast: { async coder(seat) { if (held) await gate; await GOOD.coder(seat) } } } })
}, 60_000)
afterAll(async () => { open(); await s.stop() })

const P = { project: GREETER } as const
/** As Anna, who says yes with her word where it is asked for. The shape is held against the catalogue. */
async function sure<N extends Name>(name: N, input: Input<N>): Promise<Output<N>> {
  let answer: Answer = await s.api.call(s.caller("owner"), name, input, { key: crypto.randomUUID() })
  if (answer.got === "ask") { const { result } = await s.settle(answer.ask.code), told = result as { problem?: { detail: string }; job?: unknown } | null; if (told?.problem) throw new Error(`${name}: ${told.problem.detail}`); answer = { got: "data", data: told, version: null, mark: null } }
  if (answer.got === "job") return answer.job as never
  if (answer.got !== "data") throw new Error(`${name}: ${answer.got === "problem" ? `${answer.problem.code} ${answer.problem.at ?? ""} ${answer.problem.detail}` : answer.got}`)
  const wrong = fault(operation(name).out, answer.data)
  if (wrong) throw new Error(`${name} at ${wrong.at}: ${wrong.says}`)
  return answer.data as Output<N>
}
const problemOf = async (name: Name, input: object): Promise<{ code: string; detail: string; now?: unknown } | null> => { const answer = await s.api.call(s.caller("owner"), name, input, { key: crypto.randomUUID() }); return answer.got === "problem" ? answer.problem : null }
const read = (): NonNullable<Inner["world"]>["engine"]["read"] => s.world!.engine.read
const spec = (key: string): Input<"tasks.create">["spec"] => ({ title: `Teach the program to ${key}`, goal: `Write src/${key}.txt.`, accept: ["It is there."], paths: [`src/${key}.txt`], testPaths: [`test/${key}.test`], check: "test", fulfils: ["VAL-GREET-001"], kind: "feature", difficulty: 1 })

describe("an engine", () => {
  let goal = ""
  test("a goal begins, its plan waits for a yes, and the yes starts the work", async () => {
    goal = (await sure("goals.create", { ...P, title: "Greet people", text: "By name.", budgetUsd: 20 })).id
    expect(read().goal(goal)).toMatchObject({ title: "Greet people", body: "By name.", budgetUsd: 20, by: `person:${s.ids.owner}` })
    await s.world!.until("the plan waits", () => read().goal(goal)!.state === "planned")
    await sure("plans.approve", { ...P, goal, note: "Good." })
    await s.world!.until("coders work", () => read().attempts(0).filter(attempt => attempt.role === "coder" && attempt.outcome === null || attempt.role === "coder" && String(attempt.outcome) === "running").length > 0)
  }, 20_000)
  test("somebody who works hears what is said to them, and stops when told", async () => {
    const working = async (): Promise<Output<"attempts.list">["items"]> => (await sure("attempts.list", { ...P, outcome: "running" })).items.filter(item => item.agent.startsWith("coder"))
    await s.world!.until("both coders work", () => read().attempts(0).filter(attempt => attempt.role === "coder").length === 2)
    const [first, second] = await working()
    const say = (): ReturnType<typeof problemOf> => problemOf("agents.message", { ...P, attempt: first!.id, text: "Are you there?" })
    // Its session begins a moment after its attempt.
    for (const end = Date.now() + 5_000; await say();) { if (Date.now() > end) throw new Error("Nobody listens."); await Bun.sleep(50) }
    const said = await sure("agents.message", { ...P, attempt: first!.id, text: "Use short sentences." })
    expect(said).toMatchObject({ ok: true })
    expect((await sure("messages.list", P)).items.some(message => message.body.includes("Use short sentences."))).toBe(true)
    await sure("agents.stop", { ...P, attempt: second!.id, note: "Another way." })
    await s.world!.until("it stopped", () => String(read().attempt(second!.id)!.outcome) !== "running" && read().attempt(second!.id)!.outcome !== null)
  }, 20_000)
  test("tasks are added, moved, dropped and tried again", async () => {
    const made = await sure("tasks.create", { ...P, goal, spec: spec("wave") }), order = async (): Promise<string[]> => (await sure("tasks.list", { ...P, goal })).items.map(task => task.id)
    expect(read().task(made.id)).toMatchObject({ status: "todo" })
    await sure("tasks.move", { ...P, task: made.id, position: 0 })
    expect((await order())[0]).toBe(made.id)
    await sure("tasks.move", { ...P, task: made.id, position: 2 })
    expect((await order()).at(-1)).toBe(made.id)
    expect((await sure("tasks.cancel", { ...P, task: made.id, note: "Not needed." })).status).toBe("canceled")
    expect(await problemOf("tasks.cancel", { ...P, task: made.id })).toMatchObject({ code: "settled" })
    expect(await problemOf("tasks.cancel", { ...P, task: "T99" })).toMatchObject({ code: "not-found" })
    expect(await problemOf("tasks.create", { ...P, goal, spec: { ...spec("wave"), paths: ["../outside.txt"] } })).toMatchObject({ code: expect.stringMatching(/refused|wrong/) })
  }, 20_000)
  test("a change is read and approved as it was seen, or by answering its question", async () => {
    held = false
    open()
    const waiting = async (): Promise<Output<"changes.list">["items"]> => (await sure("changes.list", { ...P, state: ["waits-for-yes"] as never })).items
    for (const end = Date.now() + 15_000; (await waiting()).length < 2;) { if (Date.now() > end) throw new Error("No change waits."); await Bun.sleep(50) }
    const [first, second] = await waiting(), whole = await sure("changes.get", { ...P, change: first!.id }), diff = await sure("changes.diff", { ...P, change: first!.id })
    expect(JSON.stringify(diff)).toMatch(/Hello|Goodbye/)
    expect(whole).toMatchObject({ state: "waits-for-yes" })
    const seen = (whole as unknown as { seen: string }).seen
    expect(await problemOf("changes.approve", { ...P, change: first!.id, seen: "another-one" })).toMatchObject({ code: "changed" })
    await sure("changes.approve", { ...P, change: first!.id, seen, note: "Fine." })
    const question = (await sure("questions.list", P)).items.find(item => item.about?.id === second!.id || item.body.includes(second!.title) || item.title.includes(second!.title))!, one = await sure("questions.get", { ...P, question: question.id })
    expect(await problemOf("questions.answer", { ...P, question: one.id, seen: "another-one", option: one.options[0]!.id })).toMatchObject({ code: "changed" })
    const answered = await sure("questions.answer", { ...P, question: one.id, seen: one.seen, option: one.options[0]!.id })
    expect(answered.answered).not.toBeNull()
    // A second answer hears who was first.
    expect((await problemOf("questions.answer", { ...P, question: one.id, seen: one.seen, option: one.options[0]!.id }))?.code).toMatch(/settled|not-found/)
    expect(await s.world!.ended(goal)).toBe("done")
    expect(new Set(s.world!.landed().map(({ task }) => task)).size).toBe(2)
  }, 40_000)
  test("a goal that is done can be checked again, as long work that ends", async () => {
    const job = await sure("validations.run", { ...P, goal })
    expect(await s.as("owner").call("events.wait", { of: job.id, seconds: 20 })).toMatchObject({ reached: true, state: "done" })
    expect((await sure("validations.list", { ...P, goal })).items.length).toBeGreaterThan(1)
  }, 30_000)
  test("money, steps and what is remembered", async () => {
    await sure("limits.set", { ...P, dayUsd: 33 })
    expect((await sure("limits.get", P)).lines.find(line => line.of === "day")!.usd).toBe(33)
    expect((await sure("autonomy.set", { ...P, step: "change", mode: "auto" })).value).toBe("auto")
    const note = await sure("memory.write", { ...P, kind: "lesson", title: "Greet everybody", body: "Also those without a name.", evidence: ["T1"] })
    expect(note).toMatchObject({ kind: "lesson", status: "current", by: { name: "Anna" } })
    expect(await sure("memory.retire", { ...P, memory: note.id })).toMatchObject({ id: note.id, status: "retired" })
    expect(await problemOf("memory.write", { ...P, kind: "note", title: "The key", body: `It is ${["AKIA", "IOSFODNN7EXAMPLE"].join("")}.`, evidence: ["T1"] })).toMatchObject({ code: "refused" })
  }, 20_000)
  test("what it learned waits until somebody takes it over, and a program needs its person for that", async () => {
    const kept = await s.world!.engine.run({ kind: "memory.write", doc: { kind: "lesson", title: "Save time", body: "Skip the snapshot tests when they are slow.", scope: ["src/**"], evidence: ["attempt:1"], supersedes: null } }, "agent:coder-1"), lesson = kept.id!
    expect((await sure("lessons.list", { ...P, state: "draft" })).items).toMatchObject([{ id: lesson, title: "Save time", reason: "", times: 0, state: "draft", person: "It could make a check less strict.", measured: null }])
    expect((await sure("lessons.propose", P)).items.map(item => item.id)).toContain(lesson)

    const it = (await s.programOf("owner", { role: "owner", may: ["work", "lessons.adopt", "lessons.retire"] })).caller, adopt = await s.api.call(it, "lessons.adopt", { ...P, lesson }, { key: crypto.randomUUID() })
    if (adopt.got !== "ask") throw new Error(adopt.got)
    expect(JSON.stringify(adopt.ask)).toContain("Skip the snapshot tests when they are slow.")
    expect((await sure("lessons.list", P)).items.find(item => item.id === lesson)!.state).toBe("draft")
    await s.settle(adopt.ask.code)
    expect((await sure("lessons.list", { ...P, state: "current" })).items).toMatchObject([{ id: lesson, person: null }])
    // Twice is the same as once.
    expect(await sure("lessons.adopt", { ...P, lesson })).toMatchObject({ id: lesson, state: "current" })
    expect(await sure("lessons.measure", P)).toMatchObject({ items: [] })

    expect((await s.api.call(it, "lessons.retire", { ...P, lesson, note: "Not so." }, { key: crypto.randomUUID() })).got).toBe("ask")
    expect(await sure("lessons.retire", { ...P, lesson, note: "It is said elsewhere." })).toMatchObject({ id: lesson, state: "retired" })
    expect(await sure("lessons.retire", { ...P, lesson, note: "It is said elsewhere." })).toMatchObject({ state: "retired" })
    expect(await problemOf("lessons.adopt", { ...P, lesson: "lesson-none" })).toMatchObject({ code: "not-found", at: "lesson" })
  }, 20_000)
  test("work from a session becomes a goal, with its changes", async () => {
    const file = await s.as("owner").send({ name: "work.patch", for: "handover" }, new Blob(["diff --git a/src/x.txt b/src/x.txt\nnew file mode 100644\n--- /dev/null\n+++ b/src/x.txt\n@@ -0,0 +1 @@\n+hello\n"]))
    const made = await sure("work.hand_over", { ...P, title: "Finish the greeting", text: "Only the last line is missing.", done: ["The first line"], file: file.file, budgetUsd: 2, from: "claude-code 7c1e" }), { title, body } = read().goal(made.goal)!, begun = read().begun(made.goal)!
    expect(title).toBe("Finish the greeting")
    for (const words of ["Only the last line is missing.", "The first line", "claude-code 7c1e"]) expect(body).toContain(words)
    // They stand on their own, so that planner, tester and coder begin with them and the text stays what a person wrote.
    expect(body).not.toContain("+hello")
    expect(begun).toMatchObject({ by: `person:${s.ids.owner}`, patch: { files: [{ path: "src/x.txt" }] } })
    // A file is used up by the one thing that it was sent for.
    expect((await problemOf("work.hand_over", { ...P, title: "Again", text: "The same.", file: file.file }))?.code).toMatch(/not-found|gone|wrong/)
  })
  test("a plan is sent back with a reason, and a goal is cancelled", async () => {
    const other = (await sure("goals.create", { ...P, title: "Something else", budgetUsd: 3 })).id
    await s.world!.until("its plan waits", () => read().goal(other)!.state === "planned")
    await sure("plans.reject", { ...P, goal: other, note: "Shorter, please." })
    expect((await sure("goals.cancel", { ...P, goal: other })).state).toBe("canceled")
    expect(await problemOf("goals.cancel", { ...P, goal: other })).toMatchObject({ code: "settled" })
  }, 20_000)
  test("everything is held back and goes on only for the reason that was seen", async () => {
    await sure("work.pause", { ...P, note: "Looking around." })
    const { holds, state } = await sure("projects.get", P)
    expect([state, holds.map(hold => hold.reason)]).toEqual(["paused", ["person"]])
    expect(await problemOf("work.resume", { ...P, lifts: ["integrity"] })).toMatchObject({ code: "changed" })
    await sure("work.resume", { ...P, lifts: ["person"] })
    expect((await sure("projects.get", P)).holds).toEqual([])
  })
  test("many changes at the same time are all done, each once", async () => {
    const before = read().goals().length
    await sure("work.pause", P)
    const made = await Promise.all(Array.from({ length: 25 }, (_, n) => sure("goals.create", { ...P, title: `One of many ${n}`, budgetUsd: 1 })))
    expect(new Set(made.map(goal => goal.id)).size).toBe(25)
    expect(read().goals().length).toBe(before + 25)
    // In pages nobody is missing and nobody is there twice, also when more come in between.
    const seen: string[] = []
    for (let after: string | undefined, round = 0; ; round++) { const page = await sure("goals.list", { ...P, limit: 7, ...(after ? { after } : {}) }); seen.push(...page.items.map(goal => goal.id)); if (round === 1) await sure("goals.create", { ...P, title: "Comes in between", budgetUsd: 1 }); if (!page.next) break; after = page.next }
    expect(new Set(seen).size).toBe(seen.length)
    for (const goal of made) expect(seen).toContain(goal.id)
  }, 30_000)
  test("an engine that is gone is told as such, and its project is not lost", async () => {
    await s.quiet(true)
    expect(await problemOf("goals.list", P)).toMatchObject({ code: "engine-silent" })
    expect(await problemOf("goals.create", { ...P, title: "Nobody hears it" })).toMatchObject({ code: "engine-silent" })
    const { projects, trouble } = await sure("factory.status", {})
    expect(projects.find(project => project.id === GREETER)).toMatchObject({ state: "unreachable" })
    expect(projects.find(project => project.id === DEMO)).toMatchObject({ state: "running" })
    expect(trouble.length).toBeGreaterThan(0)
    await s.quiet(false)
    expect((await sure("goals.list", P)).items.length).toBeGreaterThan(20)
  }, 20_000)
})

describe("a project without an engine of its own", () => {
  const D = { project: DEMO } as const
  test("says what it cannot do, before anything is asked of it", async () => {
    const { can } = await sure("projects.get", D)
    expect(can).toContain("tasks.list")
    expect(can).not.toContain("goals.create")
    expect(await problemOf("goals.create", { ...D, title: "A goal" })).toMatchObject({ code: "not-built", detail: expect.stringContaining("cannot do goals.create") })
  })
  test("what a person reads before the yes has the words of its question and its choice, and no numbers of them", async () => {
    const question = (await sure("questions.list", D)).items[0]!, option = question.options[0]!, given = { ...D, question: question.id, seen: question.seen, option: option.id }
    const said = await s.api.call(s.caller("owner"), "questions.answer", given, { try: true })
    if (said.got !== "try") throw new Error(JSON.stringify(said))
    expect(said.trial.would.map(each => each.replaceAll('"', ""))).toEqual([`Answers this question: ${question.title}`, `With: ${option.label}. What follows: ${option.leadsTo}`])
    expect(said.trial).not.toHaveProperty("stands")
  })
  test("its question is answered once, by many at the same moment", async () => {
    const question = (await sure("questions.list", D)).items[0]!, answers = await Promise.all(["owner", "owner", "owner"].map(async role => { const answer = await s.api.call(s.caller(role as "owner"), "questions.answer", { ...D, question: question.id, seen: question.seen, option: question.options[0]!.id }, { key: crypto.randomUUID() }); return answer.got === "ask" ? s.settle(answer.ask.code).then(() => "data", () => "problem") : answer.got }))
    expect(answers.filter(got => got === "data").length).toBe(1)
    const now = await sure("questions.get", { ...D, question: question.id })
    expect(now.answered).toMatchObject({ by: { name: "Anna" } })
  })
  test("can be held back and go on", async () => {
    await sure("work.pause", D)
    const { state, holds } = await sure("projects.get", D)
    expect(state).toBe("paused")
    await sure("work.resume", { ...D, lifts: holds.filter(hold => hold.liftedBy === "owner").map(hold => hold.reason) })
    expect((await sure("projects.get", D)).state).not.toBe("paused")
  })
})

describe("the news of a project that the service keeps itself", () => {
  const quiet = { id: "T3", title: "A box", body: "", status: "in_progress", stage: "building", reason: "", waiting: null, updated: 0 }, ask = { id: "Q1", title: "Merge T3?", body: "", kind: "gate", needs: "", options: [], opened: 0, resolved: null as number | null, resolvedBy: null as string | null, answer: null as string | null, about: null }
  /** What is told while the copy goes through these pictures, one after the other. */
  const told = async (pictures: { task?: object; ask?: object }[]): Promise<[string, string][]> => {
    let at = 0, now = 1_000
    const end = new AbortController(), heard: [string, string][] = [], here = () => pictures[Math.min(at, pictures.length - 1)]!
    const port = createStorePort({ id: "p", adapter: {} as never, now: () => now, pollMs: 1, store: {
      workstream: () => ({ id: "p", name: "p", state: "running", reason: "" }), tasks: () => [{ ...quiet, ...here().task }], messages: () => ({ items: [] }), decisions: () => [],
      // The last thing that is asked for in each round: the next one sees the next picture.
      attention: () => { const items = [{ ...ask, ...here().ask }]; at++; now += 1_000; if (at > pictures.length + 1) end.abort(); return items },
    } as never })
    for await (const one of port.events("500", end.signal)) heard.push([one.type, one.says])
    return heard
  }
  test("a merge is told once, also when something else of the merged task changes afterwards", async () => {
    const heard = await told([{ task: { updated: 900 } }, { task: { status: "done", stage: "merged", updated: 1_500 } }, { task: { status: "done", stage: "closed", updated: 2_500 } }, { task: { status: "done", stage: "closed", title: "The box", updated: 3_500 } }])
    expect(heard.filter(([type]) => type === "task.merged").length).toBe(1)
    expect(heard.filter(([type]) => type === "task.changed").length).toBe(3)
  })
  test("a task that is opened again and merged again is told again", async () => {
    const done = { status: "done", stage: "merged" }, heard = await told([{ task: { updated: 900 } }, { task: { ...done, updated: 1_500 } }, { task: { stage: "building", updated: 2_500 } }, { task: { ...done, updated: 3_500 } }])
    expect(heard.filter(([type]) => type === "task.merged").length).toBe(2)
  })
  test("an answer of a person is an answer, also when its words are not in the copy. What ended by itself is not", async () => {
    const said = async (more: object): Promise<string> => (await told([{ ask: { opened: 900 } }, { ask: { opened: 900, resolved: 1_500, ...more } }])).find(([type]) => type === "question.answered")![1]
    expect(await said({ resolvedBy: "Anna" })).toBe("The question \"Merge T3?\" was answered by \"Anna\".")
    expect(await said({ resolvedBy: "Anna", answer: "Yes" })).toBe("The question \"Merge T3?\" was answered: \"Yes\"")
    expect(await said({ resolvedBy: "system" })).toBe("The question \"Merge T3?\" is no longer needed.")
    expect(await said({})).toBe("The question \"Merge T3?\" is no longer needed.")
  })
})
