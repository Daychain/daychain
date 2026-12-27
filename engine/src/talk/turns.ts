// People write to colleagues. Who answers, when, and what becomes of it. docs/messages.md, section 4.
//
// A turn is everything one person says to one colleague until the answer is there. Whoever takes it first writes that down (record.ts,
// claimTurn), and only that one can answer. A colleague at work gets it below the result of her next tool call. Otherwise, or when that takes
// too long, a short session answers in her name from the record.
//
// look() decides from what is written down and from who is there right now, never from what happened before. So it can be called at any time,
// also after the engine was killed: a turn whose holder is gone is simply looked at again, and every turn has an end.

import type { ActionResult, Crew, Grant, Id, Millis, ModelPick, Profile, ToolResult } from "../contract"
import type { Flow, Store } from "../core"
import { done, refuse } from "../core/flow"
import { askGrant } from "../core/grants"
import type { Later } from "../core/hands"
import type { Outside } from "../core/holds"
import { engineHolds } from "../core/state"
import type { Sessions } from "../run/sessions"
import { oneLine } from "../text"
import type { Clock } from "../tools/clock"
import { bad, Denied, good } from "../tools/result"
import { answeredBlock, linesOf, messageBlock } from "./box"
import type { Holds } from "./hold"
import type { Looks } from "./look"
import type { Models } from "./models"
import { type Names, plainName, roleOf } from "./names"
import type { Item, TurnRow } from "./record"
import type { Shorts } from "./short"
import type { LookAt } from "./tools"
import { type Delivery, OPEN_TURN, TALK_LIMITS as LIMITS, type TurnAsk, type TurnReason } from "./types"
import { answerBrief, answerWords } from "./words"

const WRITERS = ["tester", "coder", "senior"], JUDGES = ["reviewer", "signer", "user_tester"]
/** After this many starts a turn waits for somebody to stop writing first. */
const STARTS = 2, SETTLED_MS = 4_000
/** Models that cannot be used for a moment, for example right after a start, get this long. */
const PATIENCE_MS = 15_000
/** No answer comes of less time than this. */
const LEAST_MS = 2_000

/** One session at work that can be written to. */
export type Box = {
  attempt: number; seat: Id; mark: string
  /** The turns she was given, with what she needs to know when they are over. `calls` since she read the last words. */
  had: Map<Id, { calls: number; since: Millis; wishes: Id[]; corrected: boolean; told: boolean; /** Asked once whether the work is to wait, or whether she hands something over. */ minded?: boolean }>
  /** Turns that were answered in her name. She hears it with her next result. */
  news: Id[]
  last: Id | null
  /** Calls that were about talking. They are not the task's. */
  calls: number
  /** What she read from colleagues, and what they say that needs no answer. See exchange.ts. */
  asked: Map<Id, { calls: number; since: Millis }>
  mail: { exchange: Id; message: number }[]
  /** What she sent without being asked, and the talks she began. */
  unasked: number; began: Set<Id>
  /** Time that she waited for a colleague inside a call. It is not hers. */
  waited: Millis
  /** The message of a person that she read last, for the record and the limits. */
  cause: Id | null
  /** Whether she was told once that the line for people was not one. */
  corrected: boolean
  /** Since when she is in the step she is in: her last result went out then. */
  step: Millis
}

export type TurnsDeps = {
  store: Store; flow: Flow; profile: Profile; crew: Crew | null; clock: Clock; outside: Outside; names: Names; holds: Holds; shorts: Shorts; looks: Looks; models: Models
  sessions: Pick<Sessions, "heldBy">
  /** Sessions at work that can be written to, by attempt. */
  boxes: Map<number, Box>
  /** Short sessions that run for something else. */
  others(): number
}
export type Turns = ReturnType<typeof createTurns>

type Running = { run: number; cut: "again" | "over" | "stopped" | null; done: Promise<void> }

export function createTurns({ store, flow, profile, crew, clock, outside, names, holds, shorts, looks, models, sessions, boxes, others }: TurnsDeps) {
  const now = clock.now, born = now()
  /** Short sessions by turn. */
  const running = new Map<Id, Running>()
  /** What a turn asks for, by whoever has it: the attempt, or a run as a negative number. Written down only when the turn is over. */
  const asked = new Map<string, TurnAsk[]>()
  /** Which turn a short session is about, and what it looked up. */
  const about = new Map<number, { turn: Id; looks: number }>()
  let closing = false

  const holder = (attempt: number): string => `attempt:${attempt}`
  const listOf = (id: Id, key: number): TurnAsk[] => { const at = `${key} ${id}`, list = asked.get(at) ?? []; asked.set(at, list); return list }
  const workOf = (seat: Id) => store.running().find(attempt => attempt.seat === seat) ?? null
  const isOver = (turn: TurnRow | null): boolean => !turn || !OPEN_TURN.includes(turn.state)

  // ── What the service sends ─────────────────────────────────────────────────

  function deliver(given: Delivery, later: Later): ActionResult {
    const fault = deliveryFault(given)
    if (fault) return refuse(fault)
    const known = store.turn(given.turn)
    if (known && (known.to !== given.to || known.person !== given.person.id)) return refuse("This turn belongs to somebody else.")
    if (known && isOver(known)) {
      const there = new Set(store.itemsOf(given.turn).map(item => item.id)), late = given.items.filter(item => !there.has(item.id))
      return late.length ? refuse(`This turn is over. What came after it needs a turn of its own: ${late.map(item => item.id).join(", ")}.`) : done("It is there already.", given.turn)
    }
    if (!known && store.openTurns().filter(turn => turn.to === given.to).length >= LIMITS.waiting) return refuse(`${names.of(given.to)} has ${LIMITS.waiting} people waiting already. Try again in a moment.`)
    const { person, room, thread, more, wishes } = given
    // What was said in a closed room never becomes a part of a task that everybody reads.
    if (!store.putTurn(given, { person, room, thread, more, wishes }, room.open && given.task !== null && store.task(given.task) !== null)) return done("It is there already.", given.turn)
    later.push(async () => { again(given.turn); look() })
    return done(`${names.of(given.to)} gets it.`, given.turn)
  }

  /** Somebody deleted or changed a message before it was answered. */
  function drop(turnId: Id, item: Id | null, later: Later): ActionResult {
    const turn = store.turn(turnId)
    if (!turn || isOver(turn)) return done("There is nothing left of it to answer.", turnId)
    if (!store.dropItems(turnId, item)) return done("It is not there any more.", turnId)
    if (!store.itemsOf(turnId).length) { store.endTurn(turnId, null, { state: "left", reason: null }); later.push(async () => cut(turnId, "over")) }
    else later.push(async () => { again(turnId); look() })
    return done("It is taken out.", turnId)
  }

  function cut(turn: Id, why: "again" | "over"): void {
    const own = running.get(turn)
    if (!own || own.cut) return
    own.cut = why
    void shorts.stop(own.run, why === "again" ? "Something was added to the question." : "It is over.")
  }
  /** A short session that writes already starts again with everything. A colleague at work gets the rest with her next result. */
  const again = (turn: Id): void => cut(turn, "again")

  // ── Who answers ────────────────────────────────────────────────────────────

  type Next = { wait: TurnReason | null } | { short: TurnReason } | { pass: TurnReason }

  /** Until when she herself may still answer. In a step that has been long already nobody waits another 20 seconds for its end. */
  const soon = (last: Millis, box: Box | null | undefined): Millis => Math.max(last + SETTLED_MS, Math.min(last, box?.step ?? last) + LIMITS.shortAfterMs)
  /** What happens with a turn that nobody has. */
  function next(turn: TurnRow): Next {
    if (!names.inTeam(turn.to)) return { pass: "gone" }
    const attempt = workOf(turn.to), box = attempt && boxes.get(attempt.id)
    if (attempt && JUDGES.includes(attempt.role)) return { short: "judging" }
    if (attempt && holds.of(attempt.id)?.state === "held") return { short: "paused" }
    // Also while her computer is being made ready. Once her session is over she reads nothing any more.
    if (attempt && WRITERS.includes(attempt.role) && !left.has(attempt.id) && !box?.had.has(turn.id) && (box?.had.size ?? 0) < LIMITS.turnsInSession && now() < soon(turn.last, box)) return { wait: "next-step" }
    if (attempt) return { short: "long-step" }
    const task = turn.task ? store.task(turn.task) : null, goal = store.goal(turn.goal ?? task?.goal ?? "")
    return { short: engineHolds(store, flow, false, outside).length || goal?.state === "paused" || task?.parked ? "paused" : "free" }
  }

  function lookAt(id: Id): void {
    let turn = store.turn(id)
    if (closing || !turn || isOver(turn)) return
    const own = running.get(id)
    if (own) {
      if (now() >= turn.until) { store.endTurn(id, null, { state: "failed", reason: "too-late" }); cut(id, "over") }
      return
    }
    if (turn.takenBy !== null) {
      const attempt = Number(/^attempt:(\d+)$/.exec(turn.takenBy)?.[1]), box = boxes.get(attempt), had = box?.had.get(id)
      if (had && had.calls < LIMITS.answerWithinCalls && now() < had.since + LIMITS.answerWithinMs && now() < turn.last + LIMITS.letGoMs && now() < turn.until) return
      asked.delete(`${attempt} ${id}`)
      store.freeTurn(id, turn.takenBy)
      turn = store.turn(id)!
    }
    if (now() >= turn.until) return fail(turn, turn.until <= born ? "interrupted" : turn.tries ? "no-reply" : "too-late")
    const way = next(turn)
    if ("pass" in way) return void store.endTurn(id, null, { state: "passed", reason: way.pass })
    if ("wait" in way) return store.waitsFor(id, way.wait)
    // Held back from outside, not even a model program is tried.
    if (outside.look().length) return
    if (turn.tries >= STARTS && now() - turn.last < SETTLED_MS) return
    const usable = models.usable(turn.to), affordable = usable.filter(pick => models.payable(pick))
    if (!usable.length) return now() - Math.max(turn.last, born) > PATIENCE_MS ? fail(turn, "no-model") : undefined
    if (!affordable.length) return void store.endTurn(id, null, { state: "passed", reason: "no-money" })
    const open = affordable.find(shorts.place)
    if (!open) return store.waitsFor(id, "one-model")
    if (running.size + others() >= LIMITS.shortAtOnce) return
    begin(turn, way.short, [open, ...affordable.filter(pick => pick !== open)])
  }
  const fail = (turn: TurnRow, reason: TurnReason): void => { store.endTurn(turn.id, null, { state: "failed", reason }) }

  /** Looks at every turn that is open. The oldest goes first. */
  function look(): void {
    if (closing) return
    for (const turn of store.openTurns()) lookAt(turn.id)
  }

  // ── The short session ──────────────────────────────────────────────────────

  function begin(turn: TurnRow, reason: TurnReason, picks: ModelPick[]): void {
    const own: Running = { run: 0, cut: null, done: Promise.resolve() }
    running.set(turn.id, own)
    own.done = talk(turn, reason, picks.length > 1 ? picks : [picks[0]!, picks[0]!], own)
      // Whatever goes wrong here, the turn is looked at again and has an end.
      .catch(error => { store.event("engine", "engine", `A short session failed inside the engine: ${oneLine(String((error as Error).message), 200)}`) })
      .finally(() => { running.delete(turn.id); look() })
  }

  async function talk(turn: TurnRow, reason: TurnReason, picks: ModelPick[], own: Running): Promise<void> {
    const role = roleOf(turn.to)!, asOf = now(), grant = { ...askGrant(role, turn.task), tools: ["look_up", "pass_on", "take_back", "tell_when", "hold"], sayTo: "none" as const }
    let by: string | null = null
    for (const pick of picks) {
      const left = turn.until - now()
      if (own.cut || closing || left < LEAST_MS) break
      if (by && !(models.ready(pick) && shorts.place(pick))) continue
      const run = store.write(() => {
        const id = store.addRun({ seat: turn.to, kind: "turn", ref: turn.id, cause: store.itemsOf(turn.id)[0]?.id ?? null, provider: pick.provider ?? null, model: pick.model, unpriced: sessions.heldBy(pick) === "minutes" })
        if (by === null) {
          by = `run:${id}`
          if (!store.claimTurn(turn.id, by, { state: "looking", reason, attempt: null })) { store.endRun(id, "Somebody else has it."); return null }
          store.began(turn.id)
        }
        return id
      })
      if (run === null) return
      own.run = run
      about.set(-run, { turn: turn.id, looks: 0 })
      const items = store.itemsOf(turn.id), name = names.of(turn.to), self = { name, role, product: profile.name, crew }, subject = { goal: turn.goal, task: turn.task }, work = workOf(turn.to)
      const said = await shorts.run({
        run, seat: turn.to, pick, grant, ms: left, usd: LIMITS.answerUsd, system: answerWords(self, turn.told.person),
        brief: answerBrief({
          now: new Date(asOf).toISOString().slice(0, 16).replace("T", " "), self, working: work !== null, held: work !== null && holds.of(work.id)?.state === "held", judging: reason === "judging" ? "You are judging a change right now, in another session. Nothing about it is settled, and nothing said here reaches that session. Speak only about what was settled before." : null,
          record: looks.record(turn.to), told: turn.told, items, file: looks.named(turn.to, grant, subject, items.map(item => item.words).join("\n")), team: looks.team(),
        }),
      })
      about.delete(-run)
      const asks = asked.get(`${-run} ${turn.id}`) ?? []
      asked.delete(`${-run} ${turn.id}`)
      if (own.cut || !said.ok) continue
      const end = settle(turn.id, by!, said.text, asks, { asOf, model: pick.model })
      if (end === "more") { own.cut = "again"; break }
      return
    }
    // Stopped with the engine: the next start sees that nobody has it any more.
    if (by === null || closing) return
    if (own.cut === "again") return store.freeTurn(turn.id, by)
    store.endTurn(turn.id, by, { state: "failed", reason: own.cut === "over" || now() >= turn.until ? "too-late" : "no-reply" })
  }

  /** Ends a turn with what was said to it. "more": something came in between, so this was not the answer. "late": somebody else has it, or nobody. */
  function settle(id: Id, by: string, text: string, asks: TurnAsk[], from: { asOf: Millis | null; model: string | null }): "answered" | "left" | "more" | "late" {
    const said = plainAnswer(text)
    return store.write(() => {
      const turn = store.turn(id)
      if (!turn || turn.takenBy !== by) return "late"
      if (store.itemsOf(id).some(item => !item.read)) return "more"
      const kept = once(asks).filter(ask => ask.kind !== "hold" || holds.put(ask.attempt, `person:${turn.person}`, id).ok)
      const message = said && store.addMessage({ from: `agent:${turn.to}`, to: [`person:${turn.person}`], task: turn.told.room.open && turn.task && store.task(turn.task) ? turn.task : null, kind: "progress", body: said, turn: id })
      store.endTurn(id, by, { state: message ? "answered" : "left", reason: turn.reason, answer: message ? { message, ...from } : null, asks: kept })
      // She is at work in another session, and hears what was said in her name.
      if (message && from.asOf !== null) for (const box of boxes.values()) if (box.seat === turn.to) box.news.push(id)
      return message ? "answered" : "left"
    })
  }

  // ── The session at work ────────────────────────────────────────────────────

  /** Attempts whose session is over. What they had read and not answered is answered for them. */
  const left = new Set<number>()

  /** What goes along with a result. Everything here happens at once, so what is claimed is also given. */
  function give(box: Box, tool: string): string[] {
    const blocks: string[] = [], by = holder(box.attempt), mine = store.openTurns().filter(turn => turn.to === box.seat), talked = TOOLS.includes(tool)
    let size = 0
    const add = (block: string): void => { blocks.push(block); size += block.length }
    for (const turn of mine) {
      const had = turn.takenBy === by ? box.had.get(turn.id) : undefined
      if (!had) continue
      const fresh = store.itemsOf(turn.id).filter(item => !item.read)
      if (fresh.length && (tool === "answer" || now() - turn.last >= LIMITS.quietMs)) {
        store.readOn(turn.id, by)
        Object.assign(had, { calls: 0, since: now() })
        box.last = turn.id
        box.cause = store.itemsOf(turn.id)[0]!.id
        // What she handed over before belongs to a question that has changed.
        asked.delete(`${box.attempt} ${turn.id}`)
        add(messageBlock(box.mark, { ...turn.told, id: turn.id }, fit(fresh), true))
      } else if (!talked && ++had.calls >= LIMITS.answerWithinCalls) lookAt(turn.id)
    }
    for (const turn of mine) {
      if (blocks.length >= LIMITS.blocksInResult || box.had.size >= LIMITS.turnsInSession) break
      if (turn.takenBy !== null || box.had.has(turn.id) || running.has(turn.id) || now() - turn.last < LIMITS.quietMs || now() >= turn.until || holds.of(box.attempt)) continue
      const items = fit(store.itemsOf(turn.id)), block = messageBlock(box.mark, { ...turn.told, id: turn.id }, items)
      if (size && size + block.length > LIMITS.withOneResult) break
      if (!store.claimTurn(turn.id, by, { state: "read", reason: null, attempt: box.attempt })) continue
      box.had.set(turn.id, { calls: 0, since: now(), wishes: turn.told.wishes.map(wish => wish.id), corrected: false, told: false })
      box.last = turn.id
      box.cause = items[0] ? store.itemsOf(turn.id)[0]!.id : box.cause
      add(block)
    }
    while (box.news.length && blocks.length < LIMITS.blocksInResult) {
      const id = box.news.shift()!, turn = store.turn(id), answer = turn?.answer && store.message(turn.answer.message)
      if (!turn || !answer?.body) continue
      box.had.set(id, { calls: 0, since: now(), wishes: [], corrected: false, told: true })
      add(answeredBlock(box.mark, { id, person: turn.told.person }, fit(store.itemsOf(id)), answer.body))
    }
    return blocks
  }

  /** A session that has the turn it names, or the one it read last. */
  function mine(grant: Grant, named: unknown): { id: Id; row: TurnRow; box: Box | null; key: number; open: boolean } {
    const box = boxes.get(grant.attempt) ?? null, id = about.get(grant.attempt)?.turn ?? (typeof named === "string" && named ? named : box?.last), row = id ? store.turn(id) : null
    if (!row || !id || (box ? !box.had.has(id) : !about.has(grant.attempt))) throw new Denied("Nobody asked you anything with that number. This is only for a message that came in a block with your mark.")
    const by = box ? holder(grant.attempt) : null
    return { id, row, box, key: grant.attempt, open: OPEN_TURN.includes(row.state) && (by === null || row.takenBy === by) }
  }

  const OVER = "Somebody answered this in your name already, and what it asked for is taken care of. Go on with your task."
  /** Keeps what a turn asks for until it is over. After her own answer it is written down at once. */
  function want(grant: Grant, named: unknown, make: (turn: ReturnType<typeof mine>) => TurnAsk | string, says: string): ToolResult {
    const at = mine(grant, named), own = at.box !== null && at.row.attempt === grant.attempt && ["answered", "left"].includes(at.row.state)
    if (!at.open && !own) return bad(OVER)
    const ask = make(at)
    if (typeof ask === "string") return bad(ask)
    if (at.open) listOf(at.id, at.key).push(ask)
    else if (once([...at.row.asks, ask]).length > at.row.asks.length) store.write(() => { if (ask.kind !== "hold" || holds.put(ask.attempt, `person:${at.row.person}`, at.id).ok) store.addAsk(at.id, ask) })
    return good(says)
  }

  const tools: Record<string, (grant: Grant, args: Record<string, unknown>) => ToolResult> = {
    answer(grant, { turn: named, text, pass_on: beyond }) {
      const { id, row, box, open } = mine(grant, named), name = plainName(row.told.person.name), had = box?.had.get(id)
      if (!box || !had) throw new Denied("This session answers with its last text.")
      if (open) {
        // In the middle of work a model says "I wait" and goes on. So it is asked once whether it meant that.
        const { person } = row.told, wants = asked.get(`${grant.attempt} ${id}`) ?? [], line = oneLine(String(beyond ?? ""), LIMITS.lineChars).trim()
        if (!had.minded && person.is === "person" && person.role !== "viewer" && !wants.some(one => one.kind === "hold") && soundsLikeStop(store.itemsOf(id).at(-1)?.words ?? "")) {
          had.minded = true
          return bad(`Not shown yet. ${name} wrote about stopping or waiting, and nothing waits, because hold was not called. If ${name} wants the work to stop or wait, call hold and then answer. If not, send the same answer again.`)
        }
        const hands = /[\p{L}\p{N}]/u.test(line), handed = wants.some(one => one.kind === "pass_on")
        // And it says "I'll pass that on", and hands nothing over. The person would wait for something that nobody heard of.
        if (!had.minded && !hands && !handed && soundsHandedOn(String(text))) {
          had.minded = true
          return bad(`Not shown yet. You say that you hand something on, and pass_on is empty, so nobody hears of it. Send your answer again with it under pass_on. If nothing has to be handed on, do not say so.`)
        }
        if (hands && !handed) listOf(id, grant.attempt).push({ kind: "pass_on", line })
        const end = settle(id, holder(grant.attempt), String(text), asked.get(`${grant.attempt} ${id}`) ?? [], { asOf: null, model: store.attempt(grant.attempt)?.pick.model ?? null })
        if (end === "more") return bad(`This was not shown: ${name} wrote more in the meantime, and it stands below. What you handed over for this turn was dropped as well. Look at everything together, and do again only what still stands.`)
        asked.delete(`${grant.attempt} ${id}`)
        if (end !== "late") return good(end === "answered" ? `${name} reads it now. Go on with your task.` : "Nothing is said to it. Go on with your task.")
      }
      const said = plainAnswer(String(text))
      if (!had.told || had.corrected || !said || row.state !== "answered") return bad(OVER)
      had.corrected = true
      store.addMessage({ from: `agent:${row.to}`, to: [`person:${row.person}`], task: row.told.room.open && row.task && store.task(row.task) ? row.task : null, kind: "progress", body: said, turn: id })
      return good(`${name} reads your correction. Go on with your task.`)
    },
    pass_on: (grant, { turn, line }) => want(grant, turn, () => ({ kind: "pass_on", line: oneLine(String(line), LIMITS.lineChars) }), "It is handed over when you have answered. The person sees that, so do not say it."),
    take_back: (grant, { turn, wish }) => want(grant, turn, ({ row, box, id }) => {
      const open = [...row.told.wishes.map(one => one.id), ...(box?.had.get(id)?.wishes ?? [])]
      return open.includes(String(wish)) ? { kind: "take_back", wish: String(wish) } : `There is no open wish ${oneLine(String(wish), 60)}. ${open.length ? `You can take back: ${[...new Set(open)].join(", ")}.` : "Nothing is open, so there is nothing to take back."}`
    }, "It is taken back when you have answered. The person sees that, so do not say it."),
    // Without the last sentence of the result a model said "then I run the tests" to somebody who had just told it to wait.
    hold: (grant, { turn }) => want(grant, turn, ({ row }) => {
      const { person } = row.told, attempt = grant.attempt > 0 ? grant.attempt : workOf(row.to)?.id
      if (person.is !== "person" || person.role === "viewer") return `${plainName(person.name)} may not stop work. Say so, and hand it over with pass_on.`
      return attempt === undefined ? "You are not at work, so nothing runs that could wait. Say so, and hand over with pass_on what should wait." : { kind: "hold", attempt }
    }, "The work waits from your answer on, until the person says how to go on. The person sees that, so do not say it. Say what is there for them to look at now, and nothing about what you do next."),
    tell_when: (grant, { turn, about: what, until }) => want(grant, turn, () => {
      const name = String(what).trim(), fault = untilFault(name, String(until))
      return fault ?? ({ kind: "tell_when", about: name, until: String(until) } as TurnAsk)
    }, "The program tells them when it is so. The person sees that, so do not say it."),
    look_up(grant, { what, words }) {
      const at = about.get(grant.attempt), row = at && store.turn(at.turn)
      if (!at || !row) throw new Denied("This session looks nothing up any more.")
      const enough = "You have seen enough. Look no further and write your answer now."
      if (++at.looks > LIMITS.looks) return bad(enough)
      const found = looks.look(row.to, { ...grant }, { goal: row.goal, task: row.task }, what as LookAt, String(words))
      return good(at.looks === LIMITS.looks ? `${found}\n\n${enough}` : found)
    },
  }

  /** Only what the record knows can be promised. */
  function untilFault(name: string, until: string): string | null {
    if (until === "task-in-project") { const task = /^T\d+$/.test(name) ? store.task(name) : null; return !task ? "Name the task, for example T41." : task.status === "done" ? `${name} is in the project already. Tell the person.` : task.status === "canceled" ? `${name} was canceled, so that will not happen. Tell the person.` : null }
    if (until === "goal-over") { const goal = /^G\d+$/.test(name) ? store.goal(name) : null; return !goal ? "Name the goal, for example G12." : ["done", "done_with_exceptions", "canceled"].includes(goal.state) ? `${name} is over already. Tell the person.` : null }
    return store.goals().some(goal => store.contract(goal.id)?.assertions.some(item => item.id === name)) ? null : "Name the point that was agreed, for example VAL-LIST-001. Look under goal."
  }

  return {
    deliver, drop, look, give, tools,
    left(attempt: number): void { left.add(attempt); look() },
    /** Turns that a message stands in begin again without it. */
    forget(origin: Id, later: Later): void { for (const turn of store.turnsWith(origin)) if (!isOver(turn)) drop(turn.id, origin, later) },
    size: (): number => running.size,
    /** Whether she reads nothing any more. */
    isOver: (attempt: number): boolean => left.has(attempt),
    async stop(): Promise<void> {
      closing = true
      await Promise.allSettled([...running.values()].map(async own => { own.cut ??= "stopped"; await shorts.stop(own.run, "The engine is being stopped."); await own.done }))
    },
  }
}

/** Tools that are about talking and not about the task. */
export const TOOLS = ["answer", "pass_on", "take_back", "hold", "tell_when", "say", "object"]
/** Only a reason to ask her once more. It stops nothing by itself. */
export const soundsLikeStop = (words: string): boolean => /(?<!\p{L})(stop|wait|pause|halt|hold (on|off|it)|not yet|don'?t go on|wacht|stoppen|pauzeer|nog niet|stopp|warte|anhalten|noch nicht|attends|attendez|arr[êe]tez?|pas encore|espera|esperen?|para|todav[íi]a no|aspetta|ferma|fermati)(?!\p{L})|停|等|先别|待って|止めて|잠깐|멈춰/iu.test(words)

/** The same, for an answer that promises to tell somebody else. */
export const soundsHandedOn = (answer: string): boolean => /(?<!\p{L})(I(['’](ll|ve|m)| will| have| am)?( also| just)? (pass(ed|ing)?|forward(ed|ing)?|hand(ed|ing)?)(?!\p{L})[^.!?\n]{0,80}(?<!\p{L})(on|along|over|to)|ik (geef|gaf|heb|zal|speel)(?!\p{L})[^.!?\n]{0,80}(?<!\p{L})(door|doorgegeven|doorgeven|doorgespeeld)|ich (gebe|habe|leite|werde)(?!\p{L})[^.!?\n]{0,80}(?<!\p{L})(weiter|weitergegeben|weitergeben|weitergeleitet)|je (le |la |l['’]ai |les )?(transmets|transmis|transmettrai)|(se )?lo (paso|pasar[ée]|transmito))(?!\p{L})/iu.test(answer)

/** What a session at work is before anybody wrote to it. */
export const newBox = (attempt: number, seat: Id, mark: string, now: Millis): Box => ({ attempt, seat, mark, step: now, had: new Map(), news: [], last: null, calls: 0, asked: new Map(), mail: [], unasked: 0, began: new Set(), waited: 0, cause: null, corrected: false })

/** The answer as people read it, or "" when nothing needs to be said. */
export function plainAnswer(text: string): string {
  const said = linesOf(unquoted(text)).join("\n").trim().replace(/^["“](.*)["”]$/s, "$1").trim()
  if (/^[\s\-–—.]*$/.test(said)) return ""
  if (said.length <= LIMITS.answerChars) return said
  const cut = said.slice(0, LIMITS.answerChars - 1), end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("\n"))
  return end > LIMITS.answerChars / 2 ? cut.slice(0, end + 1).trimEnd() : `${cut.trimEnd()}…`
}

/** Models sometimes repeat a block of what they were given. Nobody has to read that. */
export const unquoted = (text: string): string => text.replace(/\s*<data name="[^"]*" mark="[^"]*">[\s\S]*?(?:<\/data [^>]*>|$)/g, "").trimStart()

/** What does not fit beside one result is left out in the middle, and said so. */
function fit(items: Item[]): Pick<Item, "words">[] {
  let room = LIMITS.withOneResult - 2_000
  return items.map(({ words }) => {
    const shown = words.length <= room ? words : `${words.slice(0, Math.max(0, room))}\n(${words.length - Math.max(0, room)} characters more are not shown here)`
    room -= Math.min(room, words.length)
    return { words: shown }
  })
}

const same = (one: TurnAsk): string => (one.kind === "pass_on" ? `pass_on ${one.line.toLowerCase()}` : JSON.stringify(one))
const once = (asks: TurnAsk[]): TurnAsk[] => asks.filter((ask, at) => asks.findIndex(other => same(other) === same(ask)) === at)

/** The service checks everything. This only keeps something out that would not fit the record. */
function deliveryFault(d: Delivery): string | null {
  const text = (value: unknown, max: number): value is string => typeof value === "string" && value.length > 0 && value.length <= max, idOk = (value: unknown): boolean => text(value, 100) && /^[\w.:@-]+$/.test(value as string)
  if (!idOk(d.turn) || !idOk(d.to)) return "A turn needs an id and the seat it is for."
  if (!d.person || !idOk(d.person.id) || !text(d.person.name, 200) || !["person", "program", "quin"].includes(d.person.is) || !["viewer", "member", "owner"].includes(d.person.role) || typeof d.person.programs !== "boolean") return "A turn needs the person who writes: id, name, what they are, role, and whether they program."
  if (!d.room || !idOk(d.room.id) || typeof d.room.open !== "boolean") return "A turn needs its room, and whether everybody reads it."
  if ([d.goal, d.task].some(id => id !== null && !idOk(id))) return "The goal or the task has no usable id."
  if (!Array.isArray(d.items) || !d.items.length || d.items.length > 100 || !d.items.every(item => idOk(item?.id) && Number.isFinite(item.at) && text(item.words, LIMITS.messageChars))) return `A turn needs its messages, each with an id, a time and at most ${LIMITS.messageChars} characters.`
  if (!Array.isArray(d.thread) || d.thread.length > 20 || !d.thread.every(one => typeof one?.name === "string" && typeof one.words === "string") || !Number.isSafeInteger(d.more)) return "The talk before it is not in the right form."
  if (!Array.isArray(d.wishes) || !d.wishes.every(wish => idOk(wish?.id) && typeof wish.line === "string")) return "The open wishes are not in the right form."
  return Number.isFinite(d.until) ? null : "A turn needs a time at which it is over."
}
