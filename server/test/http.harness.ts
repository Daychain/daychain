// A whole service for the HTTP tests: a temporary state directory, the fixture engine read once,
// a made-up Orchestrator and a real listener on a free port of this computer.

import { writeFileSync } from "node:fs"
import { connect } from "node:net"
import { join } from "node:path"
import type { EngineAdapter } from "../src/adapters/adapter"
import { createFixture } from "../src/adapters/fixture"
import { createToken } from "../src/auth"
import { createBus, type Bus } from "../src/bus"
import { loadConfig } from "../src/config"
import { createApp, listen, type HttpOptions, type Orchestrator } from "../src/http"
import { openPeople } from "../src/people"
import type { ChatMessage, Id, Proposal, Role } from "../src/protocol"
import { openStore, type Store } from "../src/store"
import { createSync } from "../src/sync"
import { tempDir, testClock } from "./helpers"

export type FakeOrchestrator = Orchestrator & {
  /** Every tool call that arrived, as [turn token, tool]. */
  /** Puts an open proposal on a new reply in `session` and returns it. */
  propose(session: Id): Proposal
}

/** Does what the real Orchestrator does to the store, without a model behind it. */
export function fakeOrchestrator(store: Store, now: () => number): FakeOrchestrator {
  let n = 0
  const message = (session: Id, role: ChatMessage["role"], author: string, body: string, state: ChatMessage["state"]): ChatMessage => {
    const m: ChatMessage = { id: `m${++n}`, session, role, author, body, steps: [], proposals: [], state, error: "", cost: 0, model: "", at: now() }
    store.upsertChatMessage(m)
    return m
  }
  const settle = (id: Id, state: Proposal["state"], actor: string) => store.setProposal(id, state, `by ${actor}`)!
  return {
    listSessions: ws => store.chatSessions(ws),
    createSession(workstream, by) {
      const s = { id: `s${++n}`, workstream, title: `Chat of ${by.person}`, created: now(), updated: now() }
      store.insertChatSession(s)
      store.sql.run("UPDATE chat_session SET person=? WHERE id=?", by.person, s.id)
      return s
    },
    mayRead: () => true,
    listMessages: session => store.chatMessages(session),
    async send(session, text, by) {
      const user = message(session, "user", by.user, text, "done")
      store.sql.run("UPDATE chat_message SET person=? WHERE id=?", by.person, user.id)
      return { user, reply: message(session, "orchestrator", "Orchestrator", "", "streaming") }
    },
    stop: () => {},
    confirmProposal: async (id, by) => settle(id, "confirmed", by.user),
    dismissProposal: async (id, by) => settle(id, "dismissed", by.user),
    propose(session) {
      const reply = message(session, "orchestrator", "Orchestrator", "I suggest a pause.", "done")
      const p: Proposal = { id: `p${++n}`, kind: "pause", title: "Pause the engine", detail: "Nothing new is started.", text: "", state: "open", note: "" }
      store.addProposal(reply.id, p, { kind: "pause" })
      return p
    },
  }
}

export type Reply = { status: number; headers: Headers; body: any; text: string }

export type Service = Awaited<ReturnType<typeof startService>>

export async function startService(change: Partial<Pick<HttpOptions, "hosts" | "appDir" | "heartbeatMs" | "orchestrator" | "prove">> = {}) {
  const home = tempDir()
  // The example comes from the settings, and a new factory has none. These tests need it, so they ask for it.
  writeFileSync(join(home, "config.json"), JSON.stringify({ workstreams: [{ id: "demo", name: "Demo factory", engine: "fixture" }] }))
  const config = loadConfig({ DAYCHAIN_HOME: home })
  const store = openStore(config.db)
  const clock = testClock()
  // Counts the listeners, so a test can see that a closed stream lets go of the bus.
  const inner = createBus()
  let listeners = 0
  const bus: Bus = {
    ...inner,
    subscribe(fn) {
      listeners++
      const stop = inner.subscribe(fn)
      let stopped = false
      return () => {
        if (!stopped) listeners--
        stopped = true
        stop()
      }
    },
  }
  const adapter: EngineAdapter = createFixture({ now: clock.now })
  const workstream = config.workstreams[0]!
  // Plain stand-ins for the narrator and the policy: every event is a notice and nothing waits on a person,
  // so these tests see only the attention items, decisions and agent messages they make themselves.
  await createSync({
    store,
    bus,
    adapter,
    workstream,
    now: clock.now,
    narrate: ctx => ({ id: ctx.id, workstream: ctx.workstream, thread: ctx.thread, kind: "notice", author: "system", to: [], body: ctx.event.text, evidence: [], at: ctx.event.at }),
    policy: () => ({ attention: [], decisions: [] }),
  }).catchUp()

  const orchestrator = fakeOrchestrator(store, clock.now)
  const people = openPeople({ store, now: clock.now })
  const app = createApp({
    store,
    bus,
    people,
    adapters: new Map([[workstream.id, adapter]]),
    orchestrator,
    version: "9.9.9",
    bind: "127.0.0.1",
    hosts: [],
    appDir: join(config.home, "no-app"),
    now: clock.now,
    // What needs a person's yes is tested with the real api/: test/yes.test.ts.
    yes: async () => {},
    ...change,
  })
  const server = listen(app, "127.0.0.1", 0)
  const port = server.port!
  const base = `http://127.0.0.1:${port}`

  const mint = (role: Role, user: string = role) => createToken(store, { label: `${user}'s laptop`, role, user }, clock.now())
  const tokens = { owner: mint("owner", "olive").token, member: mint("member", "mel").token, viewer: mint("viewer", "vic").token }

  /** One request. `as` picks the token of a role, or pass `token`. A body is sent as JSON unless `type` says otherwise. */
  async function call(
    method: string,
    path: string,
    o: { as?: Role; token?: string; body?: unknown; type?: string | null; headers?: Record<string, string> } = {},
  ): Promise<Reply> {
    const token = o.token ?? (o.as ? tokens[o.as] : undefined)
    const headers: Record<string, string> = { ...o.headers }
    if (token) headers.authorization = `Bearer ${token}`
    const mutating = method !== "GET" && method !== "HEAD"
    if (mutating && o.type !== null) headers["content-type"] = o.type ?? "application/json"
    const res = await fetch(base + path, { method, headers, body: !mutating ? undefined : typeof o.body === "string" ? o.body : JSON.stringify(o.body ?? {}) })
    const text = await res.text()
    let body: any = null
    try {
      body = JSON.parse(text)
    } catch {}
    return { status: res.status, headers: res.headers, body, text }
  }

  /** Sends bytes exactly as given, for requests that fetch would tidy up first. */
  function raw(request: string): Promise<{ status: number; head: string; body: string }> {
    return new Promise((done, failed) => {
      const socket = connect(port, "127.0.0.1")
      let data = ""
      socket.on("data", chunk => (data += chunk.toString("latin1")))
      socket.on("error", failed)
      socket.on("close", () => {
        const cut = data.indexOf("\r\n\r\n")
        done({ status: Number(data.slice(9, 12)), head: data.slice(0, cut), body: data.slice(cut + 4) })
      })
      socket.write(request)
    })
  }

  async function stop() {
    app.close()
    await server.stop(true)
    adapter.close()
    store.close()
  }

  return { config, store, bus, people, clock, adapter, orchestrator, app, port, base, tokens, mint, call, raw, stop, ws: workstream.id, listeners: () => listeners }
}

/** Opens the event stream and hands out its frames one at a time. */
export async function openStream(s: Service, headers: Record<string, string> = {}, token: string = s.tokens.viewer, query = "") {
  const abort = new AbortController()
  const res = await fetch(`${s.base}/api/events${query}`, { headers: { authorization: `Bearer ${token}`, ...headers }, signal: abort.signal })
  const reader = res.body!.getReader()
  const decoder = new TextDecoder()
  let buffer = ""
  let ended = false
  /** The next frame (the text up to an empty line), or null when the stream ended. Fails after two seconds of silence. */
  async function next(): Promise<string | null> {
    for (;;) {
      const cut = buffer.indexOf("\n\n")
      if (cut >= 0) {
        const frame = buffer.slice(0, cut)
        buffer = buffer.slice(cut + 2)
        return frame
      }
      if (ended) return null
      const chunk = await Promise.race([reader.read(), Bun.sleep(2000).then(() => "late" as const)])
      if (chunk === "late") throw new Error("The stream sent nothing for two seconds.")
      if (chunk.done) ended = true
      else buffer += decoder.decode(chunk.value, { stream: true })
    }
  }
  /** The next frame as { id, event }. */
  async function event(): Promise<{ id: number; event: any }> {
    const frame = await next()
    const id = /^id: (\d+)$/m.exec(frame ?? "")?.[1]
    const data = /^data: (.*)$/m.exec(frame ?? "")?.[1]
    if (!id || !data) throw new Error(`Not an event: ${frame}`)
    return { id: Number(id), event: JSON.parse(data) }
  }
  return { res, next, event, close: () => abort.abort() }
}

/** Waits until `check` is true, for at most two seconds. */
export async function until(check: () => boolean): Promise<boolean> {
  for (let i = 0; i < 200 && !check(); i++) await Bun.sleep(10)
  return check()
}
