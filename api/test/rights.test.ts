// Who may do what, over the whole catalogue. The rules are the seven steps in contract.ts.

import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import type { Answer, Caller, Grant } from "../contract"
import { all, isBuilt, operation, PUBLIC, sample, type Name, type Role } from "../operations"
import { enough, less, outsideHours } from "../src/rights"
import { DEMO, GREETER, startStand, type Inner } from "./stand"

type Program = Extract<Caller, { kind: "program" }>
const SERVER = null
/** The whole catalogue in a few seconds. */
const OFTEN = { usdPerDay: 10, usdPerGoal: 5, goalsPerDay: 10, callsPerMinute: 6_000, hours: null }
let s: Inner, looks: Program, runs: Program, vera: Program, goal = ""
beforeAll(async () => {
  s = await startStand({ rest: true, engine: { profile: "autonomy: { plan: ask, change: ask, merge: ask }" } })
  looks = (await s.programOf("owner", { may: ["look"], role: "owner", limits: OFTEN })).caller
  runs = (await s.programOf("owner", { may: ["run"], role: "owner", limits: OFTEN })).caller
  const { caller } = await s.programOf("member", { may: ["run"], role: "member", limits: OFTEN })
  // It was let in for a member, who became a viewer since.
  vera = { ...caller, person: { ...caller.person, role: "viewer" } }
  goal = (await s.as("owner").call("goals.create", { project: GREETER, title: "Greet people", budgetUsd: 20 })).id
  await s.world!.until("the plan waits for a person", () => s.world!.engine.read.goal(goal)!.state === "planned")
}, 60_000)
afterAll(() => s.stop())

const here = all.filter(([name, it]) => it.at === "service" && isBuilt(it) && !/^(chats|proposals)\./.test(name)).map(([name]) => name)
const call = (caller: Caller, name: Name, input: unknown = operation(name).example ?? sample(operation(name).in)): Promise<Answer> => s.api.call(caller, name, input, { key: crypto.randomUUID() })
const said = (answer: Answer): string => (answer.got === "problem" ? answer.problem.code : answer.got)
/** Asking for yourself, and what is only several calls in one, belongs to every program. */
const ALWAYS = ["asks.withdraw", "calls.run"], ONLY_ITSELF = ["programs.stop"]

test("a program that may only look is refused at every operation that changes something", async () => {
  for (const name of here) if (operation(name).effect === "changes" && !ALWAYS.includes(name)) expect([name, said(await call(looks, name))]).toEqual([name, operation(name).person?.ask === false ? "person-only" : "not-allowed"])
})
test("a program with all rights never gets what only a person does, and only asks for what a person decides", async () => {
  for (const name of here) {
    const { person } = operation(name), may = s.api.offered(runs, null).includes(name)
    if (person?.ask === false) { expect([name, said(await call(runs, name))]).toEqual([name, "person-only"]); expect([name, may]).toEqual([name, false]) }
    else expect([name, may]).toEqual([name, true])
  }
})
test("the program of somebody who only looks can only look, whatever it was given", async () => {
  for (const name of here) {
    const it = operation(name)
    if (it.person?.ask === false || ALWAYS.includes(name) || ONLY_ITSELF.includes(name)) continue
    const answer = said(await call(vera, name))
    if (!enough("viewer", it.role)) expect([name, answer]).toEqual([name, "role"])
    else if (it.effect === "changes") throw new Error(`${name} changes something, and a viewer may do it.`)
    else expect([name, ["role", "not-allowed", "person-only"].includes(answer)]).toEqual([name, false])
  }
})
test("every operation with a role refuses a person below it", async () => {
  for (const name of here) for (const role of ["viewer", "member"] as Role[]) if (!enough(role, operation(name).role)) expect([name, role, said(await call(s.caller(role), name))]).toEqual([name, role, "role"])
})
test("nobody gets anything without a sign-in, except what is for them", async () => {
  for (const name of here) if (!PUBLIC.includes(name)) expect([name, said(await call({ kind: "nobody", here: true, surface: "call" }, name))]).toEqual([name, "signed-out"])
  for (const name of PUBLIC) if (operation(name).door === "private") expect(said(await call({ kind: "nobody", here: false, surface: "browser" }, name))).toBe("only-here")
})

describe("what a person decides only becomes a request", () => {
  /** Everything that somebody could see of the factory, without what a request itself adds. */
  const picture = async (): Promise<string> => { const read = async (name: Name, input: object): Promise<unknown> => { const got = await s.api.call(s.caller("owner"), name, input); if (got.got !== "data") return got; const { mark: _, ...rest } = got.data as Record<string, unknown>; return rest }; const { goal: is, tasks } = await read("goals.get", { project: GREETER, goal }) as any; return JSON.stringify([is.state, tasks, ...await Promise.all([read("limits.get", { project: GREETER }), read("webhooks.list", {}), read("tokens.list", {}), read("jobs.list", {})])]) }
  test("for a program with all rights, also one that is an owner, and nothing changes by it", async () => {
    await s.as("owner").call("work.pause", { project: GREETER, note: "Only for a moment" })
    const { holds } = await s.as("owner").call("projects.get", { project: GREETER }), tokens = (await s.as("owner").call("tokens.list", {})).items, { program } = runs, before = await picture()
    const wants: [Name, object][] = [
      ["plans.approve", { project: GREETER, goal }], ["goals.cancel", { project: GREETER, goal }], ["work.resume", { project: GREETER, lifts: holds.map(hold => hold.reason) }], ["autonomy.set", { project: GREETER, step: "plan", mode: "auto" }],
      ["limits.set", { project: GREETER, dayUsd: 100 }], ["webhooks.create", { url: "https://example.com/hook" }], ["tokens.revoke", { token: tokens.find(token => token.person === s.ids.viewer)?.id ?? tokens[0]!.id }], ["records.export", {}],
      ["programs.change", { program: program.id, grant: { ...program.grant, limits: { ...program.grant.limits, usdPerDay: 1_000 } } }], ["memory.write", { project: GREETER, kind: "lesson", title: "Write short texts", body: "People read them on a phone.", evidence: [] }],
    ]
    let asked = 0
    for (const [name, input] of wants) {
      const answer = await call(runs, name, input)
      if (answer.got === "problem" && ["not-now", "refused", "wrong"].includes(answer.problem.code)) throw new Error(`${name} cannot be tried like this: ${answer.problem.detail} ${answer.problem.at ?? ""}`)
      expect([name, said(answer)]).toEqual([name, "ask"])
      asked++
    }
    expect(asked).toBe(wants.length)
    expect(await picture()).toBe(before)
  })
  test("for a person it is asked as well, unless they have just shown that they are there", async () => {
    const ben = s.caller("member"), anna = s.caller("owner")
    // Anna's word counted for one thing only: other programs share a terminal.
    const answer = await call(anna, "autonomy.set", { project: GREETER, step: "merge", mode: "auto" })
    expect(answer).toMatchObject({ got: "ask", ask: { by: { kind: "person" } } })
    expect(said(await call(ben, "plans.approve", { project: GREETER, goal }))).toBe("ask")
  })
})

describe("the limits of a program", () => {
  test("other projects are not there for it, also not by name", async () => {
    const { caller } = await s.programOf("owner", { projects: [DEMO] })
    expect(said(await call(caller, "projects.get", { project: GREETER }))).toBe("not-allowed")
    const [hidden, none] = [await call(caller, "projects.get", { project: GREETER }), await call(caller, "projects.get", { project: "nothing-here" })]
    if (hidden.got !== "problem" || none.got !== "problem") throw new Error("Both have to be refused.")
    expect(hidden.problem.detail).toBe(none.problem.detail)
    const list = await call(caller, "projects.list", {})
    expect((list as any).data.items.map((item: any) => item.id)).toEqual([DEMO])
    expect(JSON.stringify(await call(caller, "events.wait", { of: "goal", project: GREETER, seconds: 1 }))).not.toContain("Greet people")
  })
  test("what it may spend counts for everything it began, also when many goals come at the same time", async () => {
    const { caller } = await s.programOf("owner", { limits: { usdPerDay: 10, usdPerGoal: 5, goalsPerDay: 10, callsPerMinute: 120, hours: null } })
    expect(await call(caller, "goals.create", { project: GREETER, title: "Too large", budgetUsd: 6 })).toMatchObject({ got: "problem", problem: { code: "limit" } })
    const many = await Promise.all(Array.from({ length: 6 }, (_, n) => call(caller, "goals.create", { project: GREETER, title: `Goal ${n}`, budgetUsd: 4 })))
    expect(many.map(said).sort()).toEqual(["data", "data", "limit", "limit", "limit", "limit"])
    // Its budget comes from what is left when it names none: 10 less two times 4.
    const last = await call(caller, "goals.create", { project: GREETER, title: "The rest" })
    expect(last).toMatchObject({ got: "data", data: { budget: 2 } })
    expect(said(await call(caller, "goals.create", { project: GREETER, title: "Nothing left" }))).toBe("limit")
  })
  test("goals in a day, and calls in a minute", async () => {
    const { caller, signIn } = await s.programOf("owner", { limits: { usdPerDay: 100, usdPerGoal: 5, goalsPerDay: 1, callsPerMinute: 5, hours: null } })
    expect(said(await call(caller, "goals.create", { project: GREETER, title: "The one", budgetUsd: 1 }))).toBe("data")
    expect(said(await call(caller, "goals.create", { project: GREETER, title: "One more", budgetUsd: 1 }))).toBe("limit")
    for (let i = 0; i < 3; i++) await call(caller, "me.get", {})
    const answer = await s.bare("GET", "me", { as: signIn })
    expect(answer.status).toBe(429)
    expect(Number(answer.headers.get("retry-after"))).toBeGreaterThan(0)
    expect(await answer.json()).toMatchObject({ code: "slow-down" })
  })
  test("somebody who gives rights cannot give more than they have", async () => {
    const answer = await s.api.call(s.caller("member"), "programs.create", { kind: "script", grant: { ...looks.program.grant, role: "owner" } }, { key: crypto.randomUUID() })
    expect(answer).toMatchObject({ got: "problem", problem: { code: "wrong", at: "grant.role" } })
  })
  test("a person who becomes a viewer has programs that can only look, from that moment", async () => {
    const { caller, signIn } = await s.programOf("member"), client = s.as(signIn)
    await client.call("goals.create", { project: GREETER, title: "Before", budgetUsd: 1 })
    s.people.book.setRole(s.ids.member, "viewer", SERVER)
    try {
      expect(await client.any("goals.create", { project: GREETER, title: "After", budgetUsd: 1 })).toMatchObject({ got: "problem", problem: { code: "role" } })
      expect((await client.any("goals.list", { project: GREETER })).got).toBe("data")
    } finally { s.people.book.setRole(s.ids.member, "member", SERVER) }
    expect(caller.program.grant.role).toBe("member")
  })
  test("a role in one project counts there and nowhere else", async () => {
    s.people.book.setProjectRole(s.ids.member, GREETER, "viewer")
    try {
      expect(await call(s.caller("member"), "goals.create", { project: GREETER, title: "Not here", budgetUsd: 1 })).toMatchObject({ got: "problem", problem: { code: "role" } })
      expect(said(await call(s.caller("member"), "work.pause", { project: DEMO }))).not.toBe("role")
    } finally { s.people.book.setProjectRole(s.ids.member, GREETER, null) }
  })
  test("hours, also over midnight", () => {
    const at = (day: number, hour: number): number => new Date(2026, 11, 20 + day, hour).getTime(), work = { days: [1, 2, 3, 4, 5], from: "08:00", to: "18:00" }, night = { days: [5], from: "22:00", to: "06:00" }
    expect(outsideHours(work, at(1, 9))).toBeNull()
    expect(outsideHours(work, at(1, 18))).toBe(14 * 3_600_000)
    expect(outsideHours(work, at(6, 9))).toBe(47 * 3_600_000)
    expect(outsideHours(night, at(5, 23))).toBeNull()
    expect(outsideHours(night, at(6, 5))).toBeNull()
    expect(outsideHours(night, at(6, 6))).not.toBeNull()
    expect(outsideHours(null, 0)).toBeNull()
  })
  test("one set of rights is within another only when nothing in it is more", () => {
    const base: Grant = { role: "member", may: ["work"], projects: ["a", "b"], limits: { usdPerDay: 10, usdPerGoal: 5, goalsPerDay: 10, callsPerMinute: 120, hours: null }, ends: 1_000 }
    expect(less(base, base)).toBe(true)
    for (const less_ of [{ role: "viewer" }, { may: ["look"] }, { may: ["goals.list"] }, { projects: ["a"] }, { ends: 900 }, { limits: { ...base.limits, usdPerDay: 1 } }, { limits: { ...base.limits, hours: { days: [1], from: "08:00", to: "10:00" } } }] as Partial<Grant>[]) { expect(less({ ...base, ...less_ }, base)).toBe(true); expect(less(base, { ...base, ...less_ })).toBe(false) }
    for (const more of [{ projects: null }, { limits: { ...base.limits, usdPerDay: null } }, { may: ["look", "limits.set"] }] as Partial<Grant>[]) expect(less({ ...base, ...more }, base)).toBe(false)
    // A set gives an owner's operation to a member only as a request. The name alone gives it as it is.
    const all: Grant = { ...base, may: ["run"] }, one: Grant = { ...base, may: ["limits.set"] }
    expect([less(one, all), less(one, { ...all, role: "owner" }), less(one, one)]).toEqual([false, true, true])
  })
  test("one operation given by its name: what is no decision of a person is done, the rest stays a request, and nothing else is given", async () => {
    const { caller } = await s.programOf("owner", { may: ["look"], role: "member", limits: OFTEN }), now = async (): Promise<Program> => ({ ...caller, program: await s.as("owner").call("programs.get", { program: caller.program.id }) }), can = async (name: Name, input: object): Promise<string> => call(await now(), name, input).then(said), limit = (dayUsd: number): Promise<string> => can("limits.set", { project: GREETER, dayUsd })
    const { got } = await call(caller, "limits.set", { project: GREETER, dayUsd: 3 }), refused = await call(caller, "limits.set", { project: GREETER, dayUsd: 3 })
    expect([got, refused.got === "problem" && refused.problem.next]).toEqual(["problem", `Tell the person. An owner can give it with: daychain programs:give ${caller.program.id} limits.set. Do not look for another way around it.`])
    // The owner's word is asked for as well, because it gives more.
    const give = async (what: string): Promise<void> => { const answer = await call(s.caller("owner"), "programs.give", { program: caller.program.id, call: what }); if (answer.got !== "ask") throw new Error(`It was not asked for: ${said(answer)}`); await s.settle(answer.ask.code) }
    await give("limits.set")
    expect([await limit(3), await limit(3_000), await can("autonomy.set", { project: GREETER, step: "merge", mode: "ask" }), await can("goals.create", { project: GREETER, title: "More" })]).toEqual(["data", "ask", "not-allowed", "not-allowed"])
    // It cannot give itself more, only ask for it.
    await give("programs.give")
    expect(await can("programs.give", { program: caller.program.id, call: "goals.create" })).toBe("ask")
    // A set, or a name that is none, is not one operation.
    for (const call of ["run", "limits.nothing"]) await expect(s.as("owner").call("programs.give", { program: caller.program.id, call })).rejects.toThrow("There is no operation named")
  })
})
