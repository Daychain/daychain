// How a project is, in the words for a person. The state of the factory's record is for programs.

import type { Output } from "../calls"
import { EXAMPLE } from "../start/begun"
import type { State } from "../states"

/** "One question", "3 colleagues". */
export const count = (n: number, what: "question" | "colleague"): string => (n === 1 ? `One ${what}` : `${n} ${what}s`)

export type Project = Output<"projects.list">["items"][number]

/** Put away: it can only be brought back or deleted. Its record says so by what it can do, and by nothing else. */
export const isAway = ({ can }: Project): boolean => can.includes("projects.restore") && !can.includes("projects.archive")
/** Somebody has to answer its questions, or say yes to what the team may do. */
export const isBegun = (project: Project): boolean => project.id !== EXAMPLE && !isAway(project) && !project.can.includes("goals.create") && project.state !== "unreachable"

export function howIs(project: Project): { state: State; word?: string; says: string } {
  const { state, waiting, working, counts } = project
  if (isAway(project)) return { state: "canceled", word: "Put away", says: "Nothing works on it. Everything that was done is kept." }
  if (state === "unreachable") return { state: "away", word: "Stands still", says: "The part that does the work does not answer. What was written down can still be read." }
  if (project.id === EXAMPLE) return { state: "idle", word: "Example", says: "Nothing in it is real. It is there to look around." }
  if (isBegun(project)) return { state: "waiting", word: "Not ready yet", says: "The team can begin when you have gone through a few steps." }
  const open = counts.todo + counts.in_progress + counts.in_review
  const says = working ? `${count(working, "colleague")} at work.` : open ? "Nobody is at it right now." : counts.done ? "What was planned is done." : "Say what you want to make better, and the team begins."
  if (waiting) return { state: "waiting", word: count(waiting, "question"), says: working ? says : "It goes on when you have answered." }
  if (state === "paused" || state === "stopped") return { state: "paused", says: "Nothing new starts." }
  return { state: working ? "working" : "idle", word: working ? undefined : open ? undefined : "Nothing to do", says }
}
