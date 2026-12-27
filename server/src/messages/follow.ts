// Copies what an engine tells of its talks: messages of colleagues, how far each turn is, and exchanges. By origin, so it can begin again anywhere and
// once more does no harm. What a turn asks for is written in the same step in which the answer is written.

import type { AgentMessage } from "../../../engine/src/contract"
import type { Exchange, TalkTurn } from "../../../engine/src/talk/types"
import type { Id } from "../protocol"
import { looksSecret, NOT_KEPT } from "./guard"
import { type Inside, tell, type Work } from "./inside"
import { inOrder, keep, message, newId, turn as turnById, type Turned } from "./store"
import { isQuin } from "./names"
import { OPEN } from "./shape"
import type { Turns } from "./turns"
import { engineOrigin, EVERYONE, type Kind, QUIN } from "./types"

/** What came of the turns that are over: what they ask for is carried out by whoever knows how. In the same write as the answer. */
export type Carry = (turn: Turned) => (() => void) | void
/** Older than this, nobody is told of it as if it were new. A project that was there before has a whole record. */
const FRESH_MS = 3_600_000

export type Follow = ReturnType<typeof openFollow>
/** `afterEnd`: what an answer still asks for whose turn is over here. */
export function openFollow(inside: Inside, turns: Turns, carry: Carry, afterEnd: (turn: Turned, asks: Turned["asks"]) => (() => void) | null) {
  const { t, names } = inside, running = new Map<Id, Promise<void>>(), again = new Set<Id>(), named = new Map<Id, string>(), wrong = new Map<Id, string>()
  const seatOf = (principal: string): Id => { const id = principal.slice(principal.indexOf(":") + 1); return principal.startsWith("agent:") && isQuin(id) ? QUIN : id }

  /** A goal is a room with the title of its goal, also when the engine is away or has another record. */
  function rooms(project: Id, work: Work): void {
    for (const { id, title, created } of work.goals) t.run("INSERT INTO talk_room(project, id, kind, name, open, at) VALUES(?,?,'goal',?,1,?) ON CONFLICT(project, id) DO UPDATE SET name = excluded.name WHERE name <> excluded.name", project, id, title, created)
  }
  /** Another record: its numbers begin again, so what stands under the old ones gets names that nobody uses again. Nothing is lost. */
  function newRecord(project: Id): void {
    const now = inside.now()
    for (const { id } of t.all<{ id: Id }>("SELECT id FROM talk_room WHERE project = ? AND kind = 'goal' AND id GLOB 'G[0-9]*'", project)) {
      const next = newId("r", now)
      t.run("UPDATE talk_room SET id = ?, closed = ifnull(closed, ?) WHERE project = ? AND id = ?", next, now, project, id)
      // "T41" was a thread of that room. Alone it would be the next one's.
      for (const table of ["talk_message", "talk_turn", "talk_thread", "talk_exchange"]) t.run(`UPDATE ${table} SET thread = CASE WHEN thread GLOB 'T[0-9]*' THEN ? || '.' || thread ELSE thread END, room = ? WHERE project = ? AND room = ?`, next, next, project, id)
      for (const table of ["talk_read", "talk_member", "talk_promise"]) t.run(`UPDATE ${table} SET room = ? WHERE project = ? AND room = ?`, next, project, id)
    }
    t.run("UPDATE talk_exchange SET goal = NULL, task = NULL, state = CASE state WHEN 'talking' THEN 'stopped' ELSE state END, ended = ifnull(ended, ?) WHERE project = ?", now, project)
    t.run("UPDATE talk_wish SET became = NULL WHERE project = ?", project)
    t.run("DELETE FROM talk_link WHERE kind IN ('goal', 'task', 'question', 'change') AND message IN (SELECT id FROM talk_message WHERE project = ?)", project)
    t.run("UPDATE talk_promise SET ended = ? WHERE project = ? AND ended IS NULL", now, project)
  }

  /** Where a message of the engine stands. Null: its turn is over without it, so nobody waits for it any more. */
  function placeOf(project: Id, row: AgentMessage, work: Work | null, exchanges: Map<Id, Exchange>): { room: Id; thread: Id | null } | null {
    const turn = row.turn ? turnById(t, row.turn) : null
    if (row.turn && turn) return turn.state === "failed" || turn.state === "passed" ? null : turn
    const exchange = row.exchange ? exchanges.get(row.exchange) : undefined, known = row.exchange ? t.one<{ room: Id }>("SELECT room FROM talk_exchange WHERE id = ?", row.exchange)?.room : undefined
    const goal = exchange?.goal ?? known ?? work?.tasks.find(({ id }) => id === row.task)?.goal ?? (row.task ? t.one<{ room: Id }>("SELECT room FROM talk_message WHERE project = ? AND thread = ? LIMIT 1", project, row.task)?.room : undefined)
      // Who plans has no task yet. While one goal is planned, it is about that one.
      ?? (row.task ? undefined : work?.goals.filter(({ state }) => !["done", "done_with_exceptions", "canceled"].includes(state)).at(-1)?.id)
    return { room: goal ?? EVERYONE, thread: row.task }
  }

  async function copy(project: Id): Promise<void> {
    const engine = inside.engine(project)
    if (!engine) return steps(project)
    const can = engine.can()
    if (can === null) return turns.sweep(project)
    const before = t.one<{ epoch: string; messages: number; turns: number; exchanges: number }>("SELECT * FROM talk_follow WHERE project = ?", project), [was, again = 1] = before?.epoch.split("~") ?? []
    let work = inside.work(project)
    // Its folder can have been emptied and filled again. A goal with the number of another one shows it.
    const other = work?.goals.some(({ id, created }) => (t.one<{ at: number }>("SELECT at FROM talk_room WHERE project = ? AND id = ? AND kind = 'goal'", project, id)?.at ?? created) !== created) ?? false
    const isNew = was !== engine.epoch() || other, epoch = !isNew ? before!.epoch : was === engine.epoch() ? `${was}~${Number(again) + 1}` : engine.epoch()
    if (isNew) {
      t.write(() => { if (before) { newRecord(project); turns.unsent(project) } t.run("INSERT INTO talk_follow(project, epoch) VALUES(?, ?) ON CONFLICT(project) DO UPDATE SET epoch = excluded.epoch, messages = 0, turns = 0, exchanges = 0", project, epoch) })
      work = await inside.look(project) ?? work
    }
    const from = isNew ? { messages: 0, turns: 0, exchanges: 0 } : before!
    // In this order: whatever a turn or an exchange speaks of is then among the messages that are read last.
    const changed = can.includes("turn") ? await engine.turns(from.turns) : [], exchanged = can.includes("exchange") ? await engine.exchanges(from.exchanges) : [], said = await engine.messages(from.messages)
    if (said.some(({ task }) => task && !work?.tasks.some(({ id }) => id === task)) || exchanged.some(({ goal }) => !work?.goals.some(({ id }) => id === goal))) work = await inside.look(project) ?? work
    if (work) { const now = work; t.write(() => rooms(project, now)) }
    if (changed.length || exchanged.length || said.length) take(project, epoch, work, changed, exchanged, said)
    // The record that a project had before. What people had said to Quin stands among it by the hour.
    if (!before && said.length) t.write(() => inOrder(t, project))
    await setNames(project, epoch)
    await forget(project)
    turns.sweep(project)
  }

  /** Another engine has no colleagues who say something. What it reports stands there as steps, without a name. */
  function steps(project: Id): void {
    const from = t.one<{ messages: number }>("SELECT messages FROM talk_follow WHERE project = ? AND epoch = 'steps'", project)?.messages ?? 0, rows = inside.steps?.(project, from) ?? []
    if (!rows.length) return
    t.write(() => {
      for (const row of rows) keep(t, { project, room: EVERYONE, thread: row.thread === "general" ? null : row.thread, author: "service:engine", name: "", through: "factory", kind: "notice", body: looksSecret(row.body) ? NOT_KEPT : row.body, whom: [], origin: `step:${row.id}:${row.at}`, at: row.at })
      t.run("INSERT INTO talk_follow(project, epoch, messages) VALUES(?, 'steps', ?) ON CONFLICT(project) DO UPDATE SET epoch = excluded.epoch, messages = excluded.messages", project, rows.at(-1)!.n)
    })
  }

  /** All of one reading in one write, together with how far it was read. */
  function take(project: Id, epoch: string, work: Work | null, changed: readonly TalkTurn[], exchanged: readonly Exchange[], said: readonly AgentMessage[]): void {
    const after: (() => void)[] = [], by = new Map(exchanged.map(one => [one.id, one]))
    t.write(() => {
      for (const row of said) {
        // What people wrote stands here already. The engine keeps it under the id that it has here.
        if (row.origin?.startsWith("m_")) continue
        const place = placeOf(project, row, work, by)
        if (!place) continue
        const seat = seatOf(row.from), answers = row.turn ? turnById(t, row.turn) : null, body = looksSecret(row.body) ? NOT_KEPT : row.body, { id, made } = keep(t, {
          project, room: place.room, thread: place.thread, author: row.from.startsWith("agent:") ? `agent:${seat}` : row.from, name: row.from.startsWith("agent:") ? (seat === QUIN ? "Quin" : names.nameOf(project, seat)) : row.from.startsWith("person:") ? inside.people.all().find(one => one.id === seat)?.name ?? seat : "Daychain",
          through: "factory", kind: (row.from.startsWith("person:") && row.kind === "notice" ? "word" : row.kind) as Kind, body, whom: row.to.map(seatOf), answers: answers?.id ?? null, exchange: row.exchange, cause: answers?.messages.at(-1) ?? by.get(row.exchange ?? "")?.cause ?? null, origin: engineOrigin(epoch, row.id), at: row.at,
        })
        if (made && inside.now() - row.at < FRESH_MS) after.push(() => { const now = message(t, id); if (now) tell(inside, "message.posted", now, id, answers ? `${now.name} answers.` : `${now.name} wrote.`) })
      }
      for (const row of exchanged) {
        const room = t.one<{ room: Id }>("SELECT room FROM talk_exchange WHERE id = ?", row.id)?.room ?? row.goal, about = looksSecret(row.about) ? "Something that was not kept" : row.about
        t.run(`INSERT INTO talk_exchange(id, project, room, thread, goal, task, between_seats, about, state, count, cause, opened, ended, ended_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)
          ON CONFLICT(id) DO UPDATE SET between_seats = excluded.between_seats, about = excluded.about, state = excluded.state, count = excluded.count, ended = excluded.ended, ended_by = excluded.ended_by`,
          row.id, project, room, row.task, row.goal, row.task, JSON.stringify(row.between.map(seat => (isQuin(seat) ? QUIN : seat))), about, row.state, row.count, row.cause, row.opened, row.ended, row.by)
        after.push(() => tell(inside, "exchange.changed", { project, room, thread: row.task }, row.id, `They ${row.state === "talking" ? "talk" : "have talked"} about something.`))
      }
      for (const row of changed) after.push(...turned(project, epoch, row))
      const most = (now: readonly number[]): number => now.reduce((a, b) => Math.max(a, b), 0)
      t.run("UPDATE talk_follow SET messages = max(messages, ?), turns = max(turns, ?), exchanges = max(exchanges, ?) WHERE project = ?", most(said.map(({ id }) => id)), most(changed.map(({ change }) => change)), most(exchanged.map(({ change }) => change)), project)
    })
    for (const work of after) work()
  }

  function turned(project: Id, epoch: string, row: TalkTurn): (() => void)[] {
    const turn = turnById(t, row.id), now = inside.now()
    // One that is over here stays over: an answer that comes later is dropped.
    if (!turn || turn.project !== project) return []
    if (!OPEN.includes(turn.state)) { const work = afterEnd(turn, row.asks); return work ? [work] : [] }
    if (row.state === "waits" || row.state === "read" || row.state === "looking") return turns.move(row.id, row.state, row.reason, row.state === "read" ? row.read ?? now : now) ? [() => turns.told(row.id)] : []
    if (row.state === "passed") { const next = turns.pass(row.id, row.reason ?? "gone"); return [() => turns.told(row.id, "Quin answers."), () => next && turns.give(next)] }
    // What she did not have when she answered is not answered. It begins again as a turn of its own.
    const late = row.state === "failed" ? [] : turn.messages.filter(id => !row.has.includes(id) && message(t, id)?.removed === null)
    // What she said at work is paid by her task and takes nothing of the money for talking. A short session without a price counts as one of 200.
    const usd = row.usd ?? (row.attempt !== null ? 0 : null)
    if (late.length && late.length < turn.messages.length) for (const id of late) t.run("DELETE FROM talk_turn_message WHERE turn = ? AND message = ?", row.id, id)
    const answer = row.answer ? t.one<{ id: Id }>("SELECT id FROM talk_message WHERE origin = ?", engineOrigin(epoch, row.answer.message))?.id ?? null : null
    if (row.answer?.model && answer) t.run("UPDATE talk_message SET made_with = ?, cost = ? WHERE id = ?", row.answer.model, row.usd ?? null, answer)
    const over = turns.end(row.id, row.state, row.reason, { answer, asOf: row.answer?.asOf ?? null, asks: row.asks, usd, since: row.state === "left" ? row.read ?? now : now }), after: (() => void)[] = over.map(id => () => turns.told(id))
    const more = row.state === "failed" ? undefined : carry(turnById(t, row.id)!)
    if (more) after.push(more)
    if (late.length && late.length < turn.messages.length) { const next = turns.ask({ ...turn, messages: late, at: now }); after.push(() => turns.give(next)) }
    return after
  }

  /** All of them, whenever one changed and after each start. */
  async function setNames(project: Id, epoch: string): Promise<void> {
    const engine = inside.engine(project)
    if (!engine?.can()?.includes("turn")) return
    const seats = await inside.seats(project).catch(() => []), now = names.all(project, seats), mark = `${epoch} ${JSON.stringify(now)}`
    if (named.get(project) === mark || Object.keys(now).length === 0) return
    // Whoever was at work once has a room, also while the engine is away.
    t.write(() => { for (const seat of seats) if (!isQuin(seat)) t.run("INSERT OR IGNORE INTO talk_room(project, id, kind, name, open, at) VALUES(?,?,'colleague','',1,?)", project, seat, inside.now()) })
    const { ok, says } = await engine.act({ kind: "names.set", names: now }, "service:messages")
    if (ok) named.set(project, mark); else inside.log(`The engine did not take the names of the team: ${says}`)
  }
  /** A deleted text is gone when the engine said so, and not before. */
  async function forget(project: Id): Promise<void> {
    const engine = inside.engine(project)
    if (!engine?.can()?.includes("turn")) return
    for (const { origin } of t.all<{ origin: string }>("SELECT origin FROM talk_forget WHERE project = ? ORDER BY at LIMIT 50", project)) {
      const { ok } = await engine.act({ kind: "message.forget", origin }, "service:messages")
      if (ok) t.run("DELETE FROM talk_forget WHERE project = ? AND origin = ?", project, origin)
    }
  }

  /** An engine that is away is looked at again and again. What is wrong is said once. */
  function unread(project: Id, why: string): void { if (wrong.get(project) !== why) inside.log(`Messages of ${project} could not be read: ${why}`); wrong.set(project, why) }
  /** One at a time for one project. What happens meanwhile is read right after it. */
  function catchUp(project: Id): Promise<void> {
    const now = running.get(project)
    if (now) { again.add(project); return now }
    const work = (async () => {
      await null
      do { again.delete(project); try { await copy(project); wrong.delete(project) } catch (error) { unread(project, (error as Error).message); try { turns.sweep(project) } catch { /* The service ends just now. */ } } } while (again.has(project))
      running.delete(project)
    })()
    running.set(project, work)
    return work
  }
  return { catchUp, forget, idle: async (): Promise<void> => { await Promise.allSettled([...running.values()]) } }
}
