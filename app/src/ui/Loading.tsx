import { useEffect, useState } from "react"
import "../styles/places.css"

/** What takes less than this shows nothing at all: a flash of grey says less than a short wait. */
const LATE = 150

// How wide each bar is, in percent. They look like lines of text because no two beside each other are the same.
const LINES = [62, 48, 71, 55, 66, 40, 58]
const TALK = [
  [30, 82, 54],
  [26, 90, 70, 38],
  [36, 60],
  [28, 84, 66],
]

const Bar = ({ wide, tall = false }: { wide: number; tall?: boolean }) => <span className={tall ? "skeleton-bar skeleton-tall" : "skeleton-bar"} style={{ width: `${wide}%` }} />
const Lines = ({ count }: { count: number }) =>
  Array.from({ length: count }, (_, i) => (
    <span key={i} className="skeleton-line">
      <span className="skeleton-dot" />
      <Bar wide={LINES[i % LINES.length]!} />
    </span>
  ))

const SHAPE = {
  /** A page with a title and a list. */
  page: () => (
    <>
      <Bar wide={34} tall />
      <Bar wide={58} />
      <span className="skeleton-gap" />
      <Lines count={7} />
    </>
  ),
  /** Only the rows of a list, below a title that is there already. */
  list: () => <Lines count={6} />,
  /** What people said. */
  talk: () =>
    TALK.map((widths, i) => (
      <span key={i} className="skeleton-said">
        <span className="skeleton-face" />
        <span className="skeleton-words">
          {widths.map((wide, j) => (
            <Bar key={j} wide={wide} />
          ))}
        </span>
      </span>
    )),
  /** Pictures and the points below them. */
  result: () => (
    <>
      <span className="skeleton-pictures">
        <span />
        <span />
        <span />
      </span>
      <Bar wide={88} />
      <Bar wide={52} />
      <span className="skeleton-gap" />
      <Lines count={5} />
    </>
  ),
}

/**
 * The shapes of what comes, at its height, so nothing jumps when it is there. Only for the first time: what was there
 * already stays there while it is read again.
 */
export function Loading({ shape, what }: { shape: keyof typeof SHAPE; what: string }) {
  const [late, setLate] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), LATE)
    return () => clearTimeout(timer)
  }, [])
  return (
    <div className="loading" role="status">
      <span className="sr-only">{late ? `${what} is being read` : ""}</span>
      <div className="loading-shapes" data-late={late || undefined} aria-hidden="true">
        {SHAPE[shape]()}
      </div>
    </div>
  )
}
