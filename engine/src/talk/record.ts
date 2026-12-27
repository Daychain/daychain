// The rows of talking in the engine's record: turns and what they are made of, and the short sessions that cost something. SQL and the
// numbers that go with it. Who may do what, and when, is decided beside this file.
//
// What a person wrote stands once, as a message with the id the service gave it. A turn points at its messages, and everything else that
// tells about a turn, such as an event, holds its id and its state.

import type { Database } from "bun:sqlite"
import type { EngineEvent, Id, Millis, Principal } from "../contract"
import { redact } from "../secrets"
import { OPEN_TURN, type Delivery, type Exchange, type ExchangeState, type Hold, type TalkTurn, type TurnAsk, type TurnReason, type TurnState } from "./types"

type Row = Record<string, any>

/** Everything about a turn that is not kept as a message. The talk before it is only there until the turn is over. */
export type Told = Pick<Delivery, "person" | "room" | "thread" | "more" | "wishes">
export type TurnRow = TalkTurn & {
  told: Told
  /** Who may answer: "attempt:118" or "run:7". Whoever wrote it here first. */
  takenBy: string | null
  /** When its newest message came. The engine's own clock, so that waiting never hangs on somebody else's. */
  last: Millis
  /** Short sessions that were begun for it. */
  tries: number
}
/** `read`: the session that has the turn has these words. */
export type Item = { message: number; id: Id; at: Millis; words: string; read: boolean }

/** A talk between colleagues with everything that only the engine needs of it. */
export type ExchangeRow = Exchange & {
  /** The change it is about, by its digest, when somebody judged it. Null: they talk about the work. */
  version: string | null
  /** Another judge has looked at this version. */
  looked: boolean
  /** Who has to say something now. Null: nobody. */
  next: Id | null
  takenBy: string | null
  /** When something was said last. */
  last: Millis
}
export type RunKind = "turn" | "exchange" | "letter"
/** What a day of talking used. `unpriced` counts what no price is known for: that is limited by number and time. */
export type TalkUse = { usd: number; between: number; unpriced: { answers: number; ms: number } }

const n = (id: Id | null): number | null => (id === null ? null : Number(/^[GT]([1-9]\d{0,14})$/.exec(id)?.[1] ?? 0))
const idOf = (letter: "G" | "T", row: number | null): Id | null => (row === null ? null : `${letter}${row}`)
const OPEN = OPEN_TURN.map(state => `'${state}'`).join(",")
/** What the short sessions for turn t cost, or null when nobody knows. By their time first, because that has an index. */
const COST = "(SELECT CASE WHEN SUM(r.unpriced) > 0 THEN NULL ELSE SUM(r.usd) END FROM talk_run r WHERE r.started BETWEEN t.at AND t.until AND r.kind = 'turn' AND r.ref = t.id)"

export function talkReader(db: Database, today: () => Millis) {
  const all = (sql: string, ...values: any[]): Row[] => db.query(sql).all(...values) as Row[]
  const one = (sql: string, ...values: any[]): Row | null => db.query(sql).get(...values) as Row | null

  const items = (turn: Id): Item[] => all("SELECT m.id, m.origin, m.at, m.body, i.read FROM talk_item i JOIN message m ON m.id = i.message WHERE i.turn = ? ORDER BY m.id", turn)
    .map(row => ({ message: row.id, id: row.origin, at: row.at, words: row.body, read: !!row.read }))
  const turn = (row: Row): TurnRow => {
    const told = JSON.parse(row.told) as Told
    return {
      id: row.id, to: row.seat, person: told.person.id, room: told.room.id, goal: idOf("G", row.goal), task: idOf("T", row.task), state: row.state as TurnState, reason: row.reason as TurnReason | null,
      has: items(row.id).filter(item => item.read).map(item => item.id), read: row.read, attempt: row.attempt, answer: row.answer === null ? null : { message: row.answer, asOf: row.as_of, model: row.model },
      asks: JSON.parse(row.asks) as TurnAsk[], at: row.at, until: row.until, change: row.change, told, takenBy: row.taken_by, last: row.last, tries: row.tries,
      ...(typeof row.usd === "number" ? { usd: row.usd } : {}),
    }
  }

  const exchange = (row: Row): Exchange => ({
    id: row.id, goal: idOf("G", row.goal)!, task: idOf("T", row.task), between: JSON.parse(row.between_) as Id[], about: row.about, state: row.state as ExchangeState, by: row.by, count: row.count, cause: row.cause,
    opened: row.opened, ended: row.ended, change: row.change,
  })
  const LAST = "COALESCE((SELECT MAX(at) FROM message WHERE exchange = x.id), x.opened)"
  const whole = (row: Row): ExchangeRow => ({ ...exchange(row), version: row.version, looked: !!row.looked, next: row.next, takenBy: row.taken_by, last: row.last })
  const exchanges = (where: string, ...values: any[]): ExchangeRow[] => all(`SELECT x.*, ${LAST} last FROM talk_exchange x WHERE ${where} ORDER BY x.rowid`, ...values).map(whole)

  return {
    /** Turns that changed after this number, in the order in which they did. */
    turns: (after: number, limit = 500): TalkTurn[] => all(`SELECT t.*, ${COST} usd FROM talk_turn t WHERE t.change > ? ORDER BY t.change LIMIT ?`, after, limit).map(turn).map(({ told: _, takenBy: _1, last: _2, tries: _3, ...shown }) => shown),
    turn: (id: Id): TurnRow | null => { const row = one("SELECT * FROM talk_turn WHERE id = ?", id); return row && turn(row) },
    openTurns: (): TurnRow[] => all(`SELECT * FROM talk_turn WHERE state IN (${OPEN}) ORDER BY at, rowid`).map(turn),
    itemsOf: items,
    /** The turns that a message of a person went into. One message can ask two colleagues. */
    turnsWith: (origin: Id): TurnRow[] => all("SELECT t.* FROM talk_turn t JOIN talk_item i ON i.turn = t.id JOIN message m ON m.id = i.message WHERE m.origin = ?", origin).map(turn),
    /** What was used since midnight. A short session counts on the day it began. */
    talkToday(): TalkUse {
      const row = one("SELECT COALESCE(SUM(usd), 0) usd, COALESCE(SUM(CASE WHEN kind <> 'turn' THEN usd ELSE 0 END), 0) between_, COALESCE(SUM(unpriced), 0) answers, COALESCE(SUM(CASE WHEN unpriced = 1 THEN ms ELSE 0 END), 0) ms FROM talk_run WHERE started >= ?", today())!
      return { usd: row.usd, between: row.between_, unpriced: { answers: row.answers, ms: row.ms } }
    },
    exchanges: (after: number, limit = 500): Exchange[] => all("SELECT * FROM talk_exchange WHERE change > ? ORDER BY change LIMIT ?", after, limit).map(exchange),
    exchange: (id: Id): ExchangeRow | null => exchanges("x.id = ?", id)[0] ?? null,
    openExchanges: (): ExchangeRow[] => exchanges("x.state = 'talking'"),
    /** Every talk about a task, or about the goal itself, the oldest first. */
    exchangesOn: (goal: Id, task: Id | null): ExchangeRow[] => exchanges("x.goal = ? AND x.task IS ?", n(goal), n(task)),
    /** Another judge was agreed on for this task and has not looked yet. */
    looksAgain: (task: Id): ExchangeRow | null => exchanges("x.task = ? AND x.state = 'look-again' AND x.looked = 0", n(task)).at(-1) ?? null,
    saidIn: (exchange: Id): { id: number; from: Principal; body: string }[] => all("SELECT id, sender, body FROM message WHERE exchange = ? ORDER BY id", exchange).map(row => ({ id: row.id, from: row.sender as Principal, body: row.body })),
    /** What colleagues wrote to each other for a goal since midnight. */
    betweenToday: (goal: Id): { from: Principal; body: string }[] => all("SELECT m.sender, m.body FROM message m JOIN talk_exchange x ON x.id = m.exchange WHERE x.goal = ? AND m.at >= ?", n(goal), today()).map(row => ({ from: row.sender as Principal, body: row.body })),
    /** Short sessions that go back to one message of a person. */
    sessionsFrom: (cause: Id): number => one("SELECT COUNT(*) n FROM talk_run WHERE cause = ?", cause)!.n,
    talkDay: today,
    talkTotal: (): number => one("SELECT COALESCE(SUM(usd), 0) usd FROM talk_run")!.usd,
    /** The dearest of the last sessions with this model, for one that never said what it used. */
    dearest: (model: string): number | null => one("SELECT MAX(usd) usd FROM (SELECT usd FROM talk_run WHERE model = ? AND usd > 0 ORDER BY id DESC LIMIT 20)", model)?.usd ?? null,
    /** Work that a person holds. */
    holds: (): Hold[] => all("SELECT * FROM talk_hold ORDER BY since, attempt").map(row => ({ attempt: row.attempt, seat: row.seat, task: idOf("T", row.task), state: row.state, by: row.by, turn: row.turn, since: row.since, until: row.until })),
    /** How the service last called this person. */
    personName: (id: Id): string | null => one("SELECT json_extract(told, '$.person.name') name FROM talk_turn WHERE json_extract(told, '$.person.id') = ? ORDER BY rowid DESC LIMIT 1", id)?.name ?? null,
    lastAttempt: (): number | null => one("SELECT MAX(id) id FROM attempt")!.id,
    seatWorked: (seat: Id): boolean => one("SELECT 1 FROM attempt WHERE seat = ? LIMIT 1", seat) !== null,
    openRuns: (): { id: number; model: string; usd: number; unpriced: boolean }[] => all("SELECT id, model, usd, unpriced FROM talk_run WHERE ended IS NULL ORDER BY id").map(row => ({ ...row, unpriced: !!row.unpriced }) as never),
  }
}

export type TalkReader = ReturnType<typeof talkReader>

export function talkWriter(db: Database, now: () => Millis, event: (type: EngineEvent["type"], ref: string | number, text: string) => void, read: TalkReader) {
  const run = (sql: string, ...values: any[]) => db.query(sql).run(...values)
  const write = <T>(work: () => T): T => db.transaction(work).immediate()

  /** Every change of a turn gets the next number, and an event that holds its id and its state. */
  const changed = (id: Id): void => {
    run("UPDATE talk_turn SET change = (SELECT MAX(change) FROM talk_turn) + 1 WHERE id = ?", id)
    event("turn", id, (db.query("SELECT state FROM talk_turn WHERE id = ?").get(id) as Row).state)
  }

  /** The same for a talk between colleagues. */
  const moved = (id: Id): void => {
    run("UPDATE talk_exchange SET change = (SELECT MAX(change) FROM talk_exchange) + 1 WHERE id = ?", id)
    event("exchange", id, (db.query("SELECT state FROM talk_exchange WHERE id = ?").get(id) as Row).state)
  }

  return {
    /** Begins a talk. Nobody has said anything in it yet. */
    openExchange: (x: Pick<Exchange, "id" | "goal" | "task" | "between" | "about" | "cause"> & { version: string | null }): void => write(() => {
      run("INSERT INTO talk_exchange(id, goal, task, between_, about, state, cause, version, opened, change) VALUES(?,?,?,?,?,'talking',?,?,?,(SELECT COALESCE(MAX(change), 0) + 1 FROM talk_exchange))", x.id, n(x.goal), n(x.task), JSON.stringify(x.between), x.about, x.cause, x.version, now())
      moved(x.id)
    }),
    /** Somebody said something, so it is the turn of `next`. Also opens a talk again that was over. */
    saidThere: (id: Id, next: Id | null, version: string | null): void => write(() => {
      run("UPDATE talk_exchange SET count = count + 1, next = ?, taken_by = NULL, state = 'talking', by = NULL, ended = NULL, version = COALESCE(?, version) WHERE id = ?", next, version, id)
      moved(id)
    }),
    /** Who answers in a talk. The first one that writes it down does. */
    claimExchange: (id: Id, next: Id, by: string): boolean => run("UPDATE talk_exchange SET taken_by = ? WHERE id = ? AND taken_by IS NULL AND state = 'talking' AND next = ?", by, id, next).changes === 1,
    freeExchange: (id: Id, by: string | null): void => { run("UPDATE talk_exchange SET taken_by = NULL WHERE id = ? AND (? IS NULL OR taken_by = ?)", id, by, by) },
    /** `by` is who looks again, or the person who stopped it. A talk that waits for another judge is not over yet. */
    endExchange: (id: Id, state: Exclude<ExchangeState, "talking">, by: string | null = null): void => write(() => {
      run("UPDATE talk_exchange SET state = ?, by = ?, next = NULL, taken_by = NULL, ended = ? WHERE id = ?", state, by, state === "look-again" ? null : now(), id)
      moved(id)
    }),
    /** The other judge begins. */
    looksNow: (id: Id, by: Id): void => write(() => { if (run("UPDATE talk_exchange SET by = ? WHERE id = ? AND state = 'look-again' AND by IS NOT ?", by, id, by).changes) moved(id) }),
    /** The other judge has decided, about this version. */
    lookedAt: (id: Id, version: string): void => write(() => {
      if (run("UPDATE talk_exchange SET state = 'settled', by = NULL, looked = 1, version = ?, ended = ? WHERE id = ? AND state = 'look-again'", version, now(), id).changes) moved(id)
    }),

    /** Writes down what a person says to a colleague. A message that is there already gets its new words, and only then is it unread again. Says whether anything is new. */
    putTurn: (turn: Delivery, told: Told, toThread: boolean): boolean => write(() => {
      const known = read.turn(turn.turn), before = new Map(read.itemsOf(turn.turn).map(item => [item.id, item]))
      let fresh = false
      if (!known) run("INSERT INTO talk_turn(id, seat, goal, task, told, state, at, last, until, change) VALUES(?,?,?,?,?,'waits',?,?,?,(SELECT COALESCE(MAX(change), 0) + 1 FROM talk_turn))", turn.turn, turn.to, n(turn.goal), n(turn.task), JSON.stringify(told), now(), now(), turn.until)
      for (const { id, at, words } of turn.items) {
        const body = redact(words), old = before.get(id)
        if (old?.words === body) continue
        fresh = true
        const there = db.query("SELECT id, receivers FROM message WHERE origin = ?").get(id) as Row | null, to: Principal = `agent:${turn.to}`
        // The time it was written, as the service has it. One from the future was written by a clock that is wrong.
        const message = there?.id ?? Number(run("INSERT INTO message(sender, receivers, task, kind, body, at, origin, turn) VALUES(?,?,?,'notice',?,?,?,?)", `person:${turn.person.id}`, JSON.stringify([to]), toThread ? n(turn.task) : null, body, Math.min(at, now()), id, turn.turn).lastInsertRowid)
        if (there) run("UPDATE message SET body = ?, receivers = ? WHERE id = ?", body, JSON.stringify([...new Set([...(JSON.parse(there.receivers) as Principal[]), to])]), message)
        else event("message", message, "")
        run("INSERT INTO talk_item(turn, message) VALUES(?,?) ON CONFLICT(turn, message) DO UPDATE SET read = 0", turn.turn, message)
      }
      if (known && fresh) run("UPDATE talk_turn SET told = ?, last = ?, until = MAX(until, ?) WHERE id = ?", JSON.stringify(told), now(), turn.until, turn.turn)
      if (known && !fresh) return false
      changed(turn.turn)
      return true
    }),
    /** The one place where it is decided who answers. False: somebody else has it, or it is over. The words that are there now go to whoever got it. */
    claimTurn: (id: Id, by: string, to: { state: "read" | "looking"; reason: TurnReason | null; attempt: number | null }): boolean => write(() => {
      if (run("UPDATE talk_turn SET taken_by = ?, state = ?, reason = ?, attempt = ?, read = ? WHERE id = ? AND taken_by IS NULL AND state = 'waits'", by, to.state, to.reason, to.attempt, now(), id).changes !== 1) return false
      run("UPDATE talk_item SET read = 1 WHERE turn = ?", id)
      changed(id)
      return true
    }),
    /** Whoever has it reads what came since. */
    readOn: (id: Id, by: string): void => write(() => {
      if (run("UPDATE talk_item SET read = 1 WHERE turn = ? AND read = 0 AND (SELECT taken_by FROM talk_turn WHERE id = turn) = ?", id, by).changes) changed(id)
    }),
    /** Lets go of a turn, so that somebody else can take it. `by` null: whoever had it is gone. */
    freeTurn: (id: Id, by: string | null): void => write(() => {
      if (run(`UPDATE talk_turn SET taken_by = NULL, state = 'waits', reason = NULL WHERE id = ? AND state IN (${OPEN}) AND taken_by IS NOT NULL AND (? IS NULL OR taken_by = ?)`, id, by, by).changes !== 1) return
      run("UPDATE talk_item SET read = 0 WHERE turn = ?", id)
      changed(id)
    }),
    /** Why it waits, for the line that a person reads. */
    waitsFor: (id: Id, reason: TurnReason | null): void => write(() => { if (run("UPDATE talk_turn SET reason = ? WHERE id = ? AND state = 'waits' AND reason IS NOT ?", reason, id, reason).changes) changed(id) }),
    began: (id: Id): void => { run("UPDATE talk_turn SET tries = tries + 1 WHERE id = ?", id) },
    /** Ends a turn. `by` is who has it, or null for the engine itself. False when it was over already or somebody else has it: then nothing of this counts. */
    endTurn: (id: Id, by: string | null, end: { state: Exclude<TurnState, "waits" | "read" | "looking">; reason: TurnReason | null; answer?: { message: number; asOf: Millis | null; model: string | null } | null; asks?: TurnAsk[] }): boolean => write(() => {
      const { told } = read.turn(id) ?? {}
      if (!told || run(`UPDATE talk_turn SET state = ?, reason = ?, answer = ?, as_of = ?, model = ?, asks = ?, taken_by = NULL, told = ? WHERE id = ? AND state IN (${OPEN}) AND (? IS NULL OR taken_by = ?)`,
        end.state, end.reason, end.answer?.message ?? null, end.answer?.asOf ?? null, end.answer?.model ?? null, JSON.stringify(end.asks ?? []), JSON.stringify({ ...told, thread: [], wishes: [] } satisfies Told), id, by, by).changes !== 1) return false
      changed(id)
      return true
    }),
    /** What a colleague asked for right after her answer. */
    addAsk: (id: Id, ask: TurnAsk): void => write(() => { run("UPDATE talk_turn SET asks = json_insert(asks, '$[#]', json(?)) WHERE id = ?", JSON.stringify(ask), id); changed(id) }),
    /** Takes a message out of a turn, or all of them. The words go with it when no other turn has them. */
    dropItems: (id: Id, origin: Id | null): number => write(() => {
      const gone = read.itemsOf(id).filter(item => origin === null || item.id === origin)
      for (const { message } of gone) {
        run("DELETE FROM talk_item WHERE turn = ? AND message = ?", id, message)
        if (!db.query("SELECT 1 FROM talk_item WHERE message = ?").get(message)) run("UPDATE message SET body = '' WHERE id = ?", message)
      }
      if (gone.length) changed(id)
      return gone.length
    }),
    /** Removes the words of a message wherever they stand. What was deleted is overwritten in the file, see openStore. */
    forget: (where: { origin: Id } | { message: number }): void => write(() => {
      const row = ("origin" in where ? db.query("SELECT id, body FROM message WHERE origin = ?").get(where.origin) : db.query("SELECT id, body FROM message WHERE id = ?").get(where.message)) as Row | null
      if (!row) return
      run("UPDATE message SET body = '', about = NULL WHERE id = ?", row.id)
      run("UPDATE event SET text = '' WHERE type = 'message' AND ref = ?", String(row.id))
      // Others who were asked in the meantime got it with the talk before their question.
      if (row.body) for (const { id, told } of read.openTurns()) if (told.thread.some(one => one.words === row.body)) run("UPDATE talk_turn SET told = ? WHERE id = ?", JSON.stringify({ ...told, thread: told.thread.filter(one => one.words !== row.body) }), id)
    }),
    /** The first one counts: who holds work that is held already changes nothing about it. */
    putHold: (hold: Omit<Hold, "since">, goal: Id): void => { run("INSERT OR IGNORE INTO talk_hold(attempt, seat, goal, task, state, by, turn, since, until) VALUES(?,?,?,?,?,?,?,?,?)", hold.attempt, hold.seat, n(goal), n(hold.task), hold.state, hold.by, hold.turn, now(), hold.until) },
    putDown: (attempt: number): void => { run("UPDATE talk_hold SET state = 'put-down' WHERE attempt = ?", attempt) },
    endHold: (attempt: number): boolean => run("DELETE FROM talk_hold WHERE attempt = ?", attempt).changes > 0,
    /** After a removal is stored. What was changed is still in the log beside the file until this. */
    settleFile: (): void => { db.query("PRAGMA wal_checkpoint(TRUNCATE)").get() },

    addRun: (given: { seat: Id; kind: RunKind; ref: Id; /** The message of a person with which it all began. */ cause: Id | null; provider: string | null; model: string; unpriced: boolean }): number =>
      Number(run("INSERT INTO talk_run(seat, kind, ref, cause, provider, model, unpriced, started, outcome) VALUES(?,?,?,?,?,?,?,?,'running')", given.seat, given.kind, given.ref, given.cause, given.provider, given.model, Number(given.unpriced), now()).lastInsertRowid),
    /** Written as it happens, so that a crash loses no spending. */
    runUsed: (id: number, usd: number): void => { run("UPDATE talk_run SET usd = usd + ? WHERE id = ?", usd, id) },
    endRun: (id: number, outcome: string): void => { run("UPDATE talk_run SET ended = ?, outcome = ?, ms = ? - started WHERE id = ? AND ended IS NULL", now(), redact(outcome).slice(0, 300), now(), id) },
  }
}

export type TalkWriter = ReturnType<typeof talkWriter>
