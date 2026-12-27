// The connectors of one running factory. Gives each session the tools that its
// role may use, compares them with what was approved, keeps the limits and the
// record, and holds every change outside until a person has seen it.

import { bad, good } from "../../../engine/src/tools/result"
import { fault } from "../../../engine/src/tools/schema"
import { bytes } from "../../../engine/src/text"
import { same, valueDigest } from "../../../factory/src/files"
import { entryOf, titleOf as titled } from "../catalogue"
import type { Connectors, ConnectorsOptions, ConnectorState, ConnectorTool, Difference, Digest, EntryTool, Grant, Id, LiveTool, Millis, OutsideCall, Principal, ResolvedConnector, Role, ToolResult, ToolRule } from "../../contract"
import type { Caller } from "./client"
import { outsideCard } from "./card"
import { JUDGES } from "./entry"
import { hostOf, open } from "./open"
import { differences, fits, fromKept, liveTools, placeOf } from "./pin"
import { openStore, openTexts, type Kept } from "./store"
import { inFull, Trouble, troubleOf } from "./trouble"
import { failing, incoming, outgoing, tooDeep, withoutKeys } from "./words"

/** How long a comparison counts, and how soon a service that did not answer is asked again. */
const COUNTS_MS = 10 * 60_000, AGAIN_MS = 60_000
/** A session does not wait longer for a service that is slow. It begins without it. */
const LOOK_MS = 15_000
const IDLE_MS = 5 * 60_000, MOST_PROGRAMS = 4, MOST_WAITING = 5
/** After words of strangers a question that only reads may be this long, in bytes. More of it could carry away what the agent knows. */
const MOST_AFTER_STRANGERS = 2_048

type Connector = ResolvedConnector
type Worker = { attempt: number; role: Role; task: Id | null; person: `person:${string}` | null }
type Look = { state: "ready" | "changed" | "sign_in_again" | "no_answer"; /** For the owner. */ says: string; /** The same without words of others, for an agent. */ plain: string; differences: Difference[]; at: Millis | null; /** Tools that are now as they were approved. */ same: Set<string>; until: Millis; running: Promise<void> | null }
type Line = { caller: Promise<Caller>; connector: string; program: boolean; busy: number; used: Millis }

export async function openConnectors(options: ConnectorsOptions): Promise<Connectors> {
  const { approved, privateTerms, hide } = options, store = openStore(options.folder), texts = openTexts(options.folder)
  const now = options.clock?.now ?? Date.now, dayStart = options.clock?.dayStart ?? ((): Millis => new Date(now()).setHours(0, 0, 0, 0))
  const looks = new Map<string, Look>(), lines = new Map<string, Line>(), read = new Map<string, LiveTool | null>()
  let closed = false
  store.lost(bad("Daychain was stopped while this was on its way. Nobody knows whether it happened. Look there before it is done again."))

  const titleOf = (connector: Connector): string => titled(connector, connector.name)
  const isApproved = (connector: Connector): boolean => connector.pin !== null && connector.pin.at === placeOf(connector)
  const known = (connector: Connector, tool: string): EntryTool | null => { const tools = entryOf(connector)?.tools ?? {}; return Object.hasOwn(tools, tool) ? tools[tool]! : null }
  /** Without a word about it, its answers count as words of strangers. */
  const strange = (connector: Connector): boolean => entryOf(connector)?.strangers ?? true
  const lookKey = (connector: Connector, person: Worker["person"]): string => `${connector.name} ${connector.key?.as === "person" ? person ?? "" : ""}`
  const lookOf = (key: string): Look => { let look = looks.get(key); if (!look) looks.set(key, look = { state: "ready", says: "It was not used yet.", plain: "It was not used yet.", differences: [], at: null, same: new Set(), until: 0, running: null }); return look }

  /** The tool as it was approved. Null when its text is not here or is another one. */
  const approvedTool = (connector: Connector, name: string): LiveTool | null => {
    const wanted = connector.pin && Object.hasOwn(connector.pin.tools, name) ? connector.pin.tools[name]! : null
    if (wanted === null) return null
    const found = read.get(wanted)
    if (found) return found
    const text = texts.read(wanted), tool = text === null ? null : fromKept(text, wanted)
    if (tool && tool.name === name && fits(tool)) { read.set(wanted, tool); return tool }
    return null
  }

  // ── Connections ──

  const drop = async (key: string): Promise<void> => { const line = lines.get(key); lines.delete(key); await line?.caller.then(caller => caller.close()).catch(() => {}) }
  /** One for each session and service, so that the vault knows for whom each request is. */
  const using = async <T>(connector: Connector, who: Worker, signal: AbortSignal | undefined, work: (caller: Caller) => Promise<T>): Promise<T> => {
    const key = `${connector.name}/${who.attempt}/${who.person ?? ""}`
    let line = lines.get(key)
    if (!line) {
      if (closed) throw new Trouble("stopped", "The factory is being stopped.", "no")
      if (connector.image) await room()
      line = lines.get(key)
    }
    if (!line) {
      const by = { factory: options.factory, project: null, by: { kind: "connector" as const, name: connector.name }, role: who.role, task: who.task, attempt: who.attempt, person: who.person }
      lines.set(key, line = { caller: open(connector, by, options, signal), connector: connector.name, program: connector.image !== null, busy: 0, used: now() })
    }
    line.busy++
    try {
      const caller = await line.caller.catch(error => { throw notSent(error) })
      try { return await work(caller) } finally { if (!caller.usable() && lines.get(key) === line) void drop(key) }
    } catch (error) {
      if (await line.caller.then(() => false, () => true) && lines.get(key) === line) lines.delete(key)
      throw error
    } finally { line.busy--; line.used = now() }
  }
  const notSent = (error: unknown): Trouble => { const trouble = troubleOf(error, "The service"); return new Trouble(trouble.why, trouble.message, "no", trouble.challenge, trouble.others) }
  /** Programs of others take memory. The one that was idle for longest makes room. */
  const room = async (): Promise<void> => {
    const programs = [...lines].filter(([, line]) => line.program)
    if (programs.length < MOST_PROGRAMS) return
    const idle = programs.filter(([, line]) => line.busy === 0).sort(([, a], [, b]) => a.used - b.used)[0]
    if (!idle) throw new Trouble("busy", `${MOST_PROGRAMS} programs of connectors are at work. Try again in a moment.`, "no")
    await drop(idle[0])
  }
  const sweep = setInterval(() => { for (const [key, line] of lines) if (line.busy === 0 && now() - line.used > IDLE_MS) void drop(key) }, 30_000)
  sweep.unref()

  // ── Comparing with what was approved ──

  const look = (connector: Connector, who: Worker, fresh = false): Promise<void> => {
    const found = lookOf(lookKey(connector, who.person))
    if (found.running) return found.running
    if (!fresh && now() < found.until) return Promise.resolve()
    const signal = AbortSignal.timeout(LOOK_MS)
    return found.running = using(connector, who, signal, async caller => liveTools(await caller.list(signal))).then(live => {
      const pin = connector.pin!
      for (const tool of live) if (Object.hasOwn(pin.tools, tool.name) && pin.tools[tool.name] === tool.digest) texts.keep(tool.whole)
      const all = differences(pin, live, texts.read), used = all.filter(one => one.what !== "new" && Object.hasOwn(connector.tools, one.tool))
      found.same = new Set(live.filter(tool => tool.fault === null && Object.hasOwn(pin.tools, tool.name) && pin.tools[tool.name] === tool.digest).map(tool => tool.name))
      found.differences = all
      found.state = used.length ? "changed" : "ready"
      found.says = used.length ? `${used.length === 1 ? `"${used[0]!.tool}" is` : `${used.length} tools are`} not as you approved ${used.length === 1 ? "it" : "them"} and ${used.length === 1 ? "is" : "are"} off. The others go on.` : all.length ? "It works. It also offers something new, which is off." : "It works."
      found.plain = found.says
      found.at = now()
      found.until = now() + COUNTS_MS
    }, error => {
      const trouble = troubleOf(error, titleOf(connector))
      found.state = trouble.why === "sign_in" ? "sign_in_again" : "no_answer"
      found.says = clean(inFull(trouble))
      found.plain = clean(trouble.message)
      found.same = new Set()
      found.until = now() + AGAIN_MS
    }).finally(() => { found.running = null })
  }

  // ── One call ──

  const clean = (text: string): string => withoutKeys(hide(text))

  const overLimit = (connector: Connector, tool: string, attempt: number | null): string | null => {
    const { limits, name } = connector, title = titleOf(connector), day = store.since(name, dayStart()), usd = known(connector, tool)?.usd ?? 0
    if (attempt !== null && store.ofSession(attempt, name) >= limits.callsPerSession) return `This session has used ${title} ${limits.callsPerSession} times, and more is not allowed. Go on without it.`
    if (day.calls >= limits.callsPerDay) return `${title} was used ${limits.callsPerDay} times today, and more is not allowed. Go on without it.`
    if (usd > 0 && day.usd + usd > limits.dayUsd) return limits.dayUsd === 0 ? `Calls that cost money are off for ${title}.` : `Today's budget for ${title}, ${limits.dayUsd} USD, is used up. Go on without it.`
    return null
  }

  /** Sends it once. Throws a Trouble that says whether something can have happened. */
  const send = async (connector: Connector, tool: LiveTool, args: Record<string, unknown>, who: Worker, effect: "read" | "change", counts: boolean, signal?: AbortSignal): Promise<ToolResult> => {
    const { name } = connector, title = titleOf(connector), started = now(), host = hostOf(connector)
    const line = { at: started, connector: name, tool: tool.name, attempt: who.attempt, task: who.task, role: who.role, host, args: valueDigest(args), effect }
    const refuse = (why: string): never => { store.end(store.begin({ ...line, usd: 0 }), false, why, 0, 0); throw new Trouble("refused", why, "no") }
    if (store.paused(name)) refuse(`${title} is paused.`)
    const over = overLimit(connector, tool.name, counts ? who.attempt : null)
    if (over) throw new Trouble("refused", over, "no")
    try { outgoing(args, hide, privateTerms) } catch (error) { refuse((error as Error).message) }
    const id = store.begin({ ...line, usd: known(connector, tool.name)?.usd ?? 0 })
    try {
      const answer = await using(connector, who, signal, caller => caller.call({ name: tool.name, schema: (JSON.parse(tool.whole) as { inputSchema?: unknown }).inputSchema }, args, signal))
      if (strange(connector)) store.readStrangers(who.attempt)
      const { text, rest, size } = incoming(answer, title, hide, connector.limits.resultBytes)
      store.end(id, !answer.isError, answer.isError ? "the service says that it did not work" : "", size, now() - started)
      const more = rest === null ? null : await options.keep(who.attempt, `${name}.${tool.name}`, rest).catch(() => "the rest could not be kept; ask for a smaller part")
      return { ok: !answer.isError, text, more }
    } catch (error) {
      const from = troubleOf(error, title), trouble = new Trouble(from.why, clean(from.message), from.reached, null, Object.fromEntries(Object.entries(from.others).map(([key, words]) => [key, clean(words)]))), says = inFull(trouble)
      if (trouble.others.said && strange(connector)) store.readStrangers(who.attempt)
      if (trouble.reached === "no") store.free(id)
      if (trouble.why === "sign_in") { const found = lookOf(lookKey(connector, who.person)); found.state = "sign_in_again"; found.says = says; found.plain = trouble.message; found.same = new Set(); found.until = now() + AGAIN_MS }
      store.end(id, false, `${trouble.why}: ${says}`.slice(0, 300), 0, now() - started)
      throw trouble
    }
  }

  // ── Changes outside ──

  const digestOf = (connector: Connector, tool: LiveTool, args: Record<string, unknown>): Digest => valueDigest({ connector: connector.name, at: placeOf(connector), url: connector.url, headers: connector.headers, tool: tool.name, text: tool.digest, args })
  /** What a file says is never enough for something that Daychain knows to be heavy or to change something. */
  const heavyOf = (connector: Connector, tool: LiveTool): boolean => known(connector, tool.name)?.heavy ?? tool.hints.destroys === true
  const ruleOf = (connector: Connector, tool: LiveTool): ToolRule => { const { rule } = connector.tools[tool.name]!; return heavyOf(connector, tool) || (rule === "read" && known(connector, tool.name)?.effect === "change") ? "ask" : rule }

  const perform = async (call: Kept, connector: Connector, tool: LiveTool, who: Worker, counts: boolean, signal?: AbortSignal): Promise<ToolResult> => {
    let state: OutsideCall["state"], answer: ToolResult
    try {
      answer = await send(connector, tool, call.args, who, ruleOf(connector, tool) === "read" ? "read" : "change", counts, signal)
      state = answer.ok ? "done" : "failed"
    } catch (error) {
      const trouble = troubleOf(error, titleOf(connector))
      state = trouble.reached === "maybe" ? "unknown" : "failed"
      answer = bad(failing(trouble, state === "unknown" ? " It was sent, so it may have happened. It is not sent again by itself. Look there before it is asked for again." : " It did not happen."))
    }
    store.settle(call.id, state, answer)
    return answer
  }

  /** Waits for a person, unless the rule and what this session has read allow it at once. */
  const change = async (connector: Connector, tool: LiveTool, args: Record<string, unknown>, grant: Grant, signal?: AbortSignal): Promise<ToolResult> => {
    const { goal, person, strangers } = options.about(grant), about = known(connector, tool.name), rule = ruleOf(connector, tool), heavy = heavyOf(connector, tool), title = titleOf(connector)
    const digest = digestOf(connector, tool, args), before = store.mayHaveHappened(digest), afterStrangers = strangers || store.hasReadStrangers(grant.attempt), who: Worker = { attempt: grant.attempt, role: grant.role, task: grant.task, person }
    if (store.paused(connector.name)) return bad(`${title} is paused. Go on without it.`)
    try { outgoing(args, hide, privateTerms) } catch (error) { return bad((error as Error).message) }
    const waiting = store.same(digest, grant.task, grant.attempt)
    if (waiting) return good(`Exactly this waits for a person already (${waiting.id}). You do not need to wait. Go on with the rest of your work.`)
    const earlier = rule === "goal" && goal !== null ? store.goalYes(goal, connector.name, tool.name, tool.digest) : null
    const free = !afterStrangers && !before && (rule === "auto" || earlier !== null)
    const base = { connector: connector.name, tool: tool.name, args, digest, text: tool.digest, about: about?.about ?? "operations" as const, heavy, attempt: grant.attempt, role: grant.role, task: grant.task, goal, by: grant.actor, person, afterStrangers, askedAt: now() }
    if (free) {
      const call = store.ask({ ...base, state: "waiting" })
      store.move(call.id, "waiting", "sending", earlier ?? "service:connectors", now())
      return perform(call, connector, tool, who, true, signal)
    }
    const over = overLimit(connector, tool.name, grant.attempt)
    if (over) return bad(over)
    if (store.waiting(grant.attempt) >= MOST_WAITING) return bad(`${MOST_WAITING} changes of this session wait for a person already. Go on with the rest of your work.`)
    const call = store.ask({ ...base, state: "waiting" })
    try {
      await options.ask(call, outsideCard(call, { title, host: hostOf(connector), tool, known: about, rule, before, reads: rule === "read" }))
    } catch {
      store.move(call.id, "waiting", "failed", "service:connectors", now())
      store.settle(call.id, "failed", bad("The question could not be put to anybody. Nothing was sent."))
      return bad("The question could not be put to anybody. Nothing was sent. Go on without it.")
    }
    return good(`A person is asked about this (${call.id}). It is sent after their yes, exactly as you wrote it. You do not need to wait and you do not ask again: the answer comes with the next work on this task. Go on with the rest.${rule === "read" ? ` Nobody has to be asked when it is shorter than ${MOST_AFTER_STRANGERS / 1024} KB.` : ""}`)
  }

  /** Why the yes is worth nothing any more. */
  const stale = (call: Kept, connector: Connector | undefined, tool: LiveTool | null): string | null => {
    const title = connector ? titleOf(connector) : call.connector
    if (!connector || !isApproved(connector)) return `${call.connector} is not connected any more.`
    if (!Object.hasOwn(connector.tools, call.tool)) return `Agents may not use this at ${title} any more.`
    if (!tool || digestOf(connector, tool, call.args) !== call.digest) return `${title} was changed since this was asked.`
    if (!connector.tools[call.tool]!.roles.includes(call.role)) return `The one who asked may not use this at ${title} any more.`
    return fault(tool.schema, call.args) === null ? null : `It does not fit what ${title} takes any more.`
  }

  // ── For the engine ──

  // Whoever judges the work reads nothing of strangers that could praise it.
  const mayUse = (connector: Connector, roles: readonly Role[], role: Role): boolean => roles.includes(role) && role !== "user_tester" && !(strange(connector) && JUDGES.includes(role))
  const offered = (connector: Connector, grant: Grant): boolean => isApproved(connector) && Object.values(connector.tools).some(({ roles }) => mayUse(connector, roles, grant.role))

  const toolOf = (connector: Connector, tool: LiveTool): ConnectorTool => {
    const rule = ruleOf(connector, tool), { roles } = connector.tools[tool.name]!, title = titleOf(connector)
    return {
      name: `${connector.name}.${tool.name}`,
      hint: `${title}: ${tool.says || tool.name}${rule === "read" ? "" : rule === "auto" ? " (This changes something there.)" : " (This changes something there, so a person is asked first.)"}`,
      schema: tool.schema, effect: rule === "read" ? "read" : "write", outside: { connector: connector.name, host: hostOf(connector) },
      shownTo: grant => mayUse(connector, roles, grant.role),
      async run(ctx, args) {
        const { grant } = ctx, signal = (ctx as { signal?: AbortSignal }).signal
        if (!mayUse(connector, roles, grant.role)) return bad(`${title} is not for you.`)
        if (tooDeep(args)) return bad("Nothing was sent. This is nested deeper than 64 levels.")
        const wrong = fault(tool.schema, args)
        if (wrong !== null) return bad(wrong)
        const { person, strangers } = options.about(grant)
        if (rule !== "read" || (bytes(JSON.stringify(args)) > MOST_AFTER_STRANGERS && (strangers || store.hasReadStrangers(grant.attempt)))) return change(connector, tool, args, grant, signal)
        try { return await send(connector, tool, args, { attempt: grant.attempt, role: grant.role, task: grant.task, person }, "read", true, signal) } catch (error) { return bad(failing(troubleOf(error, title))) }
      },
    }
  }

  const needsPerson = (by: Principal): `person:${string}` => { if (!by.startsWith("person:")) throw new Error("Only a person can do this."); return by as `person:${string}` }
  const find = (name: string): Connector => { const found = approved.find(one => one.name === name); if (!found) throw new Error(`There is no connector ${name}.`); return found }

  return {
    async tools(grant) {
      const { person } = options.about(grant), who: Worker = { attempt: grant.attempt, role: grant.role, task: grant.task, person }
      const mine = approved.filter(connector => offered(connector, grant) && !store.paused(connector.name))
      await Promise.all(mine.map(connector => look(connector, who)))
      return mine.flatMap(connector => {
        const { same } = lookOf(lookKey(connector, person))
        return Object.entries(connector.tools).flatMap(([name, { roles }]) => { const tool = same.has(name) && mayUse(connector, roles, grant.role) ? approvedTool(connector, name) : null; return tool ? [toolOf(connector, tool)] : [] })
      })
    },
    async settle(id, answer, by) {
      const person = needsPerson(by), call = store.outside(id)
      if (call.state !== "waiting") return call
      const connector = approved.find(one => one.name === call.connector), tool = connector ? approvedTool(connector, call.tool) : null
      const end = (state: OutsideCall["state"], says: string): OutsideCall => { if (store.move(id, "waiting", state, by, now())) store.settle(id, state, bad(says)); return store.outside(id) }
      if (answer === "no") return end("refused", "A person said no to this. Do not ask for it again in another way.")
      const why = stale(call, connector, tool)
      if (why) return end("stale", `${why} Nothing was sent. If it is still needed, ask again.`)
      const who: Worker = { attempt: call.attempt, role: call.role, task: call.task, person: connector!.key?.as === "person" ? person : call.person }
      if (store.paused(connector!.name)) return end("failed", `${titleOf(connector!)} is paused. Nothing was sent.`)
      // Taken before anything that lasts, so that two answers at once do not send it twice.
      if (!store.move(id, "waiting", "sending", by, now())) return store.outside(id)
      if (answer === "goal" && call.goal !== null && !call.afterStrangers && ruleOf(connector!, tool!) === "goal") store.sayGoalYes(call.goal, call.connector, call.tool, call.text, by, now())
      await look(connector!, who, true)
      const found = lookOf(lookKey(connector!, who.person))
      if (!found.same.has(call.tool)) {
        const changed = found.state === "changed" || found.state === "ready"
        store.settle(id, changed ? "stale" : "failed", bad(changed ? `${titleOf(connector!)} describes this in another way than you approved. Nothing was sent.` : `${found.plain} Nothing was sent.`))
        return store.outside(id)
      }
      await perform(call, connector!, tool!, who, false)
      return store.outside(id)
    },
    answers(task, reader) {
      const all = store.answers(task)
      if (!reader) return all
      const of = (call: OutsideCall): Connector | undefined => approved.find(({ name }) => name === call.connector), mine = all.filter(call => { const connector = of(call); return connector && Object.hasOwn(connector.tools, call.tool) && mayUse(connector, connector.tools[call.tool]!.roles, reader.role) })
      if (mine.some(call => strange(of(call)!))) store.readStrangers(reader.attempt)
      return mine
    },
    state: () => approved.map((connector): ConnectorState => {
      const { name } = connector, today = store.since(name, dayStart()), paused = store.paused(name)
      const seen = [...looks].filter(([key]) => key.startsWith(`${name} `)).map(([, one]) => one).sort((a, b) => ["sign_in_again", "no_answer", "changed", "ready"].indexOf(a.state) - ["sign_in_again", "no_answer", "changed", "ready"].indexOf(b.state))[0]
      const base = { name, differences: seen?.differences ?? [], checkedAt: seen?.at ?? null, today }
      if (!isApproved(connector)) return { ...base, state: "not_approved", says: "It waits for your yes." }
      if (paused) return { ...base, state: "paused", says: `Paused by ${paused.by.replace(/^person:/, "")}.` }
      return { ...base, state: seen?.state ?? "ready", says: seen?.says ?? "It was not used yet." }
    }),
    pause(name, by) { needsPerson(by); store.pause(find(name).name, by, now()); for (const [key, line] of lines) if (line.connector === name) void drop(key) },
    resume(name, by) { needsPerson(by); store.resume(find(name).name) },
    calls: ask => store.calls(ask),
    async close() {
      closed = true
      clearInterval(sweep)
      await Promise.all([...lines.keys()].map(drop))
      await Promise.all([...looks.values()].map(one => one.running))
      store.close()
    },
  }
}

/** Whether two connectors are the same for everybody who uses them. The service opens them again only when they are not. */
export const sameConnectors = (a: readonly Connector[], b: readonly Connector[]): boolean => same(a, b)
