// What somebody settles while the factory works: an answer, a finding, a check of its own, a model that is left alone, a limit for one person,
// and notes. Over the whole way: the call, the engine, and what is read after it.
// Each action once allowed, once refused, twice with the same key, and with a sight that is out of date.

import { afterAll, beforeAll, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { GOOD } from "../../engine/test/engine/support"
import type { Answer, Caller, Options } from "../contract"
import { fault, operation, type Input, type Name, type Output } from "../operations"
import { createEnginePort } from "../src/ports/engine"
import { isRefusal } from "../src/refuse"
import { GREETER, startStand, type Inner } from "./stand"

let s: Inner, open = (): void => {}, agent: Caller, bens: Caller
/** Every coder waits here, so that there is work going on. */
const gate = new Promise<void>(done => { open = done }), P = { project: GREETER } as const
beforeAll(async () => {
  s = await startStand({ engine: { profile: "limits: { slots: 4 }", cast: {
    async coder(seat) {
      const options = [{ label: "The short one", leadsTo: "People read it at once." }, { label: "The long one", leadsTo: "People feel welcome." }]
      if (seat.task === "T2" && seat.nth === 1) for (const [question, about] of [["Which greeting comes first?", "direction"], ["May we use this font?", "legal"]]) await seat.call("ask", { question, class: about, advice: "The short one.", options })
      if (seat.task === "T2" || seat.nth > 1) await gate
      await GOOD.coder(seat)
    },
    reviewer: seat => (seat.task === "T1" && seat.nth === 1 ? { verdict: "refuse", why: "The greeting is too short.", earlier: [], findings: [{ severity: "major", where: "src/greet.txt:1", what: "The greeting is too short.", example: "Hello, Ana says less than a real greeting would." }] } : { ...(GOOD.reviewer(seat) as object), earlier: [] }),
  } } })
  agent = (await s.programOf("owner", { may: ["run"], role: "owner" })).caller; bens = (await s.programOf("member")).caller
}, 60_000)
afterAll(async () => { open(); await s.stop() })

const call = (name: Name, input: object, { by = s.caller("owner"), ...options }: Options & { by?: Caller } = {}): Promise<Answer> => s.api.call(by, name, { ...P, ...input }, { key: crypto.randomUUID(), ...options })
/** Done, with a yes where one is asked for. The shape is held against the catalogue. */
async function done<N extends Name>(name: N, input: Omit<Input<N>, "project">, options: Options & { by?: Caller } = {}): Promise<Output<N>> {
  const answer = await call(name, input, options)
  let data: unknown
  if (answer.got === "ask") { const { result } = answer.ask.state === "open" ? await s.settle(answer.ask.code) : answer.ask, wrong = (result as { problem?: { detail: string } } | null)?.problem; if (wrong) throw new Error(`${name}: ${wrong.detail}`); data = result }
  else if (answer.got === "data") data = answer.data
  else throw new Error(`${name}: ${answer.got === "problem" ? `${answer.problem.code} ${answer.problem.at ?? ""} ${answer.problem.detail}` : answer.got}`)
  const wrong = fault(operation(name).out, data)
  if (wrong) throw new Error(`${name} at ${wrong.at}: ${wrong.says}`)
  return data as Output<N>
}
const got = async (name: Name, input: object, options: Options & { by?: Caller } = {}): Promise<{ got: string; code?: string; detail?: string; does?: string }> => {
  const answer = await call(name, input, options)
  return answer.got === "problem" ? { got: "problem", code: answer.problem.code, detail: answer.problem.detail } : answer.got === "ask" ? { got: "ask", does: answer.ask.does.join("\n") } : { got: answer.got }
}
const read = (): NonNullable<Inner["world"]>["engine"]["read"] => s.world!.engine.read
const events = (): number => read().events(0, 10_000).length
/** The end of a job, whose result is what the operation promises. */
async function ended(id: string): Promise<Output<"jobs.get">> { for (let n = 0; n < 60; n++) { const job = await s.as("owner").call("jobs.get", { job: id }); if (job.state !== "running") return job; await Bun.sleep(500) } throw new Error("The job never ended.") }

let goal = "", finding = ""
test("a goal is at work, and a judge found something", async () => {
  goal = (await done("goals.create", { title: "Greet people", text: "By name.", budgetUsd: 20 })).id
  await s.world!.until("the change of T1 was sent back", () => read().findings(goal, "open").length === 1 && read().leaseOf("T1")?.stage === "code")
  await s.world!.until("the coder of T2 asked", () => read().questions().length === 2)
  finding = (await done("findings.list", { goal })).items[0]!.id
}, 40_000)

test("a check runs by itself, on the branch and on a change, and says what it saw", async () => {
  expect(await got("checks.run", { check: "tset" }, { by: agent })).toMatchObject({ code: "refused", detail: expect.stringContaining("There are: test, all") })
  const key = crypto.randomUUID(), first = await call("checks.run", { check: "test", task: "T1" }, { by: agent, key })
  if (first.got !== "job") throw new Error(JSON.stringify(first))
  const job = await ended(first.job.id)
  expect(job).toMatchObject({ state: "done", says: "The check \"test\" passed.", result: { check: "test", task: "T1", passed: true, output: "all good", change: read().change("T1", "code")!.patch.digest } })
  const again = await call("checks.run", { check: "test", task: "T1" }, { by: agent, key })
  expect(again.got === "job" && again.job.id).toBe(first.job.id)
  expect(read().checkRuns(10)).toHaveLength(1)
  const trial = await call("checks.run", { check: "all" }, { by: agent, try: true })
  expect(trial).toMatchObject({ got: "try", trial: { possible: true, asks: false, would: [expect.stringContaining("on the branch as it is then")] } })
  expect(read().checkRuns(10)).toHaveLength(1)
}, 40_000)

test("a program says what is wrong with a finding, a person settles it, and the change goes on as it was", async () => {
  expect(await got("findings.settle", { finding: "F99", as: "fixed" })).toMatchObject({ code: "not-found" })
  const asked = await got("findings.settle", { finding, as: "rejected", note: "Short is what we want." }, { by: agent })
  for (const words of ["it is no fault", "The greeting is too short.", "Short is what we want.", "This approves nothing"]) expect(asked.does).toContain(words)
  expect(read().finding(finding)!.state).toBe("open")
  const key = crypto.randomUUID(), settled = await done("findings.settle", { finding, as: "rejected", note: "Short is what we want." }, { key })
  expect(settled).toMatchObject({ id: finding, state: "rejected" })
  expect(["check", "review", "merge", "merged"]).toContain(read().task("T1")!.stage)
  const before = read().decisions(0).length
  expect(await done("findings.settle", { finding, as: "rejected", note: "Short is what we want." }, { key })).toEqual(settled)
  expect(read().decisions(0)).toHaveLength(before)
}, 40_000)

const asked = async (title: string): Promise<Output<"questions.get">> => (await done("questions.list", { state: "all" })).items.find(item => item.question === title)!

test("an answer is changed as long as nobody built on it, by whoever saw the one that counts", async () => {
  const first = await asked("Which greeting comes first?"), { id: question } = first
  expect(await got("questions.correct", { question, seen: first.seen, option: "b" })).toMatchObject({ code: "not-now" })
  await done("questions.answer", { question, seen: first.seen, option: "a" }, { by: s.caller("member") })
  const answered = await done("questions.get", { question })
  expect(await got("questions.correct", { question, seen: first.seen, option: "b" })).toMatchObject({ code: "changed" })
  const { does } = await got("questions.correct", { question, seen: answered.seen, option: "b" }, { by: agent })
  for (const words of ["Now it is: \"The short one\"", "It becomes: \"The long one\"", "Whoever works on it at that moment is told"]) expect(does).toContain(words)
  // Which way to go is for whoever works here, so a member changes it without a proof.
  const key = crypto.randomUUID(), input = { question, seen: answered.seen, option: "b", text: "It is friendlier." }, changed = await done("questions.correct", input, { by: s.caller("member"), key })
  expect(changed.answered).toMatchObject({ by: { id: s.ids.member }, option: "b", words: expect.stringContaining("It is friendlier.") })
  const before = events()
  expect(await done("questions.correct", input, { by: s.caller("member"), key })).toEqual(changed)
  expect(events()).toBe(before)
  expect(await got("questions.correct", { ...input, option: "a" }, { by: s.caller("member") })).toMatchObject({ code: "changed" })
}, 40_000)

test("an owner takes a question back, and whoever asked does without the answer", async () => {
  const { id: question } = await asked("May we use this font?")
  expect(await got("questions.withdraw", { question }, { by: s.caller("member") })).toMatchObject({ code: "role" })
  expect(await got("questions.withdraw", { question, note: "We have our own." }, { by: agent })).toMatchObject({ got: "ask", does: expect.stringContaining("takes a way that does not need the answer") })
  const key = crypto.randomUUID(), back = await done("questions.withdraw", { question, note: "We have our own." }, { key })
  expect(back.answered).toMatchObject({ by: { id: s.ids.owner }, option: null, words: "Taken back: We have our own." })
  expect(await done("questions.withdraw", { question, note: "We have our own." }, { key })).toEqual(back)
  expect(read().questions().map(row => row.id)).not.toContain(question)
  expect(await got("questions.answer", { question, seen: back.seen, option: "a" })).toMatchObject({ code: "settled" })
}, 40_000)

test("one person gets a limit of their own, and a program only makes it tighter", async () => {
  const person = s.ids.member, give = (dayUsd: number | null, o: Options & { by?: Caller } = {}) => done("limits.give", { person, dayUsd }, o), lines = async () => (await done("limits.get", {})).lines.filter(line => line.of === "person a day")
  expect(await got("limits.give", { person, dayUsd: 5 }, { by: s.caller("member") })).toMatchObject({ code: "role" })
  expect(await got("limits.give", { person: "nobody", dayUsd: 5 })).toMatchObject({ code: "not-found" })
  expect(await give(5, { by: agent })).toMatchObject({ key: `budgets.people.${person}`, value: 5 })
  expect(await lines()).toEqual([{ of: "person a day", who: expect.any(String), usd: 5, used: 0 }])
  expect(await got("limits.give", { person, dayUsd: 9 }, { by: agent })).toMatchObject({ got: "ask", does: expect.stringContaining("The work of others goes on.") })
  expect((await lines())[0]!.usd).toBe(5)
  // Without a project it is set wherever there is an engine.
  const everywhere = await s.api.call(s.caller("owner"), "limits.give", { person, dayUsd: 9 }, { key: crypto.randomUUID() })
  if (everywhere.got !== "ask") throw new Error(JSON.stringify(everywhere))
  expect((await s.settle(everywhere.ask.code)).result).toMatchObject({ value: 9 })
  expect((await lines())[0]!.usd).toBe(9)
  await give(null)
  expect(await lines()).toEqual([])
}, 40_000)

test("a model that is not left alone needs no word, and one that nobody knows is no model", async () => {
  expect(await got("breakers.reset", { name: "codex/none" }, { by: agent })).toMatchObject({ code: "refused", detail: expect.stringContaining("There is no model called codex/none") })
  expect(await done("breakers.reset", { name: "scripted/small" }, { by: agent })).toEqual({ ok: true })
  expect(await call("breakers.reset", { name: "scripted/small" }, { by: agent, try: true })).toMatchObject({ got: "try", trial: { would: [expect.stringContaining("Nothing changes.")] } })
}, 40_000)

test("a note is doubted, brought back in an earlier version, and what a person decided stays a person's", async () => {
  const mine = await done("memory.write", { kind: "note", title: "Prices include tax", body: "Every price in the shop includes tax." }), theirs = await done("memory.write", { kind: "note", title: "Greet by first name", body: "People asked for that." }, { by: agent })
  const { id: memory } = theirs
  expect((await done("memory.dispute", { memory: mine.id, why: "Since May they do not." }, { by: agent })).status).toBe("disputed")
  expect(read().tasks().length).toBeGreaterThan(0)
  // Theirs is a program's, so an objection takes it out of use, and the program may also bring it back.
  expect(await done("memory.dispute", { memory, why: "Some did not." }, { by: bens })).toMatchObject({ status: "disputed", objection: expect.stringContaining("Some did not.") })
  const key = crypto.randomUUID(), back = await done("memory.restore", { memory, version: null }, { by: agent, key })
  expect(back).toMatchObject({ status: "current", objection: null, body: "People asked for that." })
  expect(await done("memory.restore", { memory, version: null }, { by: agent, key })).toEqual(back)
  expect(await got("memory.restore", { memory, version: "000000000000" }, { by: agent })).toMatchObject({ code: "refused", detail: expect.stringContaining("There are: ") })
  await done("memory.retire", { memory, note: "Nobody needs it." })
  expect(await got("memory.restore", { memory, version: null }, { by: agent })).toMatchObject({ got: "ask", does: expect.stringContaining("People asked for that.") })
  expect((await done("memory.restore", { memory, version: null })).status).toBe("current")
  expect(await done("memory.adopt", { memory })).toMatchObject({ status: "current" })
  expect(await got("memory.adopt", { memory: "note-none" })).toMatchObject({ code: "not-found" })
}, 40_000)

test("when the work went on with an answer, it stays", async () => {
  open()
  await s.world!.until("the change of T2 is there", () => ["review", "sign", "merge", "merged"].includes(read().task("T2")!.stage))
  const { id: question, seen } = await asked("Which greeting comes first?")
  expect(await got("questions.correct", { question, seen, option: "a" })).toMatchObject({ got: "problem", code: "settled", detail: expect.stringContaining("went on with the first answer") })
  expect(await s.world!.ended(goal)).toBe("done")
}, 60_000)

test("an engine from before is not asked for what it does not know", async () => {
  const home = mkdtempSync(join(tmpdir(), "dc-")), unix = join(home, "e.sock"), asked: string[] = []
  const older = Bun.serve({ unix, async fetch(request) {
    if (request.method !== "POST") return Response.json({ can: ["programs"], goals: [], tasks: [] })
    asked.push((await request.json() as { action: { kind: string } }).action.kind)
    return Response.json({ ok: true, note: "Done.", needsPerson: false, id: null })
  } })
  try {
    const port = createEnginePort({ id: "old", name: "Old", socket: unix }), refused = (call: Name, input: Record<string, unknown>): Promise<unknown> => port.act(call, input, "person:anna", {}).then(() => null, (error: unknown) => (isRefusal(error) ? error.code : error))
    expect(await refused("breakers.reset", { name: "claude/opus" })).toBe("not-built")
    expect(await refused("work.pause", {})).toBeNull()
    expect(asked).toEqual(["pause"])
  } finally { await older.stop(true); rmSync(home, { recursive: true, force: true }) }
})
