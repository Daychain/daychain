import { slotOf } from "../slots"
import { Group } from "./ColumnGoals"

/** The talks that belong to no goal. The screen that has them brings its lines. */
export function ColumnMessages() {
  const Lines = slotOf("messages")
  const Add = slotOf("newMessage")
  if (!Lines) return null
  return (
    <Group fold="messages" name="Messages" add={Add ? <Add /> : null}>
      <Lines />
    </Group>
  )
}
