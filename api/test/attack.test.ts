// What somebody tries who wants more than they were given, and what a person must be able to rely on. Each of these worked once.

import { Database } from "bun:sqlite"
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import type { Answer, Ask, Caller, Grant, ProjectPort } from "../contract"
import { all, fault, isBuilt, operation, sample, target, type JsonSchema, type Name, type Output } from "../operations"
import { createEnginePort } from "../src/ports/engine"
import { complete } from "../src/shown"
import { DEMO, GREETER, startStand, type Inner } from "./stand"

type Program = Extract<Caller, { kind: "program" }>
const OFTEN = { usdPerDay: 1_000, usdPerGoal: 500, goalsPerDay: 100, callsPerMinute: 6_000, hours: null }
let s: Inner, held: { came: Promise<void>; go(): void } | null = null, arrive = (): void => {}
/** The next call of providers.test stands still until it is let go. */
const hold = (): NonNullable<typeof held> => { let go = (): void => {}; const wait = new Promise<void>(done => { go = done }), came = new Promise<void>(done => { arrive = done }); waits = wait; return held = { came, go } }
let waits: Promise<void> = Promise.resolve(), ahead = 0
beforeAll(async () => {
  s = await startStand({
    engine: { profile: "autonomy: { plan: auto, change: auto, merge: ask }" }, now: () => Date.now() + ahead,
    more: { "providers.test": { async run() { arrive(); await waits; return sample(operation("providers.test").out) as never } } },
  })
}, 60_000)
afterAll(() => s.stop())
const call = (caller: Caller, name: string, input: unknown, more: { key?: string; try?: boolean } = {}): Promise<Answer> => s.api.call(caller, name, input, more.try ? { try: true } : { key: more.key ?? crypto.randomUUID() })
/** What this caller gets, as a client gives it. */
const over = (stand: Inner, caller: Caller) => { const any = (name: string, input: unknown): Promise<Answer> => stand.api.call(caller, name, input, { key: crypto.randomUUID() }); return { any, async call(name: string, input: unknown): Promise<unknown> { const answer = await any(name, input); return answer.got === "data" ? answer.data : answer } } }
const program = async (grant: Partial<Grant> = {}): Promise<Program> => (await s.programOf("owner", { may: ["run"], role: "owner", limits: OFTEN, ...grant })).caller
const code = (answer: Answer): string => (answer.got === "problem" ? answer.problem.code : answer.got)
const goals = async (): Promise<string[]> => (await s.as("owner").call("goals.list", { project: GREETER, limit: 200 })).items.map(goal => goal.title)

describe("a program that is shut out", () => {
  test("does nothing more in the middle of several calls in one", async () => {
    const it = await program(), wait = hold(), going = call(it, "calls.run", { calls: [{ call: "providers.test", input: { name: "codex" } }, { call: "goals.create", input: { project: GREETER, title: "After the end", budgetUsd: 1 } }], stop: false })
    await wait.came
    await s.as("owner").call("programs.stop", { program: it.program.id })
    wait.go()
    const answer = await going
    expect(answer).toMatchObject({ got: "data" })
    expect(JSON.stringify(answer)).toContain("shut out in between")
    expect(await goals()).not.toContain("After the end")
  })
  test("and with fewer rights from that moment it has only those", async () => {
    const it = await program(), wait = hold(), going = call(it, "calls.run", { calls: [{ call: "providers.test", input: { name: "codex" } }, { call: "goals.create", input: { project: GREETER, title: "With the old rights", budgetUsd: 1 } }] })
    await wait.came
    const ask = await call(s.caller("owner"), "programs.change", { program: it.program.id, grant: { ...it.program.grant, may: ["look"] } })
    // Taking rights away needs no proof.
    if (ask.got === "ask") await s.settle(ask.ask.code)
    wait.go()
    expect(JSON.stringify(await going)).toContain("not-allowed")
    expect(await goals()).not.toContain("With the old rights")
  })
  test("its open wait ends at once", async () => {
    const it = await program(), began = Date.now(), waiting = call(it, "events.wait", { of: "factory", until: "changed", seconds: 40 })
    await Bun.sleep(200)
    await s.as("owner").call("programs.stop", { program: it.program.id })
    expect(code(await waiting)).toBe("signed-out")
    expect(Date.now() - began).toBeLessThan(5_000)
  }, 45_000)
})

describe("a yes", () => {
  test("cannot be used up by a key of the one who asked", async () => {
    const it = await program(), ask = await call(it, "limits.set", { project: GREETER, dayUsd: 321 })
    if (ask.got !== "ask") throw new Error(JSON.stringify(ask))
    expect(code(await call(it, "work.pause", { project: DEMO }, { key: `ask:${ask.ask.id}` }))).toBe("data")
    expect(await s.settle(ask.ask.code)).toMatchObject({ state: "yes", result: { value: 321 } })
    await s.as("owner").call("work.resume", { project: DEMO, lifts: ["person"] }).catch(() => {})
  })
  test("is for the whole text, however long it is", async () => {
    const it = await program(), body = `${"A long note about greetings. ".repeat(680)}AND THIS AT ITS END`, ask = await call(it, "memory.write", { project: GREETER, kind: "lesson", title: "Greetings", body })
    if (ask.got !== "ask") throw new Error(JSON.stringify(ask))
    expect(ask.ask.does.join(" ")).toContain("AND THIS AT ITS END")
    await s.as("owner").call("asks.settle", { ask: ask.ask.code, seen: ask.ask.seen, yes: false })
  })
  test("no operation can leave out a part of what it was given", () => {
    /** An input of this shape with a mark at the end of every free text. */
    const marked = (schema: JsonSchema, path: string, marks: string[], deep = 0): unknown => {
      const s = target(schema.anyOf ? schema.anyOf.find(one => one.type !== "null")! : schema)
      if (s["x-secret"]) return "SECRETSECRETSECRET"
      if (s.enum) return s.enum[0]
      if (s.type === "string") { const mark = `END${marks.length}OF`; marks.push(mark); return `${"x".repeat(Math.max(0, Math.min(s.maxLength ?? 3_000, 3_000) - mark.length))}${mark}` }
      if (s.type === "integer" || s.type === "number") return s.minimum ?? 7
      if (s.type === "boolean") return true
      if (s.type === "array") return [marked(s.items ?? {}, `${path}[]`, marks, deep + 1)]
      return deep > 6 ? {} : Object.fromEntries(Object.entries(s.properties ?? {}).map(([name, field]) => [name, marked(field, `${path}.${name}`, marks, deep + 1)]))
    }
    const missing: string[] = []
    for (const [name, it] of all) if (it.effect === "changes") for (const [field, schema] of Object.entries(it.in.properties ?? {})) {
      if (["project", "seen", "proof"].includes(field)) continue
      const marks: string[] = [], value = marked(schema, field, marks), said = complete(name, { [field]: value }, ["Something is done, and the handler says no more about it."], null).join("\n")
      for (const mark of marks) if (!said.includes(mark)) missing.push(`${name} ${field} ${mark}`)
      if (said.includes("SECRETSECRET")) missing.push(`${name} ${field} shows a secret`)
      if (/\{"|\["/.test(said)) missing.push(`${name} ${field} shows JSON`)
    }
    expect(missing).toEqual([])
  })
  test("an answer is read in the words of its question and its choice, and never by their numbers", () => {
    const would = ["Answers this question: A promise to customers", "With: Promise it for email only. What follows: They can rely on it."]
    const input = { project: "p", question: "demo:q:D1-1:4xt2pp", option: "1", text: "And never on Sundays", seen: "s" }
    // What was written with it still has to be there in full.
    expect(complete("questions.answer", input, would, null, ["question", "option"])).toEqual([...would, 'Text: "And never on Sundays".'])
    // Only the handler can say that it said it.
    expect(complete("questions.answer", input, would, null)).toHaveLength(5)
  })
  test("what stands in the sentences is not written twice, and a number only counts as a number of its own", () => {
    expect(complete("limits.set", { project: "p", dayUsd: 5 }, ["Up to $5 a day."], null)).toEqual(["Up to $5 a day."])
    expect(complete("limits.set", { project: "p", dayUsd: 5 }, ["Up to $50 a day."], null)).toEqual(["Up to $50 a day.", "Day usd: 5."])
    expect(complete("tasks.cancel", { project: "p", task: "T3", note: 'It said "no"\nthen' }, ["Drops task T3. The reason that goes with it: \"It said 'no' then\"."], null)).toHaveLength(1)
  })
})

describe("the money of a program", () => {
  test("a task that it adds to somebody's goal costs from its day, and nothing more starts when that is used up", async () => {
    const id = (await s.as("owner").call("goals.create", { project: GREETER, title: "Greets with money", budgetUsd: 20 })).id
    await s.world!.until("work waits for a yes", () => s.world!.engine.read.tasks().some(task => task.goal === id && task.stage === "merge"))
    const it = await program({ limits: { ...OFTEN, usdPerDay: 0.01 } })
    const added = await call(it, "tasks.create", { project: GREETER, goal: id, spec: { title: "One more greeting", goal: "Says hello once more.", accept: ["It says hello."], paths: ["src/**"], kind: "chore" } })
    if (added.got !== "data") throw new Error(JSON.stringify(added))
    const usd = async (): Promise<number> => ((await call(it, "me.get", {})) as { data: Output<"me.get"> }).data.program!.usedToday.usd
    for (const end = Date.now() + 20_000; ;) {
      ahead += 4_000
      const more = await call(it, "tasks.retry", { project: GREETER, task: (added.data as { id: string }).id })
      if (code(more) === "limit") break
      if (Date.now() > end) throw new Error(`Its day never ended: ${await usd()} ${JSON.stringify(more).slice(0, 300)}`)
      await Bun.sleep(100)
    }
    expect(code(await call(it, "tasks.create", { project: GREETER, goal: id, spec: { title: "And one more", goal: "Says hello again.", accept: ["It says hello."], paths: ["src/**"], kind: "chore" } }))).toBe("limit")
    expect(await usd()).toBeGreaterThan(0)
  }, 60_000)
})

describe("trying it out first", () => {
  const wrong: [Name, Record<string, unknown>][] = [
    ["plans.reject", { project: GREETER, goal: "G1", note: "Too long." }], ["plans.reject", { project: GREETER, goal: "G99", note: "Too long." }], ["goals.cancel", { project: GREETER, goal: "G99" }], ["tasks.move", { project: GREETER, task: "T99", position: 0 }], ["tasks.retry", { project: GREETER, task: "T99" }],
    ["tasks.cancel", { project: GREETER, task: "T99" }], ["agents.message", { project: GREETER, attempt: 1, text: "Hello" }], ["agents.stop", { project: GREETER, attempt: 1 }], ["agents.message", { project: GREETER, attempt: 99_999, text: "Hello" }], ["comments.add", { project: GREETER, change: "T99", text: "Hello" }],
    ["comments.settle", { project: GREETER, change: "T1", comment: "c_99" }], ["validations.run", { project: GREETER, goal: "G99" }], ["programs.stop", { program: "nobody" }], ["programs.start", { program: "nobody" }], ["webhooks.remove", { webhook: "wh_none" }], ["webhooks.test", { webhook: "wh_none" }], ["jobs.stop", { job: "job_none" }], ["asks.withdraw", { ask: "ask_none" }],
    ["people.remove", { person: "nobody-here" }], ["invites.withdraw", { invite: "in_none" }], ["proofs.remove", { id: "pr_none", proof: "x" }], ["tokens.revoke", { token: "none" }],
  ]
  test("promises nothing that is refused then", async () => {
    const said: string[] = []
    for (const [name, input] of wrong) {
      if (fault(operation(name).in, input)) throw new Error(`${name}: ${fault(operation(name).in, input)!.says}`)
      const trial = await call(s.caller("owner"), name, input, { try: true }), done = await call(s.caller("owner"), name, input)
      if (done.got === "ask") { said.push(`${name} ${JSON.stringify(input)} became a request`); continue }
      if (done.got === "problem" && trial.got === "try" && trial.trial.possible && trial.trial.checked !== false) said.push(`${name} ${JSON.stringify(input)}: said yes, and then ${done.problem.code}`)
      if (trial.got === "try" && !trial.trial.possible && !trial.trial.problem) said.push(`${name}: refused without a reason`)
    }
    expect(said).toEqual([])
  })
  test("one that cannot look beforehand says that it did not", async () => {
    for (const [name] of all) if (operation(name).effect === "changes" && isBuilt(operation(name))) { const answer = await call(s.caller("owner"), name, operation(name).example, { try: true }); if (answer.got === "try") expect([name, JSON.stringify(answer.trial.would).includes('{\\"')]).toEqual([name, false]) }
    const { events } = { events: await call(s.caller("owner"), "providers.test", { name: "codex" }, { try: true }) }
    expect(events).toMatchObject({ got: "try", trial: { possible: true, checked: false } })
  })
})

test("a program does not have a folder of the computer read without a yes", async () => {
  const never = { run: async () => { throw new Error("It was done.") } }, one = await startStand({ more: { "projects.create": never, "projects.place": never } })
  try {
    const { caller } = await one.programOf("owner", { may: ["run"], role: "owner", limits: OFTEN }), said = async (repository: string): Promise<string> => code(await one.api.call(caller, "projects.create", { name: "Mine", from: "repository", repository }, { key: crypto.randomUUID() }))
    for (const folder of ["/Users/anna/private", "~/private", "file:///Users/anna/private", "../private", "http://localhost:9/x"]) expect([folder, await said(folder)]).toEqual([folder, "ask"])
    for (const address of ["https://forge.example.com/garden/shop", "ssh://git@forge.example.com/garden/shop", "git@forge.example.com:garden/shop.git"]) expect([address, await said(address)]).toEqual([address, "broken"])
    const ask = (await one.as("owner").call("asks.list", {})).items.find(({ input }) => JSON.stringify(input).includes("/Users/anna/private"))!
    expect(ask.does.join(" ")).toContain("/Users/anna/private")
    // The same with a project that is there already: its repository can be said to be any folder.
    expect(code(await one.api.call(caller, "projects.place", { project: DEMO, folder: "/Users/anna/private" }, { key: crypto.randomUUID() }))).toBe("ask")
    expect(code(await one.api.call(one.caller("owner"), "projects.place", { project: DEMO, folder: "/Users/anna/private" }, { key: crypto.randomUUID() }))).not.toBe("ask")
  } finally { await one.stop() }
}, 30_000)
test("a person does the small things of their own at once, and a program never", async () => {
  const one = await startStand({ rest: true, engine: true })
  try {
    const { caller } = await one.programOf("member", { may: ["run"], role: "member", limits: OFTEN })
    for (const name of ["me.look", "notices.read", "notices.change", "notices.mute", "questions.put_aside", "questions.take_back"] as const) {
      if (!isBuilt(operation(name))) continue
      const example = operation(name).example, input = "project" in (operation(name).in.properties ?? {}) ? { ...(example as object), project: GREETER } : example
      const mine = await one.api.call(one.caller("member"), name, input, { key: crypto.randomUUID() })
      expect([name, mine.got]).not.toEqual([name, "ask"])
      expect([name, code(await one.api.call(caller, name, input, { key: crypto.randomUUID() }))]).toEqual([name, "person-only"])
    }
  } finally { await one.stop() }
}, 60_000)

test("a program signs nobody out without a yes, not even its own person", async () => {
  const one = await startStand({ rest: true })
  try {
    const { caller } = await one.programOf("owner", { may: ["run"], role: "owner", limits: OFTEN }), input = { device: one.people.book.devices(one.ids.owner)[0]!.id }
    expect(code(await one.api.call(caller, "devices.sign_out", input, { key: crypto.randomUUID() }))).toBe("ask")
    expect(code(await one.api.call(one.caller("owner"), "devices.sign_out", input, { key: crypto.randomUUID() }))).not.toBe("ask")
  } finally { await one.stop() }
}, 30_000)

test("one who only rings at the door does not keep others from ringing", async () => {
  const nobody: Caller = { kind: "nobody", here: true, surface: "command" }, ring = (says: string, from: Caller = nobody): Promise<Answer> => call(from, "programs.request", { kind: "script", says, check: crypto.randomUUID().replaceAll("-", "").padEnd(43, "x") })
  const first = Array.from({ length: 5 }, (_, n) => ring(`stranger ${n}`)), asks = (await Promise.all(first)).map(answer => (answer as { data: Ask }).data)
  expect(asks.every(ask => ask.ends - ask.made === 15 * 60_000)).toBe(true)
  expect(code(await ring("one too many"))).toBe("slow-down")
  // Behind a passkey in the browser a person is there already.
  expect(code(await ring("from the browser", { ...nobody, surface: "browser" }))).toBe("data")
  ahead += 3 * 60_000
  expect(code(await ring("a while later"))).toBe("data")
  const states = await Promise.all(asks.map(async ask => (await s.as("owner").call("asks.get", { ask: ask.id })).state))
  expect(states.filter(state => state === "ended")).toHaveLength(1)
})

test("what a new project did before anybody could follow its engine is told, and its end once", async () => {
  const world = await startStand({ engine: true })
  let up = false
  const calm: ProjectPort = { id: GREETER, kind: "store", can: () => false, read: () => Promise.reject(new Error("Not in this test.")), act: () => Promise.reject(new Error("Not in this test.")), async *events(after, signal) { if (after === null) yield { at: String(Date.now()), type: "log", id: null, says: "" }; await new Promise<void>(done => signal.addEventListener("abort", () => done(), { once: true })) } }
  const engine = createEnginePort({ id: GREETER, name: "Greeter", socket: `${world.home}/engine.sock` }), late = await startStand({ projects: () => [up ? engine : calm] })
  const done = (): Promise<string[]> => late.as("owner").call("events.since", { mark, limit: 500 }).then(({ items }) => items.filter(event => event.type === "goal.done").map(event => event.id!))
  let mark = ""
  try {
    mark = (await late.as("owner").call("records.list", { limit: 1 })).mark!
    const id = (await world.as("owner").call("goals.create", { project: GREETER, title: "Before anybody looks", budgetUsd: 5 })).id
    await world.world!.until("it is done", () => world.world!.engine.read.goal(id)!.state === "done")
    up = true
    for (const end = Date.now() + 15_000; !(await done()).length;) { if (Date.now() > end) throw new Error("Nobody heard that it is done."); await Bun.sleep(100) }
    // The engine goes, the store speaks for it, and it comes back. Then the service itself starts anew.
    up = false; await Bun.sleep(2_500); up = true; await Bun.sleep(2_500)
    await late.again(); await Bun.sleep(500)
    expect(await done()).toEqual([id])
  } finally { await late.stop(); await world.stop() }
}, 60_000)

test("a yes is only called done when it is, and what it made can be fetched, by nobody else", async () => {
  let let_ = (): void => {}, begun = (): void => {}, breaks = false
  const wait = new Promise<void>(done => { let_ = done }), came = new Promise<void>(done => { begun = done }), PAGE = "<!doctype html><title>The shop</title>"
  const one = await startStand({ more: { "shares.create": { async run() {
    begun(); await wait
    if (breaks) throw new Error("It broke.")
    const data = { id: "sh_1", link: null, ends: Date.now() + 1_000 }
    return { data, file: { got: "file", type: "text/html; charset=utf-8", bytes: PAGE.length, sha256: "x", fields: data, body: new Blob([PAGE]).stream() } } as never
  }, async would() { return { would: ["Somebody outside can read the goal."], possible: true, costs: null, files: [] } } } } })
  try {
    const it = await one.programOf("owner", { may: ["run"], role: "owner", limits: OFTEN }), other = await one.programOf("member", { may: ["run"], role: "member", limits: OFTEN }), owner = over(one, one.caller("owner")), mine = over(one, it.caller)
    const asked = await one.api.call(it.caller, "shares.create", { project: GREETER, goal: "G1" }, { key: "share-it-0001" })
    if (asked.got !== "ask") throw new Error(JSON.stringify(asked))
    const { id } = asked.ask, going = one.settle(asked.ask.code)
    await came
    // Somebody waits while it runs. It is a yes, and not done yet.
    expect(await mine.call("asks.get", { ask: id })).toMatchObject({ state: "yes", carried: "running" })
    expect(await mine.call("events.wait", { of: id, until: "done", seconds: 0 })).toMatchObject({ reached: false, state: "waiting", words: expect.stringContaining("being carried out") })
    const early = await mine.any("files.get", { of: id })
    expect(code(early)).toBe("not-found")
    let_()
    expect(await going).toMatchObject({ state: "yes", carried: "done", result: { id: "sh_1", file: { bytes: PAGE.length } } })
    expect(await mine.call("events.wait", { of: id, until: "done", seconds: 0 })).toMatchObject({ reached: true, state: "done", words: expect.stringContaining("carried out") })
    for (const client of [mine, owner]) { const file = await client.any("files.get", { of: id }); if (file.got !== "file") throw new Error(JSON.stringify(file)); expect(await new Response(file.body as ReadableStream).text()).toBe(PAGE); expect(file.sha256).toBe(new Bun.CryptoHasher("sha256").update(PAGE).digest("hex")) }
    expect(code(await over(one, other.caller).any("files.get", { of: id }))).toBe("not-found")
    // One that breaks, and one in whose middle the service itself stopped.
    breaks = true
    const again = await one.api.call(it.caller, "shares.create", { project: GREETER, goal: "G2" }, { key: "share-it-0002" })
    if (again.got !== "ask") throw new Error(JSON.stringify(again))
    expect(await one.settle(again.ask.code)).toMatchObject({ state: "yes", carried: "failed" })
    expect(await mine.call("events.wait", { of: again.ask.id, seconds: 0 })).toMatchObject({ state: "failed", words: expect.stringContaining("could not be done") })
    const db = new Database(`${one.home}/service/api.db`)
    db.run("UPDATE ask SET result = NULL WHERE id = ?", [again.ask.id])
    db.close()
    expect(await mine.call("events.wait", { of: again.ask.id, seconds: 0 })).toMatchObject({ state: "failed", words: expect.stringContaining("nobody knows whether it was done") })
  } finally { let_(); await one.stop() }
}, 30_000)

test("the record written out is fetched as a file, also by a program after a yes", async () => {
  const it = await s.programOf("owner", { may: ["run"], role: "owner", limits: OFTEN }), mine = over(s, it.caller), asked = await call(it.caller, "records.export", { form: "csv" })
  const get = async (of: string): Promise<string> => { const file = await mine.any("files.get", { of }); return file.got === "file" ? await new Response(file.body as ReadableStream).text() : code(file) }
  if (asked.got !== "ask") throw new Error(JSON.stringify(asked))
  const { result } = await s.settle(asked.ask.code) as unknown as { result: { job: { id: string } } }
  expect(await mine.call("events.wait", { of: result.job.id, seconds: 20 })).toMatchObject({ reached: true, state: "done", words: expect.stringContaining(`daychain files:get ${result.job.id}`) })
  for (const of of [result.job.id, asked.ask.id]) { const text = await get(of); expect(text).toStartWith("number,at,by,kind"); expect(text).toContain("programs.create") }
  expect(await get("job_nothing")).toBe("not-found")
})
