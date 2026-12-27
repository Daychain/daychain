// The app against a stand-in service: what it asks for at the start and after the stream lost events.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { Attention, ChatMessage, Task } from "@protocol"

type Factory = import("./factory").Factory
type Ui = typeof import("./ui")

const encoder = new TextEncoder()

const task = (id: string, status: Task["status"]): Task => ({
  workstream: "w", id, title: id, status, stage: "", waiting: false, reason: "", blockedBy: [], agents: [], cost: 0, tokens: 0, tries: 0, updated: 1,
})
const open = (id: string): Attention => ({
  id, workstream: "w", kind: "question", class: "promise", task: null, title: id, body: "", options: [], opened: 1, resolved: null, resolvedBy: null, answer: null,
})
const reply = (state: ChatMessage["state"]): ChatMessage => ({
  id: "m1", session: "s1", role: "orchestrator", author: "Orchestrator", body: "Half an answer", steps: [], proposals: [], state, error: "", cost: 0, model: "", at: 5,
})

/** A service that answers from `routes`, notes every request, and keeps event streams open until told otherwise. */
function service(routes: Record<string, unknown>, accepts: (token: string) => boolean = () => true) {
  const asked: { path: string; token: string }[] = []
  const streams: ReadableStreamDefaultController<Uint8Array>[] = []
  const fetcher = async (input: string, init?: RequestInit): Promise<Response> => {
    const token = ((init?.headers as Record<string, string>).Authorization ?? "").replace("Bearer ", "")
    asked.push({ path: input, token })
    if (!accepts(token)) return Response.json({ error: "no" }, { status: 401 })
    if (input === "/api/events") {
      return new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            streams.push(controller)
            init?.signal?.addEventListener("abort", () => controller.error(new DOMException("aborted", "AbortError")))
          },
        }),
        { status: 200 },
      )
    }
    return input in routes ? Response.json(routes[input]) : Response.json({ error: "There is no such route." }, { status: 404 })
  }
  const send = (frame: string) => streams.at(-1)!.enqueue(encoder.encode(frame))
  const drop = () => streams.at(-1)!.close()
  return { asked, streams, fetcher, send, drop, paths: () => asked.map((a) => a.path) }
}

const until = async (done: () => boolean) => {
  for (let i = 0; i < 400 && !done(); i++) await new Promise((resolve) => setTimeout(resolve, 5))
  expect(done()).toBe(true)
}

let here: Factory
let ui: Ui

/** Loads the app's modules as a fresh page would, with what the device holds and the address it was opened at. */
async function page(held: string | null, hash = "") {
  localStorage.clear()
  if (held) localStorage.setItem("daychain.token", held)
  history.replaceState(null, "", `/${hash}`)
  vi.resetModules()
  ui = await import("./ui")
  here = (await import("./here")).here
}

beforeEach(() => vi.spyOn(Math, "random").mockReturnValue(0))
afterEach(() => {
  here.signOut()
  vi.unstubAllGlobals()
})

describe("a token in the address", () => {
  const routes = { "/api/me": { user: { id: "olive", name: "olive", role: "owner" }, token: { id: "t", label: "l" }, protocol: 1, version: "1" }, "/api/workstreams": [] }

  it("does not cost the device its token when the new one is refused", async () => {
    const svc = service(routes, (token) => token === "held")
    vi.stubGlobal("fetch", svc.fetcher)
    await page("held", "#token=wrong")
    // The token is out of the address at once, and the one in use is untouched.
    expect(location.hash).toBe("")
    expect(here.login.get()).toMatchObject({ token: "held", offered: "wrong" })
    await here.boot()
    expect(svc.asked[0]).toEqual({ path: "/api/me", token: "wrong" })
    expect(here.login.get()).toMatchObject({ token: "held", offered: null, note: "" })
    expect(localStorage.getItem("daychain.token")).toBe("held")
    expect(svc.asked.slice(1).every((a) => a.token === "held")).toBe(true)
    expect(here.app.get().me?.user.name).toBe("olive")
  })

  it("replaces the token in use once the service accepts the new one", async () => {
    const svc = service(routes, (token) => token === "fresh")
    vi.stubGlobal("fetch", svc.fetcher)
    await page("old", "#token=fresh&shell=1")
    await here.boot()
    expect(here.login.get()).toMatchObject({ token: "fresh", offered: null })
    expect(ui.ui.get().shell).toBe(true)
    expect(localStorage.getItem("daychain.token")).toBe("fresh")
    expect(svc.asked.every((a) => a.token === "fresh")).toBe(true)
  })

  it("is ignored when it arrives in a tab that is signed in, and signs in a tab that is not", async () => {
    const svc = service(routes)
    vi.stubGlobal("fetch", svc.fetcher)
    await page("held")
    const stop = ui.watchAddress()
    location.hash = "#token=someone-elses"
    window.dispatchEvent(new HashChangeEvent("hashchange"))
    expect(here.login.get()).toMatchObject({ token: "held", offered: null })
    expect(localStorage.getItem("daychain.token")).toBe("held")
    expect(location.hash).toBe("")

    here.setToken(null)
    location.hash = "#token=mine"
    window.dispatchEvent(new HashChangeEvent("hashchange"))
    expect(here.login.get().token).toBe("mine")
    stop()
  })
})

describe("after the stream lost events", () => {
  it("asks again for what is on screen, replaces it, and only forgets the rest", async () => {
    const routes: Record<string, unknown> = {
      "/api/me": { user: { id: "olive", name: "olive", role: "owner" }, token: { id: "t", label: "l" }, protocol: 1, version: "1" },
      "/api/workstreams": [],
      "/api/workstreams/w/tasks": [task("T1", "todo"), task("T2", "todo")],
      "/api/workstreams/w/agents": [],
      "/api/workstreams/w/attention?open=1": [open("a1"), open("a2")],
      "/api/chat/sessions?workstream=w": [{ id: "s1", workstream: "w", title: "Chat", created: 1, updated: 5 }],
      "/api/chat/sessions/s1/messages": [reply("streaming")],
      "/api/chat/sessions/s9/messages": [],
    }
    const svc = service(routes)
    vi.stubGlobal("fetch", svc.fetcher)
    await page("held")
    await here.boot()
    await until(() => svc.streams.length === 1)
    svc.send('id: 4\ndata: {"type":"hello","protocol":1,"at":1}\n\n')

    // The shell shows workstream w and the open chat. Another chat was opened earlier and closed again.
    const hideWorkstream = here.loadWorkstream("w")
    const hideChat = here.show("chat:s1")
    await here.loadChat("s1")
    await here.loadChat("s9")
    await until(() => here.app.get().loads["tasks:w"] === "ready" && here.app.get().loads["attention:w"] === "ready" && here.app.get().loads["sessions:w"] === "ready")
    expect(here.app.get().chat.s1![0]!.state).toBe("streaming")

    // The service starts again while a reply is being written. Much has changed meanwhile.
    routes["/api/workstreams/w/tasks"] = [task("T1", "done")]
    routes["/api/workstreams/w/attention?open=1"] = [open("a2"), open("a3")]
    routes["/api/chat/sessions/s1/messages"] = [reply("stopped")]
    const before = svc.asked.length
    svc.drop()
    await until(() => svc.streams.length === 2)
    // It asked to resume. The answer is a hello: that could not be done.
    expect(svc.asked.find((a, i) => i >= before && a.path === "/api/events")).toBeTruthy()
    svc.send('id: 0\ndata: {"type":"hello","protocol":1,"at":2}\n\n')

    await until(() => here.app.get().chat.s1![0]!.state === "stopped")
    await until(() => here.app.get().data.w!.tasks.length === 1)
    const again = svc.paths().slice(before)
    for (const path of ["/api/me", "/api/workstreams", "/api/workstreams/w/tasks", "/api/workstreams/w/agents", "/api/workstreams/w/attention?open=1", "/api/chat/sessions?workstream=w", "/api/chat/sessions/s1/messages"])
      expect([path, again.filter((p) => p === path).length]).toEqual([path, 1])
    // Tasks that are gone are gone, the reply is no longer "being written", and what was answered elsewhere left the list.
    expect(here.app.get().data.w!.tasks.map((t) => [t.id, t.status])).toEqual([["T1", "done"]])
    await until(() => here.app.get().data.w!.attention.length === 2)
    expect(here.app.get().data.w!.attention.map((a) => a.id)).toEqual(["a2", "a3"])

    // The chat nobody looks at was not fetched. It is marked as not loaded, so opening it asks again.
    expect(again).not.toContain("/api/chat/sessions/s9/messages")
    expect(here.app.get().loads["chat:s9"]).toBeUndefined()
    await here.loadChat("s9")
    expect(svc.paths().filter((p) => p === "/api/chat/sessions/s9/messages")).toHaveLength(2)

    // A stream that resumes sends no hello, and nothing is asked for again.
    const quiet = svc.asked.length
    svc.drop()
    await until(() => svc.streams.length === 3)
    svc.send(": keep-alive\n\n")
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(svc.paths().slice(quiet)).toEqual(["/api/events"])
    expect(svc.asked.at(-1)!.path).toBe("/api/events")

    // A view that closed is no longer asked for.
    hideChat()
    hideWorkstream()
    const closed = svc.asked.length
    svc.drop()
    await until(() => svc.streams.length === 4)
    svc.send('id: 0\ndata: {"type":"hello","protocol":1,"at":3}\n\n')
    await until(() => svc.paths().slice(closed).includes("/api/workstreams"))
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(svc.paths().slice(closed).sort()).toEqual(["/api/events", "/api/me", "/api/workstreams"])
  })
})
