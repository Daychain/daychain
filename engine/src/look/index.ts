// Everything about the engine that can only be looked at. It is answered from
// the record and from what the engine knows already, in parts, whether work
// goes on or is held. Nothing here can change anything: see record.ts.

import type { Attempt, Crew, EngineHold, Id, MemoryKind, Millis, Role } from "../contract"
import type { BreakerRow, Reader } from "../core/store"
import type { HostGit } from "../git/command"
import type { MemoryStore } from "../memory/store"
import type { Skills } from "../memory/skills"
import { breakers } from "./breakers"
import { told } from "./brief"
import { commands } from "./commands"
import { computers, type Machine } from "./computers"
import { forecast } from "./forecast"
import { memories } from "./memory"
import { outcomesOf } from "./outcomes"
import { questions } from "./questions"
import { CannotLook, NotThere, type Book, type Place } from "./record"
import { skills } from "./skills"
import { between, tryOf } from "./tries"
import { split, type Span, type SplitBy } from "./usage"
import { waiting, type Idle } from "./waiting"

export type LookDeps = {
  /** The record, and the database with the search, both only for reading. */
  book: Book; search: Book
  read: Reader; now(): Millis
  holds(): EngineHold[]; idle(): Idle[]; breakers(): BreakerRow[]
  crew: Crew | null; roles: readonly Role[]
  /** What exists only once the engine has begun its work. */
  skills(): Pick<Skills, "list"> | null; memory(): { store: MemoryStore; dir: string } | null; host(): HostGit | null
  /** The name that the leases of this engine begin with. */
  owner: string
  /** Left out where the kind of computer cannot say what runs. */
  machines?: (() => Promise<Machine[]>) | undefined
}

export type Look = ReturnType<typeof createLook>

export function createLook(o: LookDeps) {
  const { book } = o, why = waiting(o), asked = questions(book), known = skills({ book: o.search, crew: o.crew, skills: o.skills, roles: o.roles })
  const begun = <T>(value: T | null): T => { if (value === null) throw new CannotLook("The engine has not begun yet. Try again in a moment."); return value }
  const notes = () => memories(begun(o.memory()))
  const attemptOf = (id: number): Attempt => { const found = o.read.attempt(id); if (!found) throw new NotThere(`There is no attempt ${id}.`); return found }
  const handed = (id: number) => { const { role } = attemptOf(id), found = tryOf(book, id); if (!found) throw new CannotLook(`Attempt ${id}, by the ${role.replace("_", " ")}, has no change on record.`); return found }

  return {
    waiting: why.list, why: why.get,
    questions: asked.list, question: asked.get,
    checks: (most: number) => o.read.checkRuns(most), check: (id: Id) => o.read.checkRun(id),
    commands: (place: Place) => commands(book, place),
    split: (by: SplitBy, span: Span, most: number) => split(book, by, span, most), forecast: () => forecast(book),
    breakers: () => breakers(o.breakers(), o.now()),
    skills: known.list, loads: known.loads,
    outcomes: (from: Millis, to: Millis) => outcomesOf(book, from, to),
    brief(attempt: number) { attemptOf(attempt); const found = told(book, attempt); if (!found) throw new CannotLook(`What the agent of attempt ${attempt} was told was not kept.`); return found },
    patch: handed,
    between: async (one: number, other: number) => between(begun(o.host()), handed(one), handed(other)),
    notes: (search: { find?: string | undefined; kind?: MemoryKind | undefined; after?: Id | undefined; limit: number }) => notes().find(search),
    note: async (id: Id) => notes().get(id),
    async computers() {
      if (!o.machines) throw new CannotLook("The computers of this engine cannot be listed.")
      return computers(book, o.owner, o.machines)
    },
    close() { book.close(); o.search.close() },
  }
}
