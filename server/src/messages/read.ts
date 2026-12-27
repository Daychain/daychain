// Reading: a room, a thread, an exchange, what holds certain words, and what is new for somebody. Every question goes through `see`, as a condition on the
// rows, so that what somebody may not read is not even counted.

import type { Input, Output } from "../../../api/operations"
import { no } from "../no"
import type { Id, Millis } from "../protocol"
import type { Inside } from "./inside"
import { oneLine } from "./says"
import { type Message, QUIN_ACTOR, type Shape } from "./shape"
import { type Bind, type Kept, messageOf } from "./store"
import { type Asks, CHECKS, QUIN, quinOf, type Room } from "./types"

type Part = { sql: string; args: Bind[] }
type Raw = Record<string, any>
export type Count = { unread: number; forYou: number }
const and = (...parts: (Part | null)[]): Part => { const all = parts.filter(part => part !== null); return { sql: all.map(({ sql }) => `(${sql})`).join(" AND ") || "1", args: all.flatMap(({ args }) => args) } }
const only = (sql: string, ...args: Bind[]): Part => ({ sql, args })
/** Of an exchange its first message stands for all of it. */
const FOLDED = "m.exchange IS NULL OR m.n = (SELECT min(f.n) FROM talk_message f WHERE f.exchange = m.exchange)"
/** What agents said to each other. Steps of the work are something else, and so is everything that was said to a person. */
const AMONG = `m.author LIKE 'agent:%' AND m.answers IS NULL AND m.acts_for IS NULL AND m.kind <> 'notice'`
const THREADS = 100

export type Reading = ReturnType<typeof openReading>
export function openReading(inside: Inside, shape: Shape) {
  const { t, see } = inside
  /** New for this person: what people wrote, answers to them, and what Quin wrote to them. Never a step, and never what agents say among themselves. */
  function fresh(who: Asks): { isNew: Part; forYou: Part } {
    // Only a person has read marks. An outside agent waits for what it asked.
    if (who.is === "program") return { isNew: only("0"), forYou: only("0") }
    const me = who.id, since = inside.people.all().find(({ id }) => id === me)?.added ?? 0
    const mine = only("(m.answers IS NOT NULL AND EXISTS (SELECT 1 FROM talk_turn u WHERE u.id = m.answers AND u.person = ?)) OR instr(m.whom, ?) > 0 OR m.room = ? OR EXISTS (SELECT 1 FROM talk_link l WHERE l.message = m.id AND l.kind = 'person' AND l.id = ?) OR EXISTS (SELECT 1 FROM talk_room d WHERE d.project = m.project AND d.id = m.room AND d.kind = 'direct')", me, JSON.stringify(me), quinOf(me), me)
    const isNew = and(only("m.author <> ? AND m.removed IS NULL AND m.kind <> 'notice' AND m.at > ? AND m.n > ifnull((SELECT r.n FROM talk_read r WHERE r.person = ? AND r.project = m.project AND r.room = m.room), 0)", `person:${me}`, since, me), only(`m.author LIKE 'person:%' OR ${mine.sql}`, ...mine.args))
    return { isNew, forYou: and(isNew, mine) }
  }
  const seen = (who: Asks, project: Id): Part => and(only("m.project = ?", project), see.where(who, project))
  /** A thread, and the message that began it. */
  const inThread = (thread: Id): Part => (thread === "general" ? only("m.thread IS NULL") : only("m.thread = ? OR m.id = ?", thread, thread))
  function words(find: string): Part {
    const all = find.trim().split(/\s+/).filter(Boolean).slice(0, 10)
    // The index knows pieces of three signs. "号" is shorter, and a word all the same.
    return and(...all.map(word => ([...word].length >= 3 ? only("m.n IN (SELECT rowid FROM talk_find WHERE talk_find MATCH ?)", `"${word.replaceAll('"', '""')}"`) : only("instr(lower(m.body), lower(?)) > 0", word))))
  }
  const by = (from: Id): Part => only("m.author IN (?, ?) OR m.author LIKE ? OR m.author LIKE ?", from === QUIN ? QUIN_ACTOR : `agent:${from}`, `person:${from}`, `person:${from.replace(/[%_]/g, "")}.for.%`, `service:${from.replace(/[%_]/g, "")}`)
  function shown(who: Asks, rows: Raw[]): Message[] {
    const { isNew } = fresh(who), ids = rows.map(({ id }) => id as Id), marks = ids.map(() => "?").join(",") || "''"
    const news = new Set(t.all<{ id: Id }>(`SELECT m.id FROM talk_message m WHERE m.id IN (${marks}) AND ${isNew.sql}`, ...ids, ...isNew.args).map(({ id }) => id)), under = new Map(t.all<{ thread: Id; n: number }>(`SELECT m.thread, count(*) n FROM talk_message m WHERE m.thread IN (${marks}) AND ${isNew.sql} GROUP BY m.thread`, ...ids, ...isNew.args).map(({ thread, n }) => [thread, n]))
    return rows.map(row => { const it = shape.message(messageOf(row), who, { isNew: news.has(row["id"]) }); return it.replies ? { ...it, replies: { ...it.replies, new: under.get(it.id) ?? 0 } } : it })
  }

  /** Each talk about one task, or that somebody began under a message, as one line. */
  function threads(who: Asks, project: Id, room: Room): NonNullable<Output<"messages.list">["threads"]> {
    const { isNew, forYou } = fresh(who), rows = t.all<{ thread: Id; count: number; fresh: number; you: number; last: Millis; n: number }>(
      `SELECT m.thread, count(*) count, sum(${isNew.sql}) fresh, sum(${forYou.sql}) you, max(m.at) last, max(m.n) n FROM talk_message m WHERE ${seen(who, project).sql} AND m.room = ? AND m.thread IS NOT NULL AND m.removed IS NULL GROUP BY m.thread ORDER BY n DESC LIMIT ${THREADS}`,
      ...isNew.args, ...forYou.args, ...seen(who, project).args, room.id)
    const titles = new Map(t.all<{ thread: Id; title: string; shared: number; updated: Millis }>("SELECT thread, title, shared, updated FROM talk_thread WHERE project = ? AND room = ? AND thread IS NOT NULL ORDER BY updated DESC", project, room.id).map(row => [row.thread, row])), work = inside.work(project)
    const titleOf = (thread: Id): string => work?.tasks.find(({ id }) => id === thread)?.spec.title ?? (room.kind === "quin" ? titles.get(thread)?.title : null) ?? oneLine(t.one<{ body: string }>("SELECT body FROM talk_message WHERE id = ?", thread)?.body ?? "", 200) ?? thread
    const all = rows.map(({ thread, count, fresh, you, last }) => ({ id: thread, title: titleOf(thread) || thread, count, new: fresh, forYou: you, last, ...(room.kind === "quin" ? { shared: titles.get(thread)?.shared === 1 } : {}) }))
    // A talk that somebody has just begun has no words yet.
    return room.kind !== "quin" ? all : [...all, ...[...titles.values()].filter(({ thread }) => !rows.some(row => row.thread === thread) && see.mayRead(who, project, room.id, thread)).map(({ thread, title, shared, updated }) => ({ id: thread, title, count: 0, new: 0, forYou: 0, last: updated, shared: shared === 1 }))]
  }

  return {
    counts(who: Asks, project: Id): Map<Id, Count> {
      if (who.is === "program") return new Map()
      const { isNew, forYou } = fresh(who), at = seen(who, project)
      return new Map(t.all<{ room: Id; unread: number; you: number }>(`SELECT m.room, count(*) unread, sum(${forYou.sql}) you FROM talk_message m WHERE ${at.sql} AND ${isNew.sql} GROUP BY m.room`, ...forYou.args, ...at.args, ...isNew.args).map(({ room, unread, you }) => [room, { unread, forYou: you }]))
    },
    last(who: Asks, project: Id, room: Room): Raw | null {
      const at = seen(who, project)
      return t.one(`SELECT m.* FROM talk_message m WHERE ${at.sql} AND ${room.id === CHECKS ? AMONG : "m.room = ? AND m.kind <> 'notice'"} ORDER BY m.n DESC LIMIT 1`, ...at.args, ...(room.id === CHECKS ? [] : [room.id]))
    },
    one: (who: Asks, row: Kept): Message => shown(who, [t.one("SELECT * FROM talk_message WHERE id = ?", row.id)!])[0]!,

    list(who: Asks, input: Input<"messages.list">, o: { room: Room | null; around: Kept | null }): Output<"messages.list"> {
      const { project, limit = 50 } = input, { room } = o, isChecks = room?.id === CHECKS, folded = !input.full && input.exchange === undefined && input.find === undefined
      const at = and(
        seen(who, project),
        room && !isChecks ? only("m.room = ?", room.id) : null, isChecks ? only(AMONG) : null,
        input.thread !== undefined ? inThread(input.thread) : null,
        // In the room itself stands what was said there, and each exchange as one line. What was said about a task is in its thread.
        room && !isChecks && input.thread === undefined && input.find === undefined && input.from === undefined && input.exchange === undefined && !input.full ? only("m.thread IS NULL OR m.exchange IS NOT NULL") : null,
        input.exchange !== undefined ? only("m.exchange = ?", input.exchange) : null, folded ? only(FOLDED) : null,
        input.from !== undefined ? by(input.from) : null,
        input.find !== undefined ? words(input.find) : null,
      )
      const older = (n: number | null, most: number, with_ = false): Raw[] => t.all(`SELECT m.* FROM talk_message m WHERE ${at.sql}${n === null ? "" : ` AND m.n ${with_ ? "<=" : "<"} ?`} ORDER BY m.n DESC LIMIT ?`, ...at.args, ...(n === null ? [] : [n]), most)
      const newer = (n: number, most: number): Raw[] => t.all(`SELECT m.* FROM talk_message m WHERE ${at.sql} AND m.n > ? ORDER BY m.n LIMIT ?`, ...at.args, n, most).reverse()
      const page = /^([op])_(\d{1,15})$/.exec(input.after ?? "")
      if (input.after !== undefined && !page) no("wrong", "That is not a part of this list. Give the `next` of the last answer.", { at: "after" })
      const isNew = fresh(who).isNew, first = room && input.after === undefined ? t.one<{ n: number; id: Id }>(`SELECT m.n, m.id FROM talk_message m WHERE ${at.sql} AND ${isNew.sql} ORDER BY m.n LIMIT 1`, ...at.args, ...isNew.args) : null
      const middle = input.around === undefined || input.after !== undefined ? null : input.around === "new" ? first?.n ?? null : o.around?.n ?? null
      let rows: Raw[]
      if (page?.[1] === "o") rows = newer(Number(page[2]), limit)
      else if (middle !== null) { const after = newer(middle, Math.floor(limit / 2)); rows = [...after, ...older(middle, limit - after.length, true)] }
      else rows = older(page ? Number(page[2]) : null, limit)
      const oldest = rows.at(-1)?.["n"] as number | undefined, newest = rows[0]?.["n"] as number | undefined, more = oldest !== undefined && older(oldest, 1).length > 0, late = newest !== undefined && newer(newest, 1).length > 0
      return {
        items: shown(who, rows), next: more ? `p_${oldest}` : null, mark: null, ...(input.around !== undefined || page?.[1] === "o" ? { newer: late ? `o_${newest}` : null } : {}), ...(room ? { firstNew: first?.id ?? null } : {}),
        ...(room && !isChecks && input.thread === undefined && input.after === undefined && input.find === undefined ? { threads: threads(who, project, room) } : {}),
      }
    },

    /** For the search over everything, the newest first. */
    search(who: Asks, project: Id, o: { find: string; room: Room | null; from: Id | undefined; since: Millis | undefined }, most: number): Kept[] {
      const at = and(seen(who, project), words(o.find), o.room ? only("m.room = ?", o.room.id) : null, o.from === undefined ? null : by(o.from), o.since === undefined ? null : only("m.at > ?", o.since), only("m.removed IS NULL"))
      return t.all(`SELECT m.* FROM talk_message m WHERE ${at.sql} ORDER BY m.n DESC LIMIT ?`, ...at.args, most).map(messageOf)
    },

    /** Up to here somebody has read. It only goes forward. */
    read(person: Id, room: Room, row: Kept): void {
      const before = t.one<{ n: number }>("SELECT n FROM talk_read WHERE person = ? AND project = ? AND room = ?", person, room.project, room.id)?.n ?? 0
      if (row.n <= before) return
      t.run("INSERT INTO talk_read(person, project, room, n, at) VALUES(?,?,?,?,?) ON CONFLICT DO UPDATE SET n = excluded.n, at = excluded.at", person, room.project, room.id, row.n, inside.now())
      // Their other devices take the number away as well. Nobody else hears that they have read it.
      inside.tell({ type: "message.changed", project: room.project, id: row.id, says: "You have read a room.", only: { people: [person], program: null, closed: true } })
    },
    remind(person: Id, row: Kept, when: Millis | null): void {
      if (when === null) return void t.run("DELETE FROM talk_remind WHERE person = ? AND message = ?", person, row.id)
      if (when <= inside.now()) no("wrong", "That time is over already.", { at: "when" })
      t.run("INSERT INTO talk_remind(person, message, at) VALUES(?,?,?) ON CONFLICT DO UPDATE SET at = excluded.at", person, row.id, when)
    },
    /** Those whose time has come. Each is given once. */
    due(): { person: Id; row: Kept; at: Millis }[] {
      return t.write(() => t.all<{ person: Id; message: Id; at: Millis }>("DELETE FROM talk_remind WHERE at <= ? RETURNING *", inside.now()).flatMap(({ person, message, at }) => { const row = t.one("SELECT * FROM talk_message WHERE id = ?", message); return row && see.mayRead({ is: "person", id: person, person }, row["project"], row["room"], row["thread"]) ? [{ person, row: messageOf(row), at }] : [] }))
    },
  }
}
