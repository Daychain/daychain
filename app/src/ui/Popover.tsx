import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react"
import { createPortal } from "react-dom"

export type Placement = "bottom-start" | "bottom-end" | "top-start" | "top-end"

/** What a box stands beside: an element, or a place on the screen that an element stands for. */
export type Anchor = Pick<HTMLElement, "getBoundingClientRect" | "contains" | "focus">

type Props = {
  anchor: RefObject<Anchor | null>
  open: boolean
  onClose: () => void
  placement?: Placement
  className?: string
  role?: string
  label?: string
  id?: string
  /** Only tells something: the pointer goes through it, and Escape is not its to take. */
  quiet?: boolean
  children: ReactNode
}

const GAP = 6
const EDGE = 8

/**
 * A floating box next to its anchor. It is drawn at the top of the page so no column
 * can clip it, flips when there is no room, and closes on Escape or a press outside.
 */
export function Popover({ anchor, open, onClose, placement = "bottom-start", className = "", role, label, id, quiet, children }: Props) {
  const box = useRef<HTMLDivElement | null>(null)
  const [at, setAt] = useState<{ left: number; top: number } | null>(null)

  useLayoutEffect(() => {
    if (!open) return setAt(null)
    const place = () => {
      const a = anchor.current?.getBoundingClientRect()
      const b = box.current?.getBoundingClientRect()
      if (!a || !b) return
      const below = a.bottom + GAP + b.height <= window.innerHeight - EDGE
      const above = a.top - GAP - b.height >= EDGE
      const up = placement.startsWith("top") ? above || !below : !below && above
      const top = up ? a.top - GAP - b.height : a.bottom + GAP
      const left = placement.endsWith("end") ? a.right - b.width : a.left
      setAt({
        left: Math.round(Math.max(EDGE, Math.min(left, window.innerWidth - EDGE - b.width))),
        top: Math.round(Math.max(EDGE, Math.min(top, window.innerHeight - EDGE - b.height))),
      })
    }
    place()
    window.addEventListener("resize", place)
    return () => window.removeEventListener("resize", place)
  }, [open, anchor, placement, children])

  useEffect(() => {
    if (!open || quiet) return
    const press = (event: PointerEvent) => {
      const target = event.target as Node
      if (box.current?.contains(target) || anchor.current?.contains(target) || (target as Element).matches?.(".popover-veil")) return
      onClose()
    }
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      event.stopPropagation()
      onClose()
      anchor.current?.focus()
    }
    document.addEventListener("pointerdown", press, true)
    document.addEventListener("keydown", key, true)
    return () => {
      document.removeEventListener("pointerdown", press, true)
      document.removeEventListener("keydown", key, true)
    }
  }, [open, onClose, anchor, quiet])

  if (!open) return null
  return createPortal(
    <>
      {/* On a phone a menu comes from below and covers the page. A tap beside it closes it and presses nothing under it. */}
      {quiet ? null : <div className="popover-veil" onClick={onClose} />}
      <div
        ref={box}
        id={id}
        data-quiet={quiet || undefined}
        className={`popover ${className}`}
        role={role}
        aria-label={label}
        // Not `visibility`: what is in it takes the focus before its place is known, and nothing hidden can.
        style={at ? { left: at.left, top: at.top } : { left: 0, top: 0, opacity: 0 }}
      >
        {children}
      </div>
    </>,
    document.body,
  )
}
