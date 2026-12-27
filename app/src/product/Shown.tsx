// How a version looks: the best picture of the proof of its goal. A version without one has no empty frame.

import { useState } from "react"
import { Large, Shot, type Shown as Seen } from "../goal/Pictures"
import { useGoalNow } from "../goal/use"

/** What goes live holds several goals now and then. The last one is what is new. */
export function Shown({ project, goals }: { project: string; goals: readonly string[] }) {
  const { points } = useGoalNow(project, goals.at(-1) ?? null)
  const [large, setLarge] = useState<number | null>(null)
  const all: Seen[] = points
    .filter(({ state }) => state === "done")
    .flatMap((point) => point.proof.filter(({ kind }) => kind === "screenshot").map((seen) => ({ seen, title: point.title, says: <p>{point.verdict?.observed}</p> })))
    // Two points can have the same picture.
    .filter(({ seen }, i, every) => every.findIndex((one) => one.seen.sha256 === seen.sha256) === i)
  const [first] = all
  if (!first) return null
  return (
    <div className="product-shot">
      <Shot project={project} seen={first.seen} alt={first.title} onOpen={() => setLarge(0)} />
      <Large project={project} of={all} at={large} onTurn={setLarge} onClose={() => setLarge(null)} />
    </div>
  )
}
