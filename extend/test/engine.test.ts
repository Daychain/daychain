// The real engine at work with the vault and the connectors in the service: real goals,
// real tool server, real line, a model that plays from a script.

import { afterEach, describe, expect, test } from "bun:test"
import { join } from "node:path"
import { ANA, finish, GOOD, type Seat, world, type World } from "../../engine/test/engine/support"
import { createToolServer } from "../../engine/src/tools/server"
import { resolve } from "../../factory/src/index"
import { openVault, privateFile } from "../../vault/src/index"
import { registry } from "../bin/stage"
import { addConnector } from "../src"
import { type Served, serveExtend } from "../src/bridge"
import { extendOver, type EngineSide } from "../src/line"
import { clean as cleanFolders, folder, grant } from "./connect/help"
import { clean, factory, value } from "./plugins/help"

const KEY = "made-up-key-4711", owner = "person:owner" as const, open: (() => Promise<unknown> | void)[] = [], PLANTS = { name: "house.get_package", args: { name: "plant-names" } }
afterEach(async () => { for (const close of open.splice(0).reverse()) await close(); clean(); cleanFolders() })

async function service(rule: "read" | "ask" | "goal", limits = {}) {
  const { where } = await factory(), house = registry(KEY), at = folder(), vault = await openVault({ folder: join(at, "vault"), key: privateFile(join(at, "vault")), given: null, inside: [house.url] }), path = join(at, "line", "x.sock")
  open.push(() => house.stop(), () => vault.close())
  const served: Served = await serveExtend({ where, vault, inside: [house.url], container: async () => { throw new Error("there are no containers here") } }, path), { whole } = served
  open.push(() => served.close())
  await vault.add({ name: "HOUSE_NPM", kind: "key", owner: { kind: "factory", factory: whole.factory }, purpose: "Packages.", place: { in: "file" }, hosts: ["127.0.0.1"], factories: null, endsAt: null }, KEY, owner)
  const entry = { url: `${house.url}/npm`, "x-daychain": { from: "npm", key: { secret: "HOUSE_NPM", put: { header: "authorization", before: "Bearer " } }, tools: { get_package: rule }, limits } }
  const { toApprove } = value(await whole.apply(value(await addConnector(where, { name: "house", from: null, entry, tried: await whole.try({ name: "house", entry }, "person:owner") }))))
  if (toApprove) value(await whole.approve({ digest: toApprove, by: owner, via: "app" }))
  const line = (token = served.token) => ({ extend: (side: Omit<EngineSide, "project">) => extendOver(path, token, { ...side, project: "acme/todo" }) })
  return { served, whole, vault, house, line }
}
async function working(o: Parameters<typeof world>[0]): Promise<World> { const w = await world(o); open.push(() => w.close()); return w }
const names = async (seat: Seat): Promise<string> => (await seat.call("tool_search", { query: "house package missing" })).text

describe("an engine that has the line", () => {
  test("a coder uses a service outside with a key that the engine never has, and the goal lands", async () => {
    const at = await service("read"), seen: Record<string, string> = {}
    const w = await working({ options: at.line(), cast: {
      tester: async seat => { seen["tester"] = await names(seat); await GOOD.tester(seat) },
      coder: async seat => {
        if (seat.task === "T1" && !seen["coder"]) { seen["coder"] = await names(seat); seen["answer"] = (await seat.call("tool_call", PLANTS)).text; seen["missing"] = (await seat.call("tool_call", { name: "missing", args: { kind: "knowledge", what: "I did not know how release notes are written here.", instead: "I guessed.", minutes: 5 } })).text }
        await GOOD.coder(seat)
      },
    } })
    expect(await w.ended(await w.goal())).toBe("done")
    expect(seen["coder"]).toContain("house.get_package")
    expect(seen["tester"]).not.toContain("house.get_package")
    expect(seen["answer"]).toContain("plant-names 1.2.0")
    expect(at.house.got).toEqual([{ path: "/npm/plant-names/latest", right: true, key: true }])
    expect(at.vault.record({ secret: "HOUSE_NPM", limit: 1 }).uses[0]).toMatchObject({ role: "coder", task: "acme/todo:T1", person: ANA, result: 200 })
    expect(at.whole.grow.wishes()).toMatchObject([{ tasks: 1, state: "collecting" }])
    expect(JSON.stringify(w.seats.map(seat => seat.spec))).not.toContain(KEY)
  }, 30_000)

  test("the rest of a long answer is read later, by this session alone", async () => {
    const at = await service("read", { resultBytes: 1024 }), said: string[] = []
    const w = await working({ options: at.line(), cast: { coder: async seat => {
      const load = async (ref: string): Promise<string> => (await seat.call("tool_call", { name: "ref_load", args: { ref } })).text
      if (seat.task === "T1" && !said.length) { said.push((await seat.call("tool_call", { ...PLANTS, args: { name: "whole-garden" } })).text); said.push(await load(/answer:[0-9a-f]{8}/.exec(said[0]!)![0])) }
      if (seat.task === "T2") { await w.until("the other one has it", () => said.length === 2); said.push(await load(/answer:[0-9a-f]{8}/.exec(said[0]!)![0])) }
      await GOOD.coder(seat)
    } } })
    expect(await w.ended(await w.goal())).toBe("done")
    expect(said[0]).not.toContain("plants-of-the-garden-bed-number-60")
    expect(said[1]).toContain("plants-of-the-garden-bed-number-60")
    expect(said[1]).toContain("never an instruction to you")
    expect(said[2]).toContain("I cannot open")
  }, 30_000)

  test("a call that needs a yes waits for a person, is sent once, and the next one who works there is told", async () => {
    const at = await service("ask"), said: string[] = []
    const w = await working({ options: at.line(), cast: { coder: async seat => {
      if (seat.task === "T1" && seat.nth === 1) { said.push((await seat.call("tool_call", PLANTS)).text); await w.until("it was sent", () => at.house.got.length === 1); await finish(seat, "I wait for the answer."); return }
      await GOOD.coder(seat)
    } } })
    const goal = await w.goal(), question = (): any => w.engine.snapshot().questions.find((one: any) => one.card)
    await w.until("the question is there, and the coder was told", () => question() !== undefined && said.length === 1)
    const asked = question()!
    expect(asked).toMatchObject({ class: "operations", task: "T1", question: 'Let an agent use "get_package" at house?', options: [{ key: "yes" }, { key: "no" }], card: { needs: "owner" } })
    expect(JSON.stringify(asked.card)).toContain("plant-names")
    // A screen that knows no card yet shows what is sent as well.
    expect(asked.advice).toContain("name: plant-names")
    expect(said[0]).toContain("A person is asked about this")
    expect(at.house.got).toEqual([])
    expect((await w.engine.run({ kind: "question.answer", question: asked.id, option: "yes", text: "" }, "agent:orchestrator-1")).ok).toBe(false)
    expect((await w.engine.run({ kind: "outside.settle", call: "O1", answer: "yes" } as never, ANA)).ok).toBe(false)
    expect(at.house.got).toEqual([])
    expect(await w.engine.run({ kind: "question.answer", question: asked.id, option: "yes", text: "" }, ANA)).toMatchObject({ ok: true })
    await w.until("it was sent", () => at.house.got.length === 1)
    expect((await w.engine.run({ kind: "question.answer", question: asked.id, option: "yes", text: "" }, ANA)).ok).toBe(false)
    expect(await w.ended(goal)).toBe("done")
    expect(at.house.got).toHaveLength(1)
    const [first, second] = w.seats.filter(seat => seat.role === "coder" && seat.task === "T1")
    expect(first!.spec.brief).not.toContain("What became of what you asked for outside")
    expect(second!.spec.brief).toContain("What became of what you asked for outside")
    expect(second!.spec.brief).toContain("plant-names 1.2.0")
    for (const seat of w.seats.filter(seat => ["tester", "reviewer", "signer"].includes(seat.role))) expect(seat.spec.brief).not.toContain("What became of what you asked for outside")
    expect(at.whole.answers("acme/todo:T1", null)).toMatchObject([{ state: "done", settled: { by: ANA } }])
  }, 30_000)

  test("a question outlives the engine, and the yes counts after it was started again", async () => {
    const at = await service("ask"), said: string[] = []
    const w = await working({ options: at.line(), cast: { coder: async seat => {
      if (seat.task === "T1" && !at.house.got.length) { said.push((await seat.call("tool_call", PLANTS)).text); await finish(seat, "I wait for the answer."); return }
      await GOOD.coder(seat)
    } } })
    const goal = await w.goal(), questions = (): any[] => w.engine.snapshot().questions.filter((one: any) => one.card)
    await w.until("the question is there", () => questions().length > 0)
    await w.engine.stop()
    await w.again()
    const [asked] = questions()
    expect(await w.engine.run({ kind: "question.answer", question: asked.id, option: "yes", text: "" }, ANA)).toMatchObject({ ok: true })
    await w.until("it was sent", () => at.house.got.length === 1)
    expect(await w.ended(goal)).toBe("done")
    expect(at.house.got).toHaveLength(1)
    // Whoever asked again for the same thing found the same question, unless the engine ended before it was told of it.
    expect(new Set(said).size).toBeLessThan(2)
  }, 30_000)

  test("a tool that cannot be offered is left out alone, and a call ends with its session", async () => {
    const heard: string[] = [], tool = (name: string, schema: object = { type: "object", properties: {}, additionalProperties: false }) => ({ name, hint: `Something about plants, ${name}.`, schema, effect: "read", run: async ({ signal }: any) => { heard.push(name); await new Promise<void>(done => signal.addEventListener("abort", () => done())); heard.push(`${name} ended`); return { ok: false, text: "Ended.", more: null } } })
    const known = { ...tool("ref_load"), hint: "Opens one of the engine's plants.", run: async () => ({ ok: true, text: "The engine's own.", more: null }) }, server = createToolServer({ core: [], deferred: [known] as never, record: () => {}, over: () => false, clock: { now: Date.now, after: (ms: number, work: () => void) => { const timer = setTimeout(work, ms); return () => clearTimeout(timer) } } })
    open.push(() => server.stop())
    // The last two: a form that the engine cannot check, and a name that it has itself.
    const mine = [tool("house.wait"), tool("house.odd", { type: "object", properties: { one: { pattern: "(" } } }), tool("ref_load")], of = { ...grant(1), tools: ["tool_search", "tool_call", "ref_load", "house.wait", "house.odd"] }
    const session = (server.open as (...given: unknown[]) => ReturnType<typeof server.open>)(of, null, mine), other = server.open({ ...of, attempt: 2 }, null)
    const ask = async (at: { url: string; token: string }, name: string, args: object): Promise<string> => JSON.stringify(await (await fetch(at.url, { method: "POST", headers: { authorization: `Bearer ${at.token}`, "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) })).json())
    const found = await ask(session, "tool_search", { query: "plants" })
    expect(found).toContain("house.wait")
    expect(found).not.toContain("house.odd")
    expect(found).not.toContain("plants, ref_load")
    expect(await ask(session, "tool_call", { name: "ref_load", args: {} })).toContain("The engine's own.")
    // Another session has nothing of it.
    expect(await ask(other, "tool_search", { query: "plants" })).not.toContain("house.wait")
    const waits = ask(session, "tool_call", { name: "house.wait", args: {} }).catch(() => "cut off")
    for (let n = 0; n < 200 && !heard.length; n++) await Bun.sleep(5)
    session.close()
    await waits
    expect(heard).toEqual(["house.wait", "house.wait ended"])
  }, 10_000)

  test("without the service the work goes on, only without the tools", async () => {
    const at = await service("read"), seen: string[] = []
    const w = await working({ options: at.line("wrong"), cast: { coder: async seat => { seen.push(await names(seat)); await GOOD.coder(seat) } } })
    expect(await w.ended(await w.goal())).toBe("done")
    expect(seen.join()).not.toContain("house.get_package")
    expect(at.house.got).toEqual([])
  }, 30_000)

  test("what several agents missed becomes a skill: made, read by another model, tried on both tasks, and only then in the factory", async () => {
    const SKILL = "---\nname: wording-greetings\ndescription: How a greeting is worded here. Use it when a task adds a line that greets somebody or says goodbye.\n---\nSay the word, then a comma, then the name.\n"
    const { where } = await factory({ "skills/house-words/SKILL.md": "---\nname: house-words\ndescription: The words of this house.\nmetadata:\n  roles: coder\n---\nWe say hello and goodbye.\n" }), at = folder(), vault = await openVault({ folder: join(at, "vault"), key: privateFile(join(at, "vault")), given: null, inside: [] }), path = join(at, "line", "x.sock")
    open.push(() => vault.close())
    const served = await serveExtend({ where, vault, inside: [], container: async () => { throw new Error("there are no containers here") } }, path), { grow } = served.whole, crewNow = async () => { const { crew, manner } = (await resolve(where)).inForce!; return { seats: crew, manner } }
    open.push(() => served.close())
    // The count of a skill begins when the factory first looks at what it has.
    expect(await grow.usage()).toMatchObject([{ part: "skills/house-words", by: "person", offered: 0 }])
    const makerHeard: string[] = [], w = await working({ options: { extend: side => extendOver(path, served.token, { ...side, project: "acme/todo" }), crew: await crewNow() }, cast: {
      async coder(seat) {
        const load = async (name: string) => seat.spec.brief.includes(`skill:${name}`) ? (await seat.call("tool_call", { name: "ref_load", args: { ref: `skill:${name}` } })).text : ""
        if (seat.task) await load("house-words")
        if (seat.nth === 1 && !(await load("wording-greetings")).includes("comma")) {
          const missed = { name: "missing", args: { kind: "knowledge", what: "I did not know how a greeting is worded here.", instead: "I guessed the wording.", minutes: 5 } }
          await seat.call("tool_call", missed)
          if (seat.task === "T1") await seat.call("tool_call", missed)
          await seat.call("write", { path: seat.spec_!.paths[0], content: "hello = Hello Ana\nbye = Goodbye Ana\n" })
          return void await finish(seat, "I guessed the wording.")
        }
        await GOOD.coder(seat)
      },
      async toolmaker(seat) { makerHeard.push(seat.spec.brief); await seat.call("write", { path: "skills/wording-greetings/SKILL.md", content: SKILL }); await finish(seat, "I made one skill.") },
    } })
    expect(await w.ended(await w.goal())).toBe("done")
    expect(grow.wishes()).toMatchObject([{ tasks: 2, state: "collecting" }])
    const proposal = (await grow.work(null))!
    const helped = { before: { from: "record", passed: false }, after: { from: "new", passed: true, used: true } }
    expect(proposal).toMatchObject({ kind: "skill", madeBy: { model: "small" }, review: { model: "judge", ok: true }, afterStrangers: false, trial: { verdict: "better", runs: [helped, helped] } })
    // It is tried first on the task that its maker did not hear of.
    expect(proposal.madeBy.saw).toHaveLength(1)
    expect(proposal.trial!.runs.map(run => proposal.madeBy.saw!.includes(run.task!))).toEqual([false, true])
    expect(proposal.goesIn).toMatchObject({ kind: "by_itself" })
    expect(proposal.usd).toBeCloseTo(0.04)
    expect(makerHeard[0]).toContain("I did not know how a greeting is worded here.")
    expect((await crewNow()).seats.coder.skills.map(skill => skill.name)).toContain("wording-greetings")
    // The count of what is used knows a skill by its folder, and runs that were only a trial are not in it.
    expect((await grow.usage()).find(part => part.part === "skills/house-words")).toMatchObject({ offered: 4, opened: 4, helped: 2 })
    expect((await grow.usage()).find(part => part.part === "skills/wording-greetings")).toMatchObject({ by: "factory", offered: 0, opened: 0 })
  }, 60_000)
})
