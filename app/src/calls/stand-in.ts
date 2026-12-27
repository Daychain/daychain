// For tests: a factory that answers what the test says, breaks its line when it is told to, and tells what it was asked.

import type { Fetcher } from "../api"
import { shelf } from "../prefs"
import { createStore } from "../store"
import { createCalls, type Calls } from "./calls"
import type { Happening } from "./fresh"

const encoder = new TextEncoder()
type Asked = { method: string; path: string; key: string | null; body: Record<string, unknown>; token: string; headers: Record<string, string> }
type Route = (asked: Asked) => unknown
/** An answer that is no plain data: a refusal, a request, a job. */
export class Said {
  constructor(readonly status: number, readonly body: unknown, readonly headers: Record<string, string> = {}) {}
}
export const refuse = (status: number, code: string, detail = "No.", more: object = {}): Said => new Said(status, { code, title: code, detail, next: "", retry: null, request: "rq_1", ...more })

export const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
export async function until(done: () => boolean, ms = 4_000): Promise<void> {
  for (const end = Date.now() + ms; !done(); ) {
    if (Date.now() > end) throw new Error(`This never happened: ${String(done)}`)
    await wait(5)
  }
}

export function standIn(routes: Record<string, Route | unknown>) {
  const asked: Asked[] = []
  const lines = new Set<ReadableStreamDefaultController<Uint8Array>>()
  /** What each number led to, as the service keeps it. */
  const kept = new Map<string, { status: number; answer: unknown }>()
  const state = { down: false, /** The next answers to a change are lost, after it was done or before. */ lose: null as null | "answer" | "question", slow: 0, n: 1, opened: 0, from: [] as (string | null)[] }
  const mark = (): string => `ev_test_${state.n}`

  const door: Fetcher = async (path, init) => {
    if (state.down) throw new TypeError("refused")
    const headers = init?.headers as Record<string, string>
    const token = String(headers.Authorization ?? "").replace("Bearer ", "")
    if (path === "/api/v1/events") {
      state.opened += 1
      state.from.push(headers["Last-Event-ID"] ?? null)
      return new Response(new ReadableStream<Uint8Array>({ start(to) {
        lines.add(to)
        to.enqueue(encoder.encode(": here\n\n"))
        init?.signal?.addEventListener("abort", () => {
          if (lines.delete(to)) to.error(new DOMException("aborted", "AbortError"))
        })
      } }))
    }
    const one: Asked = { method: init?.method ?? "GET", path: path.replace("/api/v1", ""), key: headers["Idempotency-Key"] ?? null, body: init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {}, token, headers }
    asked.push(one)
    const at = mark()
    if (state.slow) await wait(state.slow)
    if (one.path.startsWith("/calls/")) {
      const was = kept.get(one.path.slice(7))
      return Response.json({ known: !!was, done: !!was, status: was?.status ?? null, answer: was?.answer ?? null })
    }
    const lose = one.method === "POST" ? state.lose : null
    if (lose === "question") throw new TypeError("broken")
    const route = routes[`${one.method} ${one.path}`] ?? routes[one.path] ?? routes[one.path.split("?")[0]!]
    const before = one.key ? kept.get(one.key) : undefined
    const answer = before ? new Said(before.status, before.answer) : route === undefined ? refuse(404, "not-found") : typeof route === "function" ? await (route as Route)(one) : route
    const said = answer instanceof Said ? answer : new Said(200, answer)
    if (one.key && said.status < 400) kept.set(one.key, { status: said.status, answer: said.body })
    if (lose === "answer") throw new TypeError("broken")
    return new Response(JSON.stringify(said.body), { status: said.status, headers: { "Daychain-Mark": at, ...said.headers } })
  }

  return {
    door,
    asked,
    state,
    routes,
    kept,
    /** How often this was asked for. */
    times: (path: string): number => asked.filter((each) => `${each.method} ${each.path}` === path || each.path === path).length,
    tell(event: Partial<Happening> & { type: string }): void {
      state.n += 1
      const whole = { mark: mark(), at: 1, project: "shop", id: null, says: "", ...event }
      for (const line of lines) line.enqueue(encoder.encode(`id: ${whole.mark}\ndata: ${JSON.stringify(whole)}\n\n`))
    },
    gap(): void {
      for (const line of lines) line.enqueue(encoder.encode(`event: gap\nid: ${mark()}\ndata: {"mark":"${mark()}"}\n\n`))
    },
    /** Every open line ends. */
    drop(): void {
      for (const line of [...lines]) {
        lines.delete(line)
        line.close()
      }
    },
    lines: () => lines.size,
  }
}

/** What a factory with these projects answers to the calls of the screens, with nothing in it but what is given. */
export function routesOf(projects: Readonly<Record<string, { name: string; tasks?: unknown[]; agents?: unknown[]; can?: string[] }>>, may: string[] = ["chats.create", "chats.send", "agents.message"]): Record<string, unknown> {
  const list = (items: unknown[] = []) => ({ items, next: null, mark: null })
  const all = Object.entries(projects).map(([id, { name, can = may }]) => ({ id, name, state: "running", holds: [], can }))
  const routes: Record<string, unknown> = {
    "/me": { kind: "person", person: { id: "olive", name: "Olive", role: "owner" }, may, asks: [] },
    "/status": { words: "", mark: "", name: "Factory", projects: all },
    "/projects": list(all),
    ...Object.fromEntries(["/questions", "/asks", "/approvals", "/proposals", "/trouble", "/chats"].map((path) => [path, list()])),
  }
  for (const project of all) {
    const { tasks = [], agents = [] } = projects[project.id]!
    const at = `/projects/${project.id}`
    Object.assign(routes, { [at]: project, [`${at}/tasks`]: list(tasks), [`${at}/agents`]: list(agents), [`${at}/goals`]: list(), [`${at}/messages`]: list(), [`${at}/changes`]: list(), [`${at}/attempts`]: list() })
    for (const agent of agents as { id: string }[]) routes[`${at}/agents/${agent.id}`] = { agent, attempts: list() }
    for (const task of tasks as { id: string }[]) routes[`${at}/tasks/${task.id}`] = { words: "", mark: "", task, spec: { title: "", goal: "What is asked for.", accept: [], paths: [], testPaths: [], read: [], check: "test", fulfils: [] }, attempts: [], handoffs: [], findings: [], questions: [], messages: [], decisions: [], change: null }
  }
  return routes
}

const made: Calls[] = []
export function open(factory: ReturnType<typeof standIn>, id = "here", token: string | null = "t") {
  const login = createStore<{ token: string | null }>({ token })
  const ended: string[] = []
  const calls = createCalls({ door: factory.door, login, shelf: shelf(id), onSignedOut: () => (ended.push(String(login.get().token)), login.set({ token: null })) })
  made.push(calls)
  return { calls, login, ended }
}
export const closeAll = (): void => made.splice(0).forEach((calls) => calls.stop())
