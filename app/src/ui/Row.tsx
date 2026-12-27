import type { ReactNode } from "react"
import { ListRow, rowKeys } from "./Rows"
import "../styles/rows.css"

/** A list whose rows open something. The arrow keys move through it, and only room stands between the rows. */
export function RowList({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul className="rows" aria-label={label} onKeyDown={rowKeys}>
      {children}
    </ul>
  )
}

type Props = {
  /** What stands in front: a mark, a face or an icon. */
  lead?: ReactNode
  title: ReactNode
  /** The quiet second line: one sentence, or a few facts with a point between them. */
  says?: ReactNode
  /** At the end: a time, faces, a tag, a number. */
  end?: ReactNode
  /** What can be done with it without opening it. Buttons that are only a sign show when the row is pointed at. */
  act?: ReactNode
  /** Without it the row is only there to be read. */
  onOpen?: () => void
  selected?: boolean
  /** Which thing the row stands for, for the menu of the right mouse button. See `thingMark`. */
  thing?: Record<string, string>
}

/** One line of a list, inside a `RowList`. */
export function Row({ lead, title, says, end, act, onOpen, selected, thing }: Props) {
  const inside = (
    <>
      {lead ? <span className="row-lead">{lead}</span> : null}
      <span className="row-words">
        <span className="row-title">{title}</span>
        {says ? <span className="row-says">{says}</span> : null}
      </span>
      {end ? <span className="row-end">{end}</span> : null}
    </>
  )
  return (
    <li className="row-line" data-selected={selected || undefined}>
      {onOpen ? (
        <ListRow className="row-full" onOpen={onOpen} selected={selected} thing={thing}>
          {inside}
        </ListRow>
      ) : (
        <div className="row row-full row-still" {...thing}>
          {inside}
        </div>
      )}
      {act ? <span className="row-act">{act}</span> : null}
    </li>
  )
}
