// A person's yes: what it counts for, and everything that it does not count for.

import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { LIMITS, type Answer, type Ask, type Caller } from "../contract"
import type { Name } from "../operations"
import { GREETER, startStand, type Inner } from "./stand"

type Program = Extract<Caller, { kind: "program" }>
let s: Inner, runs: Program, goal = "", ahead = 0
beforeAll(async () => {
  s = await startStand({ now: () => Date.now() + ahead, engine: { profile: "autonomy: { plan: ask, change: ask, merge: ask }" } })
  runs = (await s.programOf("owner", { may: ["run"], role: "owner" })).caller
  goal = (await s.as("owner").call("goals.create", { project: GREETER, title: "Greet people", budgetUsd: 20 })).id
  await s.world!.until("the plan waits for a person", () => s.world!.engine.read.goal(goal)!.state === "planned")
}, 60_000)
afterAll(() => s.stop())

const call = (caller: Caller, name: Name, input: unknown, key: string = crypto.randomUUID()): Promise<Answer> => s.api.call(caller, name, input, { key })
const asked = async (name: Name, input: unknown, by: Caller = runs): Promise<Ask> => { const answer = await call(by, name, input); if (answer.got !== "ask") throw new Error(`${name} gave ${JSON.stringify(answer).slice(0, 500)}`); return answer.ask }
const yes = (ask: Ask, over: object = {}, by: Caller = s.caller("owner")): Promise<Answer> => call(by, "asks.settle", { ask: ask.code, seen: ask.seen, yes: true, proof: { kind: "word", answer: s.word }, ...over })
const limit = async (): Promise<number | null> => (await s.as("owner").call("limits.get", { project: GREETER })).lines.find(line => line.of === "day")!.usd
const wrong = (code: string, at?: string): object => ({ got: "problem", problem: { code, ...(at ? { at } : {}) } })

test("a yes does exactly what was shown, and the result stands with the request", async () => {
  const ask = await asked("limits.set", { project: GREETER, dayUsd: 40 })
  expect(ask).toMatchObject({ operation: "limits.set", project: GREETER, state: "open", by: { kind: "program", for: "Anna" }, result: null })
  expect(ask.code).toMatch(/^[A-HJ-NP-Z2-9]{4}$/)
  expect(ask.does.join(" ")).toContain("40")
  expect(ask.ways[0]).toBe(`daychain confirm ${ask.code}`)
  expect(await limit()).not.toBe(40)
  expect(await yes(ask)).toMatchObject({ got: "data", data: { state: "yes", settledBy: { kind: "person", name: "Anna" } } })
  expect(await limit()).toBe(40)
  // The program that asked sees how it ended, and cannot use the same yes again.
  expect(await call(runs, "asks.get", { ask: ask.id })).toMatchObject({ got: "data", data: { state: "yes" } })
  expect(await yes(ask)).toMatchObject(wrong("settled"))
  // Both stand in the record, the program's request and what the person's yes did.
  const { items } = (await s.as("owner").call("records.list", { operation: "limits.set" }))
  expect(items.map(item => [item.by.kind, item.ask]).sort()).toEqual([["program", ask.id], ["program", ask.id]])
})
test("a yes to something else than was shown does nothing", async () => {
  const ask = await asked("limits.set", { project: GREETER, dayUsd: 41 })
  expect(await yes(ask, { seen: "somethingelse" })).toMatchObject(wrong("changed", "seen"))
  expect(await limit()).toBe(40)
  await call(s.caller("owner"), "asks.settle", { ask: ask.id, seen: ask.seen, yes: false })
  expect(await limit()).toBe(40)
  expect(await yes(ask)).toMatchObject(wrong("settled"))
})
test("when the world went on, the yes counts for nothing", async () => {
  const other = (await s.as("owner").call("goals.create", { project: GREETER, title: "Something else", budgetUsd: 3 })).id, ask = await asked("goals.cancel", { project: GREETER, goal: other })
  await s.world!.until("work on it began", () => s.world!.engine.read.attempts(0).some(attempt => attempt.goal === other && attempt.outcome === "accepted"))
  await s.world!.engine.run({ kind: "goal.cancel", goal: other, note: "" } as never, "person:ana")
  const answer = await yes(ask)
  expect(answer).toMatchObject({ got: "problem", problem: { code: "changed", detail: expect.stringContaining("Nothing was done") } })
  expect(await call(runs, "asks.get", { ask: ask.id })).toMatchObject({ got: "data", data: { state: "stale" } })
})
test("a program can never answer a request, whichever sign-in it uses and whatever proof it has", async () => {
  const ask = await asked("limits.set", { project: GREETER, dayUsd: 42 })
  expect(await yes(ask, {}, runs)).toMatchObject(wrong("person-only"))
  const answer = await s.bare("POST", `asks/${ask.code}/settle`, { as: await s.program({ may: ["run"], role: "owner" }), body: { seen: ask.seen, yes: true, proof: { kind: "word", answer: s.word } } })
  expect(answer.status).toBe(403)
  expect(await limit()).toBe(40)
  // The sign-in of a person alone is not enough either: a program in their account can have it.
  expect(await yes(ask, { proof: undefined })).toMatchObject(wrong("wrong", "proof"))
  expect(await yes(ask, { proof: { kind: "word", answer: "not the word at all" } })).toMatchObject(wrong("wrong", "proof"))
  expect(await limit()).toBe(40)
  await call(runs, "asks.withdraw", { ask: ask.id })
  expect(await yes(ask)).toMatchObject(wrong("settled"))
})
test("somebody else's program is answered by its person or an owner, and seen by nobody else", async () => {
  const { caller } = await s.programOf("member"), ask = await asked("goals.cancel", { project: GREETER, goal }, caller)
  expect(await call(s.caller("viewer"), "asks.get", { ask: ask.code })).toMatchObject(wrong("not-found"))
  expect(await call(runs, "asks.get", { ask: ask.code })).toMatchObject(wrong("not-found"))
  expect(await call(s.caller("owner"), "asks.get", { ask: ask.code })).toMatchObject({ got: "data" })
  expect(await s.settle(ask.code, false, "member")).toMatchObject({ state: "no", settledBy: { name: "Ben" } })
  // What needs an owner is not for the member whose program asked.
  const high = await asked("limits.set", { project: GREETER, dayUsd: 43 }, { ...caller, program: { ...caller.program, grant: { ...caller.program.grant, may: ["run"] } }, person: s.caller("member").person }).catch(error => String(error))
  expect(String(high)).toContain("role")
})
test("the same request is one request, and one that says something else ends the one before", async () => {
  const [a, b] = await Promise.all([asked("limits.set", { project: GREETER, dayUsd: 44 }), asked("limits.set", { dayUsd: 44, project: GREETER })])
  expect(a.id).toBe(b.id)
  await s.as("owner").call("asks.settle", { ask: a.code, seen: a.seen, yes: false })
  expect((await asked("limits.set", { project: GREETER, dayUsd: 44 })).id).not.toBe(a.id)
})
test("of many answers at the same moment one counts, and it is done once", async () => {
  const ask = await asked("limits.set", { project: GREETER, dayUsd: 45 }), answers = await Promise.all(Array.from({ length: 8 }, (_, n) => yes(ask, n % 2 ? { yes: false, proof: undefined } : {})))
  expect(answers.filter(answer => answer.got === "data")).toHaveLength(1)
  expect(answers.filter(answer => answer.got === "problem" && answer.problem.code === "settled")).toHaveLength(7)
})
test("after five wrong words nobody can try more for a while, and the right one does not count either", async () => {
  const ask = await asked("limits.set", { project: GREETER, dayUsd: 46 }, (await s.programOf("owner", { may: ["run"], role: "owner" })).caller)
  for (let i = 0; i < LIMITS.wrongProofs; i++) expect(await yes(ask, { proof: { kind: "word", answer: `wrong word number ${i}` } })).toMatchObject(wrong("wrong", "proof"))
  const shut = await yes(ask)
  expect(shut).toMatchObject(wrong("wrong", "proof"))
  expect((shut as any).problem.detail).toMatch(/wrong|minutes/i)
  ahead += LIMITS.lockMs + 1_000
  expect(await yes(ask)).toMatchObject({ got: "data", data: { state: "yes" } })
  expect(await limit()).toBe(46)
})
test("a late yes is no yes", async () => {
  const ask = await asked("limits.set", { project: GREETER, dayUsd: 47 })
  ahead += LIMITS.askMs + 1_000
  expect(await yes(ask)).toMatchObject(wrong("settled"))
  expect(await limit()).toBe(46)
  expect(await call(s.caller("owner"), "asks.get", { ask: ask.id })).toMatchObject({ got: "data", data: { state: "ended" } })
})
test("a program that was shut out has no requests any more, and a yes that came too late does nothing", async () => {
  const { caller } = await s.programOf("owner", { may: ["run"], role: "owner" }), ask = await asked("limits.set", { project: GREETER, dayUsd: 48 }, caller)
  await s.as("owner").call("programs.stop", { program: caller.program.id })
  expect(await yes(ask)).toMatchObject(wrong("settled"))
  expect(await limit()).toBe(46)
})
test("a yes for a while covers the same request again, and no other", async () => {
  const { caller } = await s.programOf("owner", { may: ["run"], role: "owner" }), pause = (): Promise<unknown> => s.as("owner").call("work.pause", { project: GREETER }), goOn = { project: GREETER, lifts: ["person"] }
  await pause()
  expect(await yes(await asked("work.resume", goOn, caller), { for: 30 })).toMatchObject({ got: "data" })
  await pause()
  expect((await call(caller, "work.resume", goOn)).got).toBe("data")
  await pause()
  expect((await call(caller, "work.resume", { lifts: ["person"] })).got).toBe("ask")
  ahead += 31 * 60_000
  expect((await call(caller, "work.resume", goOn)).got).toBe("ask")
  expect(await yes(await asked("work.resume", goOn, caller))).toMatchObject({ got: "data" })
  // What cannot be undone needs a yes each time.
  const goalNow = await asked("goals.cancel", { project: GREETER, goal }, caller)
  expect(await yes(goalNow, { for: 30 })).toMatchObject(wrong("wrong", "for"))
})
test("only so many requests of one program wait at a time", async () => {
  const { caller } = await s.programOf("owner", { may: ["run"], role: "owner" })
  for (let n = 0; n < LIMITS.openAsks; n++) await asked("limits.set", { project: GREETER, dayUsd: 100 + n }, caller)
  expect(await call(caller, "limits.set", { project: GREETER, dayUsd: 99 })).toMatchObject(wrong("limit"))
})
test("the plan of a goal is agreed to with a yes, and the work goes on", async () => {
  const ask = await asked("plans.approve", { project: GREETER, goal })
  expect(ask.does.join(" ")).toContain("Greet people")
  expect(await yes(ask)).toMatchObject({ got: "data", data: { state: "yes" } })
  await s.world!.until("work on it begins", () => s.world!.engine.read.goal(goal)!.state !== "planned")
})

describe("being let in", () => {
  const nobody: Caller = { kind: "nobody", here: true, surface: "command" }, proof = "r".repeat(43), check = new Bun.CryptoHasher("sha256").update(proof).digest("base64url")
  test("a program asks without a sign-in, a person says yes, and it fetches its sign-in once", async () => {
    const answer = await call(nobody, "programs.request", { kind: "claude-code", says: "claude-code 2.1.358", check })
    if (answer.got !== "data") throw new Error(JSON.stringify(answer))
    const ask = answer.data as Ask
    expect(ask.does[0]).toContain("Anybody can call themselves that")
    expect(await call(nobody, "programs.fetch", { ask: ask.code, proof })).toMatchObject(wrong("not-now"))
    expect(await yes(ask)).toMatchObject({ got: "data", data: { state: "yes" } })
    expect(await call(nobody, "programs.fetch", { ask: ask.code, proof: "x".repeat(43) })).toMatchObject({ got: "problem" })
    const fetched = await call(nobody, "programs.fetch", { ask: ask.code, proof })
    if (fetched.got !== "data") throw new Error(JSON.stringify(fetched))
    const { token, program } = fetched.data as { token: string; program: { for: { id: string } } }
    expect(token).toMatch(/^dcp_[A-Za-z0-9_-]{43}$/)
    expect(program.for.id).toBe(s.ids.owner)
    expect((await s.as({ kind: "program", token }).call("me.get", {})).kind).toBe("program")
    expect((await call(nobody, "programs.fetch", { ask: ask.code, proof })).got).toBe("problem")
    // Neither the request nor the record shows the sign-in to anybody.
    for (const [name, input] of [["asks.get", { ask: ask.id }], ["records.list", { limit: 200 }]] as const) expect(JSON.stringify(await call(s.caller("owner"), name, input))).not.toContain(token)
  })
  test("no more than five strangers wait at a time", async () => {
    const answers = await Promise.all(Array.from({ length: 7 }, (_, n) => call(nobody, "programs.request", { kind: "script", says: `stranger ${n}`, check: `${n}`.repeat(43) })))
    expect(answers.filter(answer => answer.got === "data")).toHaveLength(5)
    expect(answers.filter(answer => answer.got === "problem" && answer.problem.code === "slow-down")).toHaveLength(2)
  })
})
test("money that is spent while a request waits does not end it", async () => {
  const spent = async (): Promise<number> => (await s.as("owner").call("projects.get", { project: GREETER })).spend.today
  const ask = await asked("limits.set", { project: GREETER, dayUsd: 60 }), before = await spent()
  await s.as("owner").call("goals.create", { project: GREETER, title: "Something more", budgetUsd: 3 })
  for (const end = Date.now() + 10_000; await spent() === before && Date.now() < end;) await Bun.sleep(20)
  expect(await spent()).toBeGreaterThan(before)
  expect(await yes(ask)).toMatchObject({ got: "data", data: { state: "yes" } })
  expect(await limit()).toBe(60)
})
