// The calls on the whole service as server/src starts it, over HTTP and with nothing in between. What costs money or needs the network is a
// stand-in of server/test: the engines, the images and the model programs.

import { Database } from "bun:sqlite"
import { afterAll, beforeAll, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { scriptedProvider } from "../../engine/src/harness/scripted"
import { systemClock } from "../../engine/src/tools/clock"
import { loadConfig } from "../../server/src/config"
import { tempDir } from "../../server/test/helpers"
import { answers, harness, type Harness } from "../../server/test/service.harness"
import type { Client, SignIn } from "../contract"
import { all, fault, isBuilt, needs, operation, type Input, type Name, type Output } from "../operations"
import { makeClient } from "../src/client"

const WORD = "seven yellow boats sail"
let it: Harness, me: SignIn, anna: Client, project = ""
/** A port of ours, and not one that happens to be free. */
const freePort = (): number => { for (let port = 4319; port >= 4300; port--) try { Bun.serve({ hostname: "127.0.0.1", port, fetch: () => new Response() }).stop(true); return port } catch { /* Somebody has it. */ } throw new Error("Every port from 4300 to 4319 is taken.") }
const clientOf = (signIn: SignIn): Client => makeClient({ where: "the service", fetch: (path, init) => fetch(`${it.service.url}${path}`, init), close() {} }, signIn)
beforeAll(async () => {
  // Without a stand-in for the calls, the service takes the real ones.
  it = harness({ port: freePort(), createApi: undefined })
  await it.service.up
  const file = join(it.root, "here.token")
  it.service.people.signInHere(file, "on")
  me = { kind: "person", token: readFileSync(file, "utf8").trim() }
  anna = clientOf(me)
}, 60_000)
afterAll(async () => { await it.service.stop() })

/** Done, with Anna's word where it is asked for, and held against the catalogue. */
async function sure<N extends Name>(name: N, input: Input<N>, client = anna, owner = anna): Promise<Output<N>> {
  const answer = await client.any(name, input)
  let data: unknown
  if (answer.got === "ask") {
    const settled = await owner.call("asks.settle", { ask: answer.ask.code, seen: answer.ask.seen, yes: true, proof: { kind: "word", answer: WORD } }), result = settled.result as { job?: unknown; problem?: { detail: string } } | null
    if (result?.problem) throw new Error(`${name}: ${result.problem.detail}`)
    data = result?.job ?? result
  } else if (answer.got === "problem") throw new Error(`${name}: ${answer.problem.code} ${answer.problem.at ?? ""} ${answer.problem.detail}`)
  else data = answer.got === "data" ? answer.data : answer.got === "job" ? answer.job : answer.got
  const wrong = fault(operation(name).takes === "long" ? operation("jobs.get").out : operation(name).out, data)
  if (wrong) throw new Error(`${name} at ${wrong.at}: ${wrong.says}\n${JSON.stringify(data).slice(0, 800)}`)
  return data as Output<N>
}
const ended = async (job: { id: string }, owner = anna): Promise<Output<"jobs.get">> => { await owner.call("events.wait", { of: job.id, seconds: 30 }); return await owner.call("jobs.get", { job: job.id }) }
/** A project with a yes, whose engine runs, made with nothing but the calls. */
async function shop(where: Harness, owner: Client, name = "Garden shop"): Promise<string> {
  const job = await sure("projects.create", { name, starter: "web" } as never, owner, owner) as unknown as Output<"jobs.get">, end = await ended(job, owner)
  expect(end).toMatchObject({ state: "done", operation: "projects.create" })
  const { project } = end.result as { project: string }, { digest } = await sure("projects.setup", answers(project) as never, owner, owner) as { digest?: string }
  await sure("approvals.give", { project, seen: digest } as never, owner, owner)
  await where.up(project)
  return project
}

test("somebody signed in on this computer sees the factory, and sets their word", async () => {
  expect(await anna.call("factory.health", {})).toEqual({ ok: true })
  const who = await anna.call("me.get", {})
  expect(who).toMatchObject({ kind: "person", person: { role: "owner" } })
  expect(who.device).not.toBeNull()
  await anna.call("proofs.add", { kind: "word", name: "My word", answer: WORD })
  const about = await anna.call("factory.about", {})
  expect(about.version).toBe("9.9.9")
  expect(about.can.length).toBeGreaterThan(150)
})
test("the catalogue says exactly what this service can do", async () => {
  const { can } = await anna.call("factory.about", {}), waits = can.filter(name => !isBuilt(operation(name as Name)) && !operation(name as Name).needs.every(id => needs[id].done || needs[id].in === "engine"))
  // Only an engine is missing for some. The service answers those already, and says itself what the engine cannot do yet: Quin answers in the place of a colleague.
  expect({ "is answered, and the catalogue says that it waits": waits }).toEqual({ "is answered, and the catalogue says that it waits": [] })
  // What belongs to one project only comes with one.
  const missing = all.filter(([name, op]) => op.at === "service" && isBuilt(op) && !(can as Name[]).includes(name) && !op.in.properties?.project).map(([name]) => name)
  expect({ "is said to be there, and nothing answers": missing }).toEqual({ "is said to be there, and nothing answers": [] })
})
test("a project is made as long work of the service, and its engine is seen through the calls", async () => {
  project = await shop(it, anna)
  const found = await anna.call("projects.get", { project })
  expect(found).toMatchObject({ id: project, name: "Garden shop" })
  expect(found.can).toEqual(expect.arrayContaining(["goals.create", "settings.list"]))
}, 60_000)
test("every reading operation of the service that needs nothing else answers in its shape", async () => {
  const { may } = await anna.call("me.get", {}), wrong: string[] = []
  let read = 0
  for (const name of may as Name[]) {
    const { effect, in: input, gives } = operation(name), needs = input.required ?? []
    if (effect !== "reads" || gives !== "data" || !needs.every(field => field === "project") || name === "events.wait" || name === "factory.doctor") continue
    try { await sure(name, (needs.length ? { project } : {}) as never); read++ } catch (error) { wrong.push(String((error as Error).message).slice(0, 400)) }
  }
  expect(read).toBeGreaterThan(40)
  // A project whose engine is a stand-in cannot answer everything. What is refused is refused in words, and nothing breaks.
  expect(wrong.filter(says => !/not-now|not-built|not-found|engine-silent|refused|The engine did not understand/.test(says))).toEqual([])
}, 60_000)
test("an outside agent is let in, works with its own name, and is shut out with its person", async () => {
  const { days: _, ...first } = (await import("../contract")).FIRST_GRANT
  const { token, program } = await sure("programs.create", { kind: "claude-code", grant: { ...first, may: [...first.may], ends: Date.now() + 86_400_000 } } as never), agent = clientOf({ kind: "program", token: token! })
  expect((await agent.call("projects.list", {})).items.map(item => item.id)).toEqual([project])
  await agent.call("work.pause", { project })
  const { items } = await anna.call("records.list", { limit: 50 }), line = items.find(item => item.operation === "work.pause")!
  expect(line).toMatchObject({ by: { kind: "program", id: program.id }, ok: true })
  // What a program holds opens nothing but the calls.
  for (const path of ["/api/events", "/api/workstreams"]) for (const [who, status] of [[token!, 401], [me.token, 200]] as const) { const answer = await fetch(`${it.service.url}${path}`, { headers: { authorization: `Bearer ${who}` } }); expect([path, answer.status]).toEqual([path, status]); await answer.body?.cancel() }
  expect((await anna.call("programs.stop", { program: program.id })).state).toBe("off")
  expect(await agent.any("projects.list", {})).toMatchObject({ got: "problem", problem: { code: "signed-out" } })
}, 30_000)
test("the service ends and starts again, and everything is still there", async () => {
  const { mark } = await anna.call("records.list", { limit: 1 })
  await it.again()
  expect((await anna.call("projects.list", {})).items.map(item => item.id)).toEqual([project])
  expect((await anna.call("programs.list", {})).items).toHaveLength(1)
  expect((await anna.any("events.since", { mark: mark! })).got).toBe("data")
}, 60_000)
test("a program does not reach the Orchestrator, and a program with one project hears nothing of another", async () => {
  // A model that says one line, and is asked over the same door as a real one.
  const home = tempDir(), script = scriptedProvider(async actor => { await actor.tools(); actor.say("Two agents work.") }, systemClock()), { orchestrator: _, ...config } = loadConfig({ DAYCHAIN_HOME: home })
  const other = harness({ home, port: freePort(), createApi: undefined, config: config as never, harnesses: [{ ...script, id: "claude" }] })
  try {
    await other.service.up
    const file = join(other.root, "here.token")
    other.service.people.signInHere(file, "on")
    const line = { where: "the service", fetch: (path: string, init: RequestInit) => fetch(`${other.service.url}${path}`, init), close() {} }, ben = makeClient(line, { kind: "person", token: readFileSync(file, "utf8").trim() })
    await ben.call("proofs.add", { kind: "word", name: "My word", answer: WORD })
    const garden = await shop(other, ben), tea = await shop(other, ben, "Marmalade tea"), MARK = /marmalade/i
    const yes = async (ask: Output<"asks.get">): Promise<unknown> => (await ben.call("asks.settle", { ask: ask.code, seen: ask.seen, yes: true, proof: { kind: "word", answer: WORD } })).result, { days: _, ...first } = (await import("../contract")).FIRST_GRANT
    const agentWith = async (projects: string[] | null): Promise<Client> => { const asked = await ben.any("programs.create", { kind: "codex", grant: { ...first, may: ["run"], role: "owner", projects, limits: { ...first.limits, callsPerMinute: 6_000 }, ends: Date.now() + 86_400_000 } }); if (asked.got !== "ask") throw new Error(JSON.stringify(asked)); return makeClient(line, { kind: "program", token: (await yes(asked.ask) as { token: string }).token }) }
    const agent = await agentWith([garden]), wide = await agentWith(null)
    const chat = await ben.call("chats.create", { project: tea }), said = await ben.call("chats.send", { chat: chat.id, text: "What does the marmalade do now?" })
    expect(await ben.call("events.wait", { of: chat.id, seconds: 10 })).toMatchObject({ reached: true, state: "done", words: expect.stringContaining("Two agents work.") })
    const kept = new Database(join(home, "service.db"))
    kept.query("INSERT INTO talk_card(id, message, kind, title, detail, state, note, action) VALUES('p_1', ?, 'pause', 'Pause the marmalade', 'It costs too much.', 'open', '', '{\"kind\":\"pause\"}')").run(said.reply.id)
    kept.close()
    const { seen } = (await ben.call("proposals.list", {})).items[0]!, code = async (client: Client, name: Name, input: unknown): Promise<string> => { const answer = await client.any(name, input); return answer.got === "problem" ? answer.problem.code : answer.got }

    // The Orchestrator would answer it with everything that its person may do.
    for (const client of [agent, wide]) for (const [name, input] of [["chats.send", { chat: chat.id, text: "Pause everything." }], ["chats.queue", { chat: chat.id, messages: [] }], ["proposals.confirm", { proposal: "p_1", seen }]] as const) expect([name, await code(client, name, input)]).toEqual([name, "person-only"])
    // One of another project is not there, in the words for one that nobody has.
    for (const [name, input] of [["chats.get", {}], ["chats.export", {}], ["chats.stop", {}], ["chats.change", { title: "Mine" }], ["chats.remove", {}], ["chats.branch", { message: said.asked.id }]] as const) for (const id of [chat.id, "none"]) expect([name, id, await code(agent, name, { chat: id, ...input })]).toEqual([name, id, "not-found"])
    expect(await code(agent, "proposals.dismiss", { proposal: "p_1", seen })).toBe("not-found")
    // Its own it changes and deletes. That of a person only with their yes.
    const own = await agent.call("chats.create", { project: garden })
    expect((await agent.call("chats.list", {})).items.map(item => item.id)).toEqual([own.id])
    await ben.call("chats.change", { chat: chat.id, title: "Is the marmalade ready?" })
    const titled = async (client: Client, find: string): Promise<string[]> => (await client.call("chats.list", { find })).items.map(item => item.id)
    expect([await titled(ben, "READY marmalade"), await titled(ben, "nothing like it"), await titled(agent, "marmalade")]).toEqual([[chat.id], [], []])
    expect([await code(agent, "chats.change", { chat: own.id, title: "Notes" }), await code(agent, "chats.remove", { chat: own.id })]).toEqual(["data", "data"])
    expect([await code(wide, "chats.get", { chat: chat.id }), await code(wide, "chats.change", { chat: chat.id, title: "Mine" }), await code(wide, "chats.remove", { chat: chat.id })]).toEqual(["data", "ask", "ask"])
    for (const ask of (await wide.call("asks.list", {})).items) await wide.call("asks.withdraw", { ask: ask.id })

    // Every question that can be asked, with what a stranger could guess, and never a word of the other project.
    const heard: string[] = []
    let asked = 0
    for (const [name, op] of all) {
      if (op.at !== "service" || op.effect !== "reads" || !isBuilt(op) || op.gives === "stream" || ["events.wait", "calls.read"].includes(name)) continue
      const { properties = {}, required = [] } = op.in, example = op.example as Record<string, unknown>, least = Object.fromEntries(required.map(field => [field, field === "project" ? garden : example[field]])), of = { chat: chat.id, goal: "G1", program: "codex-ben" }
      for (const input of [least, ...(properties.project ? [{ ...least, project: tea }] : []), ...Object.entries(of).filter(([field]) => properties[field]).map(([field, id]) => ({ ...least, [field]: id }))]) {
        const answer = await agent.any(name, input)
        asked++
        if ("body" in answer && answer.got === "file") { if (name !== "operations.export" && MARK.test(await new Response(answer.body as ReadableStream).text())) heard.push(`${name} ${JSON.stringify(input)}: its file`); continue }
        const { body: __, ...rest } = answer as { body?: unknown }, text = JSON.stringify(rest), at = text.search(MARK)
        if (at >= 0) heard.push(`${name} ${JSON.stringify(input)}: …${text.slice(Math.max(0, at - 120), at + 60)}`)
      }
    }
    expect(asked).toBeGreaterThan(80)
    expect(heard).toEqual([])
    // What nobody named is not named in a refusal either, and with several projects it hears which ones are its own.
    for (const name of ["approvals.withdraw", "parts.eject"] as const) { const answer = await agent.any(name, { ...(operation(name).example as object), project: undefined }); expect([name, MARK.test(JSON.stringify(answer))]).toEqual([name, false]) }

    // A person's yes still does what the card says.
    const paused = (): boolean => other.said(tea).some(({ action }) => JSON.stringify(action ?? null).includes("pause"))
    const confirm = await ben.any("proposals.confirm", { proposal: "p_1", seen })
    expect(paused()).toBe(false)
    if (confirm.got !== "ask") throw new Error(JSON.stringify(confirm))
    expect(await yes(confirm.ask)).toMatchObject({ state: "confirmed" })
    for (const end = Date.now() + 5_000; !paused();) { if (Date.now() > end) throw new Error("It was not paused."); await Bun.sleep(25) }
  } finally { await other.service.stop() }
}, 60_000)
