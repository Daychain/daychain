// The whole service, started the way main.ts starts it: the demo engine on a clock the test moves,
// the real sync, narrator, policy, chat and routes on a free port, and a made-up harness in place of a model.

import { afterAll, beforeAll, expect, test } from "bun:test"
import { join } from "node:path"
import { scriptedProvider } from "../../engine/src/harness/scripted"
import { systemClock } from "../../engine/src/tools/clock"
import { createToken } from "../src/auth"
import { loadConfig } from "../src/config"
import type { AuditEntry, ChatMessage, Live, Overview, Task, Workstream } from "../src/protocol"
import { startService, type Service } from "../src/service"
import { removeTempDirs, tempDir, testClock } from "./helpers"

const MINUTE = 60_000
const clock = testClock()
let service: Service
let owner = ""
let viewer = ""
/** What the made-up model does in its next turn. */
let plan: "look" | "pause" | "resume" = "look"
/** The key and address of the last turn's tools, to try them again once the turn is over. */
let lastTurn = { url: "", token: "" }

// Stands in for a model: it uses the real tools of the service over real HTTP, and says a few words.
const harness = scriptedProvider(async actor => {
  lastTurn = actor.spec.tools
  actor.usage({ cost: 0.02 })
  if (plan === "look") {
    const { text } = await actor.call("status")
    actor.say("One thing waits on you. ")
    return actor.say(text.includes("promise") ? "It is about a promise to customers." : "I could not read what it is.")
  }
  const { text } = await actor.call("change", { call: `work.${plan}`, input: plan === "resume" ? { lifts: ["person"] } : {} })
  actor.say(text.includes("card") ? "A yes would let it go on." : "It is paused.")
}, systemClock())

beforeAll(() => {
  // The example is only there when somebody asks for it.
  const config = { ...loadConfig({ DAYCHAIN_HOME: tempDir() }), demo: true }
  service = startService({ config, vault: false, port: 0, bind: "127.0.0.1", appDir: join(config.home, "no-app"), version: "9.9.9", now: clock.now, models: { picks: [{ harness: "scripted", model: "made-up-1", effort: "" }], harnesses: [harness] }, syncEveryMs: 20 })
  owner = createToken(service.store, { label: "Laptop", role: "owner", user: "olive" }, clock.now()).token
  viewer = createToken(service.store, { label: "Wall screen", role: "viewer", user: "vic" }, clock.now()).token
})
afterAll(async () => {
  await service.stop()
  removeTempDirs()
})

async function call(method: string, path: string, token: string | null = owner, body?: unknown): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = {}
  if (token) headers.authorization = `Bearer ${token}`
  if (method !== "GET") headers["content-type"] = "application/json"
  const res = await fetch(service.url + path, { method, headers, body: method === "GET" ? undefined : JSON.stringify(body ?? {}) })
  return { status: res.status, body: await res.json().catch(() => null) }
}

/** Waits until `check` gives something, for at most five seconds. */
async function until<T>(check: () => T | undefined | null | false | Promise<T | undefined | null | false>): Promise<T> {
  for (let i = 0; i < 500; i++) {
    const found = await check()
    if (found) return found
    await Bun.sleep(10)
  }
  throw new Error("It did not happen within five seconds.")
}

/** Opens the event stream and keeps every event it delivers. */
async function listen() {
  const abort = new AbortController()
  const res = await fetch(`${service.url}/api/events`, { headers: { authorization: `Bearer ${owner}` }, signal: abort.signal })
  const events: Live[] = []
  const read = async () => {
    const decoder = new TextDecoder()
    let buffer = ""
    for await (const chunk of res.body!) {
      buffer += decoder.decode(chunk, { stream: true })
      for (let cut = buffer.indexOf("\n\n"); cut >= 0; cut = buffer.indexOf("\n\n")) {
        const data = /^data: (.*)$/m.exec(buffer.slice(0, cut))?.[1]
        buffer = buffer.slice(cut + 2)
        if (data) events.push(JSON.parse(data))
      }
    }
  }
  read().catch(() => {})
  await until(() => events.length > 0)
  return { events, close: () => abort.abort() }
}

test("the first sync has read the demo project", async () => {
  const workstreams = await until(async () => {
    const list = (await call("GET", "/api/workstreams")).body as Workstream[]
    return list.length && Object.values(list[0]!.counts).reduce((a, b) => a + b, 0) === 40 ? list : null
  })
  expect(workstreams[0]).toMatchObject({ id: "demo", name: "Example", engine: "fixture", state: "running", waiting: 1 })
})

test("nothing but health answers without a token, and a viewer only reads", async () => {
  expect((await call("GET", "/api/health", null)).body).toEqual({ ok: true, version: "9.9.9", protocol: 1 })
  expect((await call("GET", "/api/workstreams", null)).status).toBe(401)
  expect((await call("GET", "/api/me", "A".repeat(43))).status).toBe(401)
  expect((await call("GET", "/api/me")).body.user).toEqual({ id: "olive", name: "olive", role: "owner" })
  expect((await call("GET", "/api/workstreams", viewer)).status).toBe(200)
  expect((await call("POST", "/api/chat/sessions", viewer, { workstream: "demo" })).status).toBe(403)
  expect((await call("GET", "/api/audit", viewer)).status).toBe(403)
})

test("the snapshot routes show tasks, agents, real messages and the one thing that waits on a person", async () => {
  const overview = (await call("GET", "/api/workstreams/demo")).body as Overview
  expect(overview.agents.length).toBe(13)
  // Only the question about a promise to customers waits on a person: not the sign-off, not the stuck task.
  expect(overview.attention.map(a => [a.kind, a.class, a.task])).toEqual([["question", "promise", null]])
  expect(overview.decided.length).toBeGreaterThan(0)
  expect(overview.decided.every(d => d.by !== "system")).toBe(true)

  const tasks = (await call("GET", "/api/workstreams/demo/tasks")).body as Task[]
  expect(tasks.length).toBe(40)
  const review = tasks.find(t => t.status === "in_review")!
  expect(review).toMatchObject({ stage: "sign-off", waiting: false })
  expect(tasks.find(t => t.id === "T1-04.3")).toMatchObject({ status: "in_progress", stage: "blocked", waiting: false })

  const detail = (await call("GET", `/api/workstreams/demo/tasks/${review.id}`)).body
  expect(detail.task.id).toBe(review.id)
  expect(detail.attempts.length).toBeGreaterThan(0)
  expect((await call("GET", `/api/workstreams/demo/tasks/${review.id}/patch`)).body.patch).toContain("diff --git")
  expect((await call("GET", "/api/workstreams/demo/tasks/T9-99")).status).toBe(404)

  const findings = (await call("GET", "/api/workstreams/demo/messages?channel=reviews&limit=200")).body
  expect(findings.items.length).toBeGreaterThan(10)
  // A finding is said by the reviewer's seat, never by the system.
  expect(findings.items.every((m: { kind: string; author: string }) => m.kind === "finding" && m.author.startsWith("reviewer-"))).toBe(true)
  expect((await call("GET", "/api/workstreams/demo/spend")).body.roles.length).toBeGreaterThan(0)
})

test("the stream delivers task changes as the engine moves on", async () => {
  const stream = await listen()
  expect(stream.events[0]).toMatchObject({ type: "hello", protocol: 1 })
  const before = ((await call("GET", "/api/workstreams/demo/tasks")).body as Task[]).filter(t => t.status === "done").length

  clock.advance(10 * MINUTE)
  const changed = await until(() => stream.events.find((e): e is Extract<Live, { type: "tasks" }> => e.type === "tasks" && e.tasks.some(t => t.status === "done")))
  expect(changed.workstream).toBe("demo")
  expect(changed.tasks.find(t => t.status === "done")!.reason).toMatch(/^Merged as [0-9a-f]{8}$/)
  // The same pass also tells who is working now and what was said.
  await until(() => stream.events.some(e => e.type === "agents") && stream.events.some(e => e.type === "messages"))
  const after = ((await call("GET", "/api/workstreams/demo/tasks")).body as Task[]).filter(t => t.status === "done").length
  expect(after).toBeGreaterThan(before)
  stream.close()
})

test("a chat turn streams its answer, shows its tool step and is stored", async () => {
  const stream = await listen()
  plan = "look"
  // A program that follows the events of the factory hears that there is an answer, and not what is in it.
  const follow = new AbortController(), followed: string[] = [], told = await fetch(`${service.url}/api/v1/events`, { headers: { authorization: `Bearer ${owner}`, accept: "text/event-stream" }, signal: follow.signal })
  void (async () => { try { for await (const part of told.body!) followed.push(new TextDecoder().decode(part)) } catch {} })()
  const session = (await call("POST", "/api/chat/sessions", owner, { workstream: "demo" })).body
  const sent = await call("POST", `/api/chat/sessions/${session.id}/messages`, owner, { text: "What needs me right now?" });
  expect(sent.status).toBe(200)
  expect(sent.body.user).toMatchObject({ role: "user", author: "olive", body: "What needs me right now?", state: "done" })
  expect(sent.body.reply).toMatchObject({ role: "orchestrator", state: "streaming", body: "" })

  const reply: ChatMessage = sent.body.reply
  const final = await until(() => stream.events.find((e): e is Extract<Live, { type: "chat" }> => e.type === "chat" && e.message.id === reply.id && e.message.state !== "streaming"))
  expect(final.message).toMatchObject({
    state: "done",
    body: "One thing waits on you. It is about a promise to customers.",
    steps: [{ tool: "projects.status", input: '{"project":"demo"}', done: true, error: false }],
    proposals: [],
    cost: 0.02,
    model: "scripted/made-up-1",
  })
  const pieces = stream.events.filter((e): e is Extract<Live, { type: "chat.delta" }> => e.type === "chat.delta" && e.message === reply.id)
  expect(pieces.map(p => p.text)).toEqual(["One thing waits on you. ", "It is about a promise to customers."])

  const stored = (await call("GET", `/api/chat/sessions/${session.id}/messages`)).body as ChatMessage[]
  expect(stored.map(m => m.role)).toEqual(["user", "orchestrator"])
  expect(stored[1]).toEqual(final.message)
  await until(() => followed.join("").includes("chat.answered"))
  expect(followed.join("")).toContain('Quin has answered in \\"What needs me right now?\\".')
  expect(followed.join("")).not.toContain("a promise to customers.")
  follow.abort()
  expect((await call("GET", "/api/chat/sessions?workstream=demo")).body[0]).toMatchObject({ id: session.id, title: "What needs me right now?" })

  // The turn is over, so its token opens nothing any more.
  const late = await fetch(lastTurn.url, { method: "POST", headers: { authorization: `Bearer ${lastTurn.token}`, "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) })
  expect(late.status).toBe(401)
  stream.close()
})

test("where agents have spoken every change is a card until somebody who may says yes, and the log says who did what", async () => {
  const stream = await listen(), state = async () => ((await call("GET", "/api/workstreams")).body as Workstream[])[0]!.state
  const session = (await call("POST", "/api/chat/sessions", owner, { workstream: "demo" })).body
  const ask = async (text: string): Promise<ChatMessage> => {
    const sent = await call("POST", `/api/chat/sessions/${session.id}/messages`, owner, { text })
    return (await until(() => stream.events.find((e): e is Extract<Live, { type: "chat" }> => e.type === "chat" && e.message.id === sent.body.reply.id && e.message.state !== "streaming"))).message
  }
  plan = "pause"
  // The picture it is given holds what an agent asked. Alone with the person it would have paused at once; orchestrator.test.ts shows that.
  const held = await ask("Hold everything for a moment")
  expect(held).toMatchObject({ state: "done", proposals: [{ kind: "pause", state: "open" }], steps: [{ tool: "work.pause", input: '{"project":"demo"}', done: true, error: false }] })
  expect(await state()).toBe("running")
  expect((await call("POST", `/api/proposals/${held.proposals[0]!.id}/confirm`)).body).toMatchObject({ state: "confirmed", note: expect.stringContaining("olive said yes.") })
  expect((await until(() => stream.events.find((e): e is Extract<Live, { type: "workstream" }> => e.type === "workstream" && e.workstream.state === "paused"))).workstream.id).toBe("demo")
  expect(await state()).toBe("paused")
  // A pause a person asked for is not something that waits on a person.
  expect(((await call("GET", "/api/workstreams/demo/attention?open=1")).body as { kind: string }[]).map(a => a.kind)).toEqual(["question"])

  plan = "resume"
  const answer = await ask("Go on"), card = answer.proposals[0]!
  expect(answer).toMatchObject({ state: "done", body: "A yes would let it go on.", proposals: [{ kind: "resume", detail: "", state: "open", note: "" }] })
  expect(card.title).toBe("Work goes on in \"Example\". This held it back and is lifted: Paused. No new work starts.")
  expect(await state()).toBe("paused")
  expect((await call("POST", `/api/proposals/${card.id}/confirm`, viewer)).status).toBe(403)
  const confirmed = await call("POST", `/api/proposals/${card.id}/confirm`)
  expect([confirmed.status, confirmed.body.state, confirmed.body.note]).toEqual([200, "confirmed", expect.stringContaining("olive said yes.")])
  // A sign-in alone does not show that a person is there, because every program in their account could use it. So there is one more step, once.
  const code = /daychain confirm ([A-Z0-9]{4})$/.exec(confirmed.body.note)![1]!, word = "a long sentence for this test"
  expect(await state()).toBe("paused")
  const v1 = async (path: string, body?: object) => { const got = await fetch(`${service.url}/api/v1${path}`, { method: body ? "POST" : "GET", headers: { authorization: `Bearer ${owner}`, "content-type": "application/json", "idempotency-key": crypto.randomUUID() }, ...(body ? { body: JSON.stringify(body) } : {}) }); return (await got.json()) as any }
  expect(await v1("/proofs", { kind: "word", name: "My word", answer: word })).toMatchObject({ kind: "word" })
  const asked = await v1(`/asks/${code}`)
  // api/ may say more under it, such as an input that no sentence names.
  expect(asked.does[0]).toBe(card.title)
  expect(await v1(`/asks/${code}/settle`, { ask: code, seen: asked.seen, yes: true, proof: { kind: "word", answer: word } })).toMatchObject({ state: "yes" })
  await until(async () => (await state()) === "running")
  // The card in the conversation ends with what came of it.
  await until(async () => ((await call("GET", `/api/chat/sessions/${session.id}/messages`)).body as ChatMessage[]).at(-1)!.proposals[0]!.note.includes("carried out"))
  expect((await call("POST", `/api/proposals/${card.id}/confirm`)).status).toBe(409)

  const log = (await call("GET", "/api/audit")).body as AuditEntry[]
  expect(log.map(a => [a.actor, a.via, a.action]).reverse().slice(2)).toEqual([
    ["olive", "web", "chat.session"],
    ["olive", "web", "chat.send"],
    ["orchestrator", "orchestrator", "proposal.create"],
    ["olive", "web", "work.pause"],
    ["olive", "web", "proposal.confirm"],
    ["olive", "web", "chat.send"],
    ["orchestrator", "orchestrator", "proposal.create"],
    ["olive", "web", "proposal.confirm"],
    ["olive", "web", "proofs.add"],
    ["olive", "web", "work.resume"],
    ["olive", "web", "asks.settle"],
  ])
  expect(log.find(({ action, detail }) => action === "proposal.confirm" && detail.includes("resume"))).toMatchObject({ target: card.id, detail: expect.stringContaining("resume") })
  expect(JSON.stringify(log)).not.toContain(word)
  expect(JSON.stringify(log)).not.toContain(owner)
  stream.close()
})
