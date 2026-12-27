import { IconDots, IconPin } from "@tabler/icons-react"
import type { Id } from "@protocol"
import { isPinned, pinGoal, pinKey, usePins } from "../goals"
import { useFactory } from "../here"
import { goalMenu } from "../shell/GoalHead"
import { IconButton } from "../ui/Button"
import { GoalMark } from "../ui/GoalMark"
import { Icon } from "../ui/Icon"
import { MenuButton } from "../ui/Menu"
import { RoomHead } from "../ui/Page"
import { isGone } from "./Reading"
import { atIt } from "./steps"
import { useGoalNow } from "./use"
import { stateOf } from "./words"

/** Above the parts of a goal: how it is, what it is called, and what can be done with all of it. */
export function Head({ project, goal: id }: { project: Id; goal: Id }) {
  const factory = useFactory()
  const now = useGoalNow(project, id)
  const key = pinKey({ factory, project: { id: project }, goal: { id } })
  usePins()
  const kept = isPinned(key)
  const read = now.goal.data
  if (!read) return <RoomHead title={now.goal.is !== "failed" ? "" : isGone(now.goal.why) ? "This goal is not here" : "This goal could not be loaded"} />
  const { goal, tasks } = read
  return (
    <RoomHead
      mark={<GoalMark goal={goal} working={tasks.some((task) => atIt(task, now.agents))} stuck={tasks.some((task) => stateOf(task) === "stuck")} />}
      title={goal.title}
      act={
        <>
          <IconButton icon={IconPin} label={kept ? "Let go from the top of the column" : "Keep at the top of the column"} pressed={kept} onPress={() => pinGoal(key, !kept)} />
          <MenuButton label="What you can do with this goal" placement="bottom-end" items={goalMenu(factory, project, id)}>
            <Icon of={IconDots} />
          </MenuButton>
        </>
      }
    />
  )
}
