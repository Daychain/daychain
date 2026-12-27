// What the engine learned from its own mistakes, joined to its record. memory/learn.ts finds the mistakes, words them and compares. Here it gets the
// history for that, and each lesson says what it is worth and whether a person has to decide about it. Nothing here happens by itself.

import type { ActionResult, EngineAction, Id, Millis, Principal, Profile } from "../contract"
import type { Reader } from "../core"
import { isPerson } from "../core/rules"
import { createLearning, type Hit, hits, type History, type Measurement, timesOf } from "../memory/learn"
import type { MemoryEntry, MemoryStore } from "../memory/store"
import { oneLine } from "../text"
import { historyIn } from "./refusals"

export type LessonAction = Extract<EngineAction, { kind: "lesson.propose" | "lesson.adopt" | "lesson.measure" }>
export type Lesson = {
  id: Id
  title: string
  body: string
  status: MemoryEntry["status"]
  /** The mistake that it is about, as `GET /refusals` names it. Null: somebody wrote it by hand. */
  signature: string | null
  /** The latest time that it went wrong, in the words of whoever refused it. */
  example: string | null
  /** In the time that is looked at. */
  times: number
  costUsd: number
  adopted: MemoryEntry["adopted"]
  /** Why only a person takes this one over. Null: it needs nobody, or it is in use already. */
  person: string | null
  /** What came of it. Null: it is not in use, or nothing about it can be counted. */
  measured: string | null
}

/** So far back mistakes are looked at. */
const SPAN = 90 * 86_400_000
const SAYS: Record<Measurement["verdict"], string> = { too_early: "Too early to say.", helped: "It helped.", no_effect: "It did not help.", unclear: "Nobody can say whether it helped." }

export function createLessons({ read, memory, profile, now }: { read: Pick<Reader, "judgedIn" | "findings" | "task">; memory: MemoryStore; profile: Pick<Profile, "autonomy">; now: () => Millis }) {
  const learning = createLearning(memory)
  const history = (): Omit<History, "tasks"> => historyIn(read, now() - SPAN, now() + 1)

  function lessonOf(entry: MemoryEntry, all: Hit[], past: Omit<History, "tasks">): Lesson {
    const signature = learning.signatureOf(entry), own = all.filter(hit => hit.signature === signature), measured = learning.measured(entry, all, { ...past, tasks: [] })
    return {
      id: entry.id, title: entry.title, body: entry.body, status: entry.status, signature, example: own.toSorted((a, b) => b.at - a.at)[0]?.what ?? null,
      times: timesOf(own), costUsd: own.reduce((sum, hit) => sum + hit.cost, 0), adopted: entry.adopted,
      person: entry.status !== "draft" ? null : learning.weakens(entry) ? "It could make a check less strict." : profile.autonomy.lesson === "ask" ? "This project asks a person before its agents are told something new." : null,
      measured: measured && `${SAYS[measured.verdict]} ${measured.note}`,
    }
  }
  const answer = (ok: boolean, note: string, id: Id | null = null, needsPerson = false): ActionResult => ({ ok, note, needsPerson, id })
  const all = (): MemoryEntry[] => memory.all().filter(entry => entry.kind === "lesson" && !entry.problem)
  /** A person's word is enough. Whoever else asks is held to what the project says. */
  const held = (entry: MemoryEntry | undefined, actor: Principal): ActionResult | null => {
    const why = entry && !isPerson(actor) ? lessonOf(entry, [], { attempts: [], findings: [] }).person : null
    return why ? answer(false, `${why} So a person has to decide.`, entry!.id, true) : null
  }

  return {
    /** The newest first. */
    list(): Lesson[] { const past = history(), found = hits(past); return all().map(entry => lessonOf(entry, found, past)) },

    /** What `run` would answer, as far as it can be told without doing it. */
    would(action: LessonAction, actor: Principal): ActionResult {
      if (action.kind !== "lesson.adopt") return answer(true, action.kind === "lesson.propose" ? "It looks for mistakes that came again." : "It compares the work before and after each lesson.")
      const entry = all().find(({ id }) => id === action.id)
      return !entry ? answer(false, `There is no lesson ${oneLine(String(action.id), 80)}.`) : held(entry, actor) ?? (entry.status === "draft" ? answer(true, `Every agent is told: ${entry.title}`, entry.id) : answer(false, `${entry.id} is ${entry.status}, not a draft.`))
    },

    async run(action: LessonAction, actor: Principal): Promise<ActionResult> {
      const past = history()
      switch (action.kind) {
        case "lesson.propose": {
          const { drafts, skipped } = await learning.propose({ ...past, tasks: [...new Set(past.attempts.map(attempt => attempt.task!))].flatMap(id => read.task(id) ?? []) })
          return answer(true, `${drafts.length === 1 ? "One new lesson waits" : `${drafts.length || "No"} new lessons wait`} for somebody to take ${drafts.length === 1 ? "it" : "them"} over.${skipped.length ? ` ${skipped.length} could not be written down: ${oneLine(skipped[0]!.why, 200)}` : ""}`, drafts[0]?.id ?? null)
        }
        case "lesson.measure": {
          const found = await learning.measure({ ...past, tasks: [] }), retired = found.filter(one => one.retired).length
          return answer(true, `${found.length === 1 ? "One lesson is" : `${found.length || "No"} lessons are`} in use.${retired ? ` ${retired === 1 ? "One did" : `${retired} did`} not help and ${retired === 1 ? "is" : "are"} not told any more.` : ""}`)
        }
        case "lesson.adopt": {
          const no = held(all().find(({ id }) => id === action.id), actor)
          if (no) return no
          const { ok, note, needsPerson, id } = await learning.adopt(action.id, "tightens", actor)
          return answer(ok, note, id, needsPerson)
        }
      }
    },
  }
}
export type Lessons = ReturnType<typeof createLessons>
