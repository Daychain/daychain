// The talks with the Orchestrator from before there were rooms move over once, out of control.db. Each one goes in a step of its own, by its id, so that a
// stop in the middle loses nothing and says nothing twice. Then the old rows are written over.

import type { Id } from "../protocol"
import type { Store } from "../store"
import type { Inside } from "./inside"
import { oneLine, QUIN_NAME } from "./says"
import { QUIN_ACTOR } from "./shape"
import { inOrder, keep } from "./store"
import { chatOrigin, QUIN, quinOf, type Through } from "./types"

type Raw = Record<string, any>
/** "About “Customers can search for plants”": so the app called a talk that it began on the page of a goal. */
const ABOUT = /^About [“"](.+)[”"]$/

export function moveChats(inside: Inside, sql: Store["sql"], left: { rows(): void }): number {
  const { t } = inside, chats = sql.all("SELECT * FROM chat_session ORDER BY created, id") as Raw[]
  for (const chat of chats) {
    t.write(() => {
      if (t.one("SELECT 1 FROM talk_thread WHERE id = ?", chat["id"])) return
      const project = chat["workstream"] as Id, rows = sql.all("SELECT * FROM chat_message WHERE session = ? ORDER BY seq", chat["id"]) as Raw[], first = rows.find(({ role }) => role === "user"), person = (chat["person"] ?? first?.["person"] ?? "unknown") as Id
      const room = quinOf(person)
      t.run("INSERT INTO talk_thread(id, project, room, thread, person, title, shared, model, mark, spoke, made, updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)", chat["id"], project, room, chat["id"], person, chat["title"], chat["private"] === 1 ? 0 : 1, chat["model"], chat["mark"], chat["spoke"], chat["created"], chat["updated"])
      let asked: Raw | undefined
      for (const row of rows) {
        const quin = row["role"] !== "user"
        if (!quin) asked = row
        const who = (asked?.["person"] ?? person) as Id
        const { id } = keep(t, {
          id: row["id"], project, room, thread: chat["id"], author: quin ? QUIN_ACTOR : `person:${row["person"] ?? "unknown"}`, name: quin ? QUIN_NAME : row["author"], actsFor: quin ? who : null, whom: quin ? [who] : [QUIN], through: (quin ? "factory" : "app") as Through,
          body: row["body"], steps: JSON.parse(row["steps"]), state: row["state"] === "done" ? null : row["state"], may: row["may"], cost: row["cost"], madeWith: row["model"] || null, origin: chatOrigin(row["id"]), at: row["at"],
        })
        if (row["error"]) t.run("UPDATE talk_message SET error = ? WHERE id = ?", row["error"], id)
        for (const card of sql.all("SELECT * FROM proposal WHERE message = ? ORDER BY seq", row["id"]) as Raw[]) t.run("INSERT OR IGNORE INTO talk_card(id, message, kind, title, detail, state, note, action) VALUES(?,?,?,?,?,?,?,?)", card["id"], id, card["kind"], card["title"], card["detail"], card["state"], card["note"], card["action"])
      }
    })
  }
  if (chats.length) {
    t.write(() => { for (const { project } of t.all<{ project: Id }>("SELECT DISTINCT project FROM talk_message WHERE origin LIKE 'chat:%'")) inOrder(t, project) })
    // Whoever knew the old talks has read them. Nothing of them is new.
    for (const { project, room, n } of t.all<{ project: Id; room: Id; n: number }>("SELECT project, room, max(n) n FROM talk_message WHERE origin LIKE 'chat:%' GROUP BY project, room")) for (const { id } of inside.people.all()) if (inside.see.mayRead({ is: "person", id, person: id }, project, room)) t.run("INSERT OR IGNORE INTO talk_read(person, project, room, n, at) VALUES(?,?,?,?,?)", id, project, room, n, inside.now())
    left.rows()
  }
  return chats.length
}

/** One that everybody could read, about a goal, belongs into the room of that goal. Which goal that is only its engine knows, and that comes up later. */
export function homeChats(inside: Inside, project: Id): void {
  const { t } = inside, goals = inside.work(project)?.goals ?? []
  const old = t.all<{ id: Id; room: Id; title: string }>(`SELECT id, room, title FROM talk_thread h WHERE project = ? AND shared = 1 AND room LIKE '${QUIN}:%' AND title LIKE 'About %' AND EXISTS (SELECT 1 FROM talk_message m WHERE m.project = h.project AND m.room = h.room AND m.thread = h.id AND m.origin LIKE 'chat:%')`, project)
  if (!old.length || !goals.length) return
  t.write(() => {
    for (const { id, room, title } of old) {
      const word = ABOUT.exec(title)?.[1], goal = word === undefined ? undefined : goals.find(goal => goal.title === word || oneLine(goal.title, 200) === oneLine(word, 200))?.id
      // Somebody writes in it now.
      if (!goal || t.one("SELECT 1 FROM talk_turn WHERE project = ? AND thread = ?", project, id)) continue
      t.run("UPDATE talk_message SET room = ?, thread = NULL WHERE project = ? AND room = ? AND thread = ?", goal, project, room, id)
      // Two people had such a talk about the same goal. Both stand in its room now, and the first gives the room what Quin knows of it.
      if (t.one("SELECT 1 FROM talk_thread WHERE project = ? AND room = ? AND thread IS NULL", project, goal)) t.run("DELETE FROM talk_thread WHERE id = ?", id)
      else t.run("UPDATE talk_thread SET room = ?, thread = NULL, person = NULL, shared = 0 WHERE id = ?", goal, id)
      const n = t.one<{ n: number }>("SELECT max(n) n FROM talk_message WHERE project = ? AND room = ? AND origin LIKE 'chat:%'", project, goal)?.n ?? 0
      for (const { id: person } of inside.people.all()) if (inside.people.role(person, project) !== null) t.run("INSERT INTO talk_read(person, project, room, n, at) VALUES(?,?,?,?,?) ON CONFLICT DO UPDATE SET n = max(n, excluded.n)", person, project, goal, n, inside.now())
    }
  })
}
