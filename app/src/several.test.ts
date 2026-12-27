// Several factories in one app. They have the same workstreams, tasks, chats and questions, so anything that is kept or
// delivered without naming its factory shows up in the wrong one here.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { Attention, ChatMessage, Live, Me, Task, Workstream } from "@protocol"
import type { Fetcher } from "./api"
import { activeTab, allTabs } from "./bench/tree"
import { createFactory, type Factory } from "./factory"
import { registerTab } from "./tabs"
import "./tab-types"

/** A tab of a project that is no list of it: what opens beside the work and can be closed. */
registerTab({ kind: "notes", where: "pane", title: () => "Notes", Lead: () => null, View: () => null })

const encoder = new TextEncoder()
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const until = async (done: () => boolean) => {
  for (let i = 0; i < 600 && !done(); i++) await wait(5)
  expect(done()).toBe(true)
}

/** A stand-in service whose every answer carries its name. All ids are the same in each of them. */
function service(name: string, delay: () => number) {
  const me: Me = { user: { id: "olive", name: `Olive at ${name}`, role: "owner" }, token: { id: "t", label: "l" }, protocol: 1, version: "1" } as unknown as Me
  const task: Task = { workstream: "w", id: "T1", title: name, status: "todo", stage: "", waiting: false, reason: "", blockedBy: [], agents: [], cost: 0, tokens: 0, tries: 0, updated: 1 }
  const stream = { id: "w", name, engine: "fixture", repo: "", branch: "main", state: "running", reason: "", counts: { todo: 1, in_progress: 0, in_review: 0, done: 0, canceled: 0 }, waiting: 1, working: 0, spend: { today: 0, cap: 0, total: 0 }, synced: 1 } as unknown as Workstream
  const question: Attention = { id: "q1", workstream: "w", kind: "question", class: "promise", task: null, title: name, body: "", options: [{ id: "yes", label: "Yes" }], opened: 1, resolved: null, resolvedBy: null, answer: null } as unknown as Attention
  const said = (id: string, role: ChatMessage["role"], body: string): ChatMessage => ({ id, session: "s1", role, author: "", body, steps: [], proposals: [], state: "done", error: "", cost: 0, model: "", at: 5 })
  const chat = { id: "s1", workstream: "w", title: name, created: 1, updated: 5 }
  const answered: string[] = []
  const heard: string[] = []
  const live = new Set<ReadableStreamDefaultController<Uint8Array>>()
  let opened = 0
  const state = { me, status: 200 }
  const door: Fetcher = async (path, init) => {
    if (path === "/api/events") {
      opened++
      return new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            live.add(controller)
            init?.signal?.addEventListener("abort", () => {
              live.delete(controller)
              controller.error(new DOMException("aborted", "AbortError"))
            })
          },
        }),
      )
    }
    await wait(delay())
    if (state.status !== 200) return Response.json({ error: "no" }, { status: state.status })
    if (init?.method === "POST" && path === "/api/attention/q1/resolve") {
      answered.push(String(init.body))
      return Response.json({ ...question, resolved: 9, resolvedBy: name, answer: "Yes" })
    }
    if (init?.method === "POST" && path === "/api/chat/sessions/s1/messages") {
      heard.push(String(init.body))
      return Response.json({ user: said("m1", "user", String(init.body)), reply: said("m2", "orchestrator", `Answer of ${name}`) })
    }
    const routes: Record<string, unknown> = {
      "/api/me": state.me,
      "/api/workstreams": [stream],
      "/api/workstreams/w/tasks": [task],
      "/api/workstreams/w/agents": [],
      "/api/workstreams/w/attention?open=1": [question],
      "/api/chat/sessions?workstream=w": [chat],
      "/api/chat/sessions/s1/messages": [said("m0", "orchestrator", `Hello from ${name}`)],
    }
    const known = Object.keys(routes).find((route) => path === route)
    return known ? Response.json(routes[known]) : Response.json({ error: `There is no ${path}.` }, { status: 404 })
  }
  let id = 0
  const send = (event: Live) => live.forEach((each) => each.enqueue(encoder.encode(`id: ${++id}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)))
  return { door, state, task, answered, heard, live, send, opened: () => opened }
}

const made: Factory[] = []
function open(id: string, name: string, delay: () => number = () => 0) {
  const svc = service(name, delay)
  localStorage.setItem(id === "here" ? "daychain.token" : `daychain.token/${encodeURIComponent(id)}`, `token-${name}`)
  const factory = createFactory({ id, name, where: "", door: svc.door })
  made.push(factory)
  return { factory, svc, name }
}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  vi.spyOn(Math, "random").mockReturnValue(0)
})
afterEach(() => made.splice(0).forEach((factory) => factory.stop()))

describe("two factories with the same ids", () => {
  it("never mix, one of them slow, while they are switched fast", async () => {
    const garden = open("here", "garden", () => 0)
    const studio = open("studio", "studio", () => 25)
    const both = [garden, studio]
    await Promise.all(both.map(({ factory }) => factory.boot()))

    // Everything at once, over and over, the slow answers landing long after the switch away from their factory.
    for (let turn = 0; turn < 40; turn++) {
      const { factory, svc, name } = both[turn % 2]!
      const stop = factory.loadWorkstream("w")
      void factory.loadChat("s1")
      factory.memory.setDraft("chat/w", `Draft ${turn} for ${name}`)
      factory.memory.setPlace("tasks/w", { top: turn })
      factory.bench.open(turn % 4 < 2 ? `goal-task:${name}` : "notes")
      svc.send({ type: "tasks", workstream: "w", tasks: [{ ...svc.task, title: `${name} ${turn}`, updated: turn + 2 }] } as unknown as Live)
      if (turn === 20) void garden.factory.resolveAttention(garden.factory.app.get().data.w!.attention[0]!, { option: "yes" })
      if (turn === 21) void studio.factory.sendChat("w", "s1", "Only for the studio")
      await wait(5)
      stop()
    }
    await wait(80)

    for (const { factory, name } of both) {
      const { app, bench, memory } = factory
      const state = app.get()
      const other = name === "garden" ? "studio" : "garden"
      expect(state.me?.user.name).toBe(`Olive at ${name}`)
      // Everything the store of a factory holds, its panes, its drafts: the name of the other is nowhere.
      expect(JSON.stringify(state)).not.toContain(other)
      expect(JSON.stringify(bench.store.get())).not.toContain(other)
      expect(JSON.stringify(memory.drafts.get())).not.toContain(other)
      expect(state.data.w!.tasks[0]!.title).toMatch(new RegExp(`^${name} `))
      expect(allTabs(bench.space().root).some((tab) => tab.id === `goal-task:${name}`)).toBe(true)
    }
    expect(garden.svc.answered).toEqual([JSON.stringify({ option: "yes" })])
    expect(studio.svc.answered).toEqual([])
    expect(garden.factory.app.get().data.w!.attention[0]!.answer).toBe("Yes")
    expect(studio.factory.app.get().data.w!.attention[0]!.answer).toBeNull()
    expect(garden.svc.heard).toEqual([])
    expect(studio.factory.app.get().chat.s1!.map((message) => message.body)).toContain("Answer of studio")
  })

  it("keep apart what is kept on the device, also when one id begins with the other", () => {
    const ids = ["a", "a.b", "a/b", "a%2Fb"]
    const all = ids.map((id) => open(id, id))
    for (const { factory, name } of all) {
      factory.bench.enter("w")
      factory.memory.setDraft("chat/w", name)
      factory.memory.flush()
      factory.bench.flush()
    }
    all[0]!.factory.signOut()
    const again = ids.map((id) => createFactory({ id, name: id, where: "", door: async () => new Response() }))
    expect(again.map((factory) => factory.memory.drafts.get()["chat/w"] ?? null)).toEqual([null, "a.b", "a/b", "a%2Fb"])
    expect(again.map((factory) => factory.login.get().token)).toEqual([null, "token-a.b", "token-a/b", "token-a%2Fb"])
  })
})

describe("another person at one factory", () => {
  it("gets nothing of the first one there, and the other factories stay as they are", async () => {
    const garden = open("here", "garden")
    const studio = open("studio", "studio")
    for (const { factory } of [garden, studio]) {
      await factory.boot()
      await until(() => !!factory.app.get().me)
      factory.memory.setDraft("chat/w", "Private")
      factory.bench.open("goal-task:T1")
    }
    // Signed out by the service, with a note: the same person can come back, so what was typed waits.
    garden.svc.state.status = 401
    await garden.factory.loadTasks("w")
    expect(garden.factory.login.get()).toMatchObject({ token: null })
    expect(garden.factory.login.get().note).not.toBe("")
    expect(garden.factory.app.get().workstreams).toEqual([])
    expect(garden.factory.memory.drafts.get()).toEqual({ "chat/w": "Private" })

    garden.svc.state.status = 200
    garden.svc.state.me = { ...garden.svc.state.me, user: { id: "sam", name: "Sam", role: "viewer" } } as Me
    expect(await garden.factory.signIn("token of Sam")).toBeNull()
    await garden.factory.boot()
    await until(() => garden.factory.app.get().me?.user.name === "Sam")
    expect(garden.factory.memory.drafts.get()).toEqual({})
    expect(allTabs(garden.factory.bench.space().root).some((tab) => tab.id === "goal-task:T1")).toBe(false)
    expect(garden.factory.login.get().token).toBe("token of Sam")
    expect(garden.factory.may("member")).toBe(false)

    expect(studio.factory.memory.drafts.get()).toEqual({ "chat/w": "Private" })
    expect(activeTab(studio.factory.bench.activePane())?.id).toBe("goal-task:T1")
    expect(studio.factory.may("owner")).toBe(true)
  })

  it("is met with an open workbench when the token turns out to be somebody else's", async () => {
    const garden = open("garden", "garden")
    await garden.factory.boot()
    await until(() => !!garden.factory.app.get().me)
    garden.factory.memory.setDraft("chat/w", "Private")
    garden.factory.stop()
    garden.svc.state.me = { ...garden.svc.state.me, user: { id: "sam", name: "Sam", role: "member" } } as Me
    await garden.factory.boot()
    await until(() => garden.factory.app.get().me?.user.name === "Sam")
    await until(() => garden.factory.bench.store.get().ws === "w")
    expect(garden.factory.memory.drafts.get()).toEqual({})
    // The token is Sam's own, and the next start finds it.
    expect(localStorage.getItem("daychain.token/garden")).toBe("token-garden")
  })
})

describe("starting over and over", () => {
  it("leaves one open stream, and none after the last stop", async () => {
    const { factory, svc } = open("here", "garden")
    for (let i = 0; i < 200; i++) {
      await factory.boot()
      factory.stop()
    }
    expect(svc.opened()).toBeGreaterThan(100)
    expect(svc.live.size).toBe(0)
    await factory.boot()
    await until(() => svc.live.size === 1)
    await factory.boot()
    expect(svc.live.size).toBe(1)
  })
})

describe("an address", () => {
  it("opens nothing when it names a factory that is not here", async () => {
    const { follow, current } = await import("./ui")
    current().bench.enter("w")
    const before = current().bench.store.get()
    follow({ factory: "unknown", ws: "other", conv: "goal-task:T1", pane: "" })
    expect(current().bench.store.get()).toBe(before)
    follow({ factory: "here", ws: "other", conv: "goal-task:T1", pane: "" })
    expect(current().bench.store.get().ws).toBe("other")
  })
})
