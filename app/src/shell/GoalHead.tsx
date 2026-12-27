import type { Id } from "@protocol"
import { contextOf, menuOf, thingOf } from "../actions"
import { useRead } from "../calls"
import type { Factory } from "../factory"
import { slotOf } from "../slots"
import { goalRoom } from "../tabs"

/** Its title, as the factory says it. "" until it did. */
export function useGoalTitle(project: Id | null, goal: string | null): string {
  return useRead("goals.get", project && goal ? { project, goal } : null).data?.goal.title ?? ""
}

/** What can be done with a goal, the same at its title, in the column and on a phone. */
export const goalMenu = (factory: Factory, project: Id, goal: string) => () => menuOf(["goal", "thing"], contextOf(factory, { thing: thingOf(project, goalRoom(goal)) }))

/** What stands above the panes of a goal. The screen of the goal brings it. */
export function GoalHead(props: { project: Id; goal: string }) {
  const Head = slotOf("goalHead")
  return Head ? <Head {...props} /> : null
}
