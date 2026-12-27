// What api/ gets from the service, and what the service reads through the same ports: each project whatever its engine is, the answers of people on
// their way to an engine, the Orchestrator's chat in the forms of api/operations, and the list of projects with those that were put away.

import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import type { ApiOptions, CallAt, Handlers, ProjectPort, Service as ForApi } from "../../api/contract"
import { all, type Input, type Name, type Output } from "../../api/operations"
import { createEnginePort } from "../../api/src/ports/engine"
import { createStorePort } from "../../api/src/ports/store"
import type { EngineAdapter } from "./adapters/adapter"
import { recordCall, records } from "./audit"
import type { Bus } from "./bus"
import type { Shapes } from "./doors/shapes"
import { liftRestored } from "./doors/holds"
import { engineDoor, type Engines } from "./engines/index"
import type { By, Orchestrator } from "./http/types"
import { namedPort } from "./messages/named"
import { openThings, type Things } from "./messages/things"
import type { Log, Own, SettingsNow, WorkMore } from "./parts"
import { codeIn, codeOf, no } from "./no"
import type { Chat } from "./orchestrator/chat"
import { pageOf } from "./page"
import type { PeopleHere } from "./people"
import { allows } from "./people/roles"
import { factoryHeld } from "./projects/handlers"
import type { Projects } from "./projects/index"
import type { ChatMessage, ChatSession, Id, Millis } from "./protocol"
import type { Store } from "./store"

type Out<N extends Name> = Output<N>
type Actor = Out<"chats.list">["items"][number]["by"]
export type ForApiOptions = {
  home: string; version: string; store: Store; bus: Bus; adapters: Map<Id, EngineAdapter>; engines: Engines; projects: Projects; people: PeopleHere; settings: SettingsNow; log: Log; shape: Shapes; now: () => Millis
  orchestrator: () => Orchestrator | { unavailable: string }
  listed: () => { id: Id; name: string }[]
  /** Whether an improvement waits for a yes there. The engine knows nothing of it. */
  improving?: (project: Id) => boolean
  /** What an agent is called, by its seat. */
  nameOf?: (project: Id, seat: Id) => string
  /** What the codes of a project stand for. The messages read the same. */
  things?: Things
  /** The private sockets of engines that somebody else starts, by project. */
  sockets?: ReadonlyMap<Id, string>
}

export function forApi({ home, version, store, bus, adapters, engines, projects, people, settings, log, shape, now, orchestrator, listed, improving = () => false, nameOf = (_, seat) => seat, things = openThings({ nameOf, now }), sockets = new Map() }: ForApiOptions) {
  // ── Projects ───────────────────────────────────────────────────────────────

  const made = new Map<Id, { of: string; port: ProjectPort }>()
  /** The engine itself while it can be asked. Otherwise what the service has read of it, so that a project is never nowhere. */
  function portOf({ id, name }: { id: Id; name: string }): ProjectPort | null {
    const is = engines.view(id)?.is, given = sockets.get(id), door = given !== undefined ? (existsSync(given) ? given : null) : is === "up" || is === "silent" ? doorOf(id) : null, adapter = adapters.get(id), of = door ? `${door} ${name}` : "store", kept = made.get(id)
    if (kept?.of === of) return kept.port
    if (!door && !adapter) return null
    const port = beginning(namedPort(door ? createEnginePort({ id, name, socket: door }) : resting(createStorePort({ id, store, adapter: adapter!, now, answered: item => bus.publish({ type: "attention", workstream: item.workstream, items: [item] }) })), nameOf, things))
    made.set(id, { of, port })
    return port
  }
  /** With what comes before work can go on there. The engine knows nothing of it, and one that works has it too, when its rules were changed. */
  function beginning(port: ProjectPort): ProjectPort {
    const first = () => (projects.rows().some(({ id }) => id === port.id) ? projects.waitsFor(port.id) : null)
    return {
      ...port,
      read: (async (name: Name, input: unknown, signal: AbortSignal) => {
        const found = await (port.read as (name: Name, input: unknown, signal: AbortSignal) => Promise<unknown>)(name, input, signal)
        if (name !== "projects.get") return found
        const it = first(), project = found as Out<"projects.get">
        return { ...project, waiting: project.waiting + Number(improving(port.id)), ...(it && { waitsFor: it.what, since: it.since }) }
      }) as ProjectPort["read"],
      rests() {
        const it = first(), name = JSON.stringify(projects.rows().find(({ id }) => id === port.id)?.name ?? port.id)
        // One that works goes on with the rules that were agreed to before.
        if (!it || engines.view(port.id)?.is === "up") return null
        return it.what === "setup" ? { no: "not-now", detail: `${name} is not set up yet, so nobody can work on it.`, next: "Answer its questions first, with projects.setup." }
          : it.what === "yes" ? { no: "not-now", detail: `${name} waits for an owner's yes to its rules. Until then nobody works on it.`, next: "An owner reads them with approvals.get and says yes with approvals.give." }
          : { no: "engine-silent", detail: `${name} is just starting.`, next: "Try the same again in a few seconds.", retry: 3 }
      },
    }
  }
  /**
   * A project of ours without an engine. Its reason is that of this moment: nothing "ends by itself" that waits for a person, and what waits for one counts.
   */
  function resting(port: ProjectPort): ProjectPort {
    const row = projects.rows().find(({ id }) => id === port.id)
    if (!row) return port
    const waits = (): number => { const now = projects.rows().find(({ id }) => id === port.id), factory = projects.factory(port.id); return Number(now?.archived === null && (now.state === "new" || (factory !== null && !factory.inForce && factory.state === "waiting"))) }
    const read = async (name: Name, input: unknown, signal: AbortSignal): Promise<unknown> => {
      const found = await (port.read as (name: Name, input: unknown, signal: AbortSignal) => Promise<unknown>)(name, input, signal), { resting, ...why } = projects.silent(port.id)
      if (name === "projects.get") return { ...(found as Out<"projects.get">), ...why, holds: factoryHeld(home, now()), waiting: (found as Out<"projects.get">).waiting + waits(), ...(resting ? { working: 0 } : {}) }
      if (!resting) return found
      // The record still calls a try running that ended with its engine. The engine writes its end down when it runs again.
      if (name === "attempts.list") { const list = found as Out<"attempts.list">; return { ...list, items: (input as Input<"attempts.list">).outcome === "running" ? [] : list.items.map(cutOff) } }
      if (name === "attempts.get") { const one = found as Out<"attempts.get">; return { ...one, attempt: cutOff(one.attempt) } }
      if (name === "tasks.get") { const one = found as Out<"tasks.get">; return { ...one, attempts: one.attempts.map(cutOff) } }
      if (name === "agents.get") { const one = found as Out<"agents.get">; return { ...one, attempts: { ...one.attempts, items: one.attempts.items.map(cutOff) } } }
      return found
    }
    // A copy that was put back holds the whole factory with a file. Where no engine runs that could take it away, it is taken away here.
    const act: ProjectPort["act"] = async (call, input, as, along) => {
      if (call !== "work.resume" || !factoryHeld(home, now()).some(({ reason }) => reason === "restored")) return port.act(call, input, as, along)
      if (!along?.try) liftRestored(home)
      return { ok: true, says: "Work goes on.", id: null }
    }
    return { ...port, read: read as ProjectPort["read"], act }
  }
  const cutOff = (attempt: Out<"attempts.list">["items"][number]): Out<"attempts.list">["items"][number] => (attempt.outcome === "running" ? { ...attempt, outcome: "stopped", reason: "Cut off when its engine stopped." } : attempt)
  const doorOf = (id: Id): string | null => { const factory = projects.factory(id)?.factory.id, part = projects.part(id); return factory && part ? engineDoor(home, factory, part.id) : null }
  function ports(): ProjectPort[] {
    const here = listed()
    for (const id of made.keys()) if (!here.some(item => item.id === id)) made.delete(id)
    return here.flatMap(item => portOf(item) ?? [])
  }
  const isGone = (error: unknown): boolean => codeIn(error) === "not-found"

  const own: Own = {
    "projects.list": {
      async run({ archived = false, after, limit }, at) {
        const items: Out<"projects.list">["items"] = []
        for (const port of ports()) {
          const found = await port.read("projects.get", { project: port.id }, at.signal).catch((error: Error) => still(port.id, listed().find(({ id }) => id === port.id)?.name ?? port.id, "unreachable", error.message))
          // Its questions are not answered yet. That is a state of its own, because there is something to do.
          items.push({ ...found, can: canOf(port), ...(projects.rows().some(row => row.id === port.id && row.state === "new") ? { state: "new" as const } : {}) })
        }
        if (archived) for (const row of projects.rows()) if (row.archived !== null) items.push(still(row.id, row.name, "stopped", "It is put away. Its record stays."))
        return pageOf(items, { after, limit })
      },
    },
  }
  const still = (id: Id, name: string, state: "stopped" | "unreachable", reason: string): Out<"projects.get"> => ({
    id, name, state, reason, holds: [], counts: { todo: 0, in_progress: 0, in_review: 0, done: 0, canceled: 0 }, waiting: 0, working: 0, spend: { today: 0, limit: null, total: 0 }, branch: "", can: [], updated: now(),
  })
  /** What its engine does, and what the service does for every project. */
  let forEvery: Name[] = []
  const canOf = (port: ProjectPort): Name[] => [...new Set([...all.map(([name]) => name).filter(name => port.can(name)), ...forEvery])]

  const more: Pick<WorkMore, "answer" | "goal"> = {
    async answer(item, { option, text }, as) {
      const socket = engines.socket(item.workstream)
      if (!socket) {
        // An engine that is meant to be there comes back. Where there is none, the record is where an answer ends.
        const meant = projects.rows().some(({ id, archived, state }) => id === item.workstream && archived === null && state === "set")
        return { ok: !meant, note: meant ? "Its engine does not run." : "Nothing here takes answers.", answered: "saved" }
      }
      const found = await socket.look()
      if (!found) return { ok: false, note: "Its engine does not answer.", answered: "saved" }
      // policy.ts makes the id of an item from that of the question: "<project>:q:<question>:<mark>:<when>".
      const id = item.id.slice(item.workstream.length + 1).split(":")[1] ?? "", question = found.questions.find(question => question.id === id)
      // It arrived the last time, and only the word about it was lost. Or the work does not need it any more.
      if (question?.state !== "open") return { ok: true, note: "The engine has it.", answered: "received" }
      const label = item.options.find(({ id }) => id === option)?.label, chosen = option === null ? null : question.options.find(option => option.label === label)
      if (chosen === undefined) return { ok: false, note: "The question has other options now.", answered: "saved" }
      const { ok, note } = await socket.act({ kind: "question.answer", question: question.id, option: chosen?.key ?? null, text }, as.replace(/^person:/, ""))
      return { ok, note, answered: !ok ? "saved" : found.holds.length ? "received" : "continued" }
    },
    async goal(project, goal) {
      const port = ports().find(({ id }) => id === project)
      if (!port?.can("goals.get")) return null
      return await port.read("goals.get", { project, goal }, AbortSignal.timeout(20_000)).catch(error => (isGone(error) ? null : Promise.reject(error)))
    },
  }

  // ── The Orchestrator's chat ────────────────────────────────────────────────

  const ORCHESTRATOR: Actor = { kind: "agent", id: "orchestrator", name: "Quin", for: null, through: "factory" }
  const talk = (): Orchestrator => { const it = orchestrator(); return "unavailable" in it ? no("not-now", it.unavailable) : it }
  /** The chat refuses with a status only. */
  async function asked<T>(work: () => T | Promise<T>): Promise<T> {
    try { return await work() } catch (error) { const status = (error as { status?: unknown }).status; if (codeIn(error) || typeof status !== "number") throw error; return no(codeOf(status), (error as Error).message) }
  }
  const person = ({ id, name }: { id: Id; name: string }): Actor => ({ kind: "person", id: id || "unknown", name, for: null, through: "app" })
  const chatOut = (chat: ChatSession): Out<"chats.create"> => { const { id, workstream, title, created, updated, by, shared } = shape.session(chat); return { id, project: workstream, title, by: person(by), shared, created, updated } }
  /** The words from before the catalogue. Every other card is called like its operation. */
  const KINDS: Record<string, Name> = { pause: "work.pause", resume: "work.resume", idea: "goals.create", direct: "goals.create" }
  function proposalOut(id: Id): Out<"proposals.confirm"> {
    const found = store.proposal(id) ?? no("not-found", "There is no proposal with that id.", { at: "proposal" }), { kind, title, detail, text, askedBy, seen, state, note } = shape.proposal(found.proposal, store.chatSession(found.session)?.workstream ?? null, shape.asker(found.message))
    return { id, kind: KINDS[kind] ?? kind, title, detail, text, askedBy: person(askedBy), seen, state, note }
  }
  function messageOut(message: ChatMessage): Out<"chats.get">["items"][number] {
    const author = { id: message.role === "user" ? store.chatAsked(message.id)?.person ?? "" : "", name: message.author }
    return {
      id: message.id, chat: message.session, from: message.role === "user" ? person(author) : ORCHESTRATOR, body: message.body, steps: message.steps.map(({ tool, input, done, error }) => ({ tool, input, done, error })),
      proposals: message.proposals.map(({ id }) => proposalOut(id)), state: message.state, error: message.error, cost: message.cost, model: message.model, at: message.at,
    }
  }
  const byOf = ({ caller }: CallAt): By => (caller.kind === "nobody" ? no("signed-out", "Sign in first.") : { person: caller.person.id, id: caller.kind === "program" ? `program:${caller.program.id}` : caller.signIn, user: caller.kind === "program" ? caller.program.name : caller.person.name, role: caller.person.role, surface: caller.surface })
  /** One that this person may read. Of a private one of somebody else nobody is told that it is there. A program reads what everybody reads. */
  function chatOf(id: Id, at: CallAt): ChatSession {
    const { caller } = at, found = store.chatSession(id), it = talk(), open = found !== null && (caller.kind === "person" ? it.mayRead(id, caller.person.id) : it.mayRead(id, ""))
    return open ? found! : no("not-found", "There is no chat with that id.", { at: "chat" })
  }
  /** One that this person may write in. api/ sees no project in such a call and asks for the role in the factory. The role in the project counts. */
  function mine(id: Id, at: CallAt): { chat: ChatSession; by: By } {
    const chat = chatOf(id, at), by = byOf(at), role = (by.person && people.book.role(by.person, chat.workstream)) || by.role
    return allows(role, "member") ? { chat, by: { ...by, role } } : no("role", `This needs the member role in this project. You have the ${role} role there.`)
  }
  const reader = ({ caller }: CallAt): Id => (caller.kind === "person" ? caller.person.id : "")
  const cardOf = (id: Id, at: CallAt): Out<"proposals.confirm"> => { const found = store.proposal(id); if (found && !talk().mayRead(found.session, reader(at))) no("not-found", "There is no proposal with that id.", { at: "proposal" }); return proposalOut(id) }
  async function settle(id: Id, seen: string, at: CallAt, verb: "confirm" | "dismiss"): Promise<Out<"proposals.confirm">> {
    const before = cardOf(id, at), by = byOf(at), it = talk()
    if (before.state !== "open" && before.state !== "stale") no("settled", `This proposal is already ${before.state}.`, { now: before })
    // Saying no to something that no longer fits is always right.
    if (before.seen !== seen || (before.state === "stale" && verb === "confirm")) no("changed", before.state === "stale" ? "This no longer fits: the project is not as it was." : "The proposal is not the one you saw.", { at: "seen", now: before })
    await asked(() => (verb === "confirm" ? it.confirmProposal(id, by) : it.dismissProposal(id, by)))
    return proposalOut(id)
  }
  const chat = {
    "chats.list": { run: async ({ project, after, limit }, at) => pageOf((project === undefined ? listed().map(({ id }) => id) : [listed().find(({ id }) => id === project)?.id ?? no("not-found", "There is no project with that id.", { at: "project" })]).flatMap(id => store.chatSessions(id)).filter(({ id }) => talk().mayRead(id, reader(at))).sort((a, b) => b.updated - a.updated).map(chatOut), { after, limit }) },
    "chats.create": {
      async run({ project, shared = true }, at) {
        if (!store.workstream(project)) no("not-found", "There is no project with that id.", { at: "project" })
        if (!shared && at.caller.kind !== "person") no("wrong", "Only a person can begin a conversation that nobody else reads.", { at: "shared" })
        return chatOut(await asked(() => talk().createSession(project, byOf(at), { private: !shared })))
      },
    },
    "chats.get": { run: async ({ chat, after, limit }, at) => { const { id } = chatOf(chat, at); return pageOf((await asked(() => talk().listMessages(id))).map(messageOut), { after, limit }) } },
    "chats.send": { async run({ chat, text }, at) { const { by } = mine(chat, at), { user, reply } = await asked(() => talk().send(chat, text, by)); return { asked: messageOut(user), reply: messageOut(reply) } } },
    "chats.stop": { async run({ chat }, at) { mine(chat, at); await asked(() => talk().stop(chat)); return { ok: true as const } } },
    "proposals.list": {
      async run({ project, after, limit }, at) {
        const rows = store.openProposals({ workstream: project })
        return pageOf(rows.filter(({ chat }) => talk().mayRead(chat, reader(at))).map(({ id }) => proposalOut(id)), { after, limit })
      },
    },
    "proposals.confirm": {
      run: ({ proposal, seen }, at) => settle(proposal, seen, at, "confirm"),
      async would({ proposal }, at) { const { title, text } = cardOf(proposal, at); return { would: [title, ...text.split("\n").filter(Boolean)].map(line => line.slice(0, 1_500)), possible: true, costs: null, files: [] } },
    },
    "proposals.dismiss": { run: ({ proposal, seen }, at) => settle(proposal, seen, at, "dismiss") },
  } satisfies Handlers
  /** The rest of what somebody can do with a conversation. `Service.chat` in api/contract.ts has no place for these. */
  const moreChat = {
    "chats.change": { async run({ chat, title, shared, model }, at) { const { by } = mine(chat, at); return chatOut(await asked(() => whole().change(chat, by, { title, shared, model }))) } },
    "chats.remove": {
      async run({ chat }, at) { const { by } = mine(chat, at); await asked(() => whole().remove(chat, by)); return { ok: true as const } },
      async would({ chat }, at) { const { id, title } = chatOf(chat, at), said = store.chatMessages(id).length; return { would: [`Deletes the conversation ${JSON.stringify(title)} with ${said === 1 ? "its message" : `its ${said} messages`}. What came of it stays.`], possible: true, costs: null, files: [] } },
    },
    "chats.branch": { async run({ chat, message }, at) { const { by } = mine(chat, at); return chatOut(await asked(() => whole().branch(chat, message, by))) } },
    "chats.queue": { async run({ chat, messages }, at) { const { by } = mine(chat, at); return chatOut(await asked(() => whole().queue(chat, messages, by))) } },
    "chats.export": { async run({ chat }, at) { chatOf(chat, at); return whole().exported(chat) } },
  } satisfies Handlers
  const whole = (): Chat => { const it = talk(); return "exported" in it ? it as Chat : no("not-now", "Conversations are not there yet. Try again in a moment.") }

  // ── The rest ───────────────────────────────────────────────────────────────

  /** With `more`: what the service answers itself. api/contract.ts has no field for it yet. */
  function service(answers: Own): ForApi & { more: Own } {
    const { "tokens.list": list, "tokens.create": create, "tokens.revoke": revoke, "invites.create": invite, "invites.accept": accept } = people.handlers
    forEvery = all.filter(([name, { in: input }]) => answers[name] && input.properties?.["project"]).map(([name]) => name)
    return {
      record: entry => recordCall(store, entry), records: input => records(store, input), chat,
      tokens: { "tokens.list": list, "tokens.create": create, "tokens.revoke": revoke, "invites.create": invite, "invites.accept": accept },
      get factory() { const trees = new Set(projects.rows().flatMap(({ tree }) => tree ?? [])); return trees.size === 1 ? { folder: [...trees][0]! } : null },
      more: answers,
    }
  }
  return {
    ports, own: { ...own, ...moreChat }, more, chat,
    options: (answers: Own): ApiOptions => ({
      home, version, projects: ports, people, service: service(answers), now, secrets: secretsIn(`${home}/api.secrets.json`, log),
      get addresses() { const { address } = settings.now(); return address ? [address] : [] },
    }),
  }
}

/** What webhooks and inlets sign with, in a file of its own that only this user can read. */
export function secretsIn(file: string, log: Pick<Log, "hide">): ApiOptions["secrets"] {
  const read = (): Record<string, string> => (existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, string>) : {})
  const write = (all: Record<string, string>): void => { const next = `${file}.new`; writeFileSync(next, JSON.stringify(all), { mode: 0o600 }); chmodSync(next, 0o600); renameSync(next, file) }
  for (const value of Object.values(read())) log.hide(value)
  return {
    get: name => { const all = read(); return Object.hasOwn(all, name) ? all[name]! : null },
    set(name, value) { log.hide(value); write({ ...read(), [name]: value }) },
    remove(name) { const { [name]: _, ...rest } = read(); write(rest) },
  }
}
