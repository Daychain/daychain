// The one shape of everything that can be set, wherever it comes from: its name, what a change does, where the value comes
// from, and the value itself at the right.

import type { ReactNode } from "react"
import "../styles/settings.css"

type Props = {
  title: ReactNode
  says?: ReactNode
  /** Small, below: where it comes from. Several things have a point between them. */
  from?: readonly ReactNode[]
  /** The value, as something to change or only to read. */
  children?: ReactNode
  /** Opens below it, over the whole width. */
  below?: ReactNode
  /** To find the row again after a search. */
  name?: string
}

export function Line({ title, says, from = [], children, below, name }: Props) {
  const shown = from.filter(Boolean)
  return (
    <li className="set-line" data-setting={name}>
      <div className="set-words">
        <span className="set-title">{title}</span>
        {says ? <span className="set-says">{says}</span> : null}
        {shown.length ? (
          <small className="set-from">
            {shown.map((each, i) => (
              <span key={i}>{each}</span>
            ))}
          </small>
        ) : null}
      </div>
      {children ? <div className="set-value">{children}</div> : null}
      {below}
    </li>
  )
}

export function Lines({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul className="set-lines" aria-label={label}>
      {children}
    </ul>
  )
}
