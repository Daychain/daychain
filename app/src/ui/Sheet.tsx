import { useEffect, useRef, type ReactNode } from "react"
import { settleFocus } from "../focus"
import { createPortal } from "react-dom"
import { useUi } from "../ui"

type Props = {
  open: boolean
  onClose: () => void
  /** Where it comes from. "center" is a dialog in the middle of the window. */
  side: "left" | "right" | "center"
  /** What it is. The focus goes to the element with `data-first`, or to the first one that is not inside `data-closes`. */
  label: string
  /** It waits for an answer, so a screen reader reads all of it at once. */
  urgent?: boolean
  className?: string
  children: ReactNode
}

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])'

/**
 * A surface over the app: a column that slides in on a small window, or a dialog.
 * Escape and a press on the backdrop close it, Tab stays inside, and focus returns
 * to where it was.
 */
export function Sheet({ open, onClose, side, label, urgent = false, className = "", children }: Props) {
  const panel = useRef<HTMLDivElement | null>(null)
  // The latest close handler, so a redraw of the owner does not restart the focus handling.
  const close = useRef(onClose)
  close.current = onClose
  // Read while it is drawn: a field in it takes the focus before any effect runs.
  const from = useRef<HTMLElement | null>(null)
  const was = useRef(false)
  if (open && !was.current) from.current = document.activeElement as HTMLElement | null
  was.current = open

  useEffect(() => {
    if (!open) return
    const before = from.current
    const inside = () => [...(panel.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])]
    // Not to the sign that closes it: whoever opened it wants what is in it.
    if (!panel.current?.contains(document.activeElement)) (panel.current?.querySelector<HTMLElement>("[data-first]") ?? inside().find((each) => !each.closest("[data-closes]")) ?? panel.current)?.focus()
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation()
        close.current()
      } else if (event.key === "Tab") {
        const items = inside()
        const first = items[0]
        const last = items[items.length - 1]
        if (!first || !last) return event.preventDefault()
        if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) (event.preventDefault(), last.focus())
        else if (!event.shiftKey && document.activeElement === last) (event.preventDefault(), first.focus())
      }
    }
    document.addEventListener("keydown", key)
    return () => {
      document.removeEventListener("keydown", key)
      if (before?.isConnected && before !== document.body) before.focus()
      settleFocus()
    }
  }, [open])

  const shell = useUi((state) => state.shell)

  if (!open) return null
  return createPortal(
    <div className={`sheet-layer sheet-${side}`}>
      <div className="sheet-backdrop" onClick={onClose} />
      {shell ? <div className="window-edge window-edge-tall" data-tauri-drag-region /> : null}
      <div ref={panel} className={`sheet ${className}`} role={urgent ? "alertdialog" : "dialog"} aria-modal="true" aria-label={label} tabIndex={-1}>
        {children}
      </div>
    </div>,
    document.body,
  )
}
