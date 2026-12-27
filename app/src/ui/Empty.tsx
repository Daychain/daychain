import type { ReactNode } from "react"
import "../styles/places.css"

/**
 * A place that has nothing yet. It says what will be here and offers the first step. Only for what was read and is
 * really empty: a list that could not be read gets a `TroubleCard`, never this.
 */
export function Empty({ title, children, act }: { title: string; children: ReactNode; act?: ReactNode }) {
  return (
    <div className="alone">
      <h2>{title}</h2>
      <p>{children}</p>
      {act ? <div className="buttons">{act}</div> : null}
    </div>
  )
}
