// Puts the service of the calls together: what server/ gives (projects, people, the record, its own handlers) and what is here. Nobody calls a
// handler past the dispatcher, also not the parts for agents, for browsers and for pages.

import { join } from "node:path"
import type { Api, ApiOptions, Caller, CreateApi, Handlers, Id, Inside, Millis, Part, ProjectPort, Role } from "../contract"
import type { Input, Name, Output } from "../operations"
import { problem } from "../ends"
import { isName, needs, operationNames, operation } from "../operations"
import { createAsks, type Asks } from "./asks"
import { checksHere } from "./checks"
import { createDispatch, isGiven, type Dispatch } from "./dispatch"
import { createEvents, type Only } from "./events"
import { createFiles } from "./files"
import { accessOwns, letIn } from "./handlers/access"
import { agentOwns } from "./handlers/agents"
import { callOwns } from "./handlers/calls"
import { changeOwns } from "./handlers/changed"
import { changingOwns } from "./handlers/changing"
import { claimOwns } from "./handlers/claims"
import { factoryOwns } from "./handlers/factory"
import { goalOwns } from "./handlers/goals"
import { improvementOwns } from "./handlers/improvements"
import { lessonOwns } from "./handlers/lessons"
import { memoryOwns } from "./handlers/memory"
import { partOwns } from "./handlers/parts"
import { projectOwns } from "./handlers/projects"
import { recordOwns } from "./handlers/records"
import { serviceOwns } from "./handlers/service"
import { remarkOwns } from "./handlers/remarks"
import { talkOwns } from "./handlers/talk"
import { webhookOwns } from "./handlers/webhooks"
import { createHttp } from "./http"
import { createJobs, whoOf, type Stayed } from "./jobs"
import { createMade } from "./made"
import type { Actor, Kit, Own, Owns, Port } from "./kit"
import { agentsPart } from "./mcp"
import { oauthPart } from "./oauth"
import { confirmPart } from "./pages"
import { SERVICE } from "./ports/shape"
import { createPrograms, type Cost } from "./programs"
import { createProofs } from "./proofs"
import { refuse } from "./refuse"
import { always, createRights, seesProject } from "./rights"
import { newId, openApiStore } from "./store"
import { quote } from "./words"
import { createWebhooks, reach as reachOutside, type Reach } from "./webhooks"

/** What server/ can give besides, and what tests put in the place of the world outside. All of it may be left out. */
export type More = {
  /** The factory's name for people, and its public key. */
  name(): string
  key(): string | null
  log(line: string): void
  /** Told of everything that a webhook lets out: Outside in server/src/parts.ts. */
  outside: { add(left: { at?: Millis; project: Id | null; host: string; why: string; allowedBy: string; calls?: number; bytes?: number; refused?: number }): void }
  reach: Reach
  /** How often a quiet stream says something. */
  beatMs: number
  checks(signal: AbortSignal): Promise<Output<"factory.doctor">["lines"]>
  /**
   * The address on which the service really listens on its own computer, "http://127.0.0.1:4317", or null without a port. A passkey counts only for the
   * page at an address that is known. Without this one, and without an address in the settings, no passkey counts at all.
   */
  here(): string | null
  /** Long work that did not end with the service, such as an exchange of its program. It is told to its end here. */
  stayed: Stayed[]
}
/** What the service's own parts use of this one: long work, files that came in, and the end of somebody's programs. The shapes are those of server/src/parts.ts. */
export type Joined = Api & {
  jobs: { start(name: Name, o: { project: Id | null; by: Caller | null; says: string }, work: (job: { signal: AbortSignal; say(text: string, part?: number | null): void; stays(): void }) => Promise<unknown>): Output<"jobs.get"> }
  /** How many changes are being made at this moment, and how much long work goes on beside `except`. What stops the factory waits for them. */
  busy(except?: Id): { calls: number; jobs: number }
  /** With a sentence every new change is refused with it, until it is null again. Reading goes on. */
  pause(why: string | null): void
  sent(id: Id, by: Caller): string | null
  /** Ends for good what works for this person, and says how many that were. */
  endPrograms(person: Id): number
  /**
   * What no engine tells and only the service sees: an answer in a conversation, an improvement, and something wrong with the factory itself. `only`: for a
   * conversation that not everybody reads, and with `closed` for a room that is not open. `says` never holds what was written in it.
   */
  tell(event: { type: "chat.answered" | "message.posted" | "message.changed" | "turn.changed" | "exchange.changed" | "wish.changed" | "improvement.changed" | "improvement.asks" | "trouble.began" | "trouble.ended"; project: Id | null; id: Id; says: string; only?: Only | null }): void
}

const FOLLOW_MS = 2_000, SWEEP_MS = 30_000
export const createApi = (o: ApiOptions & Partial<More>): Joined => {
  const now = o.now ?? Date.now, log = o.log ?? ((line: string) => console.error(`api: ${line}`)), run = crypto.randomUUID(), store = openApiStore(join(o.home, "api.db"))
  let factory = store.get("factory")
  if (!factory) { factory = newId("f"); store.set("factory", factory) }
  // What the service itself still has to build may stand there with nothing in it. It is not offered, and the dispatcher says so in the catalogue's words.
  const later = (name: string): boolean => isName(name) && operation(name).needs.some(id => !needs[id].done && needs[id].in === "server")
  const more = Object.fromEntries(Object.entries((o.service as { more?: Handlers }).more ?? {}).filter(([name]) => !later(name))) as Handlers, brought = { ...more, ...o.service.chat, ...o.service.tokens } as Owns, ports = (): Port[] => o.projects() as Port[], portOf = (id: Id): Port | null => ports().find(port => port.id === id) ?? null
  const actor = (caller: Caller): Actor => (caller.kind === "nobody" ? { kind: "person", id: "nobody", name: "Somebody without a sign-in", for: null, through: caller.surface } : caller.kind === "program" ? { kind: "program", id: caller.program.id, name: caller.program.name, for: caller.person.name, through: caller.surface } : { kind: "person", id: caller.person.id, name: caller.person.name, for: null, through: caller.surface })

  /** server/src/people knows roles for single projects. A service without them has one for everything. */
  const people = o.people as ApiOptions["people"] & { roleOf?(who: { person: Id; role: Role }, project: Id | null): Role; nameFault?(name: string): string | null }
  const role = (caller: Caller, project: Id | null): Role => (caller.kind === "nobody" ? "viewer" : project === null ? caller.person.role : people.roleOf?.({ person: caller.person.id, role: caller.person.role }, project) ?? caller.person.role)

  const events = createEvents({ store, now, log, ...(o.beatMs === undefined ? {} : { beatMs: o.beatMs }) })
  const programs = createPrograms({ store, now, person: id => o.people.get(id), costs, ...(people.nameFault ? { nameFault: name => people.nameFault!(name) } : {}) })
  const listens = (): string[] => [...o.addresses, ...[o.here?.() ?? []].flat()]
  const proofs = createProofs({ store, now, addresses: listens, kept: (person, gone) => void events.add({ type: "log", project: null, id: gone.id, says: `A way to say yes that you have already was used, so ${quote(gone.name)} is not needed any more and was taken away. It was waiting because somebody said that all your ways were lost.`, only: { people: [person], program: null } }) }), files = createFiles({ store, now, folder: join(o.home, "sent") }), made = createMade({ store, now, folder: join(o.home, "exports") })
  const jobs = createJobs({ store, now, log, ...(o.stayed ? { stayed: o.stayed } : {}), told: (job, who) => void events.add({ type: "job.changed", project: job.project, id: job.id, says: job.says, data: job, only: { people: who.startsWith("person:") ? [who.slice(7)] : [], program: who.startsWith("program:") ? who.slice(8) : null } }) })
  const base = o.reach ?? reachOutside
  const hooks = createWebhooks({ store, now, log, secrets: o.secrets, async reach(url, init) {
    const left = (refused: number): void => o.outside?.add({ project: null, host: URL.parse(url)?.host ?? "", why: "A webhook", allowedBy: "webhooks.create", calls: 1, bytes: Buffer.byteLength(init.body ?? ""), refused })
    try { const answer = await base(url, init); left(0); return answer } catch (error) { left(1); throw error }
  } })
  const unhook = events.hear(seen => hooks.hear(seen))

  /** What everything in a project cost so far. For what a program may still spend. */
  async function costs(project: Id): Promise<{ goals: Cost[]; tasks: Cost[] }> {
    const port = portOf(project), signal = AbortSignal.timeout(20_000), found = { goals: [] as Cost[], tasks: [] as Cost[] }
    if (!port) return found
    const over = ["done", "done_with_exceptions", "canceled"]
    if (port.can("goals.list")) for (let after: string | undefined; ;) { const part = await port.read("goals.list", { project, limit: 200, ...(after ? { after } : {}) }, signal); found.goals.push(...part.items.map(goal => ({ id: goal.id, usd: goal.spent, open: !over.includes(goal.state), goal: null }))); if (!part.next) break; after = part.next }
    for (let after: string | undefined; ;) { const part = await port.read("tasks.list", { project, limit: 200, ...(after ? { after } : {}) }, signal); found.tasks.push(...part.items.map(task => ({ id: task.id, usd: task.cost, open: !["done", "canceled"].includes(task.status), goal: task.goal }))); if (!part.next) break; after = part.next }
    return found
  }
  /** A handler that the service brought, past the dispatcher: only for pictures that this folder makes of several answers. */
  async function own<N extends Name>(name: N, input: Input<N>, at: Parameters<Kit["own"]>[2]): Promise<Output<N> | null> {
    const handler = brought[name]
    if (!handler) return null
    const given = await (handler.run as (input: Input<N>, at: unknown) => Promise<unknown>)(input, at)
    return (isGiven(given) ? given.data : given) as Output<N>
  }

  let asks!: Asks, dispatch!: Dispatch
  const kit: Kit = {
    o, run, now, store, programs, proofs, events, jobs, files, made, hooks, log, actor, role, own, brought: name => (brought[name] as Own<typeof name> | undefined) ?? null,
    get asks() { return asks },
    ports: caller => ports().filter(port => seesProject(caller, port.id)),
    can: port => operationNames.filter(name => operation(name).in.properties?.project && dispatch.works(name, port)),
    who: whoOf, port: at => (at.port as Port | null) ?? refuse("not-found", "There is no such project."), sees: seesProject, works: (name, port) => dispatch.works(name, port),
    // Each call inside another one has its own right, and that is the right of this moment: a program that was shut out in between does nothing more.
    async call(name, input, at, more = {}) {
      const caller = at.still()
      return caller ? dispatch.call(caller, name, input, { ...more, signal: at.signal }, { inside: true, from: at.from, door: at.door, request: at.request, still: at.still }) : { got: "problem", problem: problem("signed-out", "Whoever called was signed out or shut out in between. Nothing more was done.", { request: at.request }) }
    },
    may: (caller, name, project) => dispatch.may(caller, name, project), known: actor => dispatch.known(actor),
    hears(caller, { event, only }) {
      if (caller.kind === "nobody" || (event.project !== null && !seesProject(caller, event.project))) return false
      if (!only) return true
      return caller.kind === "program" ? only.program === caller.program.id : only.people.includes(caller.person.id) || (!only.closed && caller.person.role === "owner")
    },
    async added(person, at) {
      const known = (o.people.get(person) as { added?: Millis } | null)?.added ?? (await own("people.list", { limit: 200 }, at).catch(() => null))?.items.find(one => one.id === person)?.added
      if (known !== undefined) return known
      // A service that does not know it: since this folder saw them first.
      const seen = store.get(`seen/${person}`)
      if (!seen) store.set(`seen/${person}`, String(now()))
      return seen ? Number(seen) : now()
    },
    device: async at => (at.caller.kind === "person" ? (await own("devices.list", { person: at.caller.person.id, limit: 200 }, at))?.items.find(device => device.id === (at.caller as { signIn: Id }).signIn) ?? null : null),
    about: async at => ({ name: o.name?.() ?? "Daychain", key: o.key?.() ?? null, zone: (await own("factory.settings", {}, at).catch(() => null))?.zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone }),
    checks: signal => o.checks?.(signal) ?? checksHere({ home: o.home, ports: ports(), signal }),
    shut(id, forGood) { const after = programs.stop(id, forGood); asks.drop(id); jobs.drop(`program:${id}`); return after },
  }
  // Those of this folder come first: where both have one, ours uses the other one for what it needs.
  const mine: Owns = Object.assign({}, ...[factoryOwns, projectOwns, claimOwns, goalOwns, changingOwns, agentOwns, changeOwns, remarkOwns, talkOwns, partOwns, memoryOwns, lessonOwns, accessOwns, recordOwns, webhookOwns, callOwns, serviceOwns, improvementOwns].map(make => make(kit))), handlers: Owns = { ...brought, ...mine }
  const rights = createRights({ handlers, programs, works: (name, port) => dispatch.works(name, port), allowedAgain: (program, name, input) => asks.allowedAgain(program, name, input), fresh: signIn => proofs.fresh(signIn) })
  dispatch = createDispatch({ store, now, run, log, options: o, handlers, rights, programs, jobs, events, made, actor, role, brought: new Set((Object.keys(brought) as Name[]).filter(name => !Object.hasOwn(mine, name))), asks: () => asks, port: portOf, letIn: (input, says) => letIn(input as Input<"programs.create">, says) })
  asks = createAsks({
    store, now, factory, name: () => o.name?.() ?? "Daychain", addresses: listens, shown: proofs.shown, actor, role, trial: row => dispatch.trial(row), perform: (row, by) => dispatch.perform(row, by),
    async proven(caller, digest, proof, name) {
      // A passkey or the app a moment ago is enough for an ordinary decision.
      if (!proof) return !always(name) && proofs.fresh(caller.signIn) ? null : "A yes needs proof that you are there: the app, your passkey, or your word."
      const wrong = await proofs.wrong(caller.person.id, digest, proof, caller.signIn)
      // A window is trusted for a while after this. A terminal is not: other programs use the same sign-in there.
      if (!wrong && ["app", "browser"].includes(caller.surface)) proofs.shown(caller.signIn, proof.kind)
      return wrong
    },
    told: (type, ask, only) => void events.add({ type, project: ask.project, id: ask.id, says: type === "ask.made" ? `${ask.by.name} asks for a yes: ${ask.does[0] ?? ask.operation} The code is ${ask.code}.` : `The request ${ask.code} of ${ask.by.name} is settled: ${ask.state}.`, data: { id: ask.id, code: ask.code, state: ask.state, operation: ask.operation }, only }),
  })

  // What changes something is counted, so that nobody takes the factory away in the middle of a yes. What makes a job only waits for it afterwards.
  let doing = 0, paused: string | null = null
  const call: Dispatch["call"] = async (caller, name, input, options, come) => {
    const changes = isName(name) && operation(name).effect === "changes" && !options?.try
    if (changes && paused !== null) return { got: "problem", problem: problem("not-now", paused, { retry: 30, next: "Try it again in a minute." }) }
    const counts = changes && operation(name as Name).takes === "moment"
    if (counts) doing++
    try { return await dispatch.call(caller, name, input, options, come) } finally { if (counts) doing-- }
  }
  const parts: Part[] = [], http = createHttp({
    now, log, addresses: () => o.addresses, parts: () => parts, call,
    person(token) { const found = o.people.byToken(token); return found && { kind: "person", ...found } },
    program(token) {
      const sign = programs.byToken(token), program = sign && programs.get(sign.id), person = program && o.people.get(program.for.id)
      return !sign || !program ? null : program.state !== "on" || !person ? "off" : { kind: "program", person, program: { id: program.id, name: program.name, grant: program.grant }, signIn: sign.signIn }
    },
  })
  const api: Joined = {
    fetch: http.fetch, call: (caller, name, input, options) => call(caller, name, input, options), offered: (caller, project) => dispatch.offered(caller, project),
    jobs: { start(name, { project, by, says }, work) {
      return jobs.start(name, { project, says, who: by ? whoOf(by) : "service", by: by ? actor(by) : SERVICE }, async job => { let last = says; const result = await work({ signal: job.signal, stays: job.stays, say(text, part) { last = text; job.says(text, part ?? undefined) } }); return { says: last, result } })
    } },
    busy: except => ({ calls: doing, jobs: jobs.list().filter(({ job }) => job.ended === null && job.id !== except).length }),
    pause(why) { paused = why },
    sent: (id, by) => files.where(id, whoOf(by)),
    endPrograms: person => programs.of(person).filter(program => program.state !== "ended").map(program => kit.shut(program.id, true)).length,
    // These say that there is something to read in a room, and never what. Whoever reads what happened as a story leaves them out.
    tell: ({ type, project, id, says, only = null }) => void events.add({ type, project, id, says, only, ...(/^(message|turn|exchange|wish)\./.test(type) && { small: true }) }),
    async close() {
      clearInterval(following)
      clearInterval(sweeping)
      for (const part of parts) part.close()
      await jobs.close()
      await Promise.all([events.close(), hooks.close()])
      unhook()
      store.close()
    },
  }
  const inside: Inside & { person(id: Id): ReturnType<ApiOptions["people"]["get"]> } = { api, callerOf: http.callerOf, proofs, signIns: programs, name: () => o.name?.() ?? "Daychain", addresses: () => o.addresses, version: o.version, now, person: id => o.people.get(id) }
  // A way in that cannot be opened is no reason to lose the others.
  for (const [name, make] of [["agents", agentsPart], ["sign-in from outside", oauthPart], ["pages", confirmPart]] as const) try { parts.push(make(inside)) } catch (error) { log(`The way in for ${name} could not be opened: ${error instanceof Error ? error.message : String(error)}`) }

  const guarded = (what: string, work: () => void) => (): void => { try { work() } catch (error) { log(`${what} broke: ${error instanceof Error ? error.stack ?? error.message : String(error)}`) } }
  const follow = guarded("Following the projects", () => events.follow(ports() as ProjectPort[])), sweep = guarded("Tidying up", () => { asks.sweep(); jobs.sweep(); files.sweep(); made.sweep(); hooks.sweep(); proofs.sweep(); events.sweep() })
  follow()
  sweep()
  const following = setInterval(follow, FOLLOW_MS), sweeping = setInterval(sweep, SWEEP_MS)
  following.unref?.()
  sweeping.unref?.()
  return api
}
createApi satisfies CreateApi
