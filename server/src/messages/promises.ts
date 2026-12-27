// "Tell me when it works." Kept by the program: what is waited for is something that the record knows, looked at whenever an engine says that something
// changed, and once after a start. Then Quin writes one line where it was asked for, once.

import type { Id, Millis } from "../protocol"
import { type Inside, tell } from "./inside"
import { oneLine, QUIN_NAME } from "./says"
import { partsOf, QUIN_ACTOR, type Shape } from "./shape"
import { keep, message, newId, type Promised, promiseOf, type Turned } from "./store"

const OVER = ["done", "done_with_exceptions", "canceled"]

export type Promises = ReturnType<typeof openPromises>
export function openPromises(inside: Inside, o: { shape: Shape; /** What a point says and whether it was shown to be true. Null: there is none. */ point(project: Id, id: Id): Promise<{ says: string; proven: boolean } | null>; /** Calls the person, when they are not here. */ call(promise: Promised, says: string): void }) {
  const { t } = inside, looking = new Set<Id>()
  const open = (project: Id): Promised[] => t.all("SELECT * FROM talk_promise WHERE project = ? AND ended IS NULL", project).map(promiseOf)
  function told(promise: Promised): void { const at = message(t, promise.message); if (at) tell(inside, "message.changed", at, at.id, "What somebody waits for is another one.") }

  /** The one line of it. Null: it is not so yet. */
  async function kept(promise: Promised): Promise<string | null> {
    const work = inside.work(promise.project), about = `"${oneLine(o.shape.about(promise), 100)}"`
    if (!work) return null
    if (promise.until === "goal-over") {
      const goal = work.goals.find(({ id }) => id === promise.about)
      return goal && OVER.includes(goal.state) ? (goal.state === "done" ? `${about} is finished.` : goal.state === "canceled" ? `${about} was stopped, so it will not be finished.` : `${about} is finished, but not all of it could be shown to work.`) : null
    }
    if (promise.until === "task-in-project") {
      const task = work.tasks.find(({ id }) => id === promise.about)
      return task?.status === "done" ? `${about} is in the project now.` : task?.status === "canceled" ? `${about} was dropped, so it does not come into the project.` : null
    }
    return (await o.point(promise.project, promise.about))?.proven ? `It was shown to work now: ${about}.` : null
  }

  return {
    /** In the write of an answer. What the record does not know cannot be promised, and then there is no line under the answer either. */
    make(turn: Turned): (() => void)[] {
      return turn.asks.flatMap(ask => {
        const last = message(t, turn.messages.at(-1) ?? "")
        if (ask.kind !== "tell_when" || !last) return []
        const work = inside.work(turn.project), title = ask.until === "goal-over" ? work?.goals.find(({ id }) => id === ask.about)?.title : ask.until === "task-in-project" ? work?.tasks.find(({ id }) => id === ask.about)?.spec.title : ""
        if (title === undefined) { inside.log(`Somebody was promised word of ${ask.about}, which is not on the record.`); return [] }
        if (t.one("SELECT 1 FROM talk_promise WHERE person = ? AND about = ? AND until_state = ? AND project = ? AND ended IS NULL", turn.person, ask.about, ask.until, turn.project)) return []
        const id = newId("pr", inside.now())
        t.run("INSERT INTO talk_promise(id, project, person, room, message, about, title, until_state, at) VALUES(?,?,?,?,?,?,?,?,?)", id, turn.project, turn.person, turn.room, last.id, ask.about, title, ask.until, inside.now())
        return [() => {
          const promise = promiseOf(t.one("SELECT * FROM talk_promise WHERE id = ?", id)!)
          if (ask.until !== "point-proven") return told(promise)
          void o.point(turn.project, ask.about).catch(() => null).then(point => { if (point) t.run("UPDATE talk_promise SET title = ? WHERE id = ?", point.says, id); told({ ...promise, title: point?.says ?? "" }) })
        }]
      })
    },
    under(of: { id: Id } | { messages: Id[] }): Promised | null {
      const row = "id" in of ? t.one("SELECT * FROM talk_promise WHERE id = ?", of.id) : of.messages.map(id => t.one("SELECT * FROM talk_promise WHERE message = ? ORDER BY ended IS NOT NULL, at DESC LIMIT 1", id)).find(row => row !== null) ?? null
      return row && promiseOf(row)
    },
    takeBack(id: Id): boolean {
      const done = t.run("UPDATE talk_promise SET ended = ? WHERE id = ? AND ended IS NULL", inside.now(), id) > 0
      if (done) told(promiseOf(t.one("SELECT * FROM talk_promise WHERE id = ?", id)!))
      return done
    },
    /** Whatever is true now is said, in the same step in which it is noted, so that a stop in between says it neither twice nor never. */
    async look(project: Id): Promise<void> {
      for (const promise of open(project)) {
        if (looking.has(promise.id)) continue
        looking.add(promise.id)
        try {
          const says = await kept(promise), at = message(t, promise.message)
          if (says === null) continue
          const now: Millis = inside.now(), id = t.write(() => {
            if (t.run("UPDATE talk_promise SET ended = ?1, kept = ?1 WHERE id = ?2 AND ended IS NULL", now, promise.id) === 0) return null
            const { person } = partsOf(promise.person)
            return keep(t, { project, room: promise.room, thread: at?.thread ?? null, author: QUIN_ACTOR, name: QUIN_NAME, actsFor: person, whom: [promise.person], body: says, cause: promise.message, origin: `promise:${promise.id}`, at: now }).id
          })
          if (id === null) continue
          tell(inside, "message.posted", message(t, id)!, id, `${QUIN_NAME} wrote.`)
          told({ ...promise, ended: now, kept: now })
          o.call(promise, says)
        } finally { looking.delete(promise.id) }
      }
    },
  }
}
