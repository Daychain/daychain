import type { KeyboardEvent, PointerEvent } from "react"

type Props = {
  label: string
  /** The current size and its limits, for assistive technology. */
  value: number
  min: number
  max: number
  /** Called with the pointer's x position while dragging. */
  onDrag: (clientX: number) => void
  /** Called with a number of pixels to grow (positive) or shrink. */
  onNudge: (by: number) => void
  onReset: () => void
}

/** The 8px gap between two columns, which is also the handle that resizes them. */
export function Resizer({ label, value, min, max, onDrag, onNudge, onReset }: Props) {
  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    document.documentElement.dataset.resizing = ""
  }
  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) onDrag(event.clientX)
  }
  const up = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.releasePointerCapture(event.pointerId)
    delete document.documentElement.dataset.resizing
  }
  const key = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowLeft") onNudge(-16)
    else if (event.key === "ArrowRight") onNudge(16)
    else if (event.key === "Enter") onReset()
    else return
    event.preventDefault()
  }
  return (
    <div
      className="resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={Math.round(value)}
      aria-valuemin={Math.round(min)}
      aria-valuemax={Math.round(max)}
      tabIndex={0}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onDoubleClick={onReset}
      onKeyDown={key}
    />
  )
}
