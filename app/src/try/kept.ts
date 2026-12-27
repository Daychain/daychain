// What somebody pointed at and sent, kept on this device beside the product. What became of each is asked of the factory: a
// note is only the way back to it.

import type { Id } from "@protocol"
import type { Agent, Task } from "../goal/words"
import { stateOf } from "../goal/words"
import { atIt } from "../goal/steps"
import type { Output } from "../calls"
import { usePick } from "../remember"
import type { State } from "../states"
import { isPlace, type Place } from "./place"

/** Where a note went: a task of the goal, its talk, or an improvement of its own. */
export type Went = { to: "task" | "talk" | "improvement"; id: Id }
export type Note = { n: number; text: string; at: number; place: Place } & Went

const isNote = (value: unknown): value is Note => {
  const note = value as Note | null
  return !!note && Number.isInteger(note.n) && typeof note.text === "string" && typeof note.at === "number" && ["task", "talk", "improvement"].includes(note.to) && typeof note.id === "string" && isPlace(note.place)
}
const isNotes = (value: unknown): value is Note[] => Array.isArray(value) && value.every(isNote)
const NONE: Note[] = []
/** More than this nobody goes through. The oldest are forgotten here, and stay where they were sent. */
const MOST = 40

export function useNotes(project: Id, goal: Id) {
  const [notes, setNotes] = usePick<Note[]>(`try-notes/${project}/${goal}`, NONE, isNotes)
  return {
    notes,
    /** The number of the next pin. A number is never used twice, so "2" stays the same place. */
    next: Math.max(0, ...notes.map(({ n }) => n)) + 1,
    add: (note: Note) => setNotes((all) => [...all, note].slice(-MOST)),
    forget: (n: number) => setNotes((all) => all.filter((each) => each.n !== n)),
  }
}

export type Stand = { state: State; says: string; /** Something was done about it, and the person looks whether it is right now. */ look?: true }

export function ofTask(task: Task | undefined, agents: readonly Agent[]): Stand {
  if (!task) return { state: "todo", says: "Sent" }
  const state = stateOf(task)
  if (state === "done") return { state, says: "Repaired. Look again", look: true }
  if (state === "canceled") return { state, says: "Put aside" }
  if (state === "waiting") return { state, says: "It waits for your answer" }
  const agent = atIt(task, agents)
  return agent ? { state: "working", says: `${agent.name} has it` } : { state, says: "Sent" }
}

type ImprovementState = Output<"improvements.get">["improvement"]["state"]
const IMPROVEMENT: Record<ImprovementState, Stand> = {
  new: { state: "todo", says: "Noted" },
  ready: { state: "todo", says: "Noted" },
  working: { state: "in_progress", says: "It is being made" },
  watching: { state: "in_review", says: "Made. Look again", look: true },
  better: { state: "done", says: "Better now. Look again", look: true },
  declined: { state: "canceled", says: "It will not be done" },
  quiet: { state: "canceled", says: "Nobody said it again, so it was put away" },
  joined: { state: "todo", says: "It belongs to one that was there" },
}
export const ofImprovement = (state: ImprovementState): Stand => IMPROVEMENT[state]
