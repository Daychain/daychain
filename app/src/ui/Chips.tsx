import type { ReactNode } from "react"
import type { Id } from "@protocol"
import { thingMark } from "../actions"
import { useOpen, usePlace } from "../place"
import { tabId } from "../tabs"

/** A small label. The accent tone is only for the chip that says who gets your message. */
export function Chip({ tone = "neutral", children }: { tone?: "neutral" | "accent"; children: ReactNode }) {
  return <span className={`chip chip-${tone}`}>{children}</span>
}

/** A task id in mono that opens the task. `ws` when it is of another workstream than the view. */
export function TaskChip({ id, ws }: { id: Id; ws?: Id }) {
  const open = useOpen()
  const { ws: here } = usePlace()
  const space = ws ?? here
  return (
    <button type="button" className="task-chip" aria-label={`Open ${id}`} {...thingMark(space, tabId("goal-task", id))} onClick={() => open(tabId("goal-task", id), { ws: space })}>
      {id}
    </button>
  )
}
