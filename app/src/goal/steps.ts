// The plan of a goal as a person looks at it: who is at something now, what waits, what comes after that, what is there.

import type { State } from "../states"
import { stateOf, type Agent, type Planned, type Task } from "./words"

export type Group = "now" | "waits" | "then" | "done" | "aside"
export const GROUPS: readonly { id: Group; title: string; says: string }[] = [
  { id: "waits", title: "Waits", says: "It goes on when somebody has decided" },
  { id: "now", title: "Now", says: "" },
  { id: "then", title: "After that", says: "" },
  { id: "done", title: "Done", says: "" },
  { id: "aside", title: "Put aside", says: "" },
]

const WHERE: Partial<Record<State, Group>> = { waiting: "waits", stuck: "waits", done: "done", canceled: "aside", todo: "then", blocked: "then" }
/** Where a task stands in the plan. One that somebody is at is never listed as something for later. */
export const groupOf = (task: Task, busy: boolean): Group => (busy ? "now" : (WHERE[stateOf(task)] ?? "now"))

/** Who is at a task at this moment. */
export const atIt = (task: Pick<Task, "id">, agents: readonly Agent[]): Agent | undefined => agents.find((agent) => agent.task === task.id && agent.state === "working")

/** Who had a hand in a task, the newest first: at this moment, or by its record. */
export const handsOn = (task: Task, agents: readonly Agent[]): Agent[] => task.agents.flatMap((id) => agents.find((agent) => agent.id === id) ?? [])

/** Whose work a goal is: everybody who is or was at one of its tasks, those at work first. */
export function teamOf(tasks: readonly Task[], agents: readonly Agent[]): Agent[] {
  const ours = new Set(tasks.flatMap((task) => task.agents))
  const mine = new Set(tasks.map((task) => task.id))
  const all = agents.filter((agent) => ours.has(agent.id) || (agent.task !== null && mine.has(agent.task)))
  const busy = (agent: Agent): number => (agent.task !== null && mine.has(agent.task) && agent.state === "working" ? 0 : 1)
  return all.sort((a, b) => busy(a) - busy(b))
}

/** The numbers of the points that a task makes true. */
export function pointsFor(task: string, plan: readonly Planned[], points: readonly { id: string }[]): number[] {
  const spec = plan.find((each) => each.task === task)?.spec
  return (spec?.fulfils ?? []).map((id) => points.findIndex((point) => point.id === id) + 1).filter(Boolean)
}

/** Points that nobody would make true any more without this task. */
export function leftAlone(task: string, plan: readonly Planned[], tasks: readonly Task[]): string[] {
  const alive = new Set(tasks.filter((each) => each.id !== task && each.status !== "canceled").map((each) => each.id))
  const others = new Set(plan.filter((each) => each.task !== null && alive.has(each.task)).flatMap((each) => each.spec.fulfils ?? []))
  return (plan.find((each) => each.task === task)?.spec.fulfils ?? []).filter((id) => !others.has(id))
}

const COMES = 3
/**
 * What comes after what is at work now, in the order of the plan, as sentences and titles. The factory always tries the
 * points once everything is made, so the last one is no guess.
 */
export function nextOf(tasks: readonly Task[], agents: readonly Agent[], triedBefore: boolean): string[] {
  const of = (group: Group) => tasks.filter((task) => groupOf(task, !!atIt(task, agents)) === group)
  const held = of("waits").filter((task) => task.waiting)
  const steps = [...held.map((task) => `“${task.title}” goes on when the question is answered.`), ...of("then").map((task) => task.title)].slice(0, COMES)
  if (steps.length < COMES) steps.push(`Every point is tried${triedBefore ? " again" : ""}, the way a customer would do it.`)
  return steps
}
