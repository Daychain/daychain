// What a factory makes for itself: a model makes it, another one reads it, and an
// earlier task is done again with it. A whole engine, with models from a script.

import { afterEach, expect, test } from "bun:test"
import { readdirSync } from "node:fs"
import { join } from "node:path"
import type { ForEngine } from "../../../extend/src/line"
import type { Change, ResolvedFactory } from "../../../factory/src/contract"
import type { Workshop } from "../../../extend/contract"
import type { Crew, Profile } from "../../src/contract"
import { crewOf } from "../context/helpers"
import { type Cast, finish, GOOD, type Seat, world, type World } from "./support"

let w: World
afterEach(() => w?.close())
type Use = Parameters<ForEngine["used"]>[0]

const RULE = { name: "greeting-well", description: "How a greeting is worded here.", body: "Say the name after a comma." }
const withSkill = (extra: Partial<typeof RULE> = {}): Crew => crewOf({ skills: [{ skill: { ...RULE, ...extra }, to: ["coder", "senior"] }] })
/** Only what a trial looks at. The rest of a resolved factory is not read. */
const factory = (crew: Crew, profile: Profile): ResolvedFactory => ({ crew: crew.seats, manner: crew.manner, projects: [{ profile }] }) as unknown as ResolvedFactory

async function growing(o: Omit<Parameters<typeof world>[0] & {}, "options"> & { crew?: Crew } = {}) {
  const used: Use[] = [], shop = Promise.withResolvers<Workshop>()
  w = await world({ ...o, options: { crew: o.crew ?? crewOf(), extend: async side => { shop.resolve(side.workshop); return { tools: async () => [], settle: async () => { throw new Error("nothing is asked here") }, answers: async () => [], used: use => void used.push(use), close: () => {} } } } })
  return { shop: await shop.promise, used }
}
/** Knows how a greeting is worded only from the skill. */
const guesses = (o: { opens?: boolean } = {}): Partial<Cast> => ({
  async coder(seat: Seat) {
    const knows = seat.spec.brief.includes("skill:greeting-well") && o.opens !== false && (await seat.call("tool_call", { name: "ref_load", args: { ref: "skill:greeting-well" } })).text.includes("after a comma")
    if (knows || seat.nth > 1 || seat.spec_!.title.includes("bye")) return GOOD.coder(seat)
    await seat.call("write", { path: "src/greet.txt", content: "hello = Hello Ana\nnobody = Hello stranger\n" })
    await finish(seat, "I guessed how a greeting is worded.")
  },
})
const own = () => w.engine.read.goals().filter(goal => goal.by === "service:grow")

test("an earlier task is done again with a new skill, from where it began, and nothing of it stays", async () => {
  const { shop, used } = await growing({ cast: guesses() })
  expect(await w.ended(await w.goal())).toBe("done")
  const [first, second] = w.engine.read.attemptsOf("T1").filter(attempt => attempt.role === "coder"), head = w.bench.git("rev-parse", "agents"), task = w.engine.read.task("T1"), said = w.engine.read.messages(0).length, uses = used.length
  expect([first!.outcome, first!.reason, second!.outcome]).toEqual(["refused", "gate", "accepted"])

  const before = await shop.earlier("T1")
  expect(before).toMatchObject({ from: "record", attempt: first!.id, passed: false, used: false, usd: 0.01, pick: first!.pick })
  expect(before!.minutes).toBeGreaterThan(0)
  expect(before!.turns).toBeGreaterThan(0)
  expect(await shop.earlier("T2")).toMatchObject({ passed: true })
  expect(await shop.earlier("T99")).toBeNull()

  const after = await shop.again({ task: "T1", factory: factory(withSkill(), w.options.profile), usd: 1 })
  expect(after).toMatchObject({ from: "new", passed: true, used: true, usd: 0.01, findings: 0 })
  const seat = w.seats.at(-1)!, attempt = w.engine.read.attempt(after.attempt)!
  expect(attempt).toMatchObject({ task: null, role: "coder", outcome: "accepted", pick: first!.pick })
  // It is told what the first one was told, and nothing of what came later.
  expect(seat.spec.brief).not.toContain("I guessed how a greeting is worded")
  expect(seat.spec.brief).not.toContain("Why the last attempt was not accepted")
  expect(seat.spec.brief).toContain("expect src/greet.txt hello = Hello, Ana")
  // The project, the task, the thread and the count of what is used are as they were.
  expect(w.bench.git("rev-parse", "agents")).toBe(head)
  expect(w.engine.read.task("T1")).toEqual(task)
  expect(w.engine.read.attemptsOf("T1").map(one => one.id)).not.toContain(after.attempt)
  expect(w.engine.read.messages(0)).toHaveLength(said)
  expect(used).toHaveLength(uses)
  expect(readdirSync(join(w.bench.dir, "computers"))).toEqual([])
  expect(own()).toMatchObject([{ state: "done", origin: null }])
}, 30_000)

test("the same skill counts for nothing when nobody opened it, and a run without it fails like the first one", async () => {
  const { shop } = await growing({ cast: guesses({ opens: false }) })
  expect(await w.ended(await w.goal())).toBe("done")
  const after = await shop.again({ task: "T1", factory: factory(withSkill(), w.options.profile), usd: 1 })
  expect(after).toMatchObject({ passed: false, used: false })
  expect(w.engine.read.attempt(after.attempt)).toMatchObject({ outcome: "refused", reason: "gate" })
}, 30_000)

test("a skill that was there already is not a new one", async () => {
  const { shop } = await growing({ crew: withSkill(), cast: guesses() })
  expect(await w.ended(await w.goal())).toBe("done")
  expect(await shop.again({ task: "T1", factory: factory(withSkill(), w.options.profile), usd: 1 })).toMatchObject({ passed: true, used: false })
  expect(await shop.again({ task: "T1", factory: factory(withSkill({ body: "Say the name after a comma. Never before it." }), w.options.profile), usd: 1 })).toMatchObject({ passed: true, used: true })
}, 30_000)

test("a new check is there to be run, and counts when it was", async () => {
  const ran: string[] = [], { shop } = await growing({ cast: { coder: async seat => { if (seat.task === null) ran.push((await seat.call("run", { check: "wording" })).text); await GOOD.coder(seat) } } })
  expect(await w.ended(await w.goal())).toBe("done")
  const { profile } = w.options, theirs = { ...profile, recipe: { ...profile.recipe, checks: { ...profile.recipe.checks, wording: ["check", "test", "x".repeat(400)] } } }
  expect(await shop.again({ task: "T2", factory: factory(crewOf(), theirs), usd: 1 })).toMatchObject({ passed: true, used: true })
  expect(ran).toHaveLength(1)
  expect(await shop.again({ task: "T2", factory: factory(crewOf(), profile), usd: 1 })).toMatchObject({ passed: true, used: false })
}, 30_000)

test("a task that was asked differently since cannot be done again", async () => {
  const { shop } = await growing({ cast: guesses() })
  expect(await w.ended(await w.goal())).toBe("done")
  const { Database } = await import("bun:sqlite"), db = new Database(join(w.state, "engine.db"))
  db.exec("UPDATE task SET spec = json_set(spec, '$.goal', 'Something else.') WHERE n = 1")
  db.close()
  expect(await shop.earlier("T1")).toBeNull()
  await expect(shop.again({ task: "T1", factory: factory(withSkill(), w.options.profile), usd: 1 })).rejects.toThrow("cannot be done again")
}, 30_000)

const TREE = new Map([["factory.yaml", "name: ours\n"], ["skills/old/SKILL.md", "OLD\n"]]), MAY = ["skills/*/**"]

test("a toolmaker writes among the files of the factory, looks at the project from outside, and hands back what it wrote", async () => {
  const seen: Record<string, { ok: boolean; text: string }> = {}, { shop } = await growing({ cast: { toolmaker: async seat => {
    seen["tree"] = await seat.call("read", { path: "factory.yaml" })
    seen["project"] = await seat.call("tool_call", { name: "ref_load", args: { ref: "file:src/base.txt" } })
    seen["beside"] = await seat.call("write", { path: "factory.yaml", content: "name: mine\n" })
    seen["say"] = await seat.call("say", { to: ["agent:coder-1"], text: "Hello" })
    seen["write"] = await seat.call("write", { path: "skills/greeting-well/SKILL.md", content: "NEW\n" })
    await finish(seat, "I made one skill.")
  } } })
  const made = await shop.make({ brief: "MAKE WHAT WAS MISSING", tree: TREE, may: MAY, usd: 0.5 })
  expect([...made.files]).toEqual([["skills/greeting-well/SKILL.md", "NEW\n"]])
  expect(made).toMatchObject({ model: "small", usd: 0.01, afterStrangers: false })
  expect(Object.entries(seen).map(([what, { ok }]) => [what, ok])).toEqual([["tree", true], ["project", true], ["beside", false], ["say", false], ["write", true]])
  expect(seen["project"]!.text).toContain("name = Greeter")
  const [{ spec }] = w.seats as [Seat]
  expect(spec.brief).toContain("MAKE WHAT WAS MISSING")
  expect(spec.system).not.toContain("OUR WORDS")
  expect(w.engine.read.attempt(made.attempt)).toMatchObject({ outcome: "accepted", task: null, detail: "I made one skill." })
  expect(own()).toMatchObject([{ state: "done", budgetUsd: 0.5 }])
  expect(w.bench.git("ls-tree", "-r", "--name-only", "agents")).not.toContain("SKILL.md")
  expect(readdirSync(join(w.bench.dir, "computers"))).toEqual([])
}, 20_000)

const change: Change = { files: [{ path: ".daychain/skills/greeting-well/SKILL.md", content: "Say the name after a comma.", before: null }], says: [] }

test("another model reads it, looks into the project, and is not believed when it contradicts itself", async () => {
  let asked = 0
  const { shop } = await growing({ cast: { reader: async seat => {
    if (++asked === 1) return { verdict: "accept", why: "It is fine all the same.", findings: [{ severity: "major", what: "The skill says that no comma is needed, and the project has one." }] }
    return { verdict: "refuse", why: `It is wrong. ${(await seat.call("tool_call", { name: "ref_load", args: { ref: "file:src/base.txt" } })).ok}`, findings: [{ severity: "major", what: "The skill says that no comma is needed, and the project has one." }, { severity: "minor", what: "The description could be shorter than this." }] }
  } } })
  const read = await shop.review({ change, why: "Agents missed it 3 times.", not: "small", usd: 0.5 })
  expect(read).toMatchObject({ model: "judge", ok: false, findings: [{ severity: "major" }, { severity: "minor" }] })
  expect(asked).toBe(2)
  expect(w.seats.at(-1)!.spec.brief).toContain("Say the name after a comma.")
  expect(w.seats.at(-1)!.spec.brief).toContain("Agents missed it 3 times.")
  expect(w.engine.read.attempt(read.attempt)!.detail).toContain("true")
  await expect(shop.review({ change, why: "", not: "judge", usd: 0.5 })).rejects.toThrow("no other model is set")
}, 20_000)

test("a reader that is really the model that made it does not count, and is not asked again", async () => {
  const { shop } = await growing({ profile: "roles:\n  default: [{ harness: scripted, model: small }]\n  reviewer: [{ harness: scripted, model: judge }, { harness: scripted, model: second }]\n", cast: { reader: async seat => {
    if (seat.model === "judge") seat.answersAs("small")
    return { verdict: "accept", why: "It says what the project says.", findings: [] }
  } } })
  await expect(shop.review({ change, why: "", not: "small", usd: 0.5 })).rejects.toThrow("judge was asked, but small answered")
  expect(await shop.review({ change, why: "", not: "small", usd: 0.5 })).toMatchObject({ model: "second", ok: true })
}, 20_000)

test("what somebody asked for goes first, and the factory's own work waits for a place", async () => {
  const order: string[] = [], note = (what: string) => async (seat: Seat) => { order.push(what); await GOOD[what as "coder"](seat) }
  const { shop } = await growing({ profile: "limits: { slots: 1 }", cast: { tester: note("tester"), coder: note("coder"), toolmaker: note("toolmaker") } })
  const goal = w.goal(), made = shop.make({ brief: "MAKE", tree: TREE, may: MAY, usd: 0.5 })
  expect(await w.ended(await goal)).toBe("done")
  expect((await made).files.size).toBe(0)
  expect(order.at(-1)).toBe("toolmaker")
  expect(order.filter(what => what === "toolmaker")).toHaveLength(1)
}, 30_000)

test("it ends at its money, asks nobody for more, and leaves the goals of people alone", async () => {
  const { shop } = await growing({ cast: { toolmaker: async seat => { seat.usage({ fresh: 1000, output: 100, cost: 0.6 }); await Bun.sleep(200); await finish(seat, "Too late.").catch(() => {}) } } })
  await expect(shop.make({ brief: "MAKE", tree: TREE, may: MAY, usd: 0.5 })).rejects.toThrow()
  expect(w.engine.snapshot().questions).toEqual([])
  expect(own()).toMatchObject([{ state: "done" }])
  // The next thing has money of its own.
  expect(await w.ended(await w.goal())).toBe("done")
}, 30_000)

test("whoever waits hears that the engine stopped, and the next engine is not held up by it", async () => {
  const begun = Promise.withResolvers<void>(), { shop } = await growing({ cast: { toolmaker: async () => { begun.resolve(); await new Promise(() => {}) } } })
  const running = shop.make({ brief: "MAKE", tree: TREE, may: MAY, usd: 0.5 }).then(() => "made", (error: Error) => error.message)
  await begun.promise
  const waiting = shop.review({ change, why: "", not: "small", usd: 0.5 }).then(() => "read", (error: Error) => error.message)
  await w.engine.stop()
  expect(await waiting).toBe("The engine was stopped.")
  expect(await running).toContain("stopped")
  await w.again()
  expect(w.engine.read.leases()).toEqual([])
  expect(await w.ended(await w.goal())).toBe("done")
}, 30_000)

test("a session that breaks is told to whoever waits, and holds up nothing else", async () => {
  let n = 0
  const { shop } = await growing({ cast: { toolmaker: async seat => { if (n++ === 0) throw new Error("The model program ended."); await finish(seat, "Nothing new is needed.") } } })
  await expect(shop.make({ brief: "MAKE", tree: TREE, may: MAY, usd: 0.5 })).rejects.toThrow()
  expect(own()).toMatchObject([{ state: "done", held: null }])
  expect(w.engine.snapshot().questions).toEqual([])
  expect((await shop.make({ brief: "MAKE", tree: TREE, may: MAY, usd: 0.5 })).files.size).toBe(0)
  expect(own()).toHaveLength(1)
}, 30_000)

test("a try that went on from what a broken session left behind is not compared with one that begins from nothing", async () => {
  const { shop } = await growing({ cast: { async coder(seat) {
    if (seat.nth > 1 || seat.spec_!.title.includes("bye")) return GOOD.coder(seat)
    await seat.call("write", { path: "src/greet.txt", content: "hello = Hello, Ana\n" })
    throw new Error("The model program ended.")
  } } })
  expect(await w.ended(await w.goal())).toBe("done")
  expect(w.engine.read.attemptsOf("T1").filter(attempt => attempt.role === "coder").map(attempt => attempt.outcome)).toEqual(["infra", "accepted"])
  expect(await shop.earlier("T1")).toBeNull()
  expect(await shop.earlier("T2")).toMatchObject({ passed: true })
}, 30_000)
