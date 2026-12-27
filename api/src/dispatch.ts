// The one road for every call, whichever way it came in: HTTP, the agents' door, a step of another call, or a request that a person said yes to.
// In this order, and nothing in between:
//
//   known, and answered here     → not-found, only-here, not-built
//   the input                    → wrong
//   rights that need no look     → signed-out, person-only, role, not-allowed        (rights.ts)
//   the key                      → the answer of the first time, running, key-used   (keys.ts)
//   limits, and whether a person decides → limit, or a request                        (rights.ts, asks.ts)
//   try, or do it, and one line on the record

import { LIMITS, type Answer, type ApiOptions, type Caller, type CallAt, type Id, type Millis, type Name, type Options, type Problem, type Role, type Trial, type Who } from "../contract"
import { problem } from "../ends"
import { commandName, fault, isName, operation, operationNames, params, target } from "../operations"
import type { Asks } from "./asks"
import type { Events } from "./events"
import { findOperations } from "./find"
import { asJson, digest, fit } from "./fit"
import { digestOf, written } from "./hidden"
import type { Jobs } from "./jobs"
import type { Made } from "./made"
import { keyOf, withKey, type Done } from "./keys"
import type { Actor, At, Gives, Own, Owns, Port } from "./kit"
import type { Programs } from "./programs"
import { brokenBy, isRefusal, problemOf, refuse, Refused, Unsure } from "./refuse"
import { enough, isOver, onlySome, projectOf, type No, type Rights } from "./rights"
import { keepOf } from "./run"
import { complete } from "./shown"
import type { ApiStore, Row } from "./store"
import { count, line, quote } from "./words"

/** What the line knows, and what is done for somebody inside. None of it is ever taken from the call itself. */
export type Come = {
  from?: string; body?: ReadableStream<Uint8Array> | null; request?: string
  /** Over the private socket. */
  door?: boolean
  still?: () => Caller | null
  /** Inside of another call: it counts there. */
  inside?: boolean
  /** A person has said yes to exactly this, and who it was. */
  ask?: Id; yes?: Who; fetches?: boolean
}
export type Dispatch = {
  call(caller: Caller, name: string, input: unknown, options?: Options, come?: Come): Promise<Answer>
  may(caller: Caller, name: Name, project: Id | null): "yes" | "makes-an-ask" | "not-allowed" | "not-here" | "not-built"
  offered(caller: Caller, project: Id | null): Name[]
  works(name: Name, port?: CallAt["port"]): boolean
  /** What a request would do now, for whoever asked. */
  trial(row: Row): Promise<Pick<Trial, "would" | "costs">>
  /** Carries a request out after the yes. */
  perform(row: Row, by: Extract<Caller, { kind: "person" }>): Promise<Answer>
  /** The same caller with the rights of this moment. */
  fresh(caller: Caller): Caller | null
  /** Somebody of whom an engine only knows the id, with their name. */
  known(actor: Actor): Actor
}
type Own_ = Own<Name>

/** What the service adds to a project whose engine can do something else. */
const RESTS_ON: Partial<Record<Name, Name>> = { "projects.status": "projects.get", "work.hand_over": "goals.create" }
const ofEngine = /^(projects\.(get|status)|work\.|goals\.|contracts\.|plans\.|tasks\.|attempts\.|agents\.|changes\.|merges\.|findings\.|proof\.|validations\.|questions\.|decisions\.|messages\.list$|memory\.|lessons\.|limits\.|autonomy\.|spending\.)/
/** Where it stands whether a thing is there, by the field that names it. `list`: what to call one of its items. */
const THINGS: Record<string, { by: Name; list?: string }> = {
  goal: { by: "goals.get" }, task: { by: "tasks.get" }, change: { by: "changes.get" }, question: { by: "questions.get" }, attempt: { by: "attempts.get" }, chat: { by: "chats.get" }, program: { by: "programs.get" }, job: { by: "jobs.get" }, ask: { by: "asks.get" },
  proposal: { by: "proposals.list", list: "open proposal" }, webhook: { by: "webhooks.list", list: "webhook" }, device: { by: "devices.list", list: "device" }, token: { by: "tokens.list", list: "token" },
  "shares/id": { by: "shares.list", list: "share" }, "people/person": { by: "people.list", list: "person" }, "invites/invite": { by: "invites.list", list: "invite" }, "proofs/id": { by: "proofs.list", list: "way to show that you are there" },
}
const KEY = /^[\x21-\x7e]{8,200}$/
/** A handler that says no and not why has only said what would have happened. That must not be read as the reason. */
const notPossible = (would: readonly string[], why?: string): string => why || `This is not possible as things are now, and the operation does not say why.${would.length ? ` It was about this: ${would[0]}` : ""}`
export const isGiven = (value: unknown): value is Gives<unknown> => typeof value === "object" && value !== null && Object.hasOwn(value, "data") && Object.keys(value).every(name => ["data", "version", "job", "file", "stream", "once"].includes(name))
/** What is shown one time and never kept, also where the service itself makes it. */
export const ONCE: Partial<Record<Name, string[]>> = { "tokens.create": ["token"], "invites.create": ["code", "link"], "invites.accept": ["token"], "programs.create": ["token"], "programs.fetch": ["token"], "programs.renew": ["token"], "webhooks.create": ["secret"], "webhooks.renew": ["secret"], "inlets.create": ["secret", "link"], "inlets.renew": ["secret", "link"], "backups.set_word": ["word"] }
/** What somebody says is kept in one place, so that it is gone when they delete it. For a second call with the same key only its id is kept. */
const SAID: ReadonlySet<Name> = new Set(["messages.post", "messages.again", "messages.change", "messages.withdraw", "messages.forward"] satisfies Name[])
/** Under this name the service keeps what became of a request. No caller has it, so nobody can put something of theirs in the way of a yes. */
const SERVICE_KEYS = "service"
const ENDINGS: Record<string, string> = { "text/html": ".html", "text/csv": ".csv", "application/json": ".json", "application/x-ndjson": ".jsonl", "text/plain": ".txt" }
const fileNameOf = (name: Name, id: Id, type: string): string => `${name.replace(".", "-")}-${id.slice(4)}${ENDINGS[type.split(";")[0]!.trim()] ?? ""}`
const same = (caller: Caller): string => (caller.kind === "program" ? `program:${caller.program.id}` : caller.kind === "person" ? `person:${caller.person.id}` : "nobody")

export function createDispatch(o: {
  store: ApiStore; now(): Millis; run: string
  options: ApiOptions
  /** All of them: those of this folder and those that the service brought. */
  handlers: Owns
  /** Those that the service brought. They look for their project themselves, because it may be one that is put away. */
  brought: ReadonlySet<Name>
  rights: Rights; programs: Programs; asks: () => Asks; jobs: Jobs; events: Events; made: Made
  port(id: Id): Port | null
  actor(caller: Caller): Actor
  /** What this person is there. Somebody can be an owner of one project and only look at another. */
  role(caller: Caller, project: Id | null): Role
  letIn(input: unknown, says: string): Pick<Trial, "would" | "costs">
  log(line: string): void
}): Dispatch {
  const { store, now, handlers, rights, programs } = o
  const own = (name: Name): Own_ | undefined => handlers[name] as Own_ | undefined
  const isOwn = (name: Name): boolean => !o.brought.has(name)

  const works = (name: Name, port?: CallAt["port"]): boolean => {
    if (!own(name)) return false
    return !port || !isOwn(name) || !ofEngine.test(name) || port.can(RESTS_ON[name] ?? name)
  }
  /** Names of people and programs, where an answer only has their ids. An engine knows no more than those. */
  const named = (shape: string, value: object): unknown => (shape === "Actor" ? known(value as Actor) : value)
  const known = (actor: Actor): Actor => {
    if (actor.kind === "person" && actor.name === actor.id) { const person = o.options.people.get(actor.id); return person ? { ...actor, name: person.name } : actor }
    if (actor.kind !== "program") return actor
    const program = actor.name === actor.id ? programs.get(actor.id) : null, person = actor.for === null ? null : o.options.people.get(actor.for)
    return program || person ? { ...actor, name: program?.name ?? actor.name, for: person?.name ?? actor.for } : actor
  }
  /**
   * What a handler can say about it beforehand, and everything that was given. One that cannot say anything is looked at from here: what it names has
   * to be there. More than that only the doing shows, and that is said too.
   */
  const wouldDo = async (name: Name, input: unknown, at: At): Promise<Omit<Trial, "asks" | "problem"> & { why?: string }> => {
    const handler = own(name)!
    if (!handler.would) await isThere(name, input as Record<string, unknown>, at)
    const { stands, ...said }: Awaited<ReturnType<NonNullable<Own_["would"]>>> = handler.would ? await handler.would(input as never, at) : { would: [operation(name).does], possible: true, checked: false, costs: null, files: [] }
    return { ...said, would: complete(name, input, said.would, said.costs, stands) }
  }
  async function isThere(name: Name, input: Record<string, unknown>, at: At): Promise<void> {
    const area = name.split(".")[0]!, project = typeof input.project === "string" ? { project: input.project } : {}
    for (const field of params(operation(name).http?.path ?? "")) {
      const id = input[field], one = THINGS[field] ?? THINGS[`${area}/${field}`]
      if (!one || (typeof id !== "string" && typeof id !== "number") || !own(one.by) || one.by === name) continue
      const answer = await call(at.caller, one.by, { ...(operation(one.by).in.properties?.project ? project : {}), ...(one.list ? { limit: 200 } : { [field]: id }) }, { signal: at.signal }, { inside: true, from: at.from, request: at.request, still: at.still })
      if (answer.got === "problem" && answer.problem.code === "not-found") refuse("not-found", answer.problem.detail, { at: field })
      const found = answer.got === "data" && one.list ? answer.data as { items?: { id?: unknown }[]; next?: unknown } : null
      if (found?.items && !found.next && !found.items.some(item => item.id === id)) refuse("not-found", `There is no ${one.list} ${quote(String(id), 60)}.`, { at: field })
    }
  }

  // ── The record ─────────────────────────────────────────────────────────────

  /** What it was about, and a few words more. Never a secret, and of a conversation only its length. */
  function note(name: Name, input: Record<string, unknown>, data: unknown): { target: string; detail: string } {
    const it = operation(name), ids = params(it.http?.path ?? "").filter(field => field !== "project"), made = (data as { id?: unknown } | null)?.id
    const project = typeof input.project === "string" ? input.project : null, last = ids.map(field => input[field]).filter(value => typeof value === "string" || typeof value === "number").at(-1)
    const rest = Object.entries(input).flatMap(([field, value]) => {
      const s = target(it.in.properties?.[field] ?? {})
      if (field === "project" || ids.includes(field) || s["x-secret"] || value === null || value === undefined) return []
      if (typeof value === "string") return [/^(?:chats|messages|channels|agents)\./.test(name) ? `${field}: ${value.length} characters` : `${field}: ${s["x-foreign"] ? quote(value, 80) : line(value)}`]
      return [typeof value === "object" ? `${field}: ${Array.isArray(value) ? count(value.length, "thing") : "given"}` : `${field}: ${String(value)}`]
    })
    return { target: String(last ?? (typeof made === "string" ? made : null) ?? project ?? "factory"), detail: [project, ...rest].filter(Boolean).join(", ") }
  }
  function record(caller: Caller, name: Name, input: unknown, at: Pick<At, "now" | "from" | "request" | "ask">, end: { ok: boolean; data?: unknown; why?: string; ask?: Id | null }): void {
    const { target, detail } = note(name, input as Record<string, unknown>, end.data)
    // A record that cannot be written must not hide what was done. It stands in the log then.
    try { o.options.service.record({ at: at.now, caller, operation: name, target, detail: end.why ? `${end.why}${detail ? ` (${detail})` : ""}` : detail, ok: end.ok, ask: end.ask ?? at.ask, from: at.from, ...{ request: at.request } }) } catch (error) { o.log(`The record of ${name} could not be written: ${String(error)}`) }
  }

  // ── One call ───────────────────────────────────────────────────────────────

  function fresh(caller: Caller): Caller | null {
    if (caller.kind === "nobody") return caller
    const person = o.options.people.get(caller.person.id)
    if (!person) return null
    if (caller.kind === "person") return { ...caller, person: enough(caller.person.role, person.role) ? person : caller.person }
    const program = programs.get(caller.program.id)
    return program && program.state === "on" ? { ...caller, person, program: { id: program.id, name: program.name, grant: program.grant } } : null
  }

  /** The caller as this project knows them. */
  const there = (caller: Caller, project: Id | null): Caller => { const role = project === null || caller.kind === "nobody" ? null : o.role(caller, project); return role === null || caller.kind === "nobody" || role === caller.person.role ? caller : { ...caller, person: { ...caller.person, role } } }

  async function call(caller: Caller, called: string, given: unknown, options: Options = {}, come: Come = {}): Promise<Answer> {
    const request = come.request ?? `rq_${crypto.randomUUID().slice(0, 13).replace("-", "")}`, no = (code: Problem["code"], detail: string, more: { at?: string; now?: unknown; retry?: number } = {}): Answer => ({ got: "problem", problem: problem(code, detail, { ...more, request }) })
    let name: Name | null = null, input: Record<string, unknown> = {}, at: At | null = null
    try {
      if (!isName(called)) { const near = findOperations(called.replace(/[.:_-]/g, " "), { among: operationNames.filter(it => works(it)) })[0]?.name; return no("not-found", `There is no operation ${quote(called, 60)}.${near ? ` Did you mean ${near}?` : ""}`) }
      name = called
      const it = operation(name), handler = own(name), changes = it.effect === "changes"
      if (caller.kind === "program" && !come.inside) { const wait = programs.count(caller.program.id, caller.says); if (wait !== null) return no("slow-down", `${quote(caller.program.name)} may call ${caller.program.grant.limits.callsPerMinute} times a minute.`, { retry: wait }) }
      if (it.at !== "service") return no("only-here", `${it.except.call ?? "It is done by the command on the computer in question."} The command: daychain ${commandName(name)}`)

      const some = lacksProject(caller, name, given), one = some?.length === 1 && !changes
      if (one) given = { ...(given as object | null), project: some[0] }
      const project = projectOf(given), port = project === null ? null : o.port(project)
      caller = there(caller, project)
      at = { caller, now: now(), request, port, options: { ...(options.if === undefined ? {} : { if: options.if }), ...(options.try ? { try: true } : {}), ...(options.wait === undefined ? {} : { wait: options.wait }) }, signal: options.signal ?? new AbortController().signal, from: come.from ?? "", door: come.door ?? false, body: come.body ?? null, ask: come.ask ?? null, yes: come.yes ?? null, budget: null, fetches: come.fetches ?? false, key: options.key ?? null, once: null, still: come.still ?? (() => fresh(caller)) }
      const here = at
      input = asJson(given ?? {}) as Record<string, unknown>
      if (caller.kind !== "nobody" && handler) { const wrong = fault(it.in, input); if (wrong) return no("wrong", wrong.says, wrong.at ? { at: wrong.at } : {}) }
      const barred = rights.allowed(caller, name, input, at)
      if (barred) return refused(barred)
      if (some && !one) return no("wrong", some.length ? `Say which project: ${some.join(", ")}.` : "It was given no project.", { at: "project" })
      await handler!.within?.(input as never, at)
      if (caller.kind === "nobody") { const wrong = fault(it.in, input); if (wrong) return no("wrong", wrong.says, wrong.at ? { at: wrong.at } : {}) }
      if (project !== null && !port && isOwn(name)) return no("not-found", `There is no project ${quote(project, 60)}.`, { at: "project" })
      if (options.if !== undefined && !it.guard) return no("wrong", `${name} does not look at a version. Leave ${changes ? "`if`" : "it"} out.`, { at: "if" })
      if (it.guard === "must" && options.if === undefined && !options.try) return no("if-needed", "Say which version you saw, so that nobody's change is lost.", { at: "if" })
      if (options.key !== undefined && !come.inside && !come.ask && !KEY.test(options.key)) return no("wrong", "A key has 8 to 200 letters, digits and signs.", { at: "key" })
      if (options.try && changes) return await tried(name, input, at)
      if (it.repeat === "key" && options.key === undefined) return no("key-needed", `${name} needs a key, so that it is never done twice. Take a random value and send the same one when you try again.`)

      const mark = o.events.mark(), work = async (): Promise<Done> => {
        const may = come.ask ? "yes" as const : await rights.settled(caller, name!, input, here)
        if (typeof may === "object") return { answer: refused(may) }
        if (may !== "yes") return { answer: await asks(name!, input, here) }
        try { return await done(name!, input, here, options) } catch (error) {
          if (changes) record(caller, name!, input, here, { ok: false, why: isRefusal(error) ? `${error instanceof Unsure ? "not known whether it was done" : error.code}: ${line(error.message)}` : "broken" })
          throw error
        }
      }
      const answer = options.key === undefined || !changes ? (await work()).answer : await withKey({
        store, now: at.now, run: o.run, who: come.ask ? SERVICE_KEYS : same(caller), key: options.key, operation: name, body: digestOf(name, input, options.if ?? null), looks: handler!.found !== undefined,
        // With the day in it, because a key is free again after one. An engine keeps what it did under this name for good.
        since: first => { here.once = digest([same(caller), come.ask ?? null, options.key, name, written(name!, input), Math.floor(first / LIMITS.keyMs)]) },
        read: kept => { if (kept.got === "job") { const found = o.jobs.get(kept.id); return found && { got: "job", job: found.job } } const ask = o.asks().get(caller, kept.id); return ask && { got: "ask", ask } },
        async broke(since) {
          if (!handler!.found) throw new Unsure("engine-silent", "The factory stopped in the middle of this call before, and nobody can tell whether it was done. Look at how things stand, and use a new key if it was not.")
          const found = await handler!.found(input as never, here, since)
          return found === null ? null : { got: "data", data: shown(name!, found, mark), version: null, mark }
        },
      }, work)
      const said = answer.got === "data" && SAID.has(name) ? (answer.data as { said?: Id }).said : undefined
      if (said !== undefined && answer.got === "data") answer.data = shown(name, await own("messages.get")!.run({ project: (input as { project: Id }).project, message: said } as never, { ...here }), mark)
      return finish(name, answer, mark, options)
    } catch (error) {
      const says = isRefusal(error)
      if (!says) o.log(`${request} ${called} broke: ${error instanceof Error ? error.stack ?? error.message : String(error)}`)
      const why = says ? problemOf(error, request) : brokenBy(error, request)
      return { got: "problem", problem: why }
    }

    function refused(why: No): Answer {
      // What a program tried and may not do is worth a line. A person who clicks something that is not theirs is not.
      if (name && at && caller.kind === "program" && operation(name).effect === "changes" && !options.try) record(caller, name, input, at, { ok: false, why: `${why.no}: ${why.detail}` })
      return no(why.no, why.detail, { retry: why.retry, ...(why.next ? { next: why.next } : {}) })
    }
  }

  /**
   * What the service answers itself is about every project when none is named, and it names them all when one is missing. For a program that was
   * given only some of them that is one of its own. The handlers of this folder look for themselves.
   */
  function lacksProject(caller: Caller, name: Name, given: unknown): readonly Id[] | null {
    return o.brought.has(name) && operation(name).in.properties?.project && (given as { project?: unknown } | null)?.project === undefined ? onlySome(caller) : null
  }
  async function tried(name: Name, input: unknown, at: At): Promise<Answer> {
    const { caller } = at
    try {
      const may = await rights.settled(caller, name, input, at)
      if (typeof may === "object") return { got: "try", trial: { would: [], possible: false, problem: problem(may.no, may.detail, { retry: may.retry, request: at.request, ...(may.next ? { next: may.next } : {}) }), asks: false, costs: null, files: [] } }
      const { why, ...trial } = await wouldDo(name, input, at)
      return { got: "try", trial: { ...trial, asks: trial.possible && may !== "yes", problem: trial.possible ? null : problem("refused", notPossible(trial.would, why), { request: at.request }) } }
    } catch (error) {
      if (!isRefusal(error)) throw error
      return { got: "try", trial: { would: [], possible: false, problem: problemOf(error, at.request), asks: false, costs: null, files: [] } }
    }
  }
  /** Nothing is done. A person sees what would be, and says yes or no. */
  async function asks(name: Name, input: unknown, at: At): Promise<Answer> {
    const { caller } = at, handler = own(name)!, trial = await wouldDo(name, input, at)
    if (!trial.possible) refuse("refused", notPossible(trial.would, trial.why))
    const needs = await handler.needs?.(input as never, at) ?? operation(name).role, ask = o.asks().make({ caller, by: o.actor(caller), name, input, if: at.options.if ?? null, project: projectOf(input), needs, trial })
    if (caller.kind === "program") record(caller, name, input, at, { ok: true, why: `asked, ${ask.code}`, ask: ask.id })
    return { got: "ask", ask }
  }
  async function done(name: Name, input: unknown, at: At, options: Options): Promise<Done> {
    const { caller } = at, handler = own(name)!, mark = o.events.mark()
    let held: { free(): void } | null = null
    if (caller.kind === "program" && handler.spends) {
      await programs.look(caller.program.id)
      const want = await handler.spends(input as never, at)
      // From here until it is set aside nothing else may run, or two goals would get the same money.
      if (want.goals && want.usd === null) at.budget = want.usd = programs.budget(caller.program.id)
      held = programs.book(caller.program.id, want)
    }
    let given: unknown
    try { given = await handler.run(input as never, at) } finally { held?.free() }
    const it = operation(name), whole: Gives<unknown> = isGiven(given) ? given : { data: given }
    if (whole.stream) return { answer: { got: "stream", events: whole.stream } }
    if (whole.file) return { answer: { ...whole.file, fields: shown(name, whole.data, mark) } }
    if (it.effect === "changes") record(caller, name, input, at, { ok: true, data: whole.data })
    if (it.takes === "long") {
      const id = whole.job ?? (whole.data as { id?: string } | null)?.id, wait = Math.min(Math.max(0, options.wait ?? 0), LIMITS.waitSeconds), known = id !== undefined && o.jobs.get(id) !== null
      const job = known ? wait > 0 ? await o.jobs.end(id!, wait, at.signal) : o.jobs.get(id!)!.job : shown(name, whole.data, mark)
      return { answer: { got: "job", job: job as never } }
    }
    return { answer: { got: "data", data: shown(name, whole.data, mark), version: whole.version ?? null, mark }, once: whole.once ?? ONCE[name], ...(SAID.has(name) ? { kept: { said: (whole.data as { id: Id }).id } } : {}) }
  }
  /** What its schema promises, with the place in the record where it does not say one itself. */
  function shown(name: Name, data: unknown, mark: string): unknown {
    const { out } = operation(name), placed = typeof data === "object" && data !== null && target(out).properties?.mark && !(data as { mark?: unknown }).mark ? { ...data, mark } : data
    return fit(out, placed, named)
  }
  function finish(name: Name, answer: Answer, mark: string, options: Options): Answer {
    if (answer.got !== "data") return answer
    // A field that was shown once is empty the second time. Where a text is promised it is an empty one.
    const once = ONCE[name]?.filter(field => target(operation(name).out).properties?.[field]?.type === "string" && (answer.data as Record<string, unknown> | null)?.[field] === null), full = once?.length ? { ...(answer.data as object), ...Object.fromEntries(once.map(field => [field, ""])) } : answer.data
    const data = options.fields?.length ? keepOf(full, options.fields) ?? null : full
    if (operation(name).effect === "reads" && JSON.stringify(data ?? null).length > LIMITS.answerBytes) throw new Refused("too-large", "The answer would be too long. Ask for fewer with `limit`, or for less of each with `fields`.")
    return { ...answer, data, mark: answer.mark ?? mark }
  }

  // ── What somebody could do ─────────────────────────────────────────────────

  function may(whoever: Caller, name: Name, project: Id | null): ReturnType<Dispatch["may"]> {
    const caller = there(whoever, project), it = operation(name)
    if (it.at !== "service") return "not-here"
    const port = project === null ? null : o.port(project), no = rights.allowed(caller, name, project === null ? {} : { project }, { caller, now: now(), request: "", port, options: {}, signal: new AbortController().signal })
    if (no) return no.no === "not-built" ? "not-built" : no.no === "only-here" ? "not-here" : "not-allowed"
    // Where the call itself decides whether it brings what it takes, it can at least be made.
    if (own(name)!.proves) return "yes"
    return (it.person && !it.person.when && !(caller.kind === "person" && it.person.proof === false)) || isOver(caller, name) ? "makes-an-ask" : "yes"
  }

  // ── Requests ───────────────────────────────────────────────────────────────

  /** Whoever asked, as they are now. Null: they are not here any more. */
  function asker(row: Row, by: Extract<Caller, { kind: "person" }> | null): Caller | null {
    if (row.person === "") return by ?? { kind: "nobody", here: true, surface: "command" }
    const person = o.options.people.get(row.person)
    if (!person) return null
    if (!row.program) return by && by.person.id === person.id ? by : { kind: "person", person, signIn: "", surface: "command" }
    const program = programs.get(row.program), through = (JSON.parse(row.by_whom) as Actor).through
    return program?.state === "on" ? { kind: "program", person, program: { id: program.id, name: program.name, grant: program.grant }, signIn: "", surface: through === "factory" ? "call" : through, says: null } : null
  }
  async function trial(row: Row): Promise<Pick<Trial, "would" | "costs">> {
    const input = JSON.parse(row.input) as Record<string, unknown>, name = row.operation as Name
    if (row.person === "") return o.letIn(input, (JSON.parse(row.by_whom) as Actor).name)
    const caller = asker(row, null) ?? refuse("not-allowed", "Whoever asked is not let in any more."), project = projectOf(input), port = project === null ? null : o.port(project)
    if (project !== null && !port && isOwn(name)) refuse("not-found", "The project is not here any more.")
    const at: At = { caller, now: now(), request: "", port, options: row.guard === null ? {} : { if: row.guard }, signal: AbortSignal.timeout(30_000), from: "", door: false, body: null, ask: row.id, budget: null, fetches: false, key: null, once: null, still: () => caller }, { would, costs, possible, why } = await wouldDo(name, input, at)
    return possible ? { would, costs } : refuse("refused", notPossible(would, why))
  }
  async function perform(row: Row, by: Extract<Caller, { kind: "person" }>): Promise<Answer> {
    const caller = asker(row, by), keep = (result: unknown): void => void store.run("UPDATE ask SET result = ? WHERE id = ?", JSON.stringify(result ?? null), row.id)
    const answer: Answer = caller ? await call(caller, row.operation, JSON.parse(row.input), { key: `ask:${row.id}`, ...(row.guard === null ? {} : { if: row.guard }) }, { inside: true, ask: row.id, yes: by.person, fetches: row.person === "" }) : { got: "problem", problem: problem("not-allowed", "Whoever asked is not let in any more.") }
    if (answer.got === "file") {
      const { bytes, sha256, name } = await o.made.keep(row.id, { name: fileNameOf(row.operation, row.id, answer.type), type: answer.type }, answer.body as unknown as AsyncIterable<Uint8Array>)
      keep({ ...(answer.fields as object | null), file: { name, bytes, sha256 } })
      return answer
    }
    // What is shown once is told to the person who said yes, and kept nowhere. With the key the answer lies without it.
    const kept = caller && answer.got === "data" ? keyOf(store, SERVICE_KEYS, `ask:${row.id}`).answer : null
    keep(kept?.got === "data" ? kept.data : answer.got === "job" ? { job: answer.job } : answer.got === "problem" ? { problem: answer.problem } : null)
    return answer
  }

  return { call, may, offered: (caller, project) => operationNames.filter(name => ["yes", "makes-an-ask"].includes(may(caller, name, project))), works, trial, perform, fresh, known }
}

