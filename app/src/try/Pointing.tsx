import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import { spotSaid, type Spot } from "./place"

export type Pin = Spot & { n: number; says: string }

type Props = {
  /** The pointer is a pin now, and what lies below gets nothing of it. */
  on: boolean
  /** Where the pin stands that is being set, and its number. */
  at: Spot | null
  n: number
  /** Notes that were sent, at their places. */
  pins: readonly Pin[]
  /** The one that is pointed at in the list. */
  near?: number | null
  onPoint: (at: Spot) => void
  children: ReactNode
}

const STEP: Record<string, readonly [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
const inside = (at: number): number => Math.min(1, Math.max(0, at))
const placeOf = ({ x, y }: Spot) => ({ left: `${x * 100}%`, top: `${y * 100}%` })
/** The middle, where the keyboard begins. */
const MIDDLE: Spot = { x: 0.5, y: 0.5 }

/** What lies over the product or its picture: the pins, and while somebody points, the field that takes the place. */
export function Pointing({ on, at, n, pins, near = null, onPoint, children }: Props) {
  const layer = useRef<HTMLButtonElement | null>(null)
  /** Where the arrow keys brought it. Nothing while the mouse or a finger is used. */
  const [keys, setKeys] = useState<Spot | null>(null)
  useEffect(() => {
    if (on) layer.current?.focus({ preventScroll: true })
    else setKeys(null)
  }, [on])
  const pin = useRef<HTMLSpanElement | null>(null)
  const set = at !== null
  useEffect(() => {
    // On a phone the note comes up from the bottom and could lie on the very place that it is about.
    if (on && set) pin.current?.scrollIntoView?.({ block: "nearest" })
  }, [on, set])
  const move = (event: KeyboardEvent): void => {
    const by = STEP[event.key]
    if (!by) return
    event.preventDefault()
    const far = event.shiftKey ? 0.1 : 0.02
    setKeys((now) => {
      const from = now ?? at ?? MIDDLE
      return { x: inside(from.x + by[0] * far), y: inside(from.y + by[1] * far) }
    })
  }
  const shown = keys ?? at
  return (
    <div className="try-over" data-pointing={on || undefined}>
      {children}
      {on ? (
        <button
          ref={layer}
          type="button"
          className="try-layer"
          aria-label="Point at the place. The arrow keys move the pin, and Enter sets it."
          onKeyDown={move}
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect()
            // Enter presses it as well, and has no place of its own.
            setKeys(null)
            if (event.detail === 0 || !box.width || !box.height) return onPoint(keys ?? at ?? MIDDLE)
            onPoint({ x: inside((event.clientX - box.left) / box.width), y: inside((event.clientY - box.top) / box.height) })
          }}
        />
      ) : null}
      {pins.map((pin) => (
        <span key={pin.n} className="try-pin" data-sent="" data-near={pin.n === near || undefined} style={placeOf(pin)} role="img" aria-label={`Your note ${pin.n}: ${pin.says}`}>
          <b>{pin.n}</b>
        </span>
      ))}
      {on && shown ? (
        <span ref={pin} className="try-pin" data-new="" data-loose={keys !== null || undefined} style={placeOf(shown)} aria-hidden="true">
          <b>{n}</b>
        </span>
      ) : null}
      <span className="sr-only" role="status">
        {on && shown ? spotSaid(shown) : ""}
      </span>
    </div>
  )
}
