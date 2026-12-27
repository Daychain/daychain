// How each promise of a goal stands. This is where green comes from, so it is strict: a promise is proven when it was
// tried, it held, and what was seen can be looked at. Nobody's word is enough, also not the word of a colleague.

import { isOver, type State, stateOfVerdict } from "../states"
import { seenHow, stateOf, type Agreed, type Check, type Goal, type Planned, type Seen, type Task } from "./words"

export type PointNow = {
  id: string
  /** Its place in the list, from 1. */
  n: number
  title: string
  /** What a person would see when it holds. */
  behaviour: string
  state: State
  /** In a few words, beside the title. */
  how: string
  verdict: Check["verdicts"][number] | null
  /** What can be looked at. */
  proof: Seen[]
  /** When it was really seen. */
  at: number | null
  /** What makes it true, without what was put aside. */
  tasks: Task[]
}

type Input = {
  goal: Pick<Goal, "state">
  contract: Agreed | null
  validation: Check | null
  tasks: readonly Task[]
  plan: readonly Planned[]
  /** Null while it is not known what there is to see. */
  proof: readonly Seen[] | null
}

const open = (task: Task): boolean => task.status !== "done" && task.status !== "canceled"

/** Which task makes which point true, as the plan says. */
export function makersOf(plan: readonly Planned[], tasks: readonly Task[]): Map<string, Task[]> {
  const makers = new Map<string, Task[]>()
  for (const { task: id, spec } of plan) {
    const task = tasks.find((each) => each.id === id)
    if (!task || task.status === "canceled") continue
    for (const point of spec.fulfils ?? []) makers.set(point, [...(makers.get(point) ?? []), task])
  }
  return makers
}

/** How a point stands that nobody tried yet: from the work on it. It never says more than "made". */
function untried(tasks: readonly Task[], goal: Input["goal"]): { state: State; how: string } {
  if (isOver(goal)) return { state: "todo", how: "Nobody tried it" }
  const states = tasks.map(stateOf)
  if (states.includes("waiting")) return { state: "waiting", how: "Waits for you" }
  if (states.includes("stuck")) return { state: "stuck", how: "It does not get on" }
  if (goal.state === "validating") return { state: "in_review", how: "Being tried now" }
  if (states.length && states.every((state) => state === "done")) return { state: "in_review", how: "Made, not tried yet" }
  if (states.some((state) => ["in_progress", "in_review", "done"].includes(state))) return { state: "in_progress", how: goal.state === "paused" ? "Begun, and stands still" : "Being made" }
  return { state: "todo", how: "Not started" }
}

export function pointsOf({ goal, contract, validation, tasks, plan, proof }: Input): PointNow[] {
  if (!contract) return []
  const makers = makersOf(plan, tasks)
  return contract.assertions.map((each, i) => {
    const mine = makers.get(each.id) ?? []
    const verdict = validation?.verdicts.find((one) => one.assertion === each.id) ?? null
    // A verdict can be taken over from an earlier run. Then what was seen, and when, is of that run.
    const run = verdict?.run ?? validation?.id
    const seen = verdict && proof ? proof.filter((one) => one.run === run && verdict.proof.includes(one.id)) : []
    const at = verdict ? (verdict.at ?? validation!.ended ?? validation!.started) : null
    return { id: each.id, n: i + 1, title: each.title, behaviour: each.behaviour, verdict, proof: seen, at, tasks: mine, ...stands() }

    function stands(): { state: State; how: string } {
      if (!verdict) return untried(mine, goal)
      if (verdict.result === "pass") {
        if (seen.length) return { state: stateOfVerdict.pass, how: seenHow(each.surface) }
        // Somebody says that it holds. Without something to look at that is no proof.
        return { state: stateOfVerdict.unproven, how: proof ? "Nothing shows it" : "What was seen is not here" }
      }
      if (verdict.result === "unproven") return { state: stateOfVerdict.unproven, how: "Nobody could see it" }
      const repairs = mine.filter((task) => task.updated > (at ?? 0))
      if (repairs.some((task) => stateOf(task) === "waiting")) return { state: "waiting", how: "Waits for you" }
      if (repairs.some(open)) return { state: stateOfVerdict.fail, how: goal.state === "paused" ? "It does not hold, and the repair stands still" : "Being repaired" }
      if (repairs.length) return { state: "in_review", how: "Repaired, not tried again yet" }
      return { state: stateOfVerdict.fail, how: "It does not hold" }
    }
  })
}

export const provenIn = (points: readonly PointNow[]): number => points.filter((point) => point.state === "done").length

/**
 * Who tried it. The record of a check does not say it, so it is only said when exactly one who tries things was at work
 * over that time. `tries` are the tries of the project.
 */
export function whoTried(check: Pick<Check, "started" | "ended">, tries: readonly { step: string; agent: string; started: number; ended: number | null }[]): string | null {
  const until = check.ended ?? check.started
  const there = new Set(tries.filter((each) => each.step === "user_tester" && each.started <= check.started && (each.ended ?? Infinity) >= until).map((each) => each.agent))
  return there.size === 1 ? [...there][0]! : null
}
