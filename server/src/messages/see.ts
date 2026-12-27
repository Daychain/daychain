// Who may read what. The one question for every way out: lists, threads, search, events, notices, exports and what Quin can look up. Of a room that
// somebody may not read nobody tells them that it is there. A project's owner reads no closed room by being one.

import type { Id, Role } from "../protocol"
import { type Bind, roomOf, type Tables } from "./store"
import { type Asks, CHECKS, EVERYONE, QUIN, quinOf, type Room, type RoomKind } from "./types"

const GOAL = /^G\d+$/, SEAT = /^[a-z][a-z_]*-[1-9]\d*$/
/** How somebody stands in the tables: a person by the id, an outside agent as itself for its person. */
const keyOf = (who: Asks): Id => (who.is === "program" ? `${who.id}.for.${who.person}` : who.id)
/** The rooms that are there without a row. Null: only a row can say what it is. */
export function kindOf(room: Id): RoomKind | null {
  return room === EVERYONE ? "channel" : room === CHECKS ? "view" : room.startsWith(`${QUIN}:`) ? "quin" : GOAL.test(room) ? "goal" : SEAT.test(room) ? "colleague" : null
}
export type See = ReturnType<typeof openSee>
export function openSee(t: Tables, role: (person: Id, project: Id) => Role | null) {
  /** A room by its id. Null: there is none. */
  function room(project: Id, id: Id): Room | null {
    const row = t.one("SELECT * FROM talk_room WHERE project = ? AND id = ?", project, id)
    if (row) return roomOf(row)
    const kind = kindOf(id)
    return kind && { project, id, kind, name: kind === "channel" || kind === "view" ? id : "", purpose: "", open: kind !== "quin", madeBy: null, at: 0, closed: null }
  }
  const isIn = (project: Id, room: Id, who: Id): boolean => t.one("SELECT 1 FROM talk_member WHERE project = ? AND room = ? AND who = ?", project, room, who) !== null
  /** Shown to everybody by the person whose talk with Quin it is. */
  const isShared = (project: Id, room: Id, thread: Id | null): boolean => thread !== null && t.one("SELECT 1 FROM talk_thread WHERE project = ? AND room = ? AND thread = ? AND shared = 1", project, room, thread) !== null

  /** `thread`: the thread, or the message that began it. A talk with Quin can be shown one by one. */
  function mayRead(who: Asks, project: Id, id: Id, thread: Id | null = null): boolean {
    const found = room(project, id)
    if (!found || role(who.person, project) === null) return false
    if (found.kind === "quin") return id === quinOf(keyOf(who)) || (who.is === "person" && id.endsWith(`.for.${who.id}`)) || isShared(project, id, thread)
    // An outside agent keeps its own limits, whoever let it in.
    return found.open || (who.is === "person" && isIn(project, id, who.id))
  }
  return {
    room, isIn, mayRead,
    /** The same as a condition on rows of `talk_message m`, so that a list never holds more than it may, not even as a number. */
    where(who: Asks, project: Id): { sql: string; args: Bind[] } {
      if (role(who.person, project) === null) return { sql: "0", args: [] }
      // A made room without its row is closed. Only goals, colleagues and the two from the start need none.
      const open = `(m.room NOT LIKE '${QUIN}:%' AND ifnull((SELECT r.open FROM talk_room r WHERE r.project = m.project AND r.id = m.room), substr(m.room, 1, 2) <> 'r_') = 1)`
      const shared = `(m.room LIKE '${QUIN}:%' AND EXISTS (SELECT 1 FROM talk_thread h WHERE h.project = m.project AND h.room = m.room AND h.shared = 1 AND h.thread = m.thread))`
      if (who.is === "program") return { sql: `(${open} OR ${shared} OR m.room = ?)`, args: [quinOf(keyOf(who))] }
      return { sql: `(${open} OR ${shared} OR m.room = ? OR (m.room LIKE '${QUIN}:%' AND substr(m.room, instr(m.room, '.for.')) = '.for.' || ?) OR EXISTS (SELECT 1 FROM talk_member b JOIN talk_room r ON r.project = b.project AND r.id = b.room WHERE b.project = m.project AND b.room = m.room AND b.who = ?))`, args: [quinOf(who.id), who.id, who.id] }
    },
    /** Whom an event about this room names. Null: everybody in the project. */
    readers(project: Id, id: Id, thread: Id | null = null): Id[] | null {
      const found = room(project, id)
      if (!found) return []
      if (found.kind === "quin") return isShared(project, id, thread) ? null : [id.slice(QUIN.length + 1)]
      return found.open ? null : t.all<{ who: Id }>("SELECT who FROM talk_member WHERE project = ? AND room = ? ORDER BY since, who", project, id).map(({ who }) => who)
    },
  }
}
