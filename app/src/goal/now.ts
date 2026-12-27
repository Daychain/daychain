// How a goal is, in one or two sentences from the record. They are made from states and counts and never from what a
// colleague claims, because this is what a person reads first and often the only thing.

import { provenOf } from "../words"
import { atIt } from "./steps"
import { provenIn, type PointNow } from "./points"
import { tidy, type Agent, type Goal, type Names, type Task } from "./words"

type Input = { goal: Goal; points: readonly PointNow[]; /** Whether what was seen is here. */ known: boolean; tasks: readonly Task[]; agents: readonly Agent[]; names: Names }

export function sayGoal({ goal, points, known, tasks, agents, names }: Input): string {
  const proven = provenIn(points)
  const wrong = points.filter((point) => point.verdict?.result === "fail")
  switch (goal.state) {
    case "canceled":
      return "This goal was stopped. What was finished by then stays in the project."
    case "done":
      if (!known) return "It is finished."
      if (points.length && proven === points.length) return "It is done. Everything you agreed with was tried, and it holds."
      return "It is finished, but not every point has something to look at."
    case "done_with_exceptions": {
      if (wrong.length) return wrong.length === 1 ? "It is finished, but one point does not hold." : `It is finished, but ${wrong.length} points do not hold.`
      if (!known || !points.length) return "It is finished, but not every point could be proven."
      const open = points.length - proven
      return `It is finished. ${provenOf(proven, points.length)}; ${open === 1 ? "one point" : `${open} points`} could not be proven, and nothing was found to be wrong.`
    }
    case "paused": {
      // The question stands right below, in its own words.
      if (goal.questions) return "It stands still, and goes on when you have decided."
      const why = tidy(goal.reason, names)
      return why ? `It stands still. ${why}` : "It stands still."
    }
    case "draft":
    case "contract":
      return "The team works out what has to be true when it is done. You see the list before anything is made."
    case "planned":
      return "The list of what has to be true is ready. Work starts when it is agreed."
    case "validating":
      return "Everything is made. Now every point is tried, the way a customer would do it."
  }
  if (wrong.length) {
    const task = wrong.flatMap((point) => point.tasks).find((each) => atIt(each, agents))
    const who = task ? atIt(task, agents)!.name : null
    const what = wrong.length === 1 ? `“${wrong[0]!.title}” does not hold yet.` : `${wrong.length} points do not hold yet.`
    return who ? `${what} ${who} repairs it.` : `${what} It is repaired next.`
  }
  const alive = tasks.filter((task) => task.status !== "canceled")
  const made = alive.filter((task) => task.status === "done").length
  if (!alive.length) return "The team makes the plan now."
  if (made === alive.length) return "Everything is made. Next every point is tried, the way a customer would do it."
  if (alive.length === 1) return "It is one piece of work. When it is in the project, every point is tried, and you see it here with pictures."
  return `${made} of ${alive.length} pieces of work are in the project. When all are, every point is tried, and you see it here with pictures.`
}
