import { IconPhoto } from "@tabler/icons-react"
import type { PointNow } from "../goal/points"
import type { Agent } from "../goal/words"
import { atIt } from "../goal/steps"
import { Icon } from "../ui/Icon"
import { StateMark } from "../ui/StateMark"
import type { Shown } from "./place"

type Props = {
  points: readonly PointNow[]
  agents: readonly Agent[]
  /** The pictures that there are, for who looks at pictures: a press on a point shows its own. */
  pictures?: readonly Shown[]
  at?: Shown | null
  onPicture?: (shown: Shown) => void
}

/** Two states are worth a mark here: it is not right, and it waits for the person. Everything else is only what to look for. */
const marked = ({ state }: PointNow): boolean => state === "wrong" || state === "waiting"

function whoHas(point: PointNow, agents: readonly Agent[]): string {
  const names = [...new Set(point.tasks.flatMap((task) => atIt(task, agents)?.name ?? []))]
  return names.length ? ` ${names.join(" and ")} ${names.length > 1 ? "are" : "is"} at it.` : ""
}
const saidOf = (point: PointNow, agents: readonly Agent[]): string | null =>
  point.state === "wrong" ? `Not right yet.${whoHas(point, agents)}` : point.state === "waiting" ? "It waits for your answer." : point.verdict && point.state === "todo" ? point.how + "." : point.state === "in_progress" || point.state === "todo" ? `Not made yet.${whoHas(point, agents)}` : null

/** The points of the goal, as what to look for while you use it. */
export function LookFor({ points, agents, pictures = [], at = null, onPicture }: Props) {
  if (!points.length) return null
  return (
    <section className="try-part">
      <h3>What to look for</h3>
      <ul className="try-points">
        {points.map((point) => {
          const said = saidOf(point, agents)
          const picture = pictures.find((each) => each.point?.id === point.id)
          const words = (
            <>
              <span>{point.title}</span>
              {said ? <span className="try-stand">{said}</span> : null}
            </>
          )
          return (
            <li key={point.id} data-marked={marked(point) || undefined}>
              {marked(point) ? <StateMark of={point.state} quiet /> : <span className="try-dot" aria-hidden="true" />}
              {picture && onPicture ? (
                <button type="button" className="try-point" aria-pressed={at?.point?.id === point.id} onClick={() => onPicture(picture)}>
                  {words}
                  <Icon of={IconPhoto} size={14} />
                </button>
              ) : (
                <span className="try-point">{words}</span>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
