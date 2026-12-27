// "Mara answered you", for somebody who asked and then left. Never what was answered, and once for everything that comes within five minutes.

import type { Id, Millis } from "../protocol"
import type { Inside } from "./inside"
import { oneLine } from "./says"
import { partsOf, type Shape } from "./shape"
import { message, type Promised, type Turned } from "./store"
import { POST_LIMITS } from "./types"

export function openCalled(inside: Inside, shape: Shape) {
  const last = new Map<Id, Millis>()
  const place = (project: Id): string => { const here = inside.projects().find(({ id }) => id === project)?.name ?? project, { name } = inside.factory(); return `"${oneLine(here, 60)}"${name && name !== here ? `, ${oneLine(name, 60)}` : ""}` }
  /** An outside agent is not called. It waits with events.wait. */
  const absent = (key: Id): Id | null => { const { program, person } = partsOf(key); return program === null && !inside.people.isHere(person) ? person : null }
  /** An app that nobody looks at reads its notices when it hears that something happened. About these two nothing else is told. */
  const stir = (person: Id, project: Id, id: Id): void => void inside.tell({ type: "message.changed", project, id, says: "You wanted to hear of it.", only: { people: [person], program: null, closed: true } })
  return {
    answered(turn: Turned): void {
      const person = absent(turn.person), now = inside.now(), asked = message(inside.t, turn.messages.at(-1) ?? "")
      if (turn.state !== "answered" || person === null || !turn.answer || !asked) return
      if (now - (last.get(person) ?? 0) < POST_LIMITS.notedWithinMs) return
      last.set(person, now)
      inside.notice({ kind: "answer", project: turn.project, about: { kind: "message", id: turn.answer }, says: `${shape.nameIn(turn.project, turn.who)} answered you in ${place(turn.project)}.`, news: `answer:${turn.id}`, to: [person], wrote: asked.at })
    },
    /** What somebody wanted to be told. It is about the record and not about a message, so it can say what. */
    kept(promise: Promised, says: string): void {
      const person = absent(promise.person)
      if (person === null) return
      inside.notice({ kind: "answer", project: promise.project, about: { kind: "message", id: promise.message }, says: `${says} You wanted to hear it, in ${place(promise.project)}.`, news: `promise:${promise.id}`, to: [person] })
      stir(person, promise.project, promise.message)
    },
    /** *Later* on a message. */
    again(person: Id, project: Id, id: Id, at: Millis): void {
      inside.notice({ kind: "answer", project, about: { kind: "message", id }, says: `You wanted to come back to a message in ${place(project)}.`, news: `remind:${person}:${id}:${at}`, to: [person] })
      stir(person, project, id)
    },
  }
}
export type Called = ReturnType<typeof openCalled>
