import { useEffect } from "react"
import type { Id } from "@protocol"
import { useName } from "../ask/name"
import { useRead, wordsOf } from "../calls"
import { isOver } from "../states"
import { say } from "../ui"
import { Say } from "./acts"
import { stopping } from "./stopping"
import { provenIn } from "./points"
import { useDoing, useGoalNow } from "./use"
import { pointsSaid } from "./words"

const close = () => stopping.set(null)

/** The window before a goal is stopped: what stays, what is put aside, and a few words along. */
export function StopGoal({ project, goal: id }: { project: Id; goal: Id }) {
  const now = useGoalNow(project, id)
  const it = useRead("projects.get", { project })
  const cancel = useDoing("goals.cancel", project)
  const name = useName()
  const read = now.goal.data
  // It was asked from a menu that does not know everything about the goal. Why it cannot be done is said, and not left out.
  const not = now.goal.is === "failed" ? wordsOf(now.goal.why, name).what : read && isOver(read.goal) ? `“${read.goal.title}” is not being worked on any more.` : read && it.data && !cancel.drawn ? `${it.data.name} cannot stop a goal.` : ""
  useEffect(() => {
    if (not) (say(not), close())
  }, [not])
  if (!read || !cancel.drawn || not) return null
  const { goal, tasks } = read
  const made = tasks.filter((task) => task.status === "done").length
  const open = now.points.filter((point) => point.state !== "done")
  return (
    <Say
      open
      title={`Stop “${goal.title}”?`}
      asks="Why? You can leave it empty."
      reader="It stands on the record of the goal."
      yes="Stop it"
      doing={cancel}
      send={(note) => cancel.send({ project, goal: id, ...note }, { says: "your answer" })}
      done={() => say(`“${goal.title}” was stopped.`)}
      onClose={close}
    >
      <p>
        {made ? `${made === 1 ? "One piece of work is" : `${made} pieces of work are`} finished and ${made === 1 ? "stays" : "stay"} in ${it.data?.name ?? "the project"}. ` : ""}
        What is not finished is put aside, and it does not come back by itself. You can make a new goal of it later.
      </p>
      {now.known && provenIn(now.points) && open.length ? (
        <p>
          {pointsSaid(open.map((point) => point.n)).replace(/^p/, "P")} {open.length === 1 ? "is" : "are"} not proven.
        </p>
      ) : null}
    </Say>
  )
}
