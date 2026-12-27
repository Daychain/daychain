// Runs model sessions for the engine: money, limits, billing, the breaker and
// the record of what happened. Everything a session does itself goes through
// the tool server; this module only starts it, listens and writes down.

import type { Billing, Computer, Crew, Grant, Millis, ModelPick, Price, Principal, Profile, Role, Route, ToolDef } from "../contract"
import type { Flow, Journal, Lease, SessionGrant, Store } from "../core"
import { plainly } from "../core/said"
import { shareOn, usedUp } from "../core/people"
import { budgetFor, LEAST_RESERVE_USD } from "../core/schedule"
import type { Work } from "../context/access"
import { framed } from "../context/crew"
import { runSession, type RunResult } from "../harness/run"
import { shareOf, type AskReply, type AskRequest, type Models } from "../plan/parse"
import { short, type Told } from "../look/brief"
import { PATCH_LIMIT } from "../plan/review"
import { pickName, sameModel } from "../judges"
import type { Breaker } from "../route/breaker"
import { modelKey } from "../route/router"
import { isPaid, type Sources } from "../route/sources"
import type { Talking } from "../talk"
import type { Clock } from "../tools/clock"
import type { Ledger } from "../tools/ledger"
import type { ToolServer } from "../tools/server"
import type { Harnesses } from "./harnesses"

const KEPT_TEXT = 400_000
/** A program that takes messages can be told to end its turn. Any other gets time to end by itself, because it says what it used only then. */
const PARTING = { told: 250, alone: 20_000 }

/** Characters of text per token, on the low side, and the part of what a model can take in that a question may fill. */
const CHARS_PER_TOKEN = 3, QUESTION_SHARE = 0.6
/** So many times fewer tokens than a question must have had are no other way of counting. */
const DOUBT = 10
/** How often a session that waits for its turn at a provider looks again. */
const TURN_MS = 500

/** Planning and trying the product look at a whole goal, so they may cost as much as this many tasks. */
const GOAL_STEP = 4

export type SessionsDeps = { store: Store; flow: Flow; journal: Journal; profile: Profile; crew: Crew | null; harnesses: Harnesses; sources: Sources; breaker: Breaker; ledger: Ledger; clock: Clock; server(): ToolServer; /** What the service has for this session: tools of its own, and what became of its questions outside. Never fails. */ outside(grant: Grant): Promise<{ tools: ToolDef[]; told: string }>; /** What people say to those at work. Null: nobody can. */ talk?(): Pick<Talking, "opens" | "closes" | "using"> | null }
export type Ended = RunResult & { /** Everything the model wrote outside its tools. */ text: string }
export type Asking = Models & { /** Why a question was not asked or its answer does not count, when that was not the model's doing. */ readonly halted: string | null; /** Ends the extra sessions this step opened, each the way it went. */ close(): void }
/** What a session used, as far as it is known. `usd` is by the price list. */
export type Report = { fresh: number; cached: number; output: number; usd: number }

type Live = { lease: Lease; work: Work | null; asking: Asking | null; /** Where its time is written down when nobody knows its price. */ timed: { billing: Billing; since: Millis } | null; send(text: string): Promise<void>; stop(why: string): Promise<void> }
type Order = { lease: Lease; attempt: number; grant: SessionGrant; pick: ModelPick; computer: Computer | null; system: string; brief: string; work: Work | null; asking: Asking; /** What went into its brief, for whoever looks later. */ told: Omit<Told, "attempt"> }

/** The work was stopped while a model did it. Says nothing about the model. */
export class StoppedError extends Error {}

export type Sessions = ReturnType<typeof createSessions>

export function createSessions(deps: SessionsDeps) {
  const { store, flow, journal, profile, crew, harnesses, sources, breaker, ledger, clock } = deps, { dayMinutes } = profile.budgets
  const live = new Map<number, Live>()
  /** Sessions that a provider is busy with, also those that are just about to begin. */
  const turns = new Map<number, { provider: string; lease: number }>()
  let closing: string | null = null
  const actorOf = (attempt: number): Principal => `agent:${store.attempt(attempt)!.seat}`

  /**
   * What a new session of this step may spend: at most what is left for its task, and of the goal and the day what no other
   * running step may still use. Steps that start together share what is free, so the first one cannot take it all.
   */
  function room(lease: Lease): number {
    const goal = store.goal(lease.goal)!, others = store.promises().filter(item => item.lease !== lease.id)
    const share = (left: number, beside: typeof others): number => {
      const free = left - beside.reduce((sum, item) => sum + item.usd, 0) - lease.reservedUsd
      return free <= 0 ? lease.reservedUsd + free : lease.reservedUsd + free / (1 + beside.filter(item => !item.limited && item.usd > 0).length)
    }
    const own = shareOn(store, goal.id), person = own ? share(own.usd - own.used, others.filter(item => own.goals.has(item.goal))) : Infinity
    const { taskUsd } = profile.budgets, task = lease.task ? budgetFor(taskUsd, lease.stage) - store.spentOnTask(lease.task) : taskUsd * GOAL_STEP
    return Math.min(share(flow.capUsd() - store.spentToday(), others), share(goal.budgetUsd - store.spentOnGoal(goal.id), others.filter(item => item.goal === goal.id)), person, task)
  }

  /** What holds a model back: its dollars, or its time when nobody knows the price or somebody says that there is none. Only hardware of the owner is held by neither. */
  function heldBy(pick: ModelPick): "dollars" | "minutes" | "nothing" {
    if (!pick.provider) return harnesses.prices(pick) ? "dollars" : "minutes"
    const { price } = sources.facts(pick)
    return price !== null && isPaid(price) ? "dollars" : sources.local(pick) && price !== null ? "nothing" : "minutes"
  }

  /** Gives a session its limit and writes it down, so that nobody else counts on the same money. */
  function limits(lease: Lease, pick: ModelPick) {
    const { attemptMinutes: minutes, attemptTurns: turns, taskUsd } = profile.budgets
    if (heldBy(pick) !== "dollars") return { minutes, turns, usd: taskUsd }
    const usd = Math.max(room(lease), LEAST_RESERVE_USD)
    store.allow(lease.id, store.spentInLease(lease.id) + usd)
    return { minutes, turns, usd }
  }
  /** Characters of a question that leave a model room to answer. */
  const roomFor = (pick: ModelPick): number => { const { contextTokens } = sources.facts(pick); return contextTokens === null ? Infinity : Math.floor(contextTokens * CHARS_PER_TOKEN * QUESTION_SHARE) }
  const billingOf = (pick: ModelPick): Billing => (pick.provider || harnesses.use(pick).caps.metered ? "metered" : "subscription")

  /** Why nothing may start or go on for this step, or null. */
  const over = (lease: Lease): string | null => closing ?? (journal.holds(lease) ? null : "This work was stopped.")

  /** Why nothing may be asked of this model now, whoever wants to, or null. */
  const blocked = (pick: ModelPick): string | null => harnesses.problem(pick.harness) ?? harnesses.refuses(pick) ?? sources.unfit(pick) ?? sources.missing(pick) ?? breaker.blocked(pick)?.why ?? noTimeFor(pick)

  const noTimeFor = (pick: ModelPick): string | null => (heldBy(pick) === "minutes" ? noTime() : null)
  /** Null while models without a known price may still work today. */
  function noTime(): string | null {
    if (dayMinutes === null) return null
    const running = [...live.values()].reduce((sum, { timed }) => sum + (timed ? clock.now() - timed.since : 0), 0)
    return store.unpricedToday().ms + running < dayMinutes * 60_000 ? null : `Models without a known price have had their ${dayMinutes} minutes of today. They go on after midnight. Write down their price, or raise budgets.dayMinutes.`
  }

  /** Writes down how long models without a known price worked since the last time, and ends them when their time for today is over. */
  function countTime(): void {
    for (const [attempt, entry] of live) countTimeOf(attempt, entry)
    const why = noTime()
    if (why) void stopWhere(entry => entry.timed !== null, why)
  }
  function countTimeOf(attempt: number, { timed }: Live): void {
    if (!timed) return
    const now = clock.now()
    store.addTime(attempt, timed.billing, now - timed.since)
    timed.since = now
  }

  // ── Turns ──────────────────────────────────────────────────────────────────

  /** Whether other steps keep this provider busy. Sessions of one step wait for each other, so together they count as one. */
  const busy = (lease: Lease, pick: ModelPick): boolean => new Set([...turns.values()].filter(turn => turn.provider === pick.provider && turn.lease !== lease.id).map(turn => turn.lease)).size + (pick.provider ? deps.talk?.()?.using(pick.provider) ?? 0 : 0) >= sources.slots(pick)

  /** Waits for a free place at the provider and takes it. Gives the reason when the work ended first. */
  async function takeTurn(lease: Lease, attempt: number, pick: ModelPick): Promise<string | null> {
    while (busy(lease, pick)) {
      const stopped = over(lease)
      if (stopped) return stopped
      await new Promise<void>(resolve => clock.after(TURN_MS, resolve))
    }
    if (pick.provider) turns.set(attempt, { provider: pick.provider, lease: lease.id })
    return null
  }

  /** Written as it happens, so a crash loses no spending. The limits count from the moment the money is gone, not when the next step starts. */
  function used(lease: Lease, attempt: number, billing: Billing, { fresh, cached, output, usd }: Report): void {
    // Some programs only count their replies while they work.
    if (fresh + cached + output + usd === 0) return
    store.spend(attempt, { billing, fresh, cached, output, usd })
    const goal = store.goal(lease.goal)!, own = shareOn(store, goal.id)
    // Those without a price take nothing from it, so they go on.
    if (store.spentToday() >= flow.capUsd()) stopWhere(entry => !entry.timed, "Today's limit is used up.")
    else if (store.spentOnGoal(goal.id) >= goal.budgetUsd) stopWhere(entry => !entry.timed && entry.lease.goal === goal.id, "The budget of the goal is used up.")
    else if (own && own.used >= own.usd) stopWhere(entry => !entry.timed && own.goals.has(entry.lease.goal), usedUp(own))
  }
  const stopWhere = (which: (entry: Live) => boolean, why: string) => Promise.allSettled([...live.values()].filter(which).map(entry => entry.stop(why)))

  /**
   * What a provider says about its tokens is all that is known about them. When it says that it read next to nothing of a long question,
   * that cannot be. Then the question counts by its length. A smaller lie is not seen.
   */
  function doubt(attempt: number, pick: ModelPick, billing: Billing, asked: number, { fresh, cached }: RunResult["tokens"]): void {
    const { price } = sources.facts(pick), read = fresh + cached, least = asked / CHARS_PER_TOKEN / 2
    if (!pick.provider || price === null || !isPaid(price) || read * DOUBT > least) return
    store.assume(attempt, billing, ((least - read) * price.fresh) / 1e6)
    store.event("attempt", attempt, `${nameOf(pick)} says that it read ${read === 1 ? "1 token" : `${read} tokens`} of a question of ${asked} characters. That cannot be, so it counts as ${Math.round(least)}`)
  }

  /** A provider may charge something else from one hour to the next. Then the money of a goal goes faster or slower than before, and whoever looks at it can see why. */
  function priced(attempt: number, pick: ModelPick): void {
    if (!pick.provider) return
    const { price } = sources.facts(pick), name = `price:${pick.provider}/${pick.model}`, known = store.setting(name), now = JSON.stringify(price)
    if (known === now) return
    store.setSetting(name, now)
    if (known === null) return
    const before = JSON.parse(known) as Price | null, was = before ? `It was $${before.fresh}, $${before.cached} and $${before.output}.` : "Nobody knew its price before."
    store.event("attempt", attempt, price ? `${nameOf(pick)} costs something else now: $${price.fresh} for a million tokens it reads, $${price.cached} for those it read before and $${price.output} for those it writes. ${was} What it did until now stays counted as it was` : `Nobody knows any more what ${nameOf(pick)} costs, so its time is counted from now on. ${was}`)
  }

  /** When nobody can say what a session cost, it counts as what was set aside for it, never as nothing. */
  function closeBooks(lease: Lease, attempt: number, billing: Billing, before: number, held: ReturnType<typeof heldBy>): void {
    if (held === "dollars" && store.spentBy(attempt) <= before) store.assume(attempt, billing, Math.max(lease.reservedUsd, LEAST_RESERVE_USD))
    store.allow(lease.id, 0)
  }

  async function start(o: Order): Promise<Ended> {
    const { attempt, pick, lease } = o, { provider, caps } = harnesses.use(pick), billing = billingOf(pick), before = store.spentBy(attempt)
    const stopped = over(lease) ?? await takeTurn(lease, attempt, pick)
    if (stopped) return neverBegan(attempt, stopped)
    const grant: Grant = { ...o.grant, attempt, actor: actorOf(attempt) }, { tools: extra, told } = grant.tools.includes("tool_call") ? await deps.outside(grant) : { tools: [], told: "" }, late = over(lease)
    if (late) { turns.delete(attempt); return neverBegan(attempt, late) }
    const held = heldBy(pick), timed = held === "minutes" ? { billing, since: clock.now() } : null
    // What it says on the way to its next tool is not its answer. That is what it says last.
    let text = "", earlier = ""
    store.keepBrief(attempt, o.told)
    const heard = deps.talk?.()?.opens(attempt, o.grant) ?? null
    breaker.started(pick)
    priced(attempt, pick)
    try {
      const run = runSession({
        provider, server: deps.server(), ledger, clock, computer: o.computer, pick, system: o.system + (heard?.system ?? ""), brief: told ? `${o.brief}\n\n${told}` : o.brief,
        grant: { ...grant, tools: [...grant.tools, ...extra.map(tool => tool.name)] }, extra, ...(heard ? { beyond: heard.beyond } : {}),
        limits: limits(lease, pick), partingMs: caps.steer ? PARTING.told : PARTING.alone,
        onEvent(event) {
          if (event.type === "text" && text.length < KEPT_TEXT) text += event.delta
          if (event.type === "tool" && text.trim()) [earlier, text] = [text, ""]
          if (event.type === "usage") used(lease, attempt, billing, { ...event, usd: held === "dollars" ? event.cost : 0 })
        },
      })
      live.set(attempt, { lease, work: o.work, asking: o.asking, timed, send: run.send, stop: run.stop })
      let result = await run.done
      if (result.model) answered(attempt, pick, result.model)
      if (result.end === "crashed" || result.end === "unavailable") {
        // Read far from here, where nobody sees which model was meant.
        result = { ...result, detail: `${nameOf(pick)}: ${result.detail}` }
        breaker.failed(pick, plainly(result.detail))
      }
      else if (result.end === "stopped") breaker.dropped(pick)
      else breaker.worked(pick)
      // A model that could not be reached at all cost nothing.
      if (result.end === "unavailable") live.get(attempt)!.timed = null
      else {
        if (store.spentBy(attempt) > before) doubt(attempt, pick, billing, o.system.length + o.brief.length, result.tokens)
        closeBooks(lease, attempt, billing, before, held)
      }
      return { ...result, text: text.trim() ? text : earlier }
    } catch (error) {
      breaker.failed(pick, plainly((error as Error).message))
      throw error
    } finally {
      store.allow(lease.id, 0)
      ended(attempt)
    }
  }

  /** Writes down which model answered. One that was not asked for stays on record, also when the right one answered the next question. */
  function answered(attempt: number, pick: ModelPick, model: string): void {
    const known = store.attempt(attempt)!.answered
    if (!known || sameModel(known, pick.model)) store.setAnswered(attempt, model)
  }

  function ended(attempt: number): void {
    const entry = live.get(attempt)
    live.delete(attempt)
    turns.delete(attempt)
    deps.talk?.()?.closes(attempt)
    if (entry) countTimeOf(attempt, entry)
  }

  /**
   * A model that somebody else drives, such as the one that uses the product, with the same record of money and failures. What it
   * reports counts at once; `total` is what it says at the end. A run that is stopped is left behind: whoever drives it is told by the signal.
   */
  async function driven<T>(lease: Lease, attempt: number, pick: ModelPick, work: (report: (use: Report) => void, signal: AbortSignal) => Promise<T>, total: (result: T) => number): Promise<T> {
    const billing = billingOf(pick), held = heldBy(pick), usd = (cost: number): number => (held === "dollars" ? cost : 0), stopping = new AbortController(), left = Promise.withResolvers<never>(), stopped = over(lease) ?? await takeTurn(lease, attempt, pick)
    if (stopped) throw new StoppedError(stopped)
    left.promise.catch(() => {})
    breaker.started(pick)
    live.set(attempt, {
      lease, work: null, asking: null, timed: held === "minutes" ? { billing, since: clock.now() } : null, send: () => Promise.reject(new Error("Whoever tries the product takes no messages.")),
      stop: async why => { stopping.abort(); left.reject(new StoppedError(why)) },
    })
    try {
      const result = await Promise.race([work(use => used(lease, attempt, billing, { ...use, usd: usd(use.usd) }), stopping.signal), left.promise])
      const rest = usd(total(result)) - store.spentBy(attempt)
      if (rest > 0) used(lease, attempt, billing, { fresh: 0, cached: 0, output: 0, usd: rest })
      breaker.worked(pick)
      return result
    } catch (error) {
      if (error instanceof StoppedError) breaker.dropped(pick)
      else breaker.failed(pick, plainly(`${nameOf(pick)}: ${(error as Error).message}`))
      throw error
    } finally {
      closeBooks(lease, attempt, billing, 0, held)
      ended(attempt)
    }
  }

  return {
    start,
    driven,
    limits,
    blocked,
    heldBy,
    noTimeFor,
    /** Whether a judge can read a change of this many characters whole. */
    reads: (pick: ModelPick, size: number): boolean => size <= PATCH_LIMIT * shareOf(roomFor, [pick]),
    countTime,
    actorOf,
    /** What the context tools may know about a session. */
    workOf: (attempt: number): Work | null => live.get(attempt)?.work ?? null,
    askingOf: (attempt: number): Asking | null => live.get(attempt)?.asking ?? null,
    running: (attempt: number): boolean => live.has(attempt),
    /** Attempts that a provider is busy with, and with which model. */
    at: (provider: string): number[] => [...turns].filter(([, turn]) => turn.provider === provider).map(([attempt]) => attempt),
    pickOf: (attempt: number): ModelPick | null => (live.has(attempt) ? store.attempt(attempt)!.pick : null),
    /** Running sessions of these seats on one task. */
    async send(attempt: number, text: string): Promise<void> {
      const entry = live.get(attempt)
      if (!entry) throw new Error("The session is not running.")
      await entry.send(text)
    },
    /** Ends every session of the step this attempt belongs to, also the extra ones it opened. */
    async stop(attempt: number, why: string): Promise<void> {
      const lease = store.leaseOfAttempt(attempt)
      await stopWhere(entry => entry.lease.id === lease, why)
    },
    /** Ends every session. None starts after this. */
    async stopAll(why: string): Promise<void> { closing = why; await stopWhere(() => true, why) },

    /** Questions to models within one step. The step's own model answers under the step's attempt, any other gets one of its own. */
    asking(lease: Lease, workFor: (role: Role) => Work | null): Asking {
      type Extra = { id: number; outcome: "accepted" | "infra" | "stopped"; detail: string; /** When its last answer came. The step may go on for long after that. */ ended: Millis }
      const extra = new Map<string, Extra>(), at = (): Millis => clock.now()
      const attemptFor = (role: Role, pick: ModelPick): { id: number; extra: Extra | null } => {
        const own = lease.attempt === null ? null : store.attempt(lease.attempt), same = (one: ModelPick): boolean => modelKey(one) === modelKey(pick)
        if (own && own.role === role && same(own.pick)) return { id: own.id, extra: null }
        const key = `${role} ${modelKey(pick)}`, known = extra.get(key)
        if (known) return { id: known.id, extra: known }
        const route: Route = { pick, p: 0, n: 0, source: "only", why: "Asked while another step was running." }
        const made: Extra = { id: journal.extra(lease, role, route), outcome: "accepted", detail: "", ended: at() }
        extra.set(key, made)
        return { id: made.id, extra: made }
      }
      let halted: string | null = null
      const asking: Asking = {
        get halted() { return halted },
        room: roomFor,
        async ask(request: AskRequest): Promise<AskReply> {
          const from = at(), no = (detail: string, cost = 0): AskReply => ({ ok: false, detail, cost, ms: at() - from }), halt = (detail: string, cost = 0): AskReply => { halted = detail; return no(detail, cost) }
          const stopped = over(lease)
          if (stopped) return halt(stopped)
          const { pick } = request, fault = blocked(pick), { contextTokens } = sources.facts(pick), system = request.whole ? request.system : framed(request.role, request.system, crew)
          if (fault) return no(fault)
          if (contextTokens !== null && system.length + request.prompt.length > contextTokens * CHARS_PER_TOKEN) return no(`The question is larger than ${pickName(pick)} can take in.`)
          // Whoever asks from inside a session keeps its own place while it waits. Two of them could wait for each other for ever.
          if (busy(lease, pick) && [...live.values()].some(entry => entry.lease.id === lease.id)) return no(`${pick.provider} is busy with other work.`)
          if (heldBy(pick) === "dollars" && room(lease) < LEAST_RESERVE_USD) return halt("There is no money left for another question.")
          const attempt = attemptFor(request.role, pick), work = workFor(request.role)
          // Its question is made for this one moment, so all that can be told of it later is whether two were the same.
          const told = { revision: work?.revision ?? "", bytes: Buffer.byteLength(system) + Buffer.byteLength(request.prompt), parts: [{ kind: "instructions", name: request.role, version: short(system), whole: true }, { kind: "question", name: request.role, version: short(request.prompt), whole: true }] }
          const result = await start({ lease, attempt: attempt.id, grant: request.grant, pick, computer: null, system, brief: request.prompt, work, asking, told })
          const broke = result.end === "crashed" || result.end === "unavailable"
          if (attempt.extra) Object.assign(attempt.extra, { outcome: broke ? "infra" : result.end === "stopped" ? "stopped" : "accepted", detail: broke || result.end === "stopped" ? result.detail : "", ended: at() })
          if (broke) return no(result.detail, result.cost)
          // An answer that came just as the work was stopped does not count any more.
          const late = result.end === "stopped" ? result.detail : over(lease)
          if (late) return halt(late, result.cost)
          return { ok: true, text: result.text, attempt: attempt.id, model: result.model ?? pick.model, cost: result.cost, ms: result.ms }
        },
        close() { for (const { id, outcome, detail, ended } of extra.values()) store.endAttempt(id, outcome, null, detail, ended) },
      }
      return asking
    },
  }
}

const nameOf = (pick: ModelPick): string => `${pickName(pick)}${pick.provider ? ` from ${pick.provider}` : ""}`

const neverBegan = (attempt: number, detail: string): Ended => ({
  end: "stopped", detail, blockedOn: null, cost: 0, tokens: { fresh: 0, cached: 0, output: 0 }, turns: 0, ms: 0, text: "",
  handoff: { attempt, summary: `Written by the engine, because the session never began. ${detail}`, done: [], notDone: ["Nothing was done."], commands: [], issues: [], files: [], next: "", derived: true },
})
