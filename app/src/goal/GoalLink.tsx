import type { Id } from "@protocol"
import { useFactory } from "../here"
import { goGoal } from "../rooms"
import { Button } from "../ui/Button"

/** "for Customers can search for plants": where a task or a change belongs. */
export function GoalLink({ project, goal }: { project: Id; goal: { id: Id; title: string } }) {
  const factory = useFactory()
  return (
    <span>
      for{" "}
      <Button kind="link" onPress={() => goGoal(factory, project, goal.id)}>
        {goal.title}
      </Button>
    </span>
  )
}
