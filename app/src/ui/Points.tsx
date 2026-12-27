import { IconArrowRight, IconChevronRight } from "@tabler/icons-react"
import { useId, useState, type ReactNode } from "react"
import type { State } from "../states"
import { provenOf } from "../words"
import { Icon } from "./Icon"
import { StateMark } from "./StateMark"
import "../styles/rows.css"

export type Point = {
  id: string
  /** The promise in words of the customer: "The old time is free again at once". */
  title: string
  state: State
  /** How it was seen, or how it stands: "Tried in a browser, and 14 tests", "Being made". */
  how?: string
  /** It leads somewhere else, for example to the question that it waits for. */
  onOpen?: () => void
}

type Props = {
  label: string
  points: readonly Point[]
  /** What was done and seen for one point. A press on the point shows it below the point. Asked only for one that is open. */
  proof?: (point: Point) => ReactNode
  /** The points that are open at the start. */
  open?: readonly string[]
}

/** What was agreed with, point by point, with how each stands. A line stands between them, because it is a table of points. */
export function Points({ label, points, proof, open = [] }: Props) {
  const base = useId()
  const [shown, setShown] = useState<ReadonlySet<string>>(() => new Set(open))
  const turn = (id: string) =>
    setShown((was) => {
      const next = new Set(was)
      if (!next.delete(id)) next.add(id)
      return next
    })
  return (
    <ul className="points" aria-label={label}>
      {points.map((point) => {
        const opens = !point.onOpen && !!proof
        const isOpen = opens && shown.has(point.id)
        const inside = (
          <>
            <StateMark of={point.state} />
            <span className="point-title">{point.title}</span>
            {point.how ? <span className="point-how">{point.how}</span> : null}
            {point.onOpen ? <Icon of={IconArrowRight} size={14} /> : opens ? <Icon of={IconChevronRight} size={14} className="point-turn" /> : null}
          </>
        )
        return (
          <li key={point.id}>
            {point.onOpen || opens ? (
              <button type="button" className="point" aria-expanded={opens ? isOpen : undefined} aria-controls={isOpen ? `${base}${point.id}` : undefined} onClick={point.onOpen ?? (() => turn(point.id))}>
                {inside}
              </button>
            ) : (
              <div className="point">{inside}</div>
            )}
            {isOpen ? (
              <div id={`${base}${point.id}`} className="point-proof">
                {proof!(point)}
              </div>
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}

/** The same points as a row of marks, for a card in a talk. It is read out as one sentence. */
export function PointMarks({ states }: { states: readonly State[] }) {
  return (
    <span className="point-marks" role="img" aria-label={provenOf(states.filter((state) => state === "done" || state === "watching").length, states.length)}>
      {states.map((state, i) => (
        <StateMark key={i} of={state} quiet />
      ))}
    </span>
  )
}
