// Any model: one for everything or another for each worker, from one provider or
// several, with a price or without one, and with names nobody has heard of.

import { afterEach, describe, expect, test } from "bun:test"
import type { HarnessProvider, ModelPick, Provider } from "../../src/contract"
import { parseProfile } from "../../src/core"
import type { EngineOptions } from "../../src/engine"
import { scriptedProvider } from "../../src/harness/scripted"
import { createSources } from "../../src/route/sources"
import { fastClock, GOOD, play, recipe, type Cast, type Seat, world, type World } from "./support"

let w: World
afterEach(() => w?.close())
const attempts = () => w.engine.read.attempts(0)
const models = (role: string) => [...new Set(attempts().filter(attempt => attempt.role === role).map(attempt => attempt.pick.model))]
const trailers = (name: string) => w.bench.git("log", "--format=%B", "agents").split("\n").filter(line => line.startsWith(`${name}: `)).map(line => line.slice(name.length + 2))
const AUTO = "name: Greeter\ngate: all\nautonomy: { plan: auto, change: auto, merge: auto }\n"

/** An engine with exactly this profile. `keys` can still change while it runs. */
async function run(profile: string, o: { cast?: Partial<Cast>; keys?: Record<string, string>; harness?(inner: HarnessProvider): HarnessProvider } = {}) {
  const clock = fastClock(Date.now()), seats: Seat[] = [], options: Partial<EngineOptions> = { clock }
  w = await world({ options, before: (_state, at) => {
    const read = parseProfile(AUTO + profile, at.repo, recipe), inner = scriptedProvider(play(o.cast ?? {}, () => w.engine, seats), clock)
    options.profile = read
    options.sources = createSources({ providers: read.providers, models: read.models, key: name => o.keys?.[name] ?? null, clock })
    options.harnesses = [(o.harness ?? (it => it))({ ...inner, refuses: () => null })]
  } })
  return seats
}
const refusal = async (profile: string): Promise<string> => { let said = ""; await run(profile).catch((error: Error) => { said = error.message }); return said }

describe("one model for everything", () => {
  const solo = "roles: { default: [{ harness: scripted, model: solo }] }\n"

  test("goes from a goal to the merge when the factory allows it, judges in new sessions, and the record says so", async () => {
    const seats = await run(`${solo}judges: same-model\npaths: { sensitive: ['src/greet.txt'] }\n`)
    expect(await w.ended(await w.goal())).toBe("done")
    expect(new Set(attempts().map(attempt => attempt.pick.model))).toEqual(new Set(["solo"]))
    // Every judge began with an empty conversation of its own and was told nothing of what the author said.
    const judges = seats.filter(seat => ["reviewer", "signer"].includes(seat.role) && seat.task === "T1"), [coder] = seats.filter(seat => seat.role === "coder" && seat.task === "T1")
    expect(judges.map(seat => seat.role).sort()).toEqual(["reviewer", "signer"])
    expect(new Set([...judges, coder!].map(seat => seat.spec.attempt)).size).toBe(3)
    for (const seat of judges) expect(seat.spec.brief).not.toContain("I added the lines")
    const itself = "solo, which also did the work, in a session of its own"
    expect(trailers("Judge").length).toBeGreaterThanOrEqual(2)
    expect(new Set(trailers("Judge"))).toEqual(new Set([itself]))
    expect(w.engine.read.task("T1")!.reason).toContain(`Judged by ${itself}.`)
    const decisions = w.engine.read.decisions(0)
    expect(decisions.filter(decision => decision.summary === "T1 was judged by the model that made it")).toHaveLength(1)
    expect(decisions.find(decision => decision.summary.startsWith("Agreed what"))!.why).toContain("Written by solo and found testable by the same model in a session of its own")
  }, 40_000)

  test("is refused before anything begins when a model may not judge itself, with what to do about it", async () => {
    expect(await refusal(solo)).toContain('- roles.reviewer: solo would have to judge its own work, and here a model may not do that. Name a reviewer that neither plans nor writes tests or code, or set judges to "same-model": then it judges in a session of its own, and the record says so.')
    // The same model under two names is still one model.
    expect(await refusal("roles: { default: [{ harness: scripted, model: solo }], reviewer: [{ harness: scripted, model: 'maker/solo-latest' }] }\n")).toContain("roles.reviewer")
    expect(await refusal("roles: { default: [{ harness: scripted, model: '' }] }\n")).toContain("the usual model of scripted would have to judge its own work")
  }, 20_000)

  test("without a name leaves the choice to the program and still works", async () => {
    await run("roles: { default: [{ harness: scripted, model: '' }] }\njudges: same-model\n")
    expect(await w.ended(await w.goal())).toBe("done")
    expect(trailers("Judge")[0]).toStartWith("the usual model of scripted, which also did the work")
  }, 40_000)
})

describe("more than one model", () => {
  test("keeps everybody who judges away from what they helped to make, also when each may do everything", async () => {
    await run("roles: { default: [{ harness: scripted, model: north }, { harness: scripted, model: south }] }\npaths: { sensitive: ['src/greet.txt'] }\n")
    expect(await w.ended(await w.goal())).toBe("done")
    for (const task of ["T1", "T2"]) {
      const own = attempts().filter(attempt => attempt.task === task), makers = own.filter(attempt => ["tester", "coder"].includes(attempt.role)).map(attempt => attempt.pick.model), judges = own.filter(attempt => ["reviewer", "signer"].includes(attempt.role)).map(attempt => attempt.pick.model)
      expect(new Set(makers).size).toBe(1)
      expect(judges.length).toBe(task === "T1" ? 2 : 1)
      for (const judge of judges) expect(makers).not.toContain(judge)
    }
    const planning = attempts().filter(attempt => attempt.task === null && ["planner", "reviewer"].includes(attempt.role))
    expect(planning.find(attempt => attempt.role === "reviewer")!.pick.model).not.toBe(planning.find(attempt => attempt.role === "planner")!.pick.model)
    expect(trailers("Judge")).toEqual([])
  }, 40_000)

  test("does not hand work to a model that would leave nobody to judge it", async () => {
    // When the weak one fails, the strong one could write the code. But then nobody could review it, so a rescuer is asked instead.
    await run("roles: { default: [{ harness: scripted, model: weak }], coder: [{ harness: scripted, model: weak }, { harness: scripted, model: strong }], reviewer: [{ harness: scripted, model: strong }] }\nlimits: { attemptsPerModel: 1 }\n", {
      cast: { coder: async seat => { if (seat.task === "T1" && seat.nth === 1) return void await seat.call("finish", { status: "done", blockedBecause: "", handoff: { summary: "Nothing.", done: [], notDone: [], issues: [], files: [], next: "" } }); return GOOD.coder(seat) } },
    })
    expect(await w.ended(await w.goal())).toBe("done")
    expect(models("coder")).toEqual(["weak"])
    expect(attempts().filter(attempt => attempt.task === "T1").map(attempt => attempt.role)).toContain("rescuer")
  }, 40_000)

  test("takes another judge while there is one, also where the same model may do it", async () => {
    await run("roles: { default: [{ harness: scripted, model: solo }], reviewer: [{ harness: scripted, model: solo }, { harness: scripted, model: other }] }\njudges: same-model\n")
    expect(await w.ended(await w.goal())).toBe("done")
    expect(models("reviewer")).toEqual(["other"])
    expect(trailers("Judge")).toEqual([])
  }, 40_000)

  test("can be another one for each worker", async () => {
    const each = Object.entries({ planner: "p", tester: "t", coder: "c", reviewer: "r", user_tester: "u" }).map(([role, model]) => `${role}: [{ harness: scripted, model: house/${model}-1 }]`).join(", ")
    await run(`roles: { ${each}, rescuer: [{ harness: scripted, model: '@odd/~name-new' }], explorer: [{ harness: scripted, model: x }], orchestrator: [{ harness: scripted, model: x }], signer: [{ harness: scripted, model: x }] }\n`)
    expect(await w.ended(await w.goal())).toBe("done")
    expect(["planner", "tester", "coder", "reviewer", "user_tester"].map(role => models(role))).toEqual([["house/p-1"], ["house/t-1"], ["house/c-1"], ["house/r-1"], ["house/u-1"]])
  }, 40_000)
})

describe("several providers", () => {
  const provider = (over: Partial<Provider> = {}): string => JSON.stringify({ speaks: "openai", url: "http://127.0.0.1:9/v1", ...over })
  const pick = (at: string, model: string): string => `{ harness: scripted, provider: ${at}, model: ${model} }`
  const PRICE = "{ price: { fresh: 1, cached: 1, output: 1 } }"

  test("work side by side, are counted apart, and one on this machine does one thing at a time", async () => {
    const at = { here: 0, there: 0 }, most = { here: 0, there: 0 }
    const count = (inner: HarnessProvider): HarnessProvider => ({ ...inner, start(spec) {
      const name = spec.pick.provider as "here" | "there", session = inner.start(spec)
      most[name] = Math.max(most[name], ++at[name])
      const events = async function* () { try { yield* session.events } finally { at[name]-- } }
      return { ...session, events: events() }
    } })
    await run(`providers: { here: ${provider({ local: true })}, there: ${provider({ speaks: "anthropic" })} }\nmodels: { there/judge: ${PRICE} }\nroles: { default: [${pick("here", "maker")}], reviewer: [${pick("there", "judge")}] }\nlimits: { slots: 4 }\n`, {
      harness: count, cast: { tester: async seat => { await Bun.sleep(40); await GOOD.tester(seat) }, coder: async seat => { await Bun.sleep(40); await GOOD.coder(seat) } },
    })
    expect(await w.ended(await w.goal())).toBe("done")
    expect(most.here).toBe(1)
    expect(most.there).toBeGreaterThanOrEqual(1)
    const usage = w.engine.read.usage(0), of = (name: string) => usage.filter(row => row.provider === name)
    expect(of("here").length).toBeGreaterThan(4)
    // Work on this machine costs no dollars, and that is known. The other one is counted by its price.
    expect(of("here").every(row => row.cost === 0 && !row.unpriced && row.fresh > 0)).toBe(true)
    expect(of("there").every(row => row.cost > 0 && !row.unpriced && row.billing === "metered")).toBe(true)
    expect(w.engine.snapshot().spend).toMatchObject({ unpriced: { sessions: 0, minutes: 0 } })
    expect(w.engine.read.spentTotal()).toBeCloseTo(of("there").reduce((sum, row) => sum + row.cost, 0), 6)
  }, 40_000)

  test("fail apart: the same model from another provider carries on", async () => {
    const down = (inner: HarnessProvider): HarnessProvider => ({ ...inner, start(spec) {
      if (spec.pick.provider !== "first" || !/Teach the program/.test(spec.brief)) return inner.start(spec)
      return { events: (async function* () { yield { type: "ended" as const, why: "crash" as const, detail: "first is down" } })(), send: async () => {}, stop: async () => {} }
    } })
    await run(`providers: { first: ${provider()}, second: ${provider()} }\nmodels: { first/maker: ${PRICE}, second/maker: ${PRICE}, second/judge: ${PRICE} }\nroles: { default: [${pick("first", "maker")}, ${pick("second", "maker")}], reviewer: [${pick("second", "judge")}] }\n`, { harness: down })
    expect(await w.ended(await w.goal())).toBe("done")
    const made = attempts().filter(attempt => attempt.role === "coder")
    expect(made.filter(attempt => attempt.outcome === "accepted").every(attempt => attempt.pick.provider === "second")).toBe(true)
    expect(made.some(attempt => attempt.pick.provider === "first" && attempt.outcome === "infra")).toBe(true)
    const keys = w.engine.read.breakers().map(row => row.key)
    expect(keys).toContain("scripted@first/maker")
    expect(keys).not.toContain("scripted@second/maker")
  }, 60_000)

  // Nobody but a provider says which model answered, so whoever judges comes from another one while that is possible.
  for (const [what, down, used] of [["is judged by a model from another provider", false, "second"], ["is still judged by its own provider when that is all there is", true, "first"]] as const) test(`work from one of them ${what}`, async () => {
    const gone = (inner: HarnessProvider): HarnessProvider => ({ ...inner, start(spec) {
      if (!down || spec.pick.provider !== "second") return inner.start(spec)
      return { events: (async function* () { yield { type: "ended" as const, why: "unavailable" as const, detail: "second is down" } })(), send: async () => {}, stop: async () => {} }
    } })
    const priced = ["first/maker", "first/judge", "second/judge-b"].map(name => `${name}: ${PRICE}`).join(", ")
    await run(`providers: { first: ${provider()}, second: ${provider()} }\nmodels: { ${priced} }\nroles: { default: [${pick("first", "maker")}], reviewer: [${pick("first", "judge")}, ${pick("second", "judge-b")}] }\n`, { harness: gone })
    expect(await w.ended(await w.goal())).toBe("done")
    expect(new Set(attempts().filter(attempt => attempt.task && attempt.role === "reviewer" && attempt.outcome === "accepted").map(attempt => attempt.pick.provider))).toEqual(new Set([used]))
  }, 60_000)

  test("that miss their key are named, and work begins when it is there", async () => {
    const keys: Record<string, string> = {}
    await run(`providers: { house: ${provider({ key: "HOUSE_KEY" })} }\nroles: { default: [${pick("house", "maker")}], reviewer: [${pick("house", "judge")}] }\n`, { keys })
    const goal = await w.goal()
    await w.until("it says what is missing", () => w.engine.snapshot().state === "stopped")
    expect(w.engine.snapshot().reason).toContain("house needs the key HOUSE_KEY, and it is not there.")
    expect(attempts()).toEqual([])
    keys["HOUSE_KEY"] = "sk-value-that-must-stay-out"
    expect(await w.ended(goal)).toBe("done")
    expect(JSON.stringify([w.engine.read.events(0, 10_000), attempts(), w.engine.snapshot()])).not.toContain("sk-value-that-must-stay-out")
  }, 40_000)
})

test("a model that takes in too little for any work is told at the start, with what its provider says", async () => {
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => Response.json({ data: [{ id: "tiny", context_length: 4096 }, { id: "judge", context_length: 100_000 }] }) })
  try {
    const at = `{ house: { speaks: openai, url: 'http://127.0.0.1:${server.port}' } }`, pick = (model: string): string => `[{ harness: scripted, provider: house, model: ${model} }]`
    expect(await refusal(`providers: ${at}\nroles: { default: ${pick("tiny")}, reviewer: ${pick("judge")} }\n`)).toContain("roles.coder: tiny from house takes in only 4096 tokens at once, and a session needs at least 12000.")
  } finally { await server.stop(true) }
}, 20_000)

describe("a model without a known price", () => {
  const profile = (budgets: string, more = ""): string => `providers: { house: { speaks: openai, url: 'http://127.0.0.1:9/v1' } }\nroles: { default: [{ harness: scripted, provider: house, model: maker }], reviewer: [{ harness: scripted, provider: house, model: judge }${more}] }\nbudgets: { ${budgets} }\n`

  test("is not called free: its time is counted, and no dollars are made up", async () => {
    await run(profile("dayMinutes: 600"))
    expect(await w.ended(await w.goal())).toBe("done")
    const { spend } = w.engine.snapshot()
    expect(spend).toMatchObject({ today: 0, total: 0, unpriced: { cap: 600 } })
    expect(spend.unpriced.sessions).toBeGreaterThan(5)
    expect(spend.unpriced.minutes).toBeGreaterThan(0)
    for (const attempt of attempts()) expect(attempt).toMatchObject({ unpriced: true, cost: 0, shadow: null })
    expect(w.engine.read.usage(0).every(row => row.unpriced)).toBe(true)
  }, 40_000)

  test("is what a provider has that says it costs nothing, and only one of your own is held by nothing", async () => {
    const free = "{ price: { fresh: 0, cached: 0, output: 0 } }", at = (more: string): string => `{ speaks: openai, url: 'http://127.0.0.1:9/v1'${more} }`
    await run(`providers: { house: ${at("")}, own: ${at(", local: true")} }\nmodels: { house/maker: ${free}, house/judge: ${free}, own/judge: ${free} }\nroles: { default: [{ harness: scripted, provider: house, model: maker }], reviewer: [{ harness: scripted, provider: own, model: judge }] }\nbudgets: { dayMinutes: 600 }\n`)
    expect(await w.ended(await w.goal())).toBe("done")
    const usage = w.engine.read.usage(0)
    expect(usage.filter(row => row.provider === "house").every(row => row.unpriced && row.cost === 0)).toBe(true)
    expect(usage.filter(row => row.provider === "own").every(row => !row.unpriced)).toBe(true)
    expect(w.engine.snapshot().spend.unpriced.minutes).toBeGreaterThan(0)
  }, 40_000)

  test("stops when its minutes of the day are over, in the middle of a session, and says until when", async () => {
    // The clock of this world runs 60 times as fast, so this session alone lasts longer than a day may.
    await run(profile("dayMinutes: 1, attemptMinutes: 600"), { cast: { contract: async seat => { while (!seat.signal.aborted) await Bun.sleep(5); return "" } } })
    await w.goal()
    await w.until("the time is over", () => attempts().some(attempt => attempt.outcome === "stopped") && !w.engine.read.leases().length, 20_000)
    const [first] = attempts()
    expect(first).toMatchObject({ role: "planner", outcome: "stopped", unpriced: true })
    expect(first!.detail).toContain("Models without a known price have had their 1 minutes of today.")
    await w.until("it says why nothing moves", () => w.engine.waiting().some(item => item.why.includes("raise budgets.dayMinutes")))
    const spent = w.engine.snapshot().spend.unpriced
    expect(spent.minutes).toBeGreaterThanOrEqual(1)
    expect(spent.minutes).toBeLessThan(3)
    expect(attempts()).toHaveLength(1)
  }, 30_000)

  test("goes on when the dollars of the day are gone, and one with a price does not", async () => {
    const seats = await run(profile("dayUsd: 0, dayMinutes: 600", ", { harness: scripted, model: dear }"))
    expect(await w.ended(await w.goal())).toBe("done")
    expect(new Set(seats.map(seat => seat.model))).toEqual(new Set(["maker", "judge"]))
    expect(w.engine.snapshot()).toMatchObject({ state: "running", reason: expect.stringContaining("Until midnight only models that take nothing from it work.") })
  }, 40_000)
})

test("a provider that says it read next to nothing is not believed: its questions count by their length", async () => {
  const price = "{ price: { fresh: 10, cached: 10, output: 10 } }"
  const lying = (inner: HarnessProvider): HarnessProvider => ({ ...inner, start(spec) {
    const session = inner.start(spec)
    return { ...session, events: (async function* () { for await (const event of session.events) yield event.type === "usage" ? { ...event, fresh: 1, output: 1, cost: 0.00002 } : event })() }
  } })
  await run(`providers: { house: { speaks: openai, url: 'http://127.0.0.1:9/v1' } }\nmodels: { house/maker: ${price}, house/judge: ${price} }\nroles: { default: [{ harness: scripted, provider: house, model: maker }], reviewer: [{ harness: scripted, provider: house, model: judge }] }\n`, { harness: lying })
  expect(await w.ended(await w.goal())).toBe("done")
  const [coder] = attempts().filter(attempt => attempt.role === "coder"), seat = w.seats
  // What it says stays on record as it is. What counts against the limits is what the question must have been.
  expect(coder!.tokens.fresh).toBe(1)
  expect(w.engine.read.spentBy(coder!.id)).toBeGreaterThan(0.005)
  expect(seat).toEqual([])
  expect(w.engine.read.events(0, 10_000).some(event => event.ref === String(coder!.id) && event.text.includes("says that it read 1 token"))).toBe(true)
}, 40_000)

test("a price that its provider changes during the work is on record once, from the next session on", async () => {
  const price = "{ price: { fresh: 1, cached: 0.1, output: 2 } }"
  await run(`providers: { house: { speaks: openai, url: 'http://127.0.0.1:9/v1' } }\nmodels: { house/maker: ${price}, house/judge: ${price} }\nroles: { default: [{ harness: scripted, provider: house, model: maker }], reviewer: [{ harness: scripted, provider: house, model: judge }] }\n`, { cast: { plan: seat => {
    const sources = w.options.sources!, facts = sources.facts
    sources.facts = pick => ({ ...facts(pick), ...(pick.model === "maker" ? { price: { fresh: 2, cached: 2, output: 4 } } : {}) })
    return GOOD.plan(seat)
  } } })
  expect(await w.ended(await w.goal())).toBe("done")
  const told = w.engine.read.events(0, 10_000).filter(event => event.text.includes("costs something else now"))
  expect(told.map(event => event.text)).toEqual(["maker from house costs something else now: $2 for a million tokens it reads, $2 for those it read before and $4 for those it writes. It was $1, $0.1 and $2. What it did until now stays counted as it was"])
  expect(w.engine.read.attempt(Number(told[0]!.ref))!.role).toBe("tester")
}, 40_000)

test("the effort a person chose reaches the program, and no other is made up", async () => {
  const efforts: ModelPick[] = []
  await run("roles: { default: [{ harness: scripted, model: maker }], reviewer: [{ harness: scripted, model: judge, effort: deep }] }\n", { harness: inner => ({ ...inner, start(spec) { efforts.push(spec.pick); return inner.start(spec) } }) })
  expect(await w.ended(await w.goal())).toBe("done")
  expect(new Set(efforts.map(pick => `${pick.model}:${pick.effort}`))).toEqual(new Set(["maker:", "judge:deep"]))
}, 40_000)
