// Messages: what people and agents say to each other, kept by the service. This file puts the parts together, and service.ts knows only this one.

import type { Database } from "bun:sqlite"
import type { Api, Handlers } from "../../../api/contract"
import type { Chat, ChatDeps } from "../orchestrator/chat"
import type { Store } from "../store"
import { steady } from "../steady"
import { openCalled } from "./called"
import { asksOf, openCalls } from "./calls"
import { openChats } from "./chats"
import { openFollow } from "./follow"
import { openHolds } from "./holds"
import { type Deps, type Inside, tell } from "./inside"
import { openMoney } from "./money"
import { homeChats, moveChats } from "./move"
import { openNames } from "./names"
import { openPost } from "./post"
import { openPromises } from "./promises"
import { openQuin } from "./quin"
import { openReading } from "./read"
import { openRooms } from "./rooms"
import { QUIN_NAME } from "./says"
import { openSee } from "./see"
import { openShape, QUIN_ACTOR } from "./shape"
import { keep, message, openTables, turn as turnById } from "./store"
import { openTurns, type QuinSide } from "./turns"
import type { Messages } from "./types"
import { openWishes } from "./wishes"

const SWEEP_MS = 1_000, TICK_MS = 15_000
export { asksOf }
export type MessagesHere = ReturnType<typeof openMessages>
export function openMessages(o: Deps & {
  db: Database
  /** Who writes Quin's answers. Null: nobody can now. */
  chat(): Pick<Chat, "answer" | "missing" | "resume"> | null
  api(): Pick<Api, "call"> | null
  /** What a point of a goal says and whether it was shown to be true. */
  point(project: string, id: string): Promise<{ says: string; proven: boolean } | null>
}) {
  const t = openTables(o.db), see = openSee(t, o.people.role), names = openNames(t, { now: o.now, people: o.people.all, given: o.given, rule: project => o.rules(project).names })
  const inside: Inside = { ...o, t, see, names, cards: id => chats.cardsOf(id).map(card => ({ ...card, id: card.id })) as unknown as ReturnType<Inside["cards"]> }
  const shape = openShape(inside), chats = openChats(inside), called = openCalled(inside, shape), money = openMoney(inside)
  const quinSide: QuinSide = { take: turn => quin.take(turn), drop: id => quin.drop(id), again: id => quin.again(id) }
  const turns = openTurns(inside, () => quinSide), holds = openHolds(inside, shape, turns)
  const promises = openPromises(inside, { shape, point: o.point, call: called.kept })
  const wishes = openWishes(inside, { turns, chats, promises: () => promises, drop: id => quinSide.drop(id), finish: id => quin.finish(id) })
  const quin = openQuin(inside, { turns, chats, wishes, shape, called, chat: o.chat, api: o.api })
  const reading = openReading(inside, shape), rooms = openRooms(inside, { shape, reading })
  const post = openPost(inside, { shape, turns, wishes, chats, holds, share: money.share, line: rooms.line })
  const follow = openFollow(inside, turns, turn => {
    const after = [...wishes.carry(turn), ...promises.make(turn), holds.after(turn)]
    return () => { for (const work of after) work?.(); called.answered(turn) }
  }, holds.after)
  const homed = new Set<string>()
  let closed = false
  const catchUp = async (project: string): Promise<void> => {
    if (closed) return
    if (!homed.has(project) && o.work(project)) { homeChats(inside, project); homed.add(project) }
    await follow.catchUp(project)
    if (!closed) await known(project)
    if (!closed) await promises.look(project)
  }
  /** What agents wrote is read with names in place of their codes. This finds out what they stand for, before somebody reads it. */
  const heard = new Map<string, number>()
  async function known(project: string): Promise<void> {
    if (!o.things) return
    const rows = t.all<{ n: number; room: string; body: string }>("SELECT n, room, body FROM talk_message WHERE project = ? AND n > ? AND author LIKE 'agent:%' AND removed IS NULL ORDER BY n DESC LIMIT 2000", project, heard.get(project) ?? 0)
    if (rows.length && await o.things.known(project, rows.map(({ room, body }) => ({ text: body, goal: /^G\d+$/.test(room) ? room : null })))) heard.set(project, rows[0]!.n)
  }
  const calls = openCalls(inside, { post, rooms, reading, wishes, holds, shape, catchUp, known })

  let ticked = 0
  const tidy = steady({ says: "Messages could not be looked after", tell: (_, line) => o.log(line) })
  /** What nobody tells the moment of: something that was not sent, a time that is over, a message that comes back. */
  function look(): void {
    for (const { project } of t.all<{ project: string }>("SELECT DISTINCT project FROM talk_turn WHERE state IN ('waits', 'read', 'looking')")) turns.sweep(project)
    if (o.now() - ticked < TICK_MS) return
    ticked = o.now()
    wishes.tick()
    for (const { person, row, at } of reading.due()) called.again(person, row.project, row.id, at)
  }
  let timer: Timer | null = null

  const here = {
    handlers: calls as Handlers, chats: chats.chats, purse: { left: money.quin, holds: money.holds } satisfies ChatDeps["purse"],
    nameOf: names.nameOf, isFree: names.isFree, seatCalled: names.seatCalled, names: names.all, mayRead: see.mayRead, catchUp, look,
    quin(q) {
      const { id, made } = keep(t, { project: q.project, room: q.room, thread: q.thread, author: QUIN_ACTOR, name: QUIN_NAME, actsFor: q.for, whom: [q.for], body: q.body, answers: q.answers, origin: q.origin, at: o.now() })
      if (made) tell(inside, "message.posted", q, id, `${QUIN_NAME} wrote.`)
      return id
    },
    /** For search.all. A room that somebody may not read is one that is not there. */
    search(at: Parameters<typeof asksOf>[0], project: string, input: { find: string; room?: string | undefined; from?: string | undefined; since?: number | undefined }, most: number): { id: string; title: string; body: string; at: number }[] {
      const who = asksOf(at), room = input.room === undefined ? null : rooms.find(who, project, input.room)
      return reading.search(who, project, { find: input.find, room, from: input.from, since: input.since }, most).map(row => ({ id: row.id, title: `${row.name} in ${shape.nameOfRoom(project, row.room)}`, body: row.body, at: row.at }))
    },
    /** The talks of before. Once more does nothing. */
    move: (sql: Store["sql"], left: { rows(): void }): number => moveChats(inside, sql, left),
    /** After everything else is there: what a stop cut off goes on. */
    begin(): void {
      quin.resume()
      if (timer) return
      timer = setInterval(() => void tidy(look), SWEEP_MS)
      timer.unref?.()
      void tidy(look)
    },
    /** What became of a card of his. */
    decided: ((_, id, how, made) => {
      const row = message(t, id), turn = row?.answers ? turnById(t, row.answers) : null, wish = turn && wishes.of(turn)[0]
      if (!wish) return
      if (how === "dismissed") wishes.declined(wish.id, "the answer was no")
      else if (made) wishes.became(wish.id, made.call === "goals.create" ? "goal" : "work", made.id)
    }) satisfies NonNullable<ChatDeps["decided"]>,
    /** A project is gone for good, and nothing that was said in it stays. */
    forget(project: string): void {
      t.write(() => {
        for (const table of ["talk_link", "talk_file", "talk_card", "talk_sign", "talk_remind", "talk_turn_message"]) t.run(`DELETE FROM ${table} WHERE message IN (SELECT id FROM talk_message WHERE project = ?)`, project)
        for (const table of ["talk_message", "talk_room", "talk_member", "talk_thread", "talk_turn", "talk_exchange", "talk_wish", "talk_promise", "talk_read", "talk_follow", "talk_forget"]) t.run(`DELETE FROM ${table} WHERE project = ?`, project)
        names.forget(project)
      })
      t.settle()
    },
    close(): void { closed = true; if (timer) clearInterval(timer); timer = null; quin.close() },
    idle: async (): Promise<void> => { await Promise.all([turns.idle(), follow.idle()]) },
  } satisfies Messages & Record<string, unknown>
  return here
}
