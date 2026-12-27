import { stateOfGoal } from "../states"
import { StateMark, StateWord } from "./StateMark"

type Props = {
  goal: Parameters<typeof stateOfGoal>[0]
  /** Somebody works in it at this moment, as `agents.list` says. */
  working?: boolean
  /** `trouble.list` or the plan says that it does not get on by itself. */
  stuck?: boolean
  /** The word stands beside it. */
  word?: boolean
  quiet?: boolean
}

/** How a goal is: the same mark in the column, in Work, in the talk and at Home. */
export function GoalMark({ goal, working, stuck, word = false, quiet }: Props) {
  const state = stateOfGoal(goal, { working, stuck })
  if (!word) return <StateMark of={state} quiet={quiet} />
  return <StateWord of={state} says={goal.state === "done_with_exceptions" && state === "wrong" ? "Finished, not all of it is right" : undefined} />
}
