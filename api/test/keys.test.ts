// The same call twice: nothing is ever done twice, whatever happened in between.

import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import type { Answer, Caller } from "../contract"
import { operation, sample, type Name } from "../operations"
import { DEMO, GREETER, startStand, type Inner } from "./stand"

let s: Inner, runs = 0, held: (() => void) | null = null, ahead = 0, fails = ""
beforeAll(async () => {
  s = await startStand({ now: () => Date.now() + ahead, engine: true, more: {
    // Something of the service that counts how often it was done. It can take a while, and it can break.
    "projects.create": { run: async () => { runs++; if (fails) { const why = fails; fails = ""; throw Object.assign(new Error("It did not work."), { code: why }) } await new Promise<void>(done => { if (slow) held = done; else done() }); return sample(operation("projects.create").out) as never } },
  } })
  await s.world!.engine.run({ kind: "pause", note: "" } as never, "person:ana").catch(() => {})
}, 60_000)
afterAll(() => s.stop())
let slow = false
const call = (name: Name, input: unknown, key: string, by: Caller = s.caller("owner")): Promise<Answer> => s.api.call(by, name, input, { key })
const goals = (): number => s.world!.engine.read.goals().length
const wants = { project: GREETER, title: "Greet people", budgetUsd: 2 }

test("many calls with one key at the same time make one thing, and all get the same answer", async () => {
  const before = goals(), answers = await Promise.all(Array.from({ length: 20 }, () => call("goals.create", wants, "one-goal-please"))), ids = new Set(answers.map(answer => (answer as any).data?.id ?? (answer as any).problem?.code))
  // Whoever comes while it is being done hears that it runs, and never starts it again.
  ids.delete("running")
  expect(ids.size).toBe(1)
  expect(goals()).toBe(before + 1)
  const again = await call("goals.create", wants, "one-goal-please")
  expect((again as any).data.id).toBe([...ids][0])
  expect(goals()).toBe(before + 1)
})
test("twenty different calls at the same time make twenty things", async () => {
  const before = goals(), answers = await Promise.all(Array.from({ length: 20 }, (_, n) => call("goals.create", { ...wants, title: `Goal ${n}` }, `goal-number-${n}`)))
  expect(new Set(answers.map(answer => (answer as any).data.id)).size).toBe(20)
  expect(goals()).toBe(before + 20)
})
test("one key for two different things is a mistake, and nothing is done", async () => {
  const before = goals()
  expect(await call("goals.create", { ...wants, title: "Another one" }, "one-goal-please")).toMatchObject({ got: "problem", problem: { code: "key-used" } })
  expect(await call("goals.cancel", { project: GREETER, goal: "G1" }, "one-goal-please")).toMatchObject({ got: "problem", problem: { code: "key-used" } })
  expect(goals()).toBe(before)
})
test("the same words from somebody else are another key", async () => {
  const before = goals(), { caller } = await s.programOf("owner")
  expect(await call("goals.create", wants, "one-goal-please", caller)).toMatchObject({ got: "data" })
  expect(goals()).toBe(before + 1)
})
test("what makes something needs a key, and a bad one is refused", async () => {
  expect(await s.api.call(s.caller("owner"), "goals.create", wants)).toMatchObject({ got: "problem", problem: { code: "key-needed" } })
  for (const key of ["short", "k".repeat(201), "with space in it"]) expect(await call("goals.create", wants, key)).toMatchObject({ got: "problem", problem: { code: "wrong", at: "key" } })
})
test("a refusal is not kept: the same key can be tried again when the reason is gone", async () => {
  const input = sample(operation("projects.create").in), before = runs
  fails = "not-now"
  const first = await call("projects.create", input, "try-me-again"), second = await call("projects.create", input, "try-me-again"), third = await call("projects.create", input, "try-me-again")
  expect([first, second, third].map(answer => answer.got === "problem" ? answer.problem.code : "done")).toEqual(["not-now", "done", "done"])
  expect(runs).toBe(before + 2)
})
test("what was shown once is not kept, and not shown again with the same key", async () => {
  const ask = await call("programs.create", { kind: "script", name: "Night script", grant: (await s.programOf("owner")).caller.program.grant }, "let-one-in-please")
  if (ask.got !== "ask") throw new Error(JSON.stringify(ask))
  const settled = await call("asks.settle", { ask: ask.ask.code, seen: ask.ask.seen, yes: true, proof: { kind: "word", answer: s.word } }, "settle-it-please"), token = (settled as any).data.result.token
  expect(token).toMatch(/^dcp_/)
  const again = await call("asks.settle", { ask: ask.ask.code, seen: ask.ask.seen, yes: true, proof: { kind: "word", answer: s.word } }, "settle-it-please")
  expect((again as any).data.result.token ?? null).toBeNull()
  expect((again as any).data.code).toBe(ask.ask.code)
  const { Database } = await import("bun:sqlite"), db = new Database(`${s.home}/service/api.db`, { readonly: true })
  try {
    for (const { name } of db.query("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]) expect([name, JSON.stringify(db.query(`SELECT * FROM "${name}"`).all()).includes(token)]).toEqual([name, false])
    for (const { name } of db.query("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]) expect([name, JSON.stringify(db.query(`SELECT * FROM "${name}"`).all()).includes(s.word)]).toEqual([name, false])
  } finally { db.close() }
})

describe("the service ends in the middle", () => {
  test("a finished call answers the same after a start", async () => {
    const first = await call("goals.create", { ...wants, title: "Before the end" }, "before-the-end"), before = goals()
    await s.again()
    const second = await call("goals.create", { ...wants, title: "Before the end" }, "before-the-end")
    expect((second as any).data.id).toBe((first as any).data.id)
    expect(goals()).toBe(before)
  })
  test("one that nobody can tell about says so, and is not done again", async () => {
    const input = sample(operation("projects.create").in), before = runs
    slow = true
    const open = call("projects.create", input, "cut-in-the-middle").catch(error => error)
    while (!held) await Bun.sleep(1)
    expect(await call("projects.create", input, "cut-in-the-middle")).toMatchObject({ got: "problem", problem: { code: "running" } })
    await s.again()
    slow = false
    expect(await call("projects.create", input, "cut-in-the-middle")).toMatchObject({ got: "problem", problem: { code: "engine-silent", detail: expect.stringContaining("nobody can tell") } })
    expect(runs).toBe(before + 1)
    held!()
    await open
    held = null
  })
  test("one whose thing can be found gives that thing", async () => {
    const input = { ...wants, title: "Found again" }, made = await call("goals.create", input, "found-it-again")
    // As it looks when the end came between the engine's yes and our own record of it.
    const { Database } = await import("bun:sqlite"), db = new Database(`${s.home}/service/api.db`)
    const columns = (db.query("PRAGMA table_info(key)").all() as { name: string }[]).map(column => column.name)
    expect(columns).toContain("answer")
    db.run("UPDATE key SET state = 'running', status = NULL, answer = NULL, run = 'another-start' WHERE key = 'found-it-again'")
    db.close()
    const before = goals(), found = await call("goals.create", input, "found-it-again")
    expect(found).toMatchObject({ got: "data", data: { id: (made as any).data.id } })
    expect(goals()).toBe(before)
  })
  test("programs, requests and the place in the news are there after a start", async () => {
    const { caller, signIn } = await s.programOf("owner", { may: ["run"], role: "owner" }), ask = await call("limits.set", { project: GREETER, dayUsd: 33 }, "ask-before-the-end", caller), { mark } = (await s.as(signIn).any("events.since", { mark: (await s.as(signIn).any("projects.list", {}) as any).mark }) as any).data
    if (ask.got !== "ask") throw new Error(JSON.stringify(ask))
    await s.again()
    expect((await s.as(signIn).call("me.get", {})).program?.id).toBe(caller.program.id)
    expect(await s.settle(ask.ask.code)).toMatchObject({ state: "yes" })
    const news = await s.as(signIn).call("events.since", { mark })
    expect(news.items.map(event => event.type)).toContain("ask.settled")
    expect((await s.as("owner").call("projects.list", {})).items.map(item => item.id)).toEqual([DEMO, GREETER])
  })
})
test("after a day a key is free again", async () => {
  const before = goals()
  ahead += 24 * 3_600_000 + 60_000
  expect(await call("goals.create", wants, "one-goal-please")).toMatchObject({ got: "data" })
  expect(goals()).toBe(before + 1)
})
