// What goes wrong between the app and a factory, and what is there afterwards without anybody pressing anything.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { Attention, ChatSession, Live, Me, Task, Workstream } from "@protocol"
import type { Fetcher } from "./api"
import { createFactory, type Factory } from "./factory"
import "./tab-types"

const encoder = new TextEncoder()
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const until = async (done: () => boolean, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end && !done(); ) await wait(5)
  expect(done()).toBe(true)
}

const person = (id: string): Me => ({ user: { id, name: id[0]!.toUpperCase() + id.slice(1), role: "owner" }, token: { id: "t", label: "l" }, protocol: 1, version: "1" })
const task = (id: string, title = id): Task => ({ workstream: "w", id, title, status: "todo", stage: "", waiting: false, reason: "", blockedBy: [], agents: [], cost: 0, tokens: 0, tries: 0, updated: 1 })
const stream = (id = "w"): Workstream => ({ id, name: id, engine: "fixture", repo: "", branch: "main", state: "running", reason: "", counts: { todo: 0, in_progress: 0, in_review: 0, done: 0, canceled: 0 }, waiting: 0, working: 0, spend: { today: 0, cap: null, total: 0 }, synced: 1 })
const session: ChatSession = { id: "s1", workstream: "w", title: "Chat", created: 1, updated: 1 }

/** A stand-in service. `down` refuses every connection; `slow` holds the answer of one address until it is let go. */
function service() {
  const routes: Record<string, unknown> = {
    "/api/me": person("robin"), "/api/workstreams": [stream()], "/api/workstreams/w/tasks": [task("T1")], "/api/workstreams/w/agents": [], "/api/workstreams/w/attention?open=1": [] as Attention[],
    "/api/chat/sessions?workstream=w": [session], "/api/chat/sessions/s1/messages": [],
  }
  const state = { down: false, events: 200, people: { "token-sam": person("sam") } as Record<string, Me>, hold: null as { path: string; go: Promise<void> } | null, posts: [] as string[], refuse: "" }
  const live = new Set<ReadableStreamDefaultController<Uint8Array>>()
  const asked: string[] = []
  const door: Fetcher = async (path, init) => {
    asked.push(`${init?.method ?? "GET"} ${path}`)
    if (state.down) throw new TypeError("refused")
    const token = String((init?.headers as Record<string, string>).Authorization ?? "").replace("Bearer ", "")
    if (path === "/api/events") {
      if (state.events !== 200) return Response.json({ error: "Only from the office." }, { status: state.events })
      return new Response(new ReadableStream<Uint8Array>({ start(controller) {
        live.add(controller)
        init?.signal?.addEventListener("abort", () => (live.delete(controller), controller.error(new DOMException("aborted", "AbortError"))))
      } }))
    }
    if (init?.method === "POST") {
      state.posts.push(path)
      if (path === "/api/chat/sessions") return Response.json({ ...session, id: `new${state.posts.length}` })
      return Response.json({ error: "The model did not answer." }, { status: 502 })
    }
    const answer = path === "/api/me" ? (state.people[token] ?? routes[path]) : routes[path]
    const body = JSON.stringify(answer)
    if (state.hold?.path === path) await state.hold.go
    if (state.refuse === path) return Response.json({ error: "Not now." }, { status: 503 })
    return answer === undefined ? Response.json({ error: "There is no such place." }, { status: 404 }) : new Response(body, { headers: { "content-type": "application/json" } })
  }
  let id = 0
  const send = (event: Live | Record<string, unknown>) => live.forEach((each) => each.enqueue(encoder.encode(`id: ${++id}\ndata: ${JSON.stringify(event)}\n\n`)))
  const drop = () => live.forEach((each) => (live.delete(each), each.close()))
  return { routes, state, live, door, send, drop, asked }
}

const made: Factory[] = []
function open(svc: ReturnType<typeof service>, login: { token: string | null; offered?: string } = { token: "token-robin" }) {
  if (login.token) localStorage.setItem("daychain.token", login.token)
  const factory = createFactory({ id: "here", name: "Here", where: "", door: svc.door, login: { token: login.token, offered: login.offered ?? null } })
  made.push(factory)
  // What App does: every change of the sign-in starts the factory.
  factory.login.subscribe(() => void ((factory.login.get().token || factory.login.get().offered) && factory.boot()))
  return factory
}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  vi.spyOn(Math, "random").mockReturnValue(0)
  vi.spyOn(console, "error").mockImplementation(() => {})
})
afterEach(() => {
  made.splice(0).forEach((factory) => factory.stop())
  vi.restoreAllMocks()
})

describe("a service that is not there", () => {
  it("is asked for everything once it is, when the app was opened too early", async () => {
    const svc = service()
    svc.state.down = true
    const factory = open(svc)
    void factory.boot()
    const hide = factory.loadWorkstream("w")
    await until(() => factory.app.get().connection.status === "down")
    expect(factory.may("viewer")).toBe(false)
    svc.state.down = false
    await until(() => factory.app.get().loads["tasks:w"] === "ready" && factory.app.get().loads["sessions:w"] === "ready")
    expect(factory.app.get().me?.user.name).toBe("Robin")
    expect(factory.may("owner")).toBe(true)
    expect(factory.app.get().workstreams).toHaveLength(1)
    expect(factory.bench.store.get().ws).toBe("w")
    hide()
  })

  it("brings what could not be loaded during a short loss, also when no event was missed", async () => {
    const svc = service()
    const factory = open(svc)
    await factory.boot()
    await until(() => svc.live.size === 1)
    svc.state.down = true
    svc.drop()
    await until(() => factory.app.get().connection.status === "down")
    const hide = factory.show("chat:s1")
    await factory.loadChat("s1")
    expect(factory.app.get().loads["chat:s1"]).toEqual({ error: "The service cannot be reached." })
    svc.state.down = false
    await until(() => factory.app.get().loads["chat:s1"] === "ready")
    hide()
  })

  it("is tried at once, with everything on screen, when somebody asks for it", async () => {
    const svc = service()
    svc.state.down = true
    vi.mocked(Math.random).mockReturnValue(1)
    const factory = open(svc)
    void factory.boot()
    await until(() => svc.asked.filter((each) => each.includes("events")).length === 3)
    svc.state.down = false
    const before = Date.now()
    factory.tryAgain()
    await until(() => factory.app.get().me !== null && factory.app.get().connection.status === "open")
    expect(Date.now() - before).toBeLessThan(500)
  })
})

describe("live news", () => {
  it("is never replaced by an answer to an older question", async () => {
    const svc = service()
    const factory = open(svc)
    await factory.boot()
    await until(() => svc.live.size === 1)
    let go = () => {}
    svc.state.hold = { path: "/api/workstreams/w/tasks", go: new Promise((resolve) => (go = resolve)) }
    const loading = factory.loadTasks("w")
    svc.send({ type: "tasks", workstream: "w", tasks: [{ ...task("T1"), status: "done", updated: 9 }, task("T2", "Made meanwhile")] })
    await until(() => factory.app.get().data.w?.tasks.length === 2)
    go()
    await loading
    expect(factory.app.get().data.w!.tasks.map((each) => [each.id, each.status])).toEqual([["T1", "done"], ["T2", "todo"]])
  })

  it("loses a bad event and none of the others that came with it", async () => {
    const svc = service()
    const factory = open(svc)
    await factory.boot()
    await until(() => svc.live.size === 1)
    svc.send({ type: "agents", workstream: "w", agents: [null, { id: "mara", name: null, state: 7 }] })
    svc.send({ type: "tasks", workstream: "w", tasks: null })
    svc.send({ type: "messages", workstream: "w", messages: [{ id: "m1", author: "mara", to: null, thread: "general", kind: "done", evidence: null, body: "Hi", at: 3 }] })
    svc.send({ type: "tasks", workstream: "w", tasks: [task("T7")] })
    await until(() => !!factory.app.get().data.w?.tasks.length)
    expect(factory.app.get().data.w!.agents).toMatchObject([{ id: "mara", name: "" }])
    expect(factory.app.get().data.w!.messages["thread:general"]).toHaveLength(1)
    // It says how many records could not be read.
    expect(factory.app.get().left).toBe(1)
  })
})

describe("a live stream that is refused", () => {
  it("keeps the sign-in, says why, and goes on asking", async () => {
    const svc = service()
    svc.state.events = 403
    const factory = open(svc)
    void factory.boot()
    await until(() => factory.app.get().connection.why !== "")
    expect(factory.app.get().connection).toMatchObject({ status: "down", why: "Only from the office." })
    expect(factory.login.get().token).toBe("token-robin")
    svc.state.events = 200
    await until(() => factory.app.get().connection.status === "open")
    expect(factory.app.get().connection.why).toBe("")
  })
})

describe("a sign-in link for somebody else", () => {
  it("asks first, and keeps what was typed until there is an answer", async () => {
    const svc = service()
    const factory = open(svc)
    await factory.boot()
    await until(() => factory.app.get().me !== null)
    factory.memory.setDraft("chat/w", "Not sent yet")
    factory.memory.flush()
    factory.stop()

    const again = open(svc, { token: "token-robin", offered: "token-sam" })
    await again.boot()
    expect(again.login.get()).toMatchObject({ token: "token-robin", asking: { token: "token-sam", me: { user: { name: "Sam" } } } })
    expect(again.memory.drafts.get()["chat/w"]).toBe("Not sent yet")
    await until(() => again.app.get().me?.user.name === "Robin")

    again.settleOffer(false)
    expect(again.login.get()).toMatchObject({ token: "token-robin", asking: null })
    expect(again.memory.drafts.get()["chat/w"]).toBe("Not sent yet")

    again.login.set((state) => ({ ...state, asking: { token: "token-sam", me: person("sam") } }))
    again.settleOffer(true)
    await until(() => again.app.get().me?.user.name === "Sam")
    expect(again.memory.drafts.get()).toEqual({})
    expect(localStorage.getItem("daychain.token")).toBe("token-sam")
  })

  it("asks as well when the service ended the sign-in and the words still wait", async () => {
    const svc = service()
    const factory = open(svc)
    await factory.boot()
    await until(() => factory.app.get().me !== null)
    factory.memory.setDraft("chat/w", "Not sent yet")
    factory.signOut("This token is not valid any more.")
    factory.offer("token-sam")
    await until(() => factory.login.get().asking !== null)
    expect(factory.login.get().token).toBeNull()
    expect(factory.memory.drafts.get()["chat/w"]).toBe("Not sent yet")
    // The same person comes back with a link of their own: nothing to ask.
    factory.offer("token-robin")
    await until(() => factory.app.get().me?.user.name === "Robin")
    expect(factory.memory.drafts.get()["chat/w"]).toBe("Not sent yet")
  })

  it("means nothing when the person signed in or out while it was checked", async () => {
    const svc = service()
    let go = () => {}
    svc.state.hold = { path: "/api/me", go: new Promise((resolve) => (go = resolve)) }
    const factory = open(svc, { token: "token-robin", offered: "token-sam" })
    void factory.boot()
    await wait(10)
    factory.signOut()
    go()
    await wait(30)
    expect(factory.login.get()).toMatchObject({ token: null, offered: null, asking: null })
  })
})

// The desktop app got a new state folder, and what the page keeps stayed. The person has the same id in both factories.
describe("another factory at the same address", () => {
  const about = (key: string) => ({ name: "Garden", key, version: "1", zone: "UTC", can: [] })
  /** What the first factory left on this device: a sign-in, "Later" on the first page, and words that were not sent. */
  async function before(key = "key-one") {
    const svc = service()
    svc.routes["/api/v1/about"] = about(key)
    const factory = open(svc, { token: "token-old" })
    await factory.boot()
    await until(() => factory.app.get().me !== null)
    await wait(30)
    factory.memory.setPick("start", { over: true })
    factory.memory.setDraft("chat/w", "For the first factory")
    factory.memory.flush()
    factory.stop()
    sessionStorage.clear()
  }
  /** The factory that answers now. It does not know the old sign-in. */
  function after(key = "key-two") {
    const svc = service()
    const door = svc.door
    svc.routes["/api/v1/about"] = about(key)
    svc.door = async (path, init) => {
      const token = String((init?.headers as Record<string, string>).Authorization ?? "").replace("Bearer ", "")
      return token === "token-old" ? Response.json({ error: "This token is not valid any more." }, { status: 401 }) : door(path, init)
    }
    return svc
  }

  it("lets the person in with the sign-in that the app brought, also when the old one is refused before that is looked at", async () => {
    await before()
    const svc = after()
    let go = () => {}
    svc.state.hold = { path: "/api/me", go: new Promise((resolve) => (go = resolve)) }
    const factory = open(svc, { token: "token-old", offered: "token-new" })
    const booted = factory.boot()
    // The page asks for its first things with what it holds.
    await factory.loadWorkstreams()
    expect(factory.login.get()).toMatchObject({ token: null, offered: "token-new", note: "" })
    go()
    await booted
    await until(() => factory.app.get().me !== null)
    expect(factory.login.get()).toMatchObject({ token: "token-new", offered: null, asking: null, note: "" })
    expect(localStorage.getItem("daychain.token")).toBe("token-new")
  })

  it("begins afresh there: nothing that was chosen or typed in the one before is in it", async () => {
    await before()
    const factory = open(after(), { token: "token-old", offered: "token-new" })
    expect(factory.memory.picks.get().start).toEqual({ over: true })
    await factory.boot()
    await until(() => factory.app.get().me !== null)
    expect(factory.memory.picks.get()).toEqual({})
    expect(factory.memory.drafts.get()).toEqual({})
    // Also for somebody who pastes a token.
    await wait(20)
    factory.memory.setPick("start", { over: true })
    factory.memory.flush()
    factory.signOut("This token is not valid any more.")
    const third = open(after("key-three"), { token: null })
    expect(await third.signIn("token-new")).toBeNull()
    expect(third.memory.picks.get()).toEqual({})
  })

  it("is the same one when it has the same key: then everything stays", async () => {
    await before()
    const factory = open(after("key-one"), { token: "token-old", offered: "token-new" })
    await factory.boot()
    await until(() => factory.app.get().me !== null)
    expect(factory.memory.picks.get().start).toEqual({ over: true })
    expect(factory.memory.drafts.get()["chat/w"]).toBe("For the first factory")
  })

  it("says that a link is old when both are refused", async () => {
    const svc = after()
    const factory = open(svc, { token: "token-old", offered: "token-old" })
    factory.signOut("This token is not valid any more.")
    await factory.boot()
    await until(() => factory.login.get().offered === null)
    expect(factory.login.get().token).toBeNull()
    expect(factory.login.get().note).toMatch(/does not work any more|not valid any more/)
  })
})

describe("two windows", () => {
  /** What a browser tells the other windows after a change of what is kept. */
  const tell = (key: string) => window.dispatchEvent(new StorageEvent("storage", { key, storageArea: localStorage }))

  it("never write over each other's drafts, and show the same words", async () => {
    const svc = service()
    const [a, b] = [open(svc), open(svc)]
    a.memory.setDraft("chat/one", "From the first")
    b.memory.setDraft("chat/two", "From the second")
    a.memory.flush()
    b.memory.flush()
    tell("daychain.f/here/draft:chat/one")
    tell("daychain.f/here/draft:chat/two")
    const both = { "chat/one": "From the first", "chat/two": "From the second" }
    expect(a.memory.drafts.get()).toEqual(both)
    expect(b.memory.drafts.get()).toEqual(both)
    expect(open(svc).memory.drafts.get()).toEqual(both)
    // Sent in one: gone in the other, and it does not come back from there.
    a.memory.setDraft("chat/one", "")
    a.memory.flush()
    tell("daychain.f/here/draft:chat/one")
    b.memory.flush()
    expect(open(svc).memory.drafts.get()).toEqual({ "chat/two": "From the second" })
  })

  it("sign out together, and nothing that was typed comes back", async () => {
    const svc = service()
    const [a, b] = [open(svc), open(svc)]
    await Promise.all([a.boot(), b.boot()])
    await until(() => !!a.app.get().me && !!b.app.get().me)
    b.memory.setDraft("chat/w", "Private")
    a.signOut()
    tell("daychain.token")
    expect(b.login.get()).toMatchObject({ token: null, note: "" })
    expect(b.memory.drafts.get()).toEqual({})
    b.memory.flush()
    b.bench.flush()
    await wait(300)
    expect(JSON.stringify({ ...localStorage })).not.toContain("Private")
    // And in again.
    localStorage.setItem("daychain.token", "token-sam")
    tell("daychain.token")
    await until(() => b.app.get().me?.user.name === "Sam")
  })
})

describe("a first message that does not arrive", () => {
  it("leaves one conversation behind, however often it is tried", async () => {
    const svc = service()
    const factory = open(svc)
    await factory.boot()
    for (let i = 0; i < 3; i++) expect(await factory.sendChat("w", null, "Hello")).toMatchObject({ ok: false })
    expect(svc.state.posts.filter((path) => path === "/api/chat/sessions")).toHaveLength(1)
    expect(new Set(svc.state.posts.filter((path) => path.endsWith("/messages"))).size).toBe(1)
  })
})
