import type { Id } from "@protocol"
import { useRead } from "../calls"
import { StateMark } from "../ui/StateMark"

/** Why nothing new begins in the whole project. Without it a goal that stands still would look like one that is made. */
export function Held({ project }: { project: Id }) {
  const it = useRead("projects.get", { project }).data
  const why = it?.holds[0]
  if (!it || !why) return null
  return (
    <p className="goal-held">
      <StateMark of="paused" quiet />
      <span>
        Nothing new begins in {it.name} now. {why.says}
      </span>
    </p>
  )
}
