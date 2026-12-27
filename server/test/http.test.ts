import { afterAll, beforeAll, expect, spyOn, test } from "bun:test"
import { DESKTOP_TOKEN_KEY } from "../src/audit"
import { createToken } from "../src/auth"
import { BODY_LIMIT } from "../src/http"
import type { Attention, Message, Role } from "../src/protocol"
import { removeTempDirs } from "./helpers"
import { startService, type Service } from "./http.harness"

let s: Service
beforeAll(async () => void (s = await startService()))
afterAll(async () => {
  await s.stop()
  removeTempDirs()
})

const ROLES: Role[] = ["viewer", "member", "owner"]
let made = 0

/** An open item in the "Waiting on you" queue, with two choices. */
function attention(task: string | null = null, about: Attention["class"] = "direction"): Attention {
  const item: Attention = {
    id: `demo:a${++made}`, workstream: "demo", kind: "question", class: about, task, title: "A promise to customers",
    body: "Keep the old price for people who already booked?",
    options: [{ id: "keep", label: "Keep the old price", detail: "Costs a little." }, { id: "raise", label: "Raise it for all", detail: "Simple." }],
    opened: s.clock.now(), resolved: null, resolvedBy: null, answer: null,
  }
  s.store.upsertAttention(item)
  return item
}

function message(kind: Message["kind"], at: number, change: Partial<Message> = {}): Message {
  const m: Message = { id: `demo:x${++made}`, workstream: "demo", thread: "T9-99.9", kind, author: "reviewer-1", to: ["worker-2"], body: `A ${kind}.`, evidence: [], at, ...change }
  s.store.upsertMessage(m)
  return m
}

// ── Reading ──────────────────────────────────────────────────────────────────

test("health needs no token and says which version answers", async () => {
  const r = await s.call("GET", "/api/health")
  expect(r.status).toBe(200)
  expect(r.body).toEqual({ ok: true, version: "9.9.9", protocol: 1 })
  expect(r.headers.get("cache-control")).toBe("no-store")
  expect(r.headers.get("content-type")).toBe("application/json; charset=utf-8")
  expect(r.headers.get("x-content-type-options")).toBe("nosniff")
})

test("me names the person and the token in use", async () => {
  const r = await s.call("GET", "/api/me", { as: "member" })
  expect(r.status).toBe(200)
  expect(r.body).toEqual({ user: { id: "mel", name: "mel", role: "member" }, token: { id: r.body.token.id, label: "mel's laptop" }, protocol: 1, version: "9.9.9" })
  expect(r.body.token.id).toMatch(/^tok_/)
})

test("workstreams, overview, tasks, task detail, patch, agents and spend have their shapes", async () => {
  const list = await s.call("GET", "/api/workstreams", { as: "viewer" })
  expect(list.status).toBe(200)
  expect(list.body.length).toBe(1)
  expect(list.body[0]).toEqual(s.store.workstream("demo")!)
  expect(Object.keys(list.body[0]).sort()).toEqual(["branch", "counts", "engine", "id", "name", "reason", "repo", "spend", "state", "synced", "waiting", "working"])

  const open = attention()
  s.store.upsertAttention({ ...attention(), resolved: s.clock.now(), resolvedBy: "olive", answer: "Keep the old price" })
  const DAY = 24 * 60 * 60 * 1000
  const decision = (id: string, at: number) => s.store.insertDecision({ id, workstream: "demo", task: "T1-01.1", class: "scope", by: "director-1", summary: "Split in two.", why: "Too large.", at })
  decision("demo:d-new", s.clock.now() - DAY)
  decision("demo:d-old", s.clock.now() - 8 * DAY)

  const overview = await s.call("GET", "/api/workstreams/demo", { as: "viewer" })
  expect(overview.status).toBe(200)
  expect(Object.keys(overview.body).sort()).toEqual(["agents", "attention", "decided", "direction", "workstream"])
  expect(overview.body.workstream).toEqual(list.body[0])
  expect(overview.body.agents).toEqual(s.store.agents("demo"))
  expect(overview.body.agents.length).toBeGreaterThan(5)
  // Only open items, and only the last seven days of decisions.
  expect(overview.body.attention.map((a: Attention) => a.id)).toEqual([open.id])
  expect(overview.body.decided.map((d: { id: string }) => d.id)).toEqual(["demo:d-new"])
  expect(overview.body.direction).toBe(s.store.workstreamExtra("demo").direction)
  expect(overview.body.direction.length).toBeGreaterThan(10)
  s.store.resolveAttention(open.id, "olive", null, s.clock.now())

  const tasks = await s.call("GET", "/api/workstreams/demo/tasks", { as: "viewer" })
  expect(tasks.body.length).toBe(40)
  expect(tasks.body).toEqual(s.store.tasks("demo"))
  expect(Object.keys(tasks.body[0]).sort()).toEqual(["agents", "blockedBy", "cost", "id", "reason", "stage", "status", "title", "tokens", "tries", "updated", "waiting", "workstream"])

  const detail = await s.call("GET", "/api/workstreams/demo/tasks/T1-01.2", { as: "viewer" })
  expect(detail.status).toBe(200)
  expect(Object.keys(detail.body).sort()).toEqual(["accept", "attempts", "commit", "goal", "hasPatch", "hasTests", "paths", "task"])
  expect(detail.body.task.id).toBe("T1-01.2")
  expect(detail.body.attempts.length).toBeGreaterThan(2)
  expect(detail.body.attempts[0].id).toBeGreaterThan(detail.body.attempts[1].id)

  const patch = await s.call("GET", "/api/workstreams/demo/tasks/T1-01.2/patch", { as: "viewer" })
  expect(patch.status).toBe(200)
  expect(patch.body).toEqual(await s.adapter.patch("T1-01.2"))
  expect(typeof patch.body.patch).toBe("string")
  expect(typeof patch.body.tests).toBe("string")

  const agents = await s.call("GET", "/api/workstreams/demo/agents", { as: "viewer" })
  expect(agents.body).toEqual(s.store.agents("demo"))
  expect(Object.keys(agents.body[0]).sort()).toEqual(["activity", "done", "harness", "id", "model", "name", "refused", "role", "since", "state", "task", "workstream"])

  const spend = await s.call("GET", "/api/workstreams/demo/spend", { as: "viewer" })
  expect(spend.status).toBe(200)
  expect(Object.keys(spend.body).sort()).toEqual(["cap", "days", "roles", "today", "total", "wasted"])
  expect(spend.body).toEqual(await s.adapter.spend())
})

test("what does not exist is a 404 with a sentence", async () => {
  for (const path of [
    "/api/workstreams/nope",
    "/api/workstreams/nope/tasks",
    "/api/workstreams/demo/tasks/T0-00.0",
    "/api/workstreams/demo/tasks/T0-00.0/patch",
    "/api/workstreams/demo/tasks/..%2F..%2Fetc%2Fpasswd/patch",
    "/api/workstreams/nope/spend",
    "/api/chat/sessions/nope/messages",
    "/api/chat/sessions?workstream=nope",
    "/api/nothing",
    "/api",
    "/api/workstreams/demo/tasks/T1-01.2/patch/more",
  ]) {
    const r = await s.call("GET", path, { as: "owner" })
    expect([path, r.status]).toEqual([path, 404])
    expect(typeof r.body.error).toBe("string")
    expect(r.headers.get("cache-control")).toBe("no-store")
  }
  expect((await s.call("GET", "/api/chat/sessions", { as: "owner" })).status).toBe(400)
  expect((await s.call("GET", "/api/workstreams/demo/tasks/%E0%A4%A", { as: "owner" })).status).toBe(400)

  const wrong = await s.call("PUT", "/api/tokens", { as: "owner" })
  expect(wrong.status).toBe(405)
  expect(wrong.headers.get("allow")).toBe("GET, POST")
  expect((await s.call("POST", "/api/health")).status).toBe(405)
})

test("messages come in pages, by thread, channel and agent", async () => {
  const t = s.clock.now() + 1000
  const finding = message("finding", t + 1)
  const decision = message("decision", t + 2, { author: "director-1", to: [] })
  const done = message("done", t + 3, { author: "worker-2", to: [] })
  const merged = message("done", t + 4, { author: "worker-2", to: [], evidence: [{ kind: "commit", ref: "abc1234" }] })
  const objection = message("objection", t + 5, { author: "worker-2", to: ["director-1"] })
  const question = message("question", t + 6, { author: "architect-1", to: ["director-1"], thread: "general" })
  const mine = [finding, decision, done, merged, objection, question]
  const ids = (r: { body: { items: Message[] } }) => r.body.items.map(m => m.id)
  const get = (query: string) => s.call("GET", `/api/workstreams/demo/messages${query}`, { as: "viewer" })

  const latest = await get("?limit=6")
  expect(latest.status).toBe(200)
  expect(Object.keys(latest.body).sort()).toEqual(["items", "more"])
  expect(latest.body).toEqual({ items: mine, more: true })
  expect(Object.keys(latest.body.items[0]).sort()).toEqual(["at", "author", "body", "evidence", "id", "kind", "thread", "to", "workstream"])

  expect(ids(await get("?thread=T9-99.9"))).toEqual(mine.slice(0, 5).map(m => m.id))
  expect((await get("?thread=T9-99.9")).body.more).toBe(false)
  expect(ids(await get("?thread=general&limit=1"))).toEqual([question.id])

  const kinds = async (channel: string) => new Set((await get(`?channel=${channel}&limit=200`)).body.items.map((m: Message) => m.kind))
  expect([...(await kinds("reviews"))]).toEqual(["finding"])
  expect([...(await kinds("decisions"))]).toEqual(["decision"])
  expect([...(await kinds("blockers"))].sort()).toEqual(["objection", "question"])
  expect(ids(await get("?channel=reviews&thread=T9-99.9"))).toEqual([finding.id])
  expect(ids(await get("?channel=decisions&thread=T9-99.9"))).toEqual([decision.id])
  // A merge is a "done" with a commit behind it.
  expect(ids(await get("?channel=merges&thread=T9-99.9"))).toEqual([merged.id])
  expect(ids(await get("?channel=blockers&limit=2"))).toEqual([objection.id, question.id])
  expect(ids(await get("?channel=all&thread=T9-99.9"))).toEqual(mine.slice(0, 5).map(m => m.id))
  expect((await get("?channel=secrets")).status).toBe(400)

  // Written by the agent or addressed to it.
  expect(ids(await get("?agent=worker-2&thread=T9-99.9"))).toEqual([finding.id, done.id, merged.id, objection.id])
  expect(ids(await get("?agent=director-1&limit=2"))).toEqual([objection.id, question.id])

  // Older pages: by the time of the oldest message at hand, or exactly by its id.
  expect(ids(await get(`?thread=T9-99.9&limit=2`))).toEqual([merged.id, objection.id])
  expect(ids(await get(`?thread=T9-99.9&limit=2&before=${merged.at}`))).toEqual([decision.id, done.id])
  expect(ids(await get(`?thread=T9-99.9&limit=2&before=${encodeURIComponent(decision.id)}`))).toEqual([finding.id])
  expect((await get(`?thread=T9-99.9&limit=2&before=${merged.at}`)).body.more).toBe(true)
  expect(ids(await get(`?before=${encodeURIComponent("demo:no-such-message")}`))).toEqual([])

  // At most 200 at a time, 50 unless asked.
  expect((await get("")).body.items.length).toBe(50)
  expect((await get("?limit=100000")).body.items.length).toBe(200)
  expect((await get("?limit=0")).body.items.length).toBe(1)
  expect((await get("?limit=ten")).status).toBe(400)
})

test("attention and decisions can be listed", async () => {
  const open = attention()
  const all = await s.call("GET", "/api/workstreams/demo/attention", { as: "viewer" })
  const onlyOpen = await s.call("GET", "/api/workstreams/demo/attention?open=1", { as: "viewer" })
  expect(all.body).toEqual(s.store.attention("demo"))
  expect(all.body.some((a: Attention) => a.resolved !== null)).toBe(true)
  expect(onlyOpen.body.map((a: Attention) => a.id)).toEqual([open.id])
  expect(Object.keys(onlyOpen.body[0]).sort()).toEqual(["answer", "body", "class", "id", "kind", "opened", "options", "resolved", "resolvedBy", "task", "title", "workstream"])
  s.store.resolveAttention(open.id, "olive", null, s.clock.now())

  const decisions = await s.call("GET", "/api/workstreams/demo/decisions", { as: "viewer" })
  expect(decisions.body.map((d: { id: string }) => d.id)).toEqual(["demo:d-new", "demo:d-old"])
  expect(Object.keys(decisions.body[0]).sort()).toEqual(["at", "by", "class", "id", "summary", "task", "why", "workstream"])
  const since = await s.call("GET", `/api/workstreams/demo/decisions?since=${s.clock.now() - 2 * 24 * 60 * 60 * 1000}`, { as: "viewer" })
  expect(since.body.map((d: { id: string }) => d.id)).toEqual(["demo:d-new"])
  expect((await s.call("GET", "/api/workstreams/demo/decisions?since=yesterday", { as: "viewer" })).status).toBe(400)
})

// ── Changing ─────────────────────────────────────────────────────────────────

test("resolving an item stores who answered what and tells every client", async () => {
  const item = attention("T1-01.2")
  const seen: unknown[] = []
  const stop = s.bus.subscribe(e => void seen.push(e.event))
  s.clock.advance(5000)
  const r = await s.call("POST", `/api/attention/${encodeURIComponent(item.id)}/resolve`, { as: "member", body: { option: "keep", answer: "Until the end of the year." } })
  stop()
  expect(r.status).toBe(200)
  expect(r.body).toEqual({ ...item, resolved: s.clock.now(), resolvedBy: "mel", answer: "Keep the old price: Until the end of the year." })
  expect(s.store.attentionItem(item.id)).toEqual(r.body)
  expect(seen).toEqual([{ type: "attention", workstream: "demo", items: [r.body] }])

  // Once only.
  const again = await s.call("POST", `/api/attention/${encodeURIComponent(item.id)}/resolve`, { as: "owner", body: { option: "raise" } })
  expect(again.status).toBe(409)
  expect(s.store.attentionItem(item.id)!.resolvedBy).toBe("mel")

  const resolve = (body: unknown, id = attention().id) => s.call("POST", `/api/attention/${encodeURIComponent(id)}/resolve`, { as: "member", body })
  expect((await resolve({ option: "keep" })).body.answer).toBe("Keep the old price")
  expect((await resolve({ answer: "  Ask me next week.  " })).body.answer).toBe("Ask me next week.")
  expect((await resolve({ option: "neither" })).status).toBe(400)
  expect((await resolve({})).status).toBe(400)
  expect((await resolve({ answer: 7 })).status).toBe(400)
  expect((await resolve({ answer: "x".repeat(4001) })).status).toBe(400)
  expect((await resolve({ option: "keep" }, "demo:missing")).status).toBe(404)

  // An item without choices can simply be acknowledged.
  const plain = attention()
  s.store.upsertAttention({ ...plain, kind: "engine", class: "operations", options: [] })
  const acknowledged = await resolve({}, plain.id)
  expect(acknowledged.status).toBe(200)
  expect(acknowledged.body).toMatchObject({ resolvedBy: "mel", answer: null })
})

test("chat goes through the Orchestrator", async () => {
  const created = await s.call("POST", "/api/chat/sessions", { as: "member", body: { workstream: "demo" } })
  expect(created.status).toBe(200)
  expect(Object.keys(created.body).sort()).toEqual(["created", "id", "title", "updated", "workstream"])
  expect(created.body).toMatchObject({ workstream: "demo", title: "Chat of mel" })
  const id = created.body.id

  const sessions = await s.call("GET", "/api/chat/sessions?workstream=demo", { as: "viewer" })
  expect(sessions.body).toContainEqual(created.body)

  const turn = await s.call("POST", `/api/chat/sessions/${id}/messages`, { as: "member", body: { text: "  What is stuck?  " } })
  expect(turn.status).toBe(200)
  expect(Object.keys(turn.body).sort()).toEqual(["reply", "user"])
  expect(turn.body.user).toMatchObject({ session: id, role: "user", author: "mel", body: "What is stuck?", state: "done" })
  expect(turn.body.reply).toMatchObject({ session: id, role: "orchestrator", state: "streaming" })
  expect(Object.keys(turn.body.reply).sort()).toEqual(["at", "author", "body", "cost", "error", "id", "model", "proposals", "role", "session", "state", "steps"])

  const messages = await s.call("GET", `/api/chat/sessions/${id}/messages`, { as: "viewer" })
  expect(messages.body).toEqual([turn.body.user, turn.body.reply])

  expect((await s.call("POST", `/api/chat/sessions/${id}/stop`, { as: "member" })).body).toEqual({ ok: true })

  expect((await s.call("POST", "/api/chat/sessions", { as: "member", body: { workstream: "nope" } })).status).toBe(404)
  expect((await s.call("POST", "/api/chat/sessions", { as: "member", body: {} })).status).toBe(400)
  expect((await s.call("POST", `/api/chat/sessions/${id}/messages`, { as: "member", body: { text: "   " } })).status).toBe(400)
  expect((await s.call("POST", "/api/chat/sessions/nope/messages", { as: "member", body: { text: "Hello" } })).status).toBe(404)
  expect((await s.call("POST", "/api/chat/sessions/nope/stop", { as: "member" })).status).toBe(404)
})

test("a refusal of the Orchestrator keeps its status and sentence, any other failure is a plain 500", async () => {
  const id = (await s.call("POST", "/api/chat/sessions", { as: "member", body: { workstream: "demo" } })).body.id
  const send = s.orchestrator.send
  const said: unknown[][] = []
  const log = console.error
  console.error = (...args: unknown[]) => void said.push(args)
  try {
    s.orchestrator.send = () => {
      throw Object.assign(new Error("The Orchestrator is still answering. Wait for it to finish, or stop it first."), { status: 409 })
    }
    const busy = await s.call("POST", `/api/chat/sessions/${id}/messages`, { as: "member", body: { text: "Hello" } })
    expect(busy.status).toBe(409)
    expect(busy.body).toEqual({ error: "The Orchestrator is still answering. Wait for it to finish, or stop it first." })
    expect(said).toEqual([])

    s.orchestrator.send = () => {
      throw Object.assign(new Error("database is locked at /some/private/path"), { status: 200 })
    }
    const audits = s.store.auditLog({ limit: 500 }).length
    const broken = await s.call("POST", `/api/chat/sessions/${id}/messages`, { as: "member", body: { text: "Hello" } })
    expect(broken.status).toBe(500)
    expect(broken.body).toEqual({ error: "Something went wrong in the service." })
    expect(s.store.auditLog({ limit: 500 }).length).toBe(audits)
    // The cause goes to the service log, not to the client.
    expect(said).toEqual([[`POST /api/chat/sessions/${id}/messages failed: database is locked at /some/private/path`]])
  } finally {
    s.orchestrator.send = send
    console.error = log
  }
})

test("an owner confirms or dismisses a proposal, once", async () => {
  const session = (await s.call("POST", "/api/chat/sessions", { as: "owner", body: { workstream: "demo" } })).body.id
  const first = s.orchestrator.propose(session)
  const confirmed = await s.call("POST", `/api/proposals/${first.id}/confirm`, { as: "owner" })
  expect(confirmed.status).toBe(200)
  expect(confirmed.body).toEqual({ ...first, state: "confirmed", note: "by olive" })
  expect((await s.call("POST", `/api/proposals/${first.id}/confirm`, { as: "owner" })).status).toBe(409)
  expect((await s.call("POST", `/api/proposals/${first.id}/dismiss`, { as: "owner" })).status).toBe(409)

  const second = s.orchestrator.propose(session)
  const dismissed = await s.call("POST", `/api/proposals/${second.id}/dismiss`, { as: "owner" })
  expect(dismissed.body).toEqual({ ...second, state: "dismissed", note: "by olive" })
  expect((await s.call("POST", "/api/proposals/nope/confirm", { as: "owner" })).status).toBe(404)
})

test("an owner makes, lists and revokes tokens", async () => {
  const made = await s.call("POST", "/api/tokens", { as: "owner", body: { label: "Ada's phone", role: "viewer", user: "ada" } })
  expect(made.status).toBe(200)
  expect(Object.keys(made.body).sort()).toEqual(["info", "token"])
  expect(made.body.token).toMatch(/^[A-Za-z0-9_-]{43}$/)
  expect(made.body.info).toEqual({ id: made.body.info.id, label: "Ada's phone", role: "viewer", user: "ada", created: s.clock.now(), used: null, revoked: false })
  expect((await s.call("GET", "/api/me", { token: made.body.token })).body.user).toEqual({ id: "ada", name: "ada", role: "viewer" })

  // Without a user, the token belongs to the person who made it.
  const own = await s.call("POST", "/api/tokens", { as: "owner", body: { label: "Tablet", role: "member" } })
  expect(own.body.info).toMatchObject({ user: "olive", role: "member" })

  const list = await s.call("GET", "/api/tokens", { as: "owner" })
  expect(list.body).toEqual(s.store.tokens())
  expect(list.body.map((t: { id: string }) => t.id)).toContain(made.body.info.id)
  expect(list.text).not.toContain(made.body.token)
  expect(list.text).not.toContain("hash")

  const revoked = await s.call("DELETE", `/api/tokens/${made.body.info.id}`, { as: "owner" })
  expect(revoked.status).toBe(200)
  expect(revoked.body).toEqual({ ok: true })
  expect((await s.call("GET", "/api/me", { token: made.body.token })).status).toBe(401)
  expect((await s.call("DELETE", `/api/tokens/${made.body.info.id}`, { as: "owner" })).status).toBe(404)
  expect((await s.call("DELETE", "/api/tokens/tok_nope", { as: "owner" })).status).toBe(404)

  expect((await s.call("POST", "/api/tokens", { as: "owner", body: { label: "x", role: "admin" } })).status).toBe(400)
  expect((await s.call("POST", "/api/tokens", { as: "owner", body: { role: "viewer" } })).status).toBe(400)
  expect((await s.call("POST", "/api/tokens", { as: "owner", body: { label: "x".repeat(61), role: "viewer" } })).status).toBe(400)
  expect((await s.call("POST", "/api/tokens", { as: "owner", body: { label: "x", role: "viewer", user: "" } })).status).toBe(400)
})

// ── Access ───────────────────────────────────────────────────────────────────

test("without a valid token there is nothing but health", async () => {
  const stranger = "A".repeat(43)
  const revoked = s.mint("owner", "gone")
  s.store.revokeToken(revoked.info.id)
  const paths = ["/api/me", "/api/events", "/api/workstreams", "/api/workstreams/demo", "/api/workstreams/demo/tasks", "/api/workstreams/demo/messages", "/api/tokens", "/api/audit", "/api/chat/sessions?workstream=demo"]
  for (const path of paths) {
    for (const [why, o] of [
      ["no token", {}],
      ["an unknown token", { token: stranger }],
      ["a revoked token", { token: revoked.token }],
      ["a malformed header", { headers: { authorization: s.tokens.owner } }],
      ["basic instead of bearer", { headers: { authorization: `Basic ${s.tokens.owner}` } }],
    ] as const) {
      const r = await s.call("GET", path, o)
      expect([path, why, r.status]).toEqual([path, why, 401])
      expect(r.headers.get("www-authenticate")).toBe("Bearer")
      expect(typeof r.body.error).toBe("string")
    }
    // A token in the address is never read.
    const sep = path.includes("?") ? "&" : "?"
    expect((await s.call("GET", `${path}${sep}token=${s.tokens.owner}&access_token=${s.tokens.owner}`)).status).toBe(401)
  }
  expect((await s.call("POST", "/api/tokens", { body: { label: "x", role: "owner" } })).status).toBe(401)
  expect((await s.call("POST", "/api/pair/start", { token: stranger })).status).toBe(401)
  expect((await s.call("DELETE", `/api/tokens/${revoked.info.id}`, { token: revoked.token })).status).toBe(401)
})

test("a member answers questions of direction, and a promise to customers waits for an owner", async () => {
  const item = attention(null, "promise"), path = `/api/attention/${encodeURIComponent(item.id)}/resolve`, body = { option: "keep" }
  const refused = await s.call("POST", path, { as: "member", body })
  expect([refused.status, refused.body.error]).toEqual([403, "This waits for an owner."])
  expect(s.store.attentionItem(item.id)!.resolved).toBeNull()
  expect((await s.call("POST", path, { as: "owner", body })).body).toMatchObject({ resolvedBy: "olive", answer: "Keep the old price" })
})

test("every route asks for its role: viewers read, members chat and answer, owners manage", async () => {
  const session = (await s.call("POST", "/api/chat/sessions", { as: "owner", body: { workstream: "demo" } })).body.id as string
  // Each entry makes what it needs anew, so one role's call cannot use up another's.
  const mutating: { needs: Role; method: string; path: () => string; body?: unknown }[] = [
    { needs: "member", method: "POST", path: () => `/api/attention/${encodeURIComponent(attention().id)}/resolve`, body: { option: "keep" } },
    { needs: "member", method: "POST", path: () => "/api/chat/sessions", body: { workstream: "demo" } },
    { needs: "member", method: "POST", path: () => `/api/chat/sessions/${session}/messages`, body: { text: "Hello" } },
    { needs: "member", method: "POST", path: () => `/api/chat/sessions/${session}/stop` },
    { needs: "owner", method: "POST", path: () => `/api/proposals/${s.orchestrator.propose(session).id}/confirm` },
    { needs: "owner", method: "POST", path: () => `/api/proposals/${s.orchestrator.propose(session).id}/dismiss` },
    { needs: "owner", method: "POST", path: () => "/api/tokens", body: { label: "Spare", role: "viewer" } },
    { needs: "owner", method: "DELETE", path: () => `/api/tokens/${s.mint("viewer", "temp").info.id}` },
    { needs: "owner", method: "POST", path: () => "/api/pair/start" },
  ]
  const rank = (role: Role) => ROLES.indexOf(role)
  for (const route of mutating) {
    for (const role of ROLES) {
      const path = route.path()
      const audits = s.store.auditLog({ limit: 500 }).length
      const r = await s.call(route.method, path, { as: role, body: route.body })
      const allowed = rank(role) >= rank(route.needs)
      expect([route.method, path, role, r.status]).toEqual([route.method, path, role, allowed ? 200 : 403])
      if (!allowed) expect(r.body.error).toBe(`This needs the ${route.needs} role. Your token has the ${role} role.`)
      // A refused change leaves nothing behind, an accepted one leaves exactly one line.
      expect(s.store.auditLog({ limit: 500 }).length).toBe(audits + (allowed ? 1 : 0))
    }
  }

  const reading: [Role, string][] = [
    ["viewer", "/api/me"],
    ["viewer", "/api/workstreams"],
    ["viewer", "/api/workstreams/demo"],
    ["viewer", "/api/workstreams/demo/tasks"],
    ["viewer", "/api/workstreams/demo/tasks/T1-01.2"],
    ["viewer", "/api/workstreams/demo/tasks/T1-01.2/patch"],
    ["viewer", "/api/workstreams/demo/agents"],
    ["viewer", "/api/workstreams/demo/messages"],
    ["viewer", "/api/workstreams/demo/attention"],
    ["viewer", "/api/workstreams/demo/decisions"],
    ["viewer", "/api/workstreams/demo/spend"],
    ["viewer", "/api/chat/sessions?workstream=demo"],
    ["viewer", `/api/chat/sessions/${session}/messages`],
    ["owner", "/api/tokens"],
    ["owner", "/api/audit"],
  ]
  for (const [needs, path] of reading)
    for (const role of ROLES) {
      const r = await s.call("GET", path, { as: role })
      expect([path, role, r.status]).toEqual([path, role, rank(role) >= rank(needs) ? 200 : 403])
    }
})

test("only names on the list are answered", async () => {
  const get = (host: string | null, path = "/api/health") => s.raw(`GET ${path} HTTP/1.1\r\n${host === null ? "" : `Host: ${host}\r\n`}Connection: close\r\n\r\n`)
  for (const host of [`127.0.0.1:${s.port}`, "127.0.0.1", `localhost:${s.port}`, "LOCALHOST", `[::1]:${s.port}`]) expect([host, (await get(host)).status]).toEqual([host, 200])
  // A port that cannot exist is refused like any other wrong name: no failure inside the service, and no line in its log.
  const logged = spyOn(console, "error")
  for (const host of ["evil.example", `evil.example:${s.port}`, "127.0.0.1.evil.example", "localhost.evil.example", "127.0.0.1@evil.example", "10.0.0.5", "[::2]", "", "127.0.0.1:99999999", "127.0.0.1:99999", "localhost:65536", "[::1]:70000"]) {
    const r = await get(host)
    expect([host, r.status]).toEqual([host, 403])
    expect(r.body).toContain('"error"')
  }
  expect((await get("127.0.0.1:65535")).status).toBe(200)
  expect(logged).not.toHaveBeenCalled()
  logged.mockRestore()
  // The same holds for the app's files and for requests that carry a good token.
  expect((await get("evil.example", "/")).status).toBe(403)
  expect((await s.raw(`GET /api/workstreams HTTP/1.1\r\nHost: evil.example\r\nAuthorization: Bearer ${s.tokens.owner}\r\nConnection: close\r\n\r\n`)).status).toBe(403)

  const named = await startService({ hosts: ["desk.example.net"] })
  const there = (host: string) => named.raw(`GET /api/health HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`)
  expect((await there("desk.example.net")).status).toBe(200)
  expect((await there("Desk.Example.net:443")).status).toBe(200)
  expect((await there("other.example.net")).status).toBe(403)
  await named.stop()
})

test("a change that comes from another site is refused, and no site is given leave to ask", async () => {
  const start = (origin: string) => s.call("POST", "/api/pair/start", { as: "owner", headers: { origin } })
  expect((await start(s.base)).status).toBe(200)
  for (const origin of ["http://evil.example", `http://evil.example:${s.port}`, `http://127.0.0.1:${s.port + 1}`, "http://localhost", "null", "not a url"]) {
    const r = await start(origin)
    expect([origin, r.status]).toEqual([origin, 403])
    expect(r.body.error).toBe("This request comes from another site.")
  }
  expect((await s.call("POST", "/api/pair/claim", { body: { code: "ABCDEFGH", label: "x" }, headers: { origin: "http://evil.example" } })).status).toBe(403)

  // No CORS headers anywhere, also not on the question a browser asks first.
  const answers = [
    await s.call("OPTIONS", "/api/tokens", { type: null, headers: { origin: "http://evil.example", "access-control-request-method": "POST", "access-control-request-headers": "authorization, content-type" } }),
    await s.call("GET", "/api/workstreams", { as: "viewer", headers: { origin: "http://evil.example" } }),
    await s.call("GET", "/api/health", { headers: { origin: "http://evil.example" } }),
    await start(s.base),
  ]
  expect(answers[0]!.status).toBe(405)
  for (const r of answers) for (const [name] of r.headers) expect(name.toLowerCase()).not.toStartWith("access-control-")
})

test("changes are taken only as JSON", async () => {
  const before = s.store.tokens().length
  for (const type of ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x", "application/jsonp", "text/json", null]) {
    const r = await s.call("POST", "/api/tokens", { as: "owner", type, body: JSON.stringify({ label: "Form", role: "owner" }) })
    expect([type, r.status]).toEqual([type, 415])
  }
  expect((await s.call("DELETE", `/api/tokens/${s.mint("viewer").info.id}`, { as: "owner", type: null })).status).toBe(415)
  expect((await s.call("POST", "/api/pair/claim", { type: "application/x-www-form-urlencoded", body: "code=ABCDEFGH&label=x" })).status).toBe(415)
  expect(s.store.tokens().length).toBe(before + 1)

  expect((await s.call("POST", "/api/tokens", { as: "owner", type: "Application/JSON; charset=utf-8", body: { label: "Fine", role: "viewer" } })).status).toBe(200)
  for (const body of ["{", "[]", '"text"', "7", "null"]) {
    const r = await s.call("POST", "/api/tokens", { as: "owner", body })
    expect([body, r.status]).toEqual([body, 400])
  }
})

test("a body over 256 KB is refused", async () => {
  expect(BODY_LIMIT).toBe(256 * 1024)
  const session = (await s.call("POST", "/api/chat/sessions", { as: "member", body: { workstream: "demo" } })).body.id
  const send = (bytes: number) => s.call("POST", `/api/chat/sessions/${session}/messages`, { as: "member", body: JSON.stringify({ text: "Hi", pad: "x".repeat(bytes) }) })
  const count = () => s.store.chatMessages(session).length

  expect((await send(BODY_LIMIT - 100)).status).toBe(200)
  expect(count()).toBe(2)
  const over = await send(BODY_LIMIT)
  expect(over.status).toBe(413)
  expect(over.body.error).toBe("The request is larger than 256 KB.")
  expect((await send(3 * BODY_LIMIT)).status).toBe(413)

  // Without a declared length the body is still measured.
  const encoder = new TextEncoder()
  const chunks = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(`{"text":"Hi","pad":"`))
      for (let i = 0; i < 30; i++) controller.enqueue(encoder.encode("x".repeat(10_000)))
      controller.enqueue(encoder.encode(`"}`))
      controller.close()
    },
  })
  const streamed = await fetch(`${s.base}/api/chat/sessions/${session}/messages`, {
    method: "POST",
    headers: { authorization: `Bearer ${s.tokens.member}`, "content-type": "application/json" },
    body: chunks,
  })
  expect(streamed.status).toBe(413)
  expect(count()).toBe(2)
})

// ── Pairing ──────────────────────────────────────────────────────────────────

const MINUTE = 60_000
const pairStart = async () => (await s.call("POST", "/api/pair/start", { as: "owner" })).body as { code: string; expires: number }
const claim = (code: string, label = "Phone") => s.call("POST", "/api/pair/claim", { body: { code, label } })

test("a paired device gets a member token for one code, once, within five minutes", async () => {
  const started = await s.call("POST", "/api/pair/start", { as: "owner" })
  expect(started.status).toBe(200)
  expect(Object.keys(started.body).sort()).toEqual(["code", "expires"])
  expect(started.body.code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/)
  expect(started.body.expires).toBe(s.clock.now() + 5 * MINUTE)

  const claimed = await claim(started.body.code)
  expect(claimed.status).toBe(200)
  expect(Object.keys(claimed.body).sort()).toEqual(["info", "token"])
  // The device is its own user, named by its label, so the log tells it apart from the person who paired it.
  expect(claimed.body.info).toMatchObject({ label: "Phone", role: "member", user: "Phone", revoked: false })
  const me = await s.call("GET", "/api/me", { token: claimed.body.token })
  expect(me.body).toMatchObject({ user: { name: "Phone", role: "member" }, token: { id: claimed.body.info.id, label: "Phone" } })
  // A member token: enough to chat, not enough to make tokens.
  expect((await s.call("POST", "/api/chat/sessions", { token: claimed.body.token, body: { workstream: "demo" } })).status).toBe(200)
  expect((await s.call("POST", "/api/tokens", { token: claimed.body.token, body: { label: "More", role: "owner" } })).status).toBe(403)

  // Single use.
  const again = await claim(started.body.code)
  expect(again.status).toBe(403)
  expect(again.body).toEqual({ error: "That code is not right or no longer valid. Ask for a new one." })

  // Expiry.
  const late = await pairStart()
  s.clock.advance(5 * MINUTE)
  expect((await claim(late.code)).status).toBe(403)
  const inTime = await pairStart()
  s.clock.advance(5 * MINUTE - 1)
  expect((await claim(inTime.code)).status).toBe(200)

  expect((await claim("")).status).toBe(400)
  expect((await s.call("POST", "/api/pair/claim", { body: { code: inTime.code } })).status).toBe(400)
})

test("five wrong codes lock pairing for five minutes", async () => {
  // Earlier wrong tries are too old to count.
  s.clock.advance(6 * MINUTE)
  const good = await pairStart()
  for (let i = 0; i < 4; i++) expect((await claim("WRNGWRNG")).status).toBe(403)
  const fifth = await claim("WRNGWRNG")
  expect(fifth.status).toBe(429)
  expect(fifth.body).toEqual({ error: "Too many wrong codes. Pairing is locked for five minutes." })
  expect(fifth.headers.get("retry-after")).toBe("300")

  s.clock.advance(MINUTE)
  const locked = await claim(good.code)
  expect(locked.status).toBe(429)
  expect(locked.headers.get("retry-after")).toBe("240")
  const tokens = s.store.tokens().length

  // The lock leaves one line in the log for each counted try and none for tries against the lock.
  const log = s.store.auditLog({ limit: 6 })
  expect(log.slice(0, 5).map(e => e.action)).toEqual(["pair.wrong", "pair.wrong", "pair.wrong", "pair.wrong", "pair.wrong"])
  expect(log[0]).toMatchObject({ actor: "unknown", token: null, via: "web", from: "127.0.0.1", detail: "Too many wrong codes. Pairing is locked for five minutes." })
  expect(log[5]!.action).toBe("pair.start")
  expect(s.store.tokens().length).toBe(tokens)

  s.clock.advance(4 * MINUTE)
  const fresh = await pairStart()
  expect((await claim(fresh.code)).status).toBe(200)
})

test("without an Orchestrator, chat says so and everything else works", async () => {
  const quiet = await startService({ orchestrator: { unavailable: "Chat is turned off." } })
  for (const [method, path] of [
    ["GET", "/api/chat/sessions?workstream=demo"],
    ["POST", "/api/chat/sessions"],
    ["GET", "/api/chat/sessions/s1/messages"],
    ["POST", "/api/chat/sessions/s1/messages"],
    ["POST", "/api/chat/sessions/s1/stop"],
    ["POST", "/api/proposals/p1/confirm"],
    ["POST", "/api/proposals/p1/dismiss"],
  ] as const) {
    const r = await quiet.call(method, path, { as: "owner", body: { workstream: "demo", text: "Hello", tool: "list_tasks" } })
    expect([method, path, r.status]).toEqual([method, path, 503])
    expect(r.body).toEqual({ error: "Chat is turned off." })
  }
  expect((await quiet.call("GET", "/api/workstreams/demo/tasks", { as: "viewer" })).body.length).toBe(40)
  await quiet.stop()
})

test("an engine that fails to answer is a 502, not a crash", async () => {
  const patch = s.adapter.patch
  const spend = s.adapter.spend
  s.adapter.patch = () => Promise.reject(new Error("socket closed"))
  s.adapter.spend = () => Promise.reject(new Error("socket closed"))
  try {
    for (const path of ["/api/workstreams/demo/tasks/T1-01.2/patch", "/api/workstreams/demo/spend"]) {
      const r = await s.call("GET", path, { as: "viewer" })
      expect(r.status).toBe(502)
      expect(r.body).toEqual({ error: "The engine did not answer. Try again in a moment." })
    }
  } finally {
    s.adapter.patch = patch
    s.adapter.spend = spend
  }
})

// ── Audit ────────────────────────────────────────────────────────────────────

test("every change is in the audit log, with who, which token and from where, and without secrets", async () => {
  const fresh = await startService()
  const secrets: string[] = [fresh.tokens.owner, fresh.tokens.member, fresh.tokens.viewer]
  // The token the service wrote for the desktop app. Only what comes with it counts as the desktop.
  const desk = createToken(fresh.store, { label: "Desktop app", role: "owner", user: "olive" }, fresh.clock.now())
  fresh.store.set(DESKTOP_TOKEN_KEY, desk.info.id)
  secrets.push(desk.token)
  const desktop = { token: desk.token }
  // What a caller says about itself changes nothing.
  const claimed = { "x-daychain-surface": "desktop" }

  const token = await fresh.call("POST", "/api/tokens", { ...desktop, body: { label: "Ada's phone", role: "viewer", user: "ada" } })
  secrets.push(token.body.token)
  await fresh.call("DELETE", `/api/tokens/${token.body.info.id}`, { as: "owner", headers: { "x-daychain-surface": "cli" } })
  const pairing = await fresh.call("POST", "/api/pair/start", { as: "owner", headers: claimed })
  secrets.push(pairing.body.code)
  await fresh.call("POST", "/api/pair/claim", { body: { code: "WRNGWRNG", label: "Phone" } })
  const paired = await fresh.call("POST", "/api/pair/claim", { body: { code: pairing.body.code, label: "Phone" } })
  secrets.push(paired.body.token, "WRNGWRNG")
  const session = await fresh.call("POST", "/api/chat/sessions", { as: "member", body: { workstream: "demo" } })
  const chatText = "Please pause everything until Monday, password hunter2."
  await fresh.call("POST", `/api/chat/sessions/${session.body.id}/messages`, { as: "member", body: { text: chatText } })
  secrets.push(chatText, "hunter2")
  await fresh.call("POST", `/api/chat/sessions/${session.body.id}/stop`, { as: "member" })
  const proposal = fresh.orchestrator.propose(session.body.id)
  await fresh.call("POST", `/api/proposals/${proposal.id}/confirm`, desktop)
  const other = fresh.orchestrator.propose(session.body.id)
  await fresh.call("POST", `/api/proposals/${other.id}/dismiss`, { as: "owner" })
  fresh.store.upsertAttention({
    id: "demo:a1", workstream: "demo", kind: "question", class: "direction", task: null, title: "A promise", body: "Keep the price?",
    options: [{ id: "keep", label: "Keep it", detail: "" }], opened: fresh.clock.now(), resolved: null, resolvedBy: null, answer: null,
  })
  await fresh.call("POST", "/api/attention/demo%3Aa1/resolve", { as: "member", body: { option: "keep", answer: "For this year." } })

  // Refused and failed changes leave nothing.
  await fresh.call("POST", "/api/tokens", { as: "viewer", body: { label: "x", role: "owner" } })
  await fresh.call("POST", "/api/tokens", { as: "owner", body: { label: "x", role: "nobody" } })
  await fresh.call("POST", "/api/tokens", { body: { label: "x", role: "owner" } })
  // Reading leaves nothing either.
  await fresh.call("GET", "/api/workstreams", { as: "owner" })

  const log = await fresh.call("GET", "/api/audit", { as: "owner" })
  expect(log.status).toBe(200)
  expect(Object.keys(log.body[0]).sort()).toEqual(["action", "actor", "at", "detail", "from", "id", "person", "target", "token", "via"])
  const lines = log.body.map((e: any) => [e.actor, e.via, e.action, e.target, e.detail])
  // Newest first.
  expect(lines).toEqual([
    ["mel", "web", "attention.resolve", "demo:a1", "choice keep: For this year."],
    ["olive", "web", "proposal.dismiss", other.id, "pause, now dismissed"],
    ["olive", "desktop", "proposal.confirm", proposal.id, "pause, now confirmed"],
    ["mel", "web", "chat.stop", session.body.id, ""],
    ["mel", "web", "chat.send", session.body.id, `${chatText.length} characters`],
    ["mel", "web", "chat.session", session.body.id, "demo"],
    // The device acts under its own name. Who let it in is in the detail.
    ["Phone", "web", "pair.claim", paired.body.info.id, 'member token "Phone", paired by olive'],
    ["unknown", "web", "pair.wrong", "", ""],
    // Another token that says "desktop" or "cli" about itself is still the web.
    ["olive", "web", "pair.start", "", ""],
    ["olive", "web", "token.revoke", token.body.info.id, 'viewer token "Ada\'s phone" of ada'],
    ["olive", "desktop", "token.create", token.body.info.id, 'viewer token "Ada\'s phone" for ada'],
  ])
  // Each entry names the token that acted and the address it came from, so two devices of one person are told apart.
  const by = (action: string) => log.body.find((e: any) => e.action === action)
  expect(by("token.create")).toMatchObject({ token: { id: desk.info.id, label: "Desktop app", role: "owner" }, from: "127.0.0.1" })
  expect(by("token.revoke").token).toMatchObject({ label: "olive's laptop", role: "owner" })
  expect(by("chat.send").token).toMatchObject({ label: "mel's laptop", role: "member" })
  expect(by("pair.claim").token).toEqual({ id: paired.body.info.id, label: "Phone", role: "member" })
  expect(by("pair.wrong")).toMatchObject({ token: null, from: "127.0.0.1" })
  expect(log.body.every((e: any) => e.at === fresh.clock.now())).toBe(true)
  expect(log.body.map((e: any) => e.id)).toEqual([11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1])
  for (const secret of secrets) expect(log.text).not.toContain(secret)

  // Pages.
  const page = await fresh.call("GET", "/api/audit?limit=3&before=9", { as: "owner" })
  expect(page.body.map((e: any) => e.id)).toEqual([8, 7, 6])
  expect((await fresh.call("GET", "/api/audit?limit=2", { as: "owner" })).body.map((e: any) => e.id)).toEqual([11, 10])
  expect((await fresh.call("GET", "/api/audit?before=1", { as: "owner" })).body).toEqual([])
  expect((await fresh.call("GET", "/api/audit?before=soon", { as: "owner" })).status).toBe(400)

  // A long answer is cut in the log, not in the item.
  fresh.store.upsertAttention({ ...fresh.store.attentionItem("demo:a1")!, id: "demo:a2", resolved: null, resolvedBy: null, answer: null })
  await fresh.call("POST", "/api/attention/demo%3Aa2/resolve", { as: "member", body: { answer: "y".repeat(900) } })
  expect(fresh.store.auditLog({ limit: 1 })[0]!.detail.length).toBe(200)
  expect(fresh.store.attentionItem("demo:a2")!.answer!.length).toBe(900)
  await fresh.stop()
})

// ── Names, brakes and the proof of the service ───────────────────────────────

test("a name that would mislead in the log or on a screen is refused", async () => {
  const fresh = await startService()
  const make = (body: Record<string, unknown>) => fresh.call("POST", "/api/tokens", { as: "owner", body: { role: "viewer", ...body } })
  // The service signs its own lines with these names. No token may carry one, however it is spelled.
  for (const user of ["system", "Orchestrator", " UNKNOWN "]) {
    const r = await make({ label: "Laptop", user })
    expect([user, r.status]).toEqual([user, 400])
    expect(r.body.error).toContain("is a name the service uses itself")
  }
  // Characters that hide, turn the reading direction around or steer a terminal.
  for (const bad of ["Lap\u202Etop", "Lap\u0000top", "Lap\u001B[2Jtop", "Lap\u200Btop", "Lap\ntop", "Lap\ttop"]) {
    expect((await make({ label: bad })).status).toBe(400)
    expect((await make({ label: "Laptop", user: bad })).status).toBe(400)
  }
  expect((await make({ label: "Ada's phone – büro 日本", user: "ada" })).status).toBe(200)

  // A paired device names itself, and that name becomes its user. The same rules hold.
  const code = async () => (await fresh.call("POST", "/api/pair/start", { as: "owner" })).body.code as string
  const claim = async (label: string) => fresh.call("POST", "/api/pair/claim", { body: { code: await code(), label } })
  for (const label of ["system", "Orchestrator", "Pho\u202Ene", "Pho\nne"]) expect([label, (await claim(label)).status]).toEqual([label, 400])
  // Nor may it take the name of an owner: its lines in chat and in the log would read as the owner's.
  const kept = await code()
  const asOwner = await fresh.call("POST", "/api/pair/claim", { body: { code: kept, label: "Olive" } })
  expect(asOwner.status).toBe(400)
  expect(asOwner.body).toEqual({ error: '"Olive" is the name of an owner here. Choose another name for this device. The code still works.' })
  expect((await fresh.call("POST", "/api/pair/claim", { body: { code: kept, label: "Olive's phone" } })).status).toBe(200)
  // A refused name does not use up a try or a code.
  expect(fresh.store.auditLog({ limit: 50 }).filter(e => e.action === "pair.wrong")).toEqual([])
  const paired = await claim("Phone")
  expect(paired.status).toBe(200)
  expect(fresh.store.tokens().filter(t => ["system", "orchestrator", "unknown"].includes(t.user.toLowerCase()))).toEqual([])
  await fresh.stop()
})

test("one token cannot open chats or send messages without end", async () => {
  const fresh = await startService()
  const open = (as: Role) => fresh.call("POST", "/api/chat/sessions", { as, body: { workstream: "demo" } })
  let last = await open("member")
  for (let i = 1; i < 20; i++) last = await open("member")
  expect(last.status).toBe(200)
  const stopped = await open("member")
  expect(stopped.status).toBe(429)
  expect(stopped.body).toEqual({ error: "That is a lot of new chats in a short time. Wait a few minutes and try again." })
  expect(stopped.headers.get("retry-after")).toBe("600")
  // A refused call makes nothing and leaves no line in the log.
  expect(fresh.store.chatSessions("demo").length).toBe(20)
  expect(fresh.store.auditLog({ limit: 100 }).filter(e => e.action === "chat.session").length).toBe(20)
  // The brake is per token: someone else goes on.
  expect((await open("owner")).status).toBe(200)

  const say = (as: Role) => fresh.call("POST", `/api/chat/sessions/${last.body.id}/messages`, { as, body: { text: "Hello" } })
  for (let i = 0; i < 60; i++) expect((await say("member")).status).toBe(200)
  const quiet = await say("member")
  expect(quiet.status).toBe(429)
  expect(quiet.body).toEqual({ error: "That is a lot of messages in a short time. Wait a few minutes and try again." })
  expect((await say("owner")).status).toBe(200)

  // Ten minutes later the same token may again.
  fresh.clock.advance(10 * MINUTE)
  expect((await open("member")).status).toBe(200)
  expect((await say("member")).status).toBe(200)
  await fresh.stop()
})

test("health proves which service answers, to those who can read its key", async () => {
  const proving = await startService({ prove: nonce => `proof-of-${nonce}` })
  const health = (query = "") => proving.call("GET", `/api/health${query}`)
  expect((await health()).body).toEqual({ ok: true, version: "9.9.9", protocol: 1 })
  expect((await health("?nonce=abcdefghijklmnop")).body).toEqual({ ok: true, version: "9.9.9", protocol: 1, proof: "proof-of-abcdefghijklmnop" })
  // Only a nonce of the agreed form is answered, so the route cannot be made to sign arbitrary text.
  for (const nonce of ["short", "has%20space%20in%20it%20123", "x".repeat(65), ""]) expect((await health(`?nonce=${nonce}`)).body).toEqual({ ok: true, version: "9.9.9", protocol: 1 })
  await proving.stop()
  // A service that was given no key proves nothing.
  expect((await s.call("GET", "/api/health?nonce=abcdefghijklmnop")).body).toEqual({ ok: true, version: "9.9.9", protocol: 1 })
})

