// Who answers. Everything that one person says to one colleague in one place, until the answer is there, is one turn. It is written first, then sent, and
// what was written and not sent goes out later: after a start, when the engine is back, or a second later. The same turn sent twice does one thing.

import type { TurnAsk, TurnReason, TurnState } from "../../../engine/src/talk/types"
import { TALK_LIMITS } from "../../../engine/src/talk/types"
import { no } from "../no"
import type { Id, Millis, Role } from "../protocol"
import { type Inside, tell } from "./inside"
import { OPEN, partsOf, QUIN_ACTOR } from "./shape"
import { type Kept, message, messageOf, newId, turn as turnById, type Turned, turnOf } from "./store"
import { QUIN } from "./types"

/** The one who answers for the service itself. */
export type QuinSide = {
  /** Begins an answer, or begins it again with everything that was said since. The same twice does nothing. */
  take(turn: Turned): void
  /** Its answer is not needed any more. */
  drop(turn: Id): void
  /** Something that it answers has other words now. */
  again(turn: Id): void
}
export type Place = { project: Id; room: Id; thread: Id | null }
export type Ended = { answer?: Id | null; asOf?: Millis | null; asks?: TurnAsk[]; usd?: number | null; since?: Millis }
const OPENS = `state IN (${OPEN.map(state => `'${state}'`).join(", ")})`
/** The engine ends a turn by itself. Only when it says nothing the service does, a little later. */
const GRACE_MS = 3_000, AGAIN_MS = 5_000

export type Turns = ReturnType<typeof openTurns>
export function openTurns(inside: Inside, quin: () => QuinSide) {
  const { t } = inside, sending = new Map<Id, Promise<void>>(), tried = new Map<Id, Millis>()
  const get = (id: Id): Turned | null => turnById(t, id)
  const where = (sql: string, ...args: (string | number)[]): Turned[] => t.all(`SELECT * FROM talk_turn WHERE ${sql} ORDER BY at, rowid`, ...args).map(row => turnOf(t, row))
  const open = (project: Id): Turned[] => where(`project = ? AND ${OPENS}`, project)
  /** One that hangs on a wish or on another turn is told by that one. */
  function told(id: Id, says?: string): void {
    const turn = get(id), last = turn?.messages.at(-1)
    if (turn && last) tell(inside, "turn.changed", turn, last, says ?? (turn.state === "answered" ? "The answer is there." : turn.state === "failed" ? "There is no answer." : "An answer is on its way."))
  }

  /** In a write. The turn that is open there takes the message, or a new one does. */
  function ask(o: Place & { person: Id; who: Id; messages: Id[]; at: Millis; because?: Id | null }): Id {
    const found = t.one<{ id: Id }>(`SELECT id FROM talk_turn WHERE project = ? AND room = ? AND ifnull(thread, '') = ? AND person = ? AND who = ? AND ${OPENS}`, o.project, o.room, o.thread ?? "", o.person, o.who), until = o.at + TALK_LIMITS.turnMs
    const id = found?.id ?? newId("t", o.at)
    if (found) t.run("UPDATE talk_turn SET until = max(until, ?), because = CASE WHEN ? THEN because ELSE NULL END WHERE id = ?", until, o.because ? 1 : 0, id)
    else {
      if (t.one<{ n: number }>(`SELECT count(*) n FROM talk_turn WHERE project = ? AND who = ? AND ${OPENS}`, o.project, o.who)!.n >= TALK_LIMITS.waiting) no("slow-down", `${TALK_LIMITS.waiting} people and messages wait for ${o.who === QUIN ? "Quin" : inside.names.nameOf(o.project, o.who)} already. Try again when some are answered.`)
      t.run("INSERT INTO talk_turn(id, project, room, thread, person, who, state, at, since, until, because) VALUES(?,?,?,?,?,?,'waits',?,?,?,?)", id, o.project, o.room, o.thread, o.person, o.who, o.at, o.at, until, o.because ?? null)
    }
    for (const message of o.messages) t.run("INSERT OR IGNORE INTO talk_turn_message(turn, message) VALUES(?,?)", id, message)
    return id
  }

  /** In a write. How far it is, while it is open. */
  function move(id: Id, state: TurnState, reason: TurnReason | null, since: Millis = inside.now()): boolean {
    return t.run(`UPDATE talk_turn SET state = ?1, reason = ?2, since = CASE WHEN state = ?1 THEN since ELSE ?3 END WHERE id = ?4 AND ${OPENS} AND (state <> ?1 OR reason IS NOT ?2)`, state, reason, since, id) > 0
  }
  /** In a write. The first end counts. Whoever had given it to this one ends with it. Gives back which turns people have to hear of. */
  function end(id: Id, state: "answered" | "left" | "failed", reason: TurnReason | null, o: Ended = {}): Id[] {
    const now = o.since ?? inside.now()
    // A hold of the program itself is noted before the end. It stays.
    const before = (JSON.parse(t.one<{ asks: string }>("SELECT asks FROM talk_turn WHERE id = ?", id)?.asks ?? "[]") as TurnAsk[]).filter(({ kind }) => kind === "hold" && !o.asks?.some(ask => ask.kind === "hold"))
    if (t.run(`UPDATE talk_turn SET state = ?, reason = ?, since = ?, answer = ?, as_of = ?, asks = ?, usd = ? WHERE id = ? AND ${OPENS}`, state, reason, now, o.answer ?? null, o.asOf ?? null, JSON.stringify([...before, ...(o.asks ?? [])]), o.usd ?? null, id) === 0) return []
    const givers = t.all<{ id: Id }>("SELECT id FROM talk_turn WHERE instead = ? AND state = 'passed' AND answer IS NULL", id).map(row => row.id)
    for (const giver of givers) if (state === "answered") t.run("UPDATE talk_turn SET answer = ? WHERE id = ?", o.answer ?? null, giver); else t.run("UPDATE talk_turn SET state = ?, reason = ?, since = ? WHERE id = ?", state, reason, now, giver)
    return [id, ...givers]
  }
  /** In a write. Quin answers it. Every message goes over to him, and who had it keeps the line that says why. */
  function pass(id: Id, reason: TurnReason): Id | null {
    const turn = get(id)
    if (!turn || turn.who === QUIN || !OPEN.includes(turn.state)) return null
    const next = ask({ ...turn, who: QUIN, at: inside.now(), because: id })
    t.run("UPDATE talk_turn SET state = 'passed', reason = ?, since = ?, instead = ? WHERE id = ?", reason, inside.now(), next, id)
    return next
  }
  /** Outside of a write: whoever is meant hears of it. */
  function give(id: Id): void { const turn = get(id); if (turn && OPEN.includes(turn.state)) turn.who === QUIN ? quin().take(turn) : void send(id) }
  /** Other words, or fewer of them, for one that Quin has. */
  function changed(id: Id): void { const turn = get(id); if (turn && OPEN.includes(turn.state)) quin().again(id); else quin().drop(id) }
  function passOn(id: Id, reason: TurnReason): void { const next = t.write(() => pass(id, reason)); if (next) { told(id, "Quin answers."); give(next) } }

  // ── To the engine ──────────────────────────────────────────────────────────

  /** What everybody who reads that room may know, and nothing of another one. */
  function delivery(turn: Turned) {
    const { program, person } = partsOf(turn.person), role: Role = inside.people.role(person, turn.project) ?? "viewer", room = inside.see.room(turn.project, turn.room), rows = turn.messages.map(id => message(t, id)!).filter(row => row.removed === null), first = rows[0]?.n ?? 0
    const place = "project = ? AND room = ? AND ifnull(thread, '') = ? AND removed IS NULL AND kind <> 'notice' AND n < ?", at = [turn.project, turn.room, turn.thread ?? "", first] as const
    const before = t.all(`SELECT * FROM talk_message WHERE ${place} ORDER BY n DESC LIMIT 5`, ...at).map(messageOf).reverse(), all = t.one<{ n: number }>(`SELECT count(*) n FROM talk_message WHERE ${place}`, ...at)!.n
    const name = rows.at(-1)?.name ?? person, wishes = t.all<{ id: Id; line: string; state: "with-quin" | "work" | "goal" }>("SELECT w.id, w.line, w.state FROM talk_wish w JOIN talk_message m ON m.id = w.message WHERE w.project = ? AND w.person = ? AND m.room = ? AND ifnull(m.thread, '') = ? AND w.state = 'with-quin' ORDER BY w.at DESC LIMIT 10", turn.project, turn.person, turn.room, turn.thread ?? "")
    return {
      kind: "turn.deliver" as const, turn: turn.id, to: turn.who,
      person: { id: turn.person, name, is: program === null ? "person" as const : "program" as const, for: program === null ? null : inside.people.all().find(one => one.id === person)?.name ?? person, role, programs: inside.programs(person) },
      room: { id: turn.room, name: room?.name || turn.room, open: room?.open ?? false },
      goal: /^G\d+$/.test(turn.room) ? turn.room : null, task: turn.thread && /^T\d+$/.test(turn.thread) ? turn.thread : null,
      items: rows.map(({ id, at, body }) => ({ id, at, words: body })),
      thread: before.map(row => ({ name: row.name, is: is(row), at: row.at, words: row.body })), more: Math.max(0, all - before.length), wishes, until: turn.until,
    }
  }
  const is = (row: Kept): "person" | "program" | "agent" | "quin" => (row.author === QUIN_ACTOR ? "quin" : row.author.startsWith("agent:") ? "agent" : row.author.includes(".for.") ? "program" : "person")

  /** One at a time for one turn. What was said while it was on its way goes out behind it. */
  function send(id: Id): Promise<void> {
    const before = sending.get(id), work = (before ?? Promise.resolve()).then(() => sendNow(id)).catch((error: Error) => inside.log(`A message could not be sent on: ${error.message}`)).finally(() => { if (sending.get(id) === work) sending.delete(id) })
    sending.set(id, work)
    return work
  }
  /** The program does something with it itself. Until that is over nothing of it is sent, or a colleague would do the same a second time. */
  function first(id: Id, work: Promise<unknown>): void {
    const both = Promise.allSettled([sending.get(id), work]).then(() => { if (sending.get(id) === both) sending.delete(id) })
    sending.set(id, both)
  }
  async function sendNow(id: Id): Promise<void> {
    const turn = get(id)
    if (!turn || !OPEN.includes(turn.state) || turn.who === QUIN || turn.sent >= turn.messages.length) return
    const engine = inside.engine(turn.project), can = engine?.can(), now = inside.now()
    // Without an engine of ours, or with one from before, nobody of the team can be asked.
    if (!engine || (can && !can.includes("turn"))) return passOn(id, "no-voice")
    if (!can) return away(id)
    if (turn.reason === "engine-away") {
      if (now - turn.at > TALK_LIMITS.keptMs) return over(id, "too-late")
      // It could not begin before now, so its two minutes begin now.
      t.run("UPDATE talk_turn SET until = ?, reason = NULL WHERE id = ?", now + TALK_LIMITS.turnMs, id)
    }
    const fresh = get(id)!, count = fresh.messages.length, last = message(t, fresh.messages.at(-1)!)!
    tried.set(id, now)
    let answer: { ok: boolean; says: string }
    try { answer = await engine.act(delivery(fresh), last.author) } catch { return away(id) }
    if (answer.ok) { t.run("UPDATE talk_turn SET sent = max(sent, ?) WHERE id = ?", count, id); tried.delete(id); if (fresh.reason === "engine-away") told(id); return }
    inside.log(`The engine did not take a message for ${turn.who}: ${answer.says}`)
  }
  function away(id: Id): void { if (t.write(() => move(id, "waits", "engine-away"))) told(id) }
  function over(id: Id, reason: TurnReason): void { for (const one of t.write(() => end(id, "failed", reason))) told(one) }

  /** Everything that was written and not sent, and everything whose time is over. After a start, after each event and every second. */
  function sweep(project: Id): void {
    const now = inside.now(), engine = inside.engine(project), there = !engine || engine.can() !== null
    for (const turn of open(project)) {
      if (turn.who === QUIN) { quin().take(turn); continue }
      const away = turn.reason === "engine-away"
      if (turn.sent < turn.messages.length && !sending.has(turn.id) && (away ? there : now - (tried.get(turn.id) ?? 0) >= AGAIN_MS)) { void send(turn.id); if (away) continue }
      if (away ? now - turn.at > TALK_LIMITS.keptMs : now > turn.until + GRACE_MS) {
        over(turn.id, away ? "too-late" : "no-reply")
        if (turn.sent) void engine?.act({ kind: "turn.drop", turn: turn.id, item: null }, "service:messages").catch(() => {})
      }
    }
  }
  return {
    get, open, where, ask, move, end, pass, passOn, give, changed, send, first, sweep, told,
    /** Another record of the engine: it has none of what the old one was told. */
    unsent(project: Id): void { t.run(`UPDATE talk_turn SET sent = 0, state = 'waits', reason = NULL WHERE project = ? AND who <> ? AND ${OPENS}`, project, QUIN) },
    /** For a stop of the service. */
    idle: async (): Promise<void> => { await Promise.allSettled([...sending.values()]) },
  }
}
