// A whole service with sample data in a folder of its own: the real record, the real people and the demo project of server/, and with `engine` also
// a real engine on a throwaway repository whose models are scripted. Nothing here costs money, needs the network or touches a factory of somebody.

import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { serve, type Served } from "../../engine/src/serve"
import type { World, world as makeWorld } from "../../engine/test/engine/support"
import { createFixture } from "../../server/src/adapters/fixture"
import { recordCall, records } from "../../server/src/audit"
import { createBus } from "../../server/src/bus"
import { openPeople, type PeopleHere } from "../../server/src/people"
import { openStore, type Store } from "../../server/src/store"
import { createSync } from "../../server/src/sync"
import { FIRST_GRANT, HEADERS, PREFIX, type Answer, type ApiOptions, type Caller, type Client, type Grant, type Handlers, type Options, type ProjectPort, type Role, type SignIn } from "../contract"
import { CallError } from "../ends"
import { all, isBuilt, needs, sample, type Name, type Output } from "../operations"
import { makeClient } from "../src/client"
import { createApi, type Joined, type More } from "../src/index"
import { createEnginePort } from "../src/ports/engine"
import { createStorePort } from "../src/ports/store"

/** The demo project, and the one with an engine. */
export const DEMO = "demo", GREETER = "greeter"
export type Stand = {
  url: string
  /** Somebody of the factory. The owner Anna can say yes with `word`. */
  person(role: Role): Promise<SignIn>
  program(grant?: Partial<Grant>): Promise<SignIn>
  word: string
  stop(): Promise<void>
}
export type StandOptions = {
  port?: number
  /** Also a project with a real engine. With what the cast does and the project's own settings, when it matters. */
  engine?: boolean | NonNullable<Parameters<typeof makeWorld>[0]>
  now?: () => number
  chat?: ApiOptions["service"]["chat"]
  more?: Handlers
  /** Also what only the whole service of server/ answers, with an example in the right form in its place. The real answers are in server.test.ts. */
  rest?: boolean
  addresses?: string[]
  /** Other projects than the demo. */
  projects?: () => ProjectPort[]
} & Partial<More>
/** The same with everything that the tests of this folder look into. */
export type Inner = Stand & {
  home: string; api: Joined; store: Store; people: PeopleHere; world: World | null; log: string[]; secrets: Map<string, string>; outside: object[]
  ids: Record<Role, string>
  /** A client with the sign-in, over HTTP. */
  as(who: Role | SignIn): Client
  /** The same person past HTTP. */
  caller(role: Role): Extract<Caller, { kind: "person" }>
  /** One bare request. */
  bare(method: string, path: string, o?: { as?: SignIn | null; body?: unknown; headers?: Record<string, string> }): Promise<Response>
  /** Somebody, Anna unless it says so, answers a request. */
  settle(code: string, yes?: boolean, role?: Role): Promise<Output<"asks.get">>
  /** A program of somebody else than Anna, and the one who calls when it calls. */
  programOf(role: Role, grant?: Partial<Grant>): Promise<{ signIn: SignIn; caller: Extract<Caller, { kind: "program" }> }>
  /** The engine does not answer any more, and answers again. */
  quiet(is: boolean): Promise<void>
  /** The service ends and starts again with the same folder and the same address. */
  again(): Promise<void>
}

/** The service answers these itself, though only the engine is missing for them. */
const BROUGHT: readonly string[] = ["agents.hold", "agents.go_on", "exchanges.stop", "exchanges.allow"]
const examples = (): Handlers => Object.fromEntries(all.filter(([name, it]) => it.at === "service" && (it.needs.some(id => needs[id].in !== "engine") || BROUGHT.includes(name)) && isBuilt(it)).map(([name, it]) => [name, { run: async () => sample(it.out) }])) as Handlers
const NAMES: Record<Role, string> = { owner: "Anna", member: "Ben", viewer: "Vera" }, FROM = 4300, TO = 4319
export const startStand = async (o: StandOptions = {}): Promise<Inner> => {
  const home = mkdtempSync(join(tmpdir(), "dcs-")), log: string[] = [], outside: object[] = [], secrets = new Map<string, string>(), now = o.now ?? Date.now, word = "seven yellow boats sail"
  const store = openStore(join(home, "control.db")), people = openPeople({ store, now }), bus = createBus(10_000, 0), adapter = createFixture({ now })
  const sync = createSync({ store, bus, adapter, workstream: { id: DEMO, name: "Garden shop" }, now })
  await sync.catchUp()
  sync.start(100)
  const ids = {} as Record<Role, string>, tokens = {} as Record<Role, string>
  for (const role of ["owner", "member", "viewer"] as const) {
    const { id } = people.book.add(NAMES[role], role)
    ids[role] = id
    tokens[role] = people.book.addDevice(id, { name: `Laptop of ${NAMES[role]}`, surface: "desktop", way: "here", login: null }, null).token
  }

  let world: World | null = null, engine: Served | null = null
  const ports: ProjectPort[] = [createStorePort({ id: DEMO, store, adapter, now, pollMs: 50 })]
  const socket = join(home, "engine.sock"), answer = async (): Promise<void> => { engine = await serve(world!.engine, { socket, clock: world!.options.clock! }) }
  if (o.engine) {
    const given = o.engine === true ? {} : o.engine
    world = await (await import("../../engine/test/engine/support")).world({ ...given, options: { machines: async () => [], ...given.options } })
    await answer()
    ports.push(createEnginePort({ id: GREETER, name: "Greeter", socket }))
  }

  mkdirSync(join(home, "service"), { recursive: true, mode: 0o700 })
  const { "tokens.list": list, "tokens.create": create, "tokens.revoke": revoke, "invites.create": invite, "invites.accept": accept } = people.handlers
  const options = {
    home: join(home, "service"), version: "0.0.0-test", projects: o.projects ?? (() => ports), people, addresses: o.addresses ?? [], now: o.now,
    service: { record: (entry: Parameters<ApiOptions["service"]["record"]>[0]) => recordCall(store, entry), records: (input: Parameters<ApiOptions["service"]["records"]>[0]) => records(store, input), chat: o.chat ?? null, tokens: { "tokens.list": list, "tokens.create": create, "tokens.revoke": revoke, "invites.create": invite, "invites.accept": accept }, factory: null, more: { ...(o.rest ? examples() : {}), ...people.handlers, ...o.more } },
    secrets: { get: (name: string) => secrets.get(name) ?? null, set: (name: string, value: string) => void secrets.set(name, value), remove: (name: string) => void secrets.delete(name) },
    name: () => "Test factory", key: () => null, log: (line: string) => void log.push(line), outside: { add: (left: object) => void outside.push(left) }, checks: o.checks ?? (async () => [{ what: "Git", ok: true, must: true, found: "git version 2.50.1", fix: null }]),
    here: () => (port ? `http://127.0.0.1:${port}` : null), ...(o.reach ? { reach: o.reach } : {}), ...(o.beatMs === undefined ? {} : { beatMs: o.beatMs }),
  } satisfies Omit<ApiOptions, "service"> & Partial<More> & { service: ApiOptions["service"] & { more: Handlers } }
  const open = (): Joined => { const api = createApi(options); people.endPrograms = api.endPrograms; return api }

  let port = o.port ?? 0, api = open()
  const listen = (at: number) => Bun.serve({ hostname: "127.0.0.1", port: at, idleTimeout: 10, async fetch(request, server) { return await api.fetch(request, { from: server.requestIP(request)?.address ?? "", here: true, surface: "command", timeout: (request, seconds) => server.timeout(request, seconds) }) ?? new Response("Not one of ours.", { status: 404 }) } })
  const free = (): ReturnType<typeof listen> => { if (port) return listen(port); for (let at = FROM; at <= TO; at++) try { return listen(at) } catch { /* Somebody has it. */ } throw new Error(`Every port from ${FROM} to ${TO} is taken.`) }
  let server = free()
  port = server.port!

  const url = `http://127.0.0.1:${port}`, clients: Client[] = []
  const as = (who: Role | SignIn): Client => { const client = makeClient({ where: "the stand", fetch: (path, init) => fetch(`${url}${path}`, init), close() {} }, typeof who === "string" ? { kind: "person", token: tokens[who] } : who); clients.push(client); return client }
  const caller = (role: Role): Extract<Caller, { kind: "person" }> => { const found = people.byToken(tokens[role])!; return { kind: "person", person: found.person, signIn: found.signIn, surface: found.surface } }
  async function done<N extends Name>(name: N, input: unknown, role: Role = "owner", options: Options = {}): Promise<Output<N>> {
    const answer = await api.call(caller(role), name, input, { key: crypto.randomUUID(), ...options }) as Answer<Output<N>>
    if (answer.got === "problem") throw new CallError(answer.problem)
    if (answer.got !== "data") throw new Error(`${name} gave ${answer.got === "ask" ? `an ask: ${answer.ask.does.join(" ")}` : answer.got}.`)
    return answer.data
  }
  const shows = new Set<Role>(), prepare = async (role: Role): Promise<void> => { if (!shows.has(role)) { shows.add(role); await done("proofs.add", { kind: "word", name: `Word of ${NAMES[role]}`, answer: word }, role) } }
  await prepare("owner")

  const settle: Inner["settle"] = async (code, yes = true, role = "owner") => { if (yes) await prepare(role); const { seen } = await done("asks.get", { ask: code }, role); return await done("asks.settle", { ask: code, seen, yes, ...(yes ? { proof: { kind: "word", answer: word } } : {}) }, role) }
  let made = 0
  const programOf: Inner["programOf"] = async (role, grant = {}) => {
    const { days: _, ...first } = FIRST_GRANT, whole = { ...first, may: [...first.may], ends: now() + 30 * 86_400_000, ...grant } as Grant
    const answer = await api.call(caller(role), "programs.create", { kind: "script", name: `Test program ${++made}`, grant: whole }, { key: crypto.randomUUID() })
    if (answer.got !== "ask") throw new Error(`A program was let in without a proof: ${JSON.stringify(answer)}`)
    const token = ((await settle(answer.ask.code, true, role)).result as { token?: string } | null)?.token, program = (await done("programs.list", { limit: 200 }, role)).items.find(program => program.name === `Test program ${made}`)
    if (!token || !program) throw new Error("The program has no sign-in.")
    return { signIn: { kind: "program", token }, caller: { kind: "program", person: caller(role).person, program: { id: program.id, name: program.name, grant: program.grant }, signIn: "test", surface: "agent", says: null } }
  }
  return {
    url, home, store, people, world, log, secrets, outside, ids, word, as, caller, settle, programOf, get api() { return api },
    person: async role => ({ kind: "person", token: tokens[role] }),
    program: async grant => (await programOf("owner", grant)).signIn,
    bare: (method, path, { as = null, body, headers = {} } = {}) => fetch(`${url}${path.startsWith("/") ? "" : `${PREFIX}/`}${path}`, { method, redirect: "manual", headers: { ...(as ? { authorization: `Bearer ${as.token}` } : {}), ...(body === undefined ? {} : { "content-type": "application/json" }), ...(method === "POST" ? { [HEADERS.key]: crypto.randomUUID() } : {}), ...headers }, ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }) }),
    async quiet(is) { if (!is) return answer(); await engine?.stop(); engine = null },
    async again() { await server.stop(true); await api.close(); api = open(); server = listen(port) },
    async stop() {
      for (const client of clients) client.close()
      await server.stop(true)
      await api.close()
      people.close()
      sync.stop()
      await engine?.stop()
      await world?.close()
      store.close()
      rmSync(home, { recursive: true, force: true })
    },
  }
}
