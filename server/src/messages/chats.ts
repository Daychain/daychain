// The talks with Quin as the first protocol and `chats.*` know them: another view of the rows that rooms have. A talk in his own room is one thread of it.
// Where he answers in another room, that place is one talk, and only what was said to him and by him belongs to it.

import type { EngineAction } from "../adapters/adapter"
import { no } from "../no"
import type { ChatMessage, ChatSession, Id, Proposal } from "../protocol"
import type { ChatRow, Chats } from "../store"
import { type Inside, tell } from "./inside"
import { QUIN_NAME } from "./says"
import { partsOf, QUIN_ACTOR } from "./shape"
import { type Bind, keep, type Kept, message, messageOf, newId } from "./store"
import { type Asks, QUIN, quinOf } from "./types"

type Raw = Record<string, any>
export type Talk = { id: Id; project: Id; room: Id; thread: Id | null; person: Id | null; title: string; shared: boolean; model: string | null; mark: string | null; spoke: number | null; made: number; updated: number }
const talkOf = (row: Raw): Talk => ({ ...(row as Talk), shared: row["shared"] === 1 })
const isOwn = (room: Id): boolean => room.startsWith(`${QUIN}:`)

export type TalkChats = ReturnType<typeof openChats>
export function openChats(inside: Inside) {
  const { t } = inside
  const talk = (id: Id): Talk | null => { const row = t.one("SELECT * FROM talk_thread WHERE id = ?", id); return row && talkOf(row) }
  const session = ({ id, project, title, made, updated }: Talk): ChatSession => ({ id, workstream: project, title, created: made, updated })
  /** What belongs to the talk, for whoever knows nothing of rooms. */
  const inTalk = (it: Talk): { sql: string; args: Bind[] } => ({
    sql: `m.project = ? AND m.room = ? AND ifnull(m.thread, '') = ?${isOwn(it.room) ? "" : ` AND (m.author = '${QUIN_ACTOR}' OR EXISTS (SELECT 1 FROM talk_turn_message tm JOIN talk_turn u ON u.id = tm.turn WHERE tm.message = m.id AND u.who = '${QUIN}'))`} AND m.removed IS NULL`,
    args: [it.project, it.room, it.thread ?? ""],
  })
  const talkAt = (row: Pick<Kept, "project" | "room" | "thread">): Talk | null => { const found = t.one("SELECT * FROM talk_thread WHERE project = ? AND room = ? AND ifnull(thread, '') = ?", row.project, row.room, row.thread ?? ""); return found && talkOf(found) }
  const cardOf = (row: Raw): Proposal & { action: EngineAction } => { const action = JSON.parse(row["action"]) as EngineAction & { text?: string }; return { id: row["id"], kind: row["kind"], title: row["title"], detail: row["detail"], text: action.text ?? "", state: row["state"], note: row["note"], action } }
  const cardsOf = (id: Id): Proposal[] => t.all("SELECT * FROM talk_card WHERE message = ? ORDER BY seq", id).map(row => { const { action: _, ...card } = cardOf(row); return card })
  const chatMessage = (row: Kept, chat: Id): ChatMessage => ({
    id: row.id, session: chat, role: row.author === QUIN_ACTOR ? "orchestrator" : "user", author: row.name, body: row.body, steps: row.steps as ChatMessage["steps"], proposals: cardsOf(row.id),
    state: row.state ?? "done", error: row.error, cost: row.cost ?? 0, model: row.madeWith ?? "", at: row.at,
  })
  const found = (id: Id): { row: Kept; talk: Talk } | null => { const row = message(t, id), it = row && talkAt(row); return row && it ? { row, talk: it } : null }

  /** The place where Quin is asked, as a talk. Made when somebody asks him there for the first time. */
  function at(place: { project: Id; room: Id; thread: Id | null }, person: Id, title: string): Talk {
    const known = talkAt({ ...place }), now = inside.now()
    if (known) return known
    const id = newId("ch", now), own = isOwn(place.room)
    // In his own room every talk is a thread, and has the id of the talk.
    t.run("INSERT INTO talk_thread(id, project, room, thread, person, title, shared, made, updated) VALUES(?,?,?,?,?,?,0,?,?)", id, place.project, place.room, own ? id : place.thread, own ? person : null, title, now, now)
    return talk(id)!
  }
  const chats: Chats = {
    insertChatSession(chat, of = { person: null }) {
      const person = of.person ?? "unknown"
      t.run("INSERT INTO talk_thread(id, project, room, thread, person, title, shared, made, updated) VALUES(?,?,?,?,?,?,?,?,?)", chat.id, chat.workstream, quinOf(person), chat.id, of.person, chat.title, of.private ? 0 : 1, chat.created, chat.updated)
    },
    chatSessions: project => t.all("SELECT * FROM talk_thread WHERE project = ? ORDER BY updated DESC, id", project).map(row => session(talkOf(row))),
    chatSession: id => { const it = talk(id); return it && session(it) },
    updateChatSession(id, change) {
      for (const field of ["title", "updated", "model", "mark", "spoke"] as const) if (change[field] !== undefined) t.run(`UPDATE talk_thread SET ${field} = ? WHERE id = ?`, change[field] as Bind, id)
      if (change.private !== undefined) t.run("UPDATE talk_thread SET shared = ? WHERE id = ?", change.private ? 0 : 1, id)
    },
    removeChatSession(id) {
      const it = talk(id)
      if (!it) return
      if (!isOwn(it.room)) return no("not-now", "That is the talk of a room, and others read it as well. A message in it can be deleted by whoever wrote it.")
      t.write(() => {
        const ids = t.all<{ id: Id }>("SELECT id FROM talk_message WHERE project = ? AND room = ? AND thread = ?", it.project, it.room, it.thread!).map(row => row.id)
        chats.removeChatMessages(ids)
        t.run("DELETE FROM talk_thread WHERE id = ?", id)
      })
      t.settle()
    },
    chatRow: id => { const it = talk(id); return it && { person: it.person, private: isOwn(it.room) ? !it.shared : !(inside.see.room(it.project, it.room)?.open ?? false), model: it.model, mark: it.mark, spoke: it.spoke } satisfies ChatRow },
    chatSpoke: project => t.one(`SELECT mark, spoke FROM talk_thread WHERE project = ? AND mark IS NOT NULL AND (shared = 1 OR room NOT LIKE '${QUIN}:%') ORDER BY spoke DESC LIMIT 1`, project),
    readsChat(id, person) {
      const it = talk(id), who: Asks | null = person ? { is: "person", id: person, person } : null
      if (!it) return false
      return who ? inside.see.mayRead(who, it.project, it.room, it.thread) : isOwn(it.room) ? it.shared : inside.see.room(it.project, it.room)?.open ?? false
    },
    chatOwner(id) {
      const it = talk(id), first = it && t.one<{ author: string; name: string }>("SELECT author, name FROM talk_message WHERE project = ? AND room = ? AND ifnull(thread, '') = ? AND author LIKE 'person:%' ORDER BY n LIMIT 1", it.project, it.room, it.thread ?? "")
      return { person: it?.person ? partsOf(it.person).person : first ? partsOf(first.author.slice(7)).person : null, name: first?.name ?? null }
    },
    upsertChatMessage(m, by) {
      const steps = m.steps.length ? JSON.stringify(m.steps) : null, state = m.state === "done" ? null : m.state, before = message(t, m.id)
      if (before) {
        t.run("UPDATE talk_message SET body = ?, steps = ?, state = ?, error = ?, cost = ?, made_with = ? WHERE id = ?", m.body, steps, state, m.error || null, m.cost, m.model || null, m.id)
        // The words come in pieces, and those are on the bus. Whoever looks at the room is told when it is over.
        if (before.state === "streaming" && state !== "streaming") tell(inside, "message.changed", before, m.id, `${before.name} has answered.`)
        return
      }
      const it = talk(m.session) ?? no("not-found", "There is no chat with that id."), quin = m.role !== "user", owner = chats.chatAsked(m.id), person = by?.person ?? (quin ? it.person : null)
      keep(t, { id: m.id, project: it.project, room: it.room, thread: it.thread, author: quin ? QUIN_ACTOR : `person:${person ?? "unknown"}`, name: quin ? QUIN_NAME : m.author, actsFor: quin ? person ?? owner?.person ?? null : null, whom: quin ? (person ? [person] : []) : [QUIN], through: (quin ? "factory" : by?.through ?? "app") as Kept["through"], body: m.body, state, may: by?.may ?? null, cost: m.cost, madeWith: m.model || null, at: m.at })
      if (steps || m.error) t.run("UPDATE talk_message SET steps = ?, error = ? WHERE id = ?", steps, m.error || null, m.id)
      tell(inside, "message.posted", it, m.id, quin ? `${QUIN_NAME} answers.` : `${m.author} wrote.`)
    },
    chatMessage: id => { const it = found(id); return it && chatMessage(it.row, it.talk.id) },
    chatMessages(id) {
      const it = talk(id)
      if (!it) return []
      const { sql, args } = inTalk(it)
      return t.all(`SELECT m.* FROM talk_message m WHERE ${sql} ORDER BY m.n`, ...args).map(row => chatMessage(messageOf(row), id))
    },
    chatAsked(id) {
      const row = message(t, id)
      if (!row) return null
      // An answer in a room says which turn it answers. In a talk of before rooms it is the message above it.
      const asked = row.author !== QUIN_ACTOR ? id : row.answers ? t.one<{ id: Id }>("SELECT m.id FROM talk_turn_message tm JOIN talk_message m ON m.id = tm.message WHERE tm.turn = ? ORDER BY m.n DESC LIMIT 1", row.answers)?.id
        : t.one<{ id: Id }>("SELECT id FROM talk_message WHERE project = ? AND room = ? AND ifnull(thread, '') = ? AND n < ? AND author LIKE 'person:%' ORDER BY n DESC LIMIT 1", row.project, row.room, row.thread ?? "", row.n)?.id
      const said = asked ? t.one("SELECT * FROM talk_message WHERE id = ?", asked) : null
      if (!said) return null
      const { person } = partsOf((said["author"] as string).slice(7))
      return { id: said["id"], person: person === "unknown" ? null : person, may: said["may"], name: said["name"], body: said["body"] }
    },
    removeChatMessages(ids) {
      for (const id of ids) for (const table of ["talk_link", "talk_file", "talk_card", "talk_sign", "talk_remind", "talk_turn_message"]) t.run(`DELETE FROM ${table} WHERE message = ?`, id)
      for (const id of ids) t.run("DELETE FROM talk_message WHERE id = ?", id)
    },
    orderChatMessages: ids => t.write(() => {
      const places = t.all<{ n: number }>(`SELECT n FROM talk_message WHERE id IN (${ids.map(() => "?").join(",") || "''"}) ORDER BY n`, ...ids).map(({ n }) => n), rows = ids.map(id => t.one("SELECT * FROM talk_message WHERE id = ?", id)!)
      // The index of the search hangs on the number, so they are written anew and not renumbered.
      for (const id of ids) t.run("DELETE FROM talk_message WHERE id = ?", id)
      rows.forEach((row, i) => { const next: Raw = { ...row, n: places[i]! }, names = Object.keys(next); t.run(`INSERT INTO talk_message(${names.join(", ")}) VALUES(${names.map(() => "?").join(", ")})`, ...names.map(name => next[name] as Bind)) })
    }),
    openChatAnswers: () => t.all<{ id: Id }>("SELECT id FROM talk_message WHERE state = 'streaming' ORDER BY n").map(({ id }) => id),
    addProposal: (id, card, action) => void t.run("INSERT INTO talk_card(id, message, kind, title, detail, state, note, action) VALUES(?,?,?,?,?,?,?,?)", card.id, id, card.kind, card.title, card.detail, card.state, card.note, JSON.stringify(action)),
    proposal(id) {
      const row = t.one("SELECT * FROM talk_card WHERE id = ?", id), it = row && found(row["message"])
      if (!row || !it) return null
      const { action, ...proposal } = cardOf(row)
      return { proposal, session: it.talk.id, message: it.row.id, action }
    },
    setProposal(id, state, note, change = {}) {
      t.run("UPDATE talk_card SET state = ?, note = ?, title = ifnull(?, title), action = ifnull(?, action) WHERE id = ?", state, note, change.title ?? null, change.action === undefined ? null : JSON.stringify(change.action), id)
      const now = chats.proposal(id), row = now && message(t, now.message)
      if (row) tell(inside, "message.changed", row, row.id, "Something was decided on a card.")
      return now?.proposal ?? null
    },
    openProposals: ({ chat, workstream }) => t.all("SELECT c.*, m.project, m.room, m.thread FROM talk_card c JOIN talk_message m ON m.id = c.message WHERE c.state = 'open' AND (?1 IS NULL OR m.project = ?1) ORDER BY c.seq DESC", workstream ?? null)
      .flatMap(row => { const it = talkAt(row as Kept); return it && (chat === undefined || it.id === chat) ? [{ id: row["id"] as Id, chat: it.id, action: JSON.parse(row["action"]) as EngineAction }] : [] }),
    newChatId: kind => newId(kind === "chat" ? "ch" : "m", inside.now()),
    chatWrite: work => t.write(work),
  }
  return { chats, talk, at, talkAt, cardsOf }
}
