// What a question belongs to: its goal, and the other work in it.

import { useRead, type Output } from "../calls"
import type { Question } from "./classes"

type Goal = Output<"goals.get">
export type About = {
  /** The goal, as soon as it is known. */
  goal: Goal["goal"] | null
  tasks: Goal["tasks"] | null
  agreed: Goal["contract"]
  /** The goal was read, or cannot be. */
  known: boolean
  /** Work goes on in it now. False also while it is not known. */
  going: boolean
}

const RUNS = ["running", "validating"]

export function useAbout({ project, about }: Pick<Question, "project" | "about">): About {
  const task = useRead("tasks.get", about?.kind === "task" ? { project, task: about.id } : null)
  const id = about?.kind === "goal" ? about.id : (task.data?.task.goal ?? null)
  const read = useRead("goals.get", id === null ? null : { project, goal: id })
  const { data } = read
  const { data: place } = useRead("projects.get", { project })
  return {
    goal: data?.goal ?? null,
    tasks: data?.tasks ?? null,
    agreed: data?.contract ?? null,
    known: read.is !== "loading",
    going: !!data && RUNS.includes(data.goal.state) && place?.state === "running" && !place.holds.length,
  }
}
