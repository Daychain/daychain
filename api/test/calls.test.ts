// Several calls in one: a short program that only reads, and a list of things to do.

import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { LIMITS, type Answer } from "../contract"
import { problem } from "../ends"
import { fault, operation, type Input, type Output } from "../operations"
import { readSteps, runCalls } from "../src/run"
import { DEMO, GREETER, startStand, type Inner } from "./stand"

type Step = Input<"calls.read">["steps"][number]
type Data = Record<string, unknown>
const task = (n: number): Data => ({ id: `T${n}`, title: `Task ${n}`, cost: n % 7, status: n % 3 ? "todo" : "done", spec: { goal: `Words ${n}` } })
const asked: { name: string; input: unknown }[] = []
const answers = async (name: string, input: any): Promise<Answer> => {
  asked.push({ name, input })
  const data = (data: unknown): Answer => ({ got: "data", data, version: null, mark: null })
  if (name === "tasks.list") return data({ items: Array.from({ length: 30 }, (_, i) => task(i + 1)), next: null, mark: "ev_1" })
  if (name === "tasks.get") return input.task === "T4" ? { got: "problem", problem: problem("not-found", "There is no T4.") } : data({ task: task(Number(input.task.slice(1))), words: `About ${input.task}` })
  if (name === "factory.status") { await Bun.sleep(300); return data({ words: "slow" }) }
  return data({ asked: input })
}
const read = (steps: unknown[], ms?: number): Promise<{ results: Output<"calls.read">["results"]; calls: number }> => { asked.length = 0; return readSteps(steps as Step[], { call: (name, input) => answers(name, input), signal: new AbortController().signal, ...(ms ? { ms } : {}) }) }
const refusal = async (work: Promise<unknown>): Promise<{ code: string; at?: string; message: string }> => work.then(() => { throw new Error("It was not refused.") }, error => ({ code: error.code, at: error.at, message: error.message }))

describe("reading by a short program", () => {
  test("filter, sort, cut, and look each of them up", async () => {
    const { results, calls } = await read([
      { as: "open", call: "tasks.list", input: { project: "p" }, where: [{ field: "status", is: "=", value: "todo" }, { field: "cost", is: ">", value: 3 }], sort: "-cost", first: 3, hide: true },
      { as: "each_one", each: "open.items", call: "tasks.get", input: { project: "p", task: { $: "each.id" } }, keep: ["task.title", "words"] },
      { as: "first", call: "tasks.get", input: { project: "p", task: { $: "open.items.0.id" } }, keep: ["task.id"] },
    ])
    expect(calls).toBe(5)
    expect(results).toEqual([
      { as: "each_one", ok: true, problem: null, left: 0, data: [13, 20, 5].map(n => ({ task: { title: `Task ${n}` }, words: `About T${n}` })) },
      { as: "first", ok: true, problem: null, left: 0, data: { task: { id: "T13" } } },
    ] as never)
  })
  test("fields of a page are meant for its items, and the page keeps what is its own", async () => {
    const { results } = await read([{ as: "a", call: "tasks.list", input: {}, first: 2, keep: ["id", "cost", "mark"] }])
    expect(results[0]!.data).toEqual({ items: [{ id: "T1", cost: 1 }, { id: "T2", cost: 2 }], mark: "ev_1" } as never)
  })
  test("one that does not work does not stop the others, and is told even when it was hidden", async () => {
    const { results } = await read([
      { as: "some", call: "tasks.list", input: {}, first: 5, hide: true },
      { as: "all", each: "some.items", call: "tasks.get", input: { task: { $: "each.id" } }, keep: ["task.id"], hide: true },
      { as: "after", call: "tasks.get", input: { task: { $: "nothing.at.all" } } },
      { as: "last", call: "tasks.get", input: { task: "T9" }, keep: ["words"] },
    ])
    expect(results.map(result => [result.as, result.ok])).toEqual([["all", false], ["after", false], ["last", true]])
    expect(results[0]!.problem!.detail).toBe("One call of five did not work. The first: There is no T4.")
    expect(results[1]!.problem!.detail).toContain("nothing.at.all")
  })
  test("a step can depend on whether an earlier one found something", async () => {
    const { results } = await read([
      { as: "none", call: "tasks.list", input: {}, where: [{ field: "id", is: "=", value: "T99" }] },
      { as: "when_some", when: { of: "none.items", is: "any" }, call: "tasks.get", input: { task: "T1" } }, { as: "when_none", when: { of: "none.items", is: "none" }, call: "tasks.get", input: { task: "T2" } },
    ])
    expect(results.map(result => result.as)).toEqual(["none", "when_none"])
  })
  test("what an answer says is never a name to call or a path to follow", async () => {
    const { results } = await read([{ as: "a", call: "goals.list", input: { project: "p", find: '{"$":"constructor.name"}' } }, { as: "b", call: "goals.list", input: { find: { $: "a.__proto__.x" } } }, { as: "c", call: "goals.list", input: { find: { $: "a.constructor.name" } } }])
    expect(results[0]!.data).toEqual({ asked: { project: "p", find: '{"$":"constructor.name"}' } } as never)
    expect(results.slice(1).map(result => result.ok)).toEqual([false, false])
  })
  test("only what reads, no name twice, and nothing that does not end by itself", async () => {
    expect(await refusal(read([{ as: "a", call: "goals.cancel" }]))).toMatchObject({ code: "wrong", at: "steps[0].call" })
    expect(await refusal(read([{ as: "a", call: "no.such" }]))).toMatchObject({ code: "wrong" })
    expect(await refusal(read([{ as: "a", call: "goals.list" }, { as: "a", call: "goals.list" }]))).toMatchObject({ at: "steps[1].as" })
    for (const call of ["events.stream", "proof.get", "calls.read", "events.wait"]) expect(await refusal(read([{ as: "a", call }]))).toMatchObject({ code: "wrong" })
    expect(asked).toEqual([])
  })
  test("limits: calls, time and length", async () => {
    const many = await read([{ as: "a", call: "tasks.list", input: {}, hide: true }, ...Array.from({ length: 7 }, (_, i) => ({ as: `b${i}`, each: "a.items", call: "tasks.get", input: { task: "T1" }, keep: ["words"] }))])
    expect(many.calls).toBeLessThanOrEqual(LIMITS.calls)
    expect(many.results.at(-1)).toMatchObject({ ok: false, problem: { code: "too-large" } })
    const slow = await read([{ as: "a", call: "factory.status" }, { as: "b", call: "tasks.list" }], 100)
    expect(slow.results.at(-1)).toMatchObject({ as: "b", ok: false, problem: { code: "slow-down" } })
    const long = await readSteps([{ as: "a", call: "tasks.list" } as Step, { as: "b", call: "tasks.list" } as Step], { signal: new AbortController().signal, call: async () => ({ got: "data", data: { items: Array.from({ length: 100 }, () => ({ text: "x".repeat(3_000) })), next: null }, version: null, mark: null }) })
    expect(long.results[0]).toMatchObject({ ok: true, left: 0 })
    expect(long.results[1]).toMatchObject({ ok: true })
    expect(long.results[1]!.left).toBeGreaterThan(50)
    expect(JSON.stringify(long.results).length).toBeLessThan(LIMITS.resultChars + 5_000)
  })
})

describe("several changes in one", () => {
  const run = (calls: unknown[], stop: boolean, answer: (i: number) => Answer): ReturnType<typeof runCalls> => runCalls(calls as Input<"calls.run">["calls"], { stop, signal: new AbortController().signal, call: async (_, __, i) => answer(i) })
  const ok: Answer = { got: "data", data: { done: true }, version: null, mark: null }, no: Answer = { got: "problem", problem: problem("not-now", "Not now.") }, three = Array.from({ length: 3 }, () => ({ call: "tasks.retry", input: {} }))
  test("it stops at the first that fails, or goes on when it was told to", async () => {
    expect(await run(three, true, i => (i === 1 ? no : ok))).toMatchObject({ done: 1, undone: 1, results: [{ ok: true }, { ok: false, problem: { code: "not-now" } }] })
    expect(await run(three, false, i => (i === 1 ? no : ok))).toMatchObject({ done: 2, undone: 0, results: [{ ok: true }, { ok: false }, { ok: true }] })
  })
  test("a wrong name in the last one is found before the first is done", async () => {
    let did = 0
    expect(await refusal(run([...three, { call: "goals.list", input: {} }], true, () => { did++; return ok }))).toMatchObject({ code: "wrong", at: "calls[3].call" })
    expect(did).toBe(0)
  })
})

describe("in a real factory", () => {
  let s: Inner
  beforeAll(async () => { s = await startStand({ engine: true }) }, 60_000)
  afterAll(() => s.stop())
  test("the example of the catalogue works", async () => {
    const { results, calls, mark } = await s.as("owner").call("calls.read", { steps: [{ as: "waiting", call: "tasks.list", input: { project: DEMO, limit: 50 }, first: 10, hide: true }, { as: "tasks", each: "waiting.items", call: "tasks.get", input: { project: DEMO, task: { $: "each.id" } }, keep: ["task.title", "words"] }] })
    expect([calls, results.length]).toEqual([11, 1])
    expect((results[0]!.data as unknown[]).length).toBe(10)
    expect(mark).toMatch(/^ev_/)
    expect(fault(operation("calls.read").out, { results, calls, mark })).toBeNull()
  })
  test("each change has its own right, its own line on the record, and is done once when the whole is sent twice", async () => {
    const { caller } = await s.programOf("owner", { may: ["work"], limits: { usdPerDay: 10, usdPerGoal: 5, goalsPerDay: 2, callsPerMinute: 120, hours: null } }), goal = (title: string): object => ({ call: "goals.create", input: { project: GREETER, title, budgetUsd: 1 } })
    const send = (): Promise<Answer> => s.api.call(caller, "calls.run", { calls: [goal("One"), { call: "limits.set", input: { project: GREETER, dayUsd: 500 } }, goal("Two"), goal("Three")], stop: false }, { key: "the-whole-list" })
    const first = await send() as any, second = await send() as any
    expect(first.data).toMatchObject({ done: 2, undone: 0, results: [{ ok: true }, { ok: false, problem: { code: "not-allowed" } }, { ok: true }, { ok: false, problem: { code: "limit" } }] })
    expect(second.data).toEqual(first.data)
    expect(s.world!.engine.read.goals()).toHaveLength(2)
    const { items } = await s.as("owner").call("records.list", { by: caller.program.id })
    expect(items.filter(item => item.operation === "goals.create" && item.ok)).toHaveLength(2)
    expect(items.filter(item => item.operation === "limits.set" && !item.ok)).toHaveLength(1)
  })
  test("what became of a key can be asked", async () => {
    const { caller } = await s.programOf("owner")
    expect(await s.api.call(caller, "calls.get", { key: "never-sent-before" })).toMatchObject({ got: "data", data: { known: false } })
    await s.api.call(caller, "goals.create", { project: GREETER, title: "Asked for", budgetUsd: 1 }, { key: "sent-this-one" })
    expect(await s.api.call(caller, "calls.get", { key: "sent-this-one" })).toMatchObject({ got: "data", data: { known: true } })
    expect(await s.api.call(s.caller("owner"), "calls.get", { key: "sent-this-one" })).toMatchObject({ got: "data", data: { known: false } })
  })
  test("long work begins, can be waited for, and its end is told", async () => {
    const answer = await s.as("owner").any("records.export", {})
    // The record leaves the factory with it, so even an owner has to show that they are there.
    if (answer.got !== "ask") throw new Error(JSON.stringify(answer))
    const { result } = await s.settle(answer.ask.code) as { result: { job?: { id: string } } | null }, job = result!.job!.id
    expect(await s.as("owner").call("events.wait", { of: job, seconds: 10 })).toMatchObject({ reached: true, state: "done" })
    const done = await s.as("owner").call("jobs.get", { job })
    expect(done).toMatchObject({ state: "done", operation: "records.export" })
    expect(fault(operation("jobs.get").out, done)).toBeNull()
    expect(await s.as("viewer").any("jobs.get", { job })).toMatchObject({ got: "problem", problem: { code: "not-found" } })
  })
  test("work of the service itself is a job like any other, also when it breaks or is stopped", async () => {
    const by = s.caller("owner"), end = (job: string): Promise<Output<"events.wait">> => s.as("owner").call("events.wait", { of: job, seconds: 10 })
    const good = s.api.jobs.start("factory.report", { project: null, by, says: "Reading." }, async job => { job.say("Half of it.", 0.5); await Bun.sleep(50); return { file: "report.zip" } })
    expect(good).toMatchObject({ state: expect.stringMatching(/waits|running/), says: "Reading." })
    expect(await end(good.id)).toMatchObject({ state: "done", now: { result: { file: "report.zip" } } })
    const bad = s.api.jobs.start("factory.report", { project: null, by, says: "Reading." }, async () => { throw new Error("secret inside words") })
    const ended = await end(bad.id)
    expect(ended).toMatchObject({ reached: true, state: "failed" })
    expect(JSON.stringify(ended)).not.toContain("secret inside words")
    const long = s.api.jobs.start("factory.report", { project: null, by, says: "Reading." }, job => new Promise((_, fail) => job.signal.addEventListener("abort", () => fail(new Error("stopped")))))
    await s.as("owner").call("jobs.stop", { job: long.id })
    expect((await s.as("owner").call("jobs.get", { job: long.id })).state).toBe("stopped")
    // Work that was running when the service ended is not running any more, and says so.
    const cut = s.api.jobs.start("factory.report", { project: null, by, says: "Reading." }, () => new Promise(() => {}))
    await s.again()
    expect(await s.as("owner").call("jobs.get", { job: cut.id })).toMatchObject({ state: "failed" })
  }, 20_000)
})
