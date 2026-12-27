// A factory with everything that people/, doors/, notices/ and shares/ make, on a private door and on a port, with stand-ins for what others make: the
// engines (`work`), the operations about projects (`own`) and the calls under /api/v1 (`api`).

import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Caller, CallAt, Handlers, Name, ProjectPort } from "../../api/contract"
import { HEADERS, type HoldReason } from "../../shell/connect/contract/client-contract"
import type { EngineAdapter } from "../src/adapters/adapter"
import { createBus } from "../src/bus"
import { openDoors, openIdentity } from "../src/doors"
import { identityHandlers } from "../src/doors/identity"
import { createApp, listen } from "../src/http"
import type { HttpOptions } from "../src/http/types"
import { openNotices } from "../src/notices"
import { openOutside } from "../src/outside"
import type { Log, Settings, TroubleNow, Troubles, Work, WorkMore } from "../src/parts"
import { openPeople } from "../src/people"
import type { DeviceHere } from "../src/people/book"
import type { Attention, Id, Role, Workstream } from "../src/protocol"
import { openShares } from "../src/shares"
import { openStore } from "../src/store"
import { fakeOrchestrator } from "./http.harness"

export const T0 = Date.UTC(2026, 0, 15, 12)
export const action = (): string => crypto.getRandomValues(Buffer.alloc(16)).toString("base64url")
export type Said = { status: number; body: any; headers: Headers }
export type Ask = { as?: string; body?: unknown; action?: string | null; protocol?: string | null; headers?: Record<string, string> }
export type Factory = Awaited<ReturnType<typeof factory>>

/** The path of a socket has to be short, so not every folder will do. */
export const shortFolder = (): string => realpathSync(mkdtempSync(join(process.platform === "darwin" ? "/tmp" : tmpdir(), "dc-")))

/** What a sync writes for one project. */
export const project = (id: Id, name: string, more: Partial<Workstream> = {}): Workstream => ({
  id, name, engine: "fixture", repo: "", branch: "", state: "running", reason: "Two agents work.", counts: { todo: 1, in_progress: 1, in_review: 0, done: 0, canceled: 0 }, waiting: 0, working: 2, spend: { today: 1.5, cap: 10, total: 20 }, synced: T0, ...more,
})
export const question = (id: Id, more: Partial<Attention> = {}): Attention => ({
  id, workstream: "shop", kind: "question", class: "direction", task: "T1", title: "Which colour?", body: "Advice: green.\n\nWhich colour should the button have?", options: [{ id: "1", label: "Green", detail: "As the logo." }, { id: "2", label: "Blue", detail: "" }],
  opened: T0, resolved: null, resolvedBy: null, answer: null, ...more,
})

export async function factory(change: { settings?: Partial<Settings>; admin?: boolean; own?: Handlers; work?: Partial<Work & WorkMore>; options?: Partial<HttpOptions>; home?: string; carry?: Parameters<typeof openNotices>[0]["carry"] } = {}) {
  const home = change.home ?? shortFolder(), clock = { at: T0 }, now = () => clock.at
  const settings: Settings = {
    name: "Garden shop factory", zone: "Europe/Amsterdam", port: null, bind: "127.0.0.1", hosts: [], address: null, door: join(home, "door.sock"), admin: change.admin ? join(home, "admin.sock") : null,
    localSignIn: false, computersMb: 1024, demo: false, updatesFrom: null, copiesIn: null, copiesKept: 14, ...change.settings,
  }
  const settingsNow = { now: () => settings, follow: () => () => {} }
  const lines: string[] = [], log: Log = { add: (level, part, line) => void lines.push(`${level} ${part} ${line}`), hide() {}, read: () => ({ items: [], next: null }), follow: () => () => {} }
  const wrong = new Map<Id, TroubleNow>(), hearers = new Set<Parameters<Troubles["follow"]>[0]>()
  const troubles: Troubles = {
    put: trouble => { const was = wrong.get(trouble.id), now = { ...trouble, since: was?.since ?? clock.at }; wrong.set(trouble.id, now); for (const hear of hearers) hear({ is: was ? "changed" : "began", trouble: now }) },
    clear: id => { const was = wrong.get(id); if (was && wrong.delete(id)) for (const hear of hearers) hear({ is: "ended", trouble: was }) },
    list: () => [...wrong.values()], follow: hear => { hearers.add(hear); return () => void hearers.delete(hear) },
  }
  const store = openStore(join(home, "control.db")), bus = createBus(), identity = openIdentity(home), run = crypto.randomUUID()
  const people = openPeople({ store, home, settings: settingsNow, log, now })
  const did: [Id, string, string][] = [], holds = new Map<Id, HoldReason[]>()
  const engine = (id: Id): EngineAdapter => ({
    kind: "fixture", close() {}, patch: async () => ({ patch: "", tests: "" }), attempts: async () => [], events: async () => [],
    snapshot: async () => { throw new Error("Not asked for here.") }, spend: async () => ({ today: 1.5, cap: 10, total: 20, days: [], roles: [], wasted: 0 }),
    act: async (what: Parameters<EngineAdapter["act"]>[0], actor: string) => { did.push([id, what.kind, actor]); holds.set(id, what.kind === "pause" ? ["person"] : []); return { ok: true, note: "Done." } },
  }) as unknown as EngineAdapter
  for (const one of [project("shop", "Garden shop"), project("books", "Bookkeeping", { state: "paused", working: 0, spend: { today: 0.5, cap: 5, total: 2 } })]) store.upsertWorkstream(one)
  const work: Work & WorkMore = {
    projects: () => store.workstreams().map(({ id, name }) => ({ id, name })), ready: () => true, working: () => 2, waiting: () => store.workstreams().flatMap(({ id }) => store.attention(id, true)).length, holds: () => [...new Set([...holds.values()].flat())],
    restartWhenQuiet: () => void did.push(["", "restart", ""]), holdsOf: id => holds.get(id) ?? [], ...change.work,
  }
  const notices = openNotices({ store, people, bus, now, zone: () => settings.zone, troubles, log, carry: change.carry })
  const outside = openOutside(store, now), shares = openShares({ store, people, home, now, address: () => settings.address, goal: (project, goal) => work.goal?.(project, goal) ?? Promise.resolve(null), log })
  const own: Handlers = { ...people.handlers, ...notices.handlers, ...shares.handlers, ...outside.handlers, ...identityHandlers({ identity, home, change: to => Object.assign(settings, to) }), ...change.own }
  const orchestrator = fakeOrchestrator(store, now)
  const options: HttpOptions = {
    store, bus, adapters: new Map([["shop", engine("shop")], ["books", engine("books")]]), orchestrator, version: "9.9.9", bind: "127.0.0.1", hosts: [], appDir: join(home, "no-app"), now,
    people, notices, shares, identity, settings: settingsNow, work, troubles, log, home, run, own,
    // What needs a person's yes is tested with the real api/: test/yes.test.ts.
    yes: async () => {},
    ...change.options,
  }
  const app = createApp(options), server = listen(app, "127.0.0.1", 0)
  const doors = await openDoors({ home, store, settings: settingsNow, fetch: app.fetch, people, identity, work, troubles, log, version: "9.9.9", run })

  /** Somebody here, with a device of theirs. */
  function person(name: string, role: Role, o: Partial<Pick<DeviceHere, "surface" | "way">> = {}): { id: Id; device: Id; token: string } {
    const { id } = people.book.add(name, role), made = people.book.addDevice(id, { name: `Laptop of ${name}`, surface: "desktop", way: "ssh", login: null, ...o }, null)
    return { id, device: made.device.id, token: made.token }
  }
  const olive = person("Olive", "owner"), mel = person("Mel", "member"), vic = person("Vic", "viewer"), tokens: Record<string, string> = { olive: olive.token, mel: mel.token, vic: vic.token }

  function request(method: string, path: string, { as, body, action: number, protocol = "2", headers = {} }: Ask): RequestInit & { headers: Record<string, string> } {
    const token = as === undefined ? undefined : (tokens[as] ?? as)
    return {
      method, headers: {
        ...(protocol === null ? {} : { [HEADERS.protocol]: protocol }), ...(token && { authorization: `Bearer ${token}` }), ...(method !== "GET" && number !== null && { [HEADERS.action]: number ?? action() }), ...(body !== undefined && { "content-type": "application/json" }), ...headers,
      }, ...(body !== undefined && { body: JSON.stringify(body) }),
    }
  }
  const read = async (res: Response): Promise<Said> => { const text = await res.text(); let body: unknown = text; try { body = JSON.parse(text) } catch {} return { status: res.status, body, headers: res.headers } }
  /** One call over the private door. */
  const door = async (method: string, path: string, ask: Ask = {}): Promise<Said> => read(await fetch(`http://localhost${path}`, { ...request(method, path, ask), unix: settings.door! } as RequestInit))
  const port = async (method: string, path: string, ask: Ask = {}): Promise<Said> => read(await fetch(`http://127.0.0.1:${server.port}${path}`, request(method, path, ask)))
  const admin = async (method: string, path: string, body?: unknown, host = "localhost"): Promise<Said> => read(await fetch(`http://localhost${path}`, { method, headers: { host, ...(body !== undefined && { "content-type": "application/json" }) }, ...(body !== undefined && { body: JSON.stringify(body) }), unix: settings.admin! } as RequestInit))

  /** One operation as api/ would call it for somebody. */
  async function call<N extends Name>(name: N, input: Record<string, unknown>, by: string | Caller, more: Partial<CallAt> = {}): Promise<any> {
    const who = typeof by === "string" ? people.signedIn(tokens[by]!)! : null
    const caller: Caller = who ? { kind: "person", person: { id: who.person, name: who.user, role: who.role }, signIn: who.id, surface: "app" } : (by as Caller)
    const handler = own[name] ?? (() => { throw new Error(`Nobody answers ${name}.`) })()
    return (handler.run as (input: unknown, at: CallAt) => Promise<unknown>)(input, { caller, now: now(), request: "rq_1", port: null, options: {}, signal: new AbortController().signal, ...more })
  }
  /** The project behind an operation, with these questions. */
  const portOf = (id: Id, questions: Record<Id, Partial<Record<string, unknown>>>): ProjectPort => ({
    id, kind: "engine", can: () => true, act: async () => ({ ok: true, says: "", id: null }), events: async function* () {},
    read: (async (_name: Name, input: { question: Id }) => questions[input.question] ?? (() => { throw Object.assign(new Error("There is no such question."), { code: "not-found" }) })()) as ProjectPort["read"],
  })

  async function stop(): Promise<void> {
    app.close()
    await doors.close()
    await server.stop(true)
    notices.close(); shares.close(); people.close(); store.close()
    if (!change.home) rmSync(home, { recursive: true, force: true })
  }
  return { home, clock, settings, lines, troubles, store, bus, people, book: people.book, notices, shares, outside, own, options, app, doors, orchestrator, did, holds, person, olive, mel, vic, tokens, door, port, admin, call, portOf, stop, run, identity, url: `http://127.0.0.1:${server.port}`, folder: (name: string) => { mkdirSync(join(home, name), { recursive: true }); return join(home, name) } }
}

/** An open stream over the door, one event at a time. */
export async function follow(f: Factory, as: string, query = "", headers: Record<string, string> = {}) {
  const abort = new AbortController()
  const res = await fetch(`http://localhost/api/events${query}`, { headers: { [HEADERS.protocol]: "2", authorization: `Bearer ${f.tokens[as] ?? as}`, ...headers }, unix: f.settings.door!, signal: abort.signal } as RequestInit)
  const reader = res.body!.getReader(), text = new TextDecoder()
  let held = "", over = false
  /** The next event, or null when the stream ended. */
  async function next(ms = 2_000): Promise<any> {
    for (;;) {
      const cut = held.indexOf("\n\n")
      if (cut >= 0) {
        const frame = held.slice(0, cut), data = /^data: (.*)$/m.exec(frame)?.[1]
        held = held.slice(cut + 2)
        if (data) return { id: /^id: (\d+)$/m.exec(frame)?.[1] ?? null, ...JSON.parse(data) }
        continue
      }
      if (over) return null
      const piece = await Promise.race([reader.read(), Bun.sleep(ms).then(() => null)])
      if (!piece) throw new Error("The stream said nothing.")
      if (piece.done) over = true
      else held += text.decode(piece.value, { stream: true })
    }
  }
  /** The next event of this kind. */
  async function until(type: string): Promise<any> { for (;;) { const event = await next(); if (event === null || event.type === type) return event } }
  return { status: res.status, next, until, close: () => abort.abort() }
}
