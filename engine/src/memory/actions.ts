// Notes and lessons as commands from outside: who may give them, and the line on the record. Memory keeps its own rules about what a note has to
// be; here stands what only a person changes. A program writes notes of its own and takes them back. What every agent is told, and what a person
// wrote, is not a program's to change.

import type { ActionResult, EngineAction, Principal } from "../contract"
import { onlyPerson } from "../core/flow"
import { isPerson, whoIs } from "../core/rules"
import type { Store } from "../core/store"
import type { LessonAction, Lessons } from "../loop/lessons"
import { isPersons, type MemoryEntry, type MemoryStore } from "./store"
import { noted, versionsOf } from "./versions"

export type NoteAction = Extract<EngineAction, { kind: "memory.write" | "memory.retire" | "memory.adopt" | "memory.dispute" | "memory.restore" }> | LessonAction
const KINDS = ["memory.write", "memory.retire", "memory.adopt", "memory.dispute", "memory.restore", "lesson.propose", "lesson.adopt", "lesson.measure"] satisfies NoteAction["kind"][]
export const isNote = (action: EngineAction): action is NoteAction => KINDS.includes(action?.kind as NoteAction["kind"])
const answer = (ok: boolean, note: string, id: string | null = null): ActionResult => ({ ok, note, needsPerson: false, id })

/** `dir`: where git keeps the versions of the notes. */
export function createNoteActions({ store, memory, dir, lessons }: { store: Pick<Store, "write" | "addCommand" | "answerTo">; memory: MemoryStore; dir: string; lessons: Lessons }) {
  const noteAt = (id: unknown): MemoryEntry | null => { const entry = memory.read(String(id)); return entry && !entry.problem ? entry : null }

  /** Why this is not for whoever asks, or null. */
  function notTheirs(action: NoteAction, actor: Principal): ActionResult | null {
    const who = whoIs(actor)
    if (!who) return answer(false, `${JSON.stringify(actor)} is not known here.`)
    if (who === "person") return null
    if (action.kind.startsWith("lesson.")) return who === "program" ? null : answer(false, "Only a person may do this: what the agents are told from now on.")
    const id = action.kind === "memory.write" ? action.doc?.supersedes ?? null : "id" in action ? action.id : null, written = id === null ? null : noteAt(id)
    if (who !== "program") return null
    if (written && action.kind === "memory.adopt") return written.status === "draft" ? onlyPerson("Only a person takes this over. Every agent is told from then on.") : null
    if (written && action.kind === "memory.dispute") return written.kind === "lesson" && written.status === "current" && !isPersons(written) ? onlyPerson("Only a person changes what every agent is told.") : null
    if (written && action.kind === "memory.restore") {
      // Whatever a person wrote, accepted, doubted or took back stays as they left it.
      const theirs = [written, ...memory.insteadOf(written)].some(isPersons) || [written.dispute, written.retired].some(said => said && isPerson(said.by))
      return theirs ? onlyPerson("Only a person changes what a person decided about a note.") : written.kind === "lesson" ? onlyPerson("Only a person changes what every agent is told.") : null
    }
    if ((action.kind === "memory.write" && action.doc?.kind === "lesson") || (action.kind === "memory.retire" && written?.kind === "lesson" && written.status !== "draft")) return onlyPerson("Only a person changes what every agent is told.")
    return written && isPersons(written) ? onlyPerson("Only a person changes what a person wrote or accepted.") : null
  }

  /** The version that is asked for, or why there is nothing to bring back. Without a name it is the last one that counted. */
  async function wanted({ id, version }: Extract<NoteAction, { kind: "memory.restore" }>): Promise<ActionResult | { content: Uint8Array }> {
    const entry = noteAt(id), counts = (note: MemoryEntry): boolean => note.status === "current" && note.dispute === null && !note.problem
    if (!entry) return answer(false, "There is no such note.")
    if (version !== null && typeof version !== "string") return answer(false, "Name a version as the note lists it, or null for the last one that counted.")
    if (counts(entry) && (version === null || version === noted(entry).version)) return answer(true, "It counts as it is.", entry.id)
    const earlier = await versionsOf({ store: memory, dir }, entry), now = { ...noted(entry), content: null }
    const found = version === null ? earlier.find(counts) : [now, ...earlier].find(older => older.version === version)
    if (!found) return answer(false, version === null ? "No version of it ever counted. Take the draft over, or name the version." : `There is no version ${JSON.stringify(version)} of it. ${earlier.length ? `There are: ${earlier.map(older => older.version).join(", ")}.` : "It never was anything else."}`)
    if (found.problem) return answer(false, `That version cannot be read. ${found.problem}`)
    return found.content ? { content: found.content } : answer(false, `That is what it says now, and it is ${entry.status}. Name an earlier version, or null for the last one that counted.`)
  }
  /** Objections can only be made to something that is in use. */
  const inUse = (id: unknown, actor: Principal, why: string): ActionResult | MemoryEntry => {
    const entry = noteAt(id)
    if (!entry) return answer(false, "There is no such note.")
    if (entry.dispute?.by === actor && entry.dispute.why === why.trim()) return answer(true, "That is on record already.", entry.id)
    return entry.status === "current" || entry.status === "draft" ? entry : answer(false, `It is ${entry.status}, so it does not count now anyway.`, entry.id)
  }
  const disputed = (entry: MemoryEntry, actor: Principal): ActionResult => answer(true, isPersons(entry) && !isPerson(actor) ? "The objection is on record. The note stays in force until a person decides." : "It does not count any more until somebody settles it.", entry.id)
  const adopted = (id: unknown): ActionResult | MemoryEntry => {
    const entry = noteAt(id)
    if (!entry) return answer(false, "There is no such note.")
    if (entry.status === "draft") return entry
    return entry.status === "current" ? answer(true, "It counts already.", entry.id) : answer(false, `It is ${entry.status}, not a draft. Bring back the version that counted instead.`, entry.id)
  }
  const saved = (done: Promise<unknown>, result: () => ActionResult): Promise<ActionResult> => done.then(result, (error: Error) => answer(false, error.message))

  async function carryOut(action: NoteAction, actor: Principal): Promise<ActionResult> {
    switch (action.kind) {
      case "memory.adopt": {
        const entry = adopted(action.id)
        if ("note" in entry) return entry
        // A lesson is measured from the day it is told, so it goes its own way.
        return entry.kind === "lesson" ? lessons.run({ kind: "lesson.adopt", id: entry.id }, actor) : saved(memory.adopt(entry.id, actor), () => answer(true, "It counts from now on.", entry.id))
      }
      case "memory.dispute": { const entry = inUse(action.id, actor, String(action.why ?? "")); return "note" in entry ? entry : saved(memory.dispute(entry.id, String(action.why ?? ""), actor), () => disputed(entry, actor)) }
      case "memory.restore": { const found = await wanted(action); return "note" in found ? found : memory.restore(String(action.id), found.content, actor).then(entry => answer(true, restored(entry), entry.id), (error: Error) => answer(false, error.message)) }
      case "memory.write": { const written = await memory.write(action.doc, actor); return written.ok ? answer(true, written.doc.status === "draft" ? "It is saved, and counts once somebody else agreed." : "It is saved.", written.doc.id) : answer(false, written.detail) }
      case "memory.retire": return memory.retire(action.id, action.note, actor).then(() => answer(true, "It no longer counts.", action.id), (error: Error) => answer(false, error.message))
      default: return lessons.run(action, actor)
    }
  }

  const restored = ({ status }: Pick<MemoryEntry, "status">): string => (status === "draft" ? "That version is back, and counts once somebody else agreed." : "That version counts again.")

  /** Without the text of a note that was refused: it may have been a secret. The same goes for the words of an objection. */
  const logged = (action: NoteAction, ok: boolean): unknown => (action.kind === "memory.dispute" && !ok ? { kind: action.kind, id: action.id } : action.kind !== "memory.write" ? action : { kind: action.kind, doc: { kind: action.doc?.kind, supersedes: action.doc?.supersedes ?? null, ...(ok ? { title: action.doc.title } : {}) } })

  return {
    async run(action: NoteAction, actor: Principal, { yes = null, once = null }: { yes?: Principal | null; once?: string | null } = {}): Promise<ActionResult> {
      const before = once && store.answerTo(once), as = yes ?? actor
      if (before) return before
      const result = yes !== null && !isPerson(yes) ? answer(false, "Only a person says yes.") : notTheirs(action, as) ?? await carryOut(action, as), body = logged(action, result.ok) as object
      store.write(() => store.addCommand(actor, action.kind, JSON.stringify(yes ? { yes, ...body } : body).slice(0, 20_000), result, once))
      return result
    },
    /** What `run` would answer now. */
    async would(action: NoteAction, actor: Principal, yes: Principal | null = null): Promise<ActionResult> {
      const as = yes ?? actor, no = notTheirs(action, as)
      if (no) return no
      switch (action.kind) {
        case "memory.write": { const fault = await memory.would(action.doc, as); return fault ? answer(false, fault.detail) : answer(true, "It is saved.") }
        case "memory.adopt": { const entry = adopted(action.id); return "note" in entry ? entry : answer(true, "It counts from now on.", entry.id) }
        case "memory.dispute": { const entry = inUse(action.id, as, String(action.why ?? "")); return "note" in entry ? entry : String(action.why ?? "").trim() ? disputed(entry, as) : answer(false, "Say why.") }
        case "memory.restore": { const found = await wanted(action); return "note" in found ? found : answer(true, restored({ status: noteAt(action.id)!.kind === "skill" && !isPerson(as) ? "draft" : "current" }), String(action.id)) }
        case "memory.retire": { const entry = memory.read(String(action.id)); return entry ? answer(true, "It no longer counts.", entry.id) : answer(false, "There is no such note.") }
        default: return lessons.would(action, as)
      }
    },
  }
}
