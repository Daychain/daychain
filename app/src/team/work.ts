import { useMemo } from "react"
import type { Id } from "@protocol"
import { useList, useRead, type Item } from "../calls"
import { doing, namesOf, tried, type Agent, type Names, type Task } from "../goal/words"

export type Try = Item<"attempts.list">

export const asSaid = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

/** One try of a colleague as a sentence without the name: "Made “The number is right”, and it was sent back". */
export function triedAt(one: Try, names: Names): string {
  const about = one.task ? names.get(one.task) : undefined
  if (one.step === "planner" && one.outcome === "accepted") return "Made the plan"
  return asSaid(about ? tried(one).replace(/\bit\b/, about) : tried(one))
}

export type Work = {
  names: Names
  task: Task | undefined
  goal: { id: Id; title: string } | null
  /** What the colleague does now, without a full stop. */
  now: string
}

/** What a colleague is at: the piece of the plan, the goal that it belongs to, and the sentence about it. */
export function useWork(project: Id, agent: Agent | undefined, at?: Id | null): Work {
  const [tasks] = useList("tasks.list", { project, limit: 200 })
  const names = useMemo(() => namesOf({ contract: null, tasks: tasks.data?.items ?? [] }), [tasks.data])
  const id = at ?? agent?.task ?? null
  const task = tasks.data?.items.find((each) => each.id === id)
  const goal = useRead("goals.get", task?.goal ? { project, goal: task.goal } : null).data?.goal ?? null
  // The record names a task by its number, and that is no name for a person. So it waits for the name.
  const nameless = agent?.state === "working" && id !== null && !names.has(id)
  return { names, task, goal, now: !agent || (nameless && tasks.is === "loading") ? "" : nameless ? "At work" : doing(agent, names) }
}
