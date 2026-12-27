import { IconChevronDown, IconChevronRight } from "@tabler/icons-react"
import type { KeyboardEvent, ReactNode } from "react"
import { Icon } from "./Icon"

/** The full-width header of a group: chevron, mark, label, count. */
export function GroupHeader({ open, onToggle, mark, label, count, children }: { open: boolean; onToggle: () => void; mark?: ReactNode; label: string; count: number; children?: ReactNode }) {
  return (
    <div className="group-header">
      <button type="button" className="group-toggle" aria-expanded={open} onClick={onToggle}>
        <Icon of={open ? IconChevronDown : IconChevronRight} size={14} className="group-chevron" />
        {mark}
        <span className="group-label">{label}</span>
        <span className="group-count">{count}</span>
      </button>
      {children}
    </div>
  )
}

type RowProps = {
  onOpen: () => void
  selected?: boolean
  title?: string
  /** Which thing the row stands for. See `thingMark`. */
  thing?: Record<string, string>
  className?: string
  children: ReactNode
}

/** One row of a list. The whole row is one button. */
export function ListRow({ onOpen, selected, title, thing, className = "", children }: RowProps) {
  return (
    <button type="button" className={`row ${className}`} data-row aria-current={selected || undefined} title={title} {...thing} onClick={onOpen}>
      {children}
    </button>
  )
}

/** Arrow keys move between the rows of a list; Home and End jump. Put it on the list. */
export function rowKeys(event: KeyboardEvent<HTMLElement>): void {
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-row]")]
  const at = rows.indexOf(document.activeElement as HTMLElement)
  if (at === -1 && event.key !== "Home" && event.key !== "End") return
  const next = event.key === "Home" ? 0 : event.key === "End" ? rows.length - 1 : at + (event.key === "ArrowDown" ? 1 : -1)
  const row = rows[next]
  if (!row) return
  event.preventDefault()
  row.focus()
}

/** Grey rows of the final height while a list loads, so nothing moves when it arrives. */
export function SkeletonRows({ count = 6, height = 36 }: { count?: number; height?: number }) {
  return (
    <div className="skeleton" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="skeleton-row" style={{ height: `${height / 16}rem` }}>
          <span className="skeleton-bar" style={{ width: `${38 + ((i * 29) % 44)}%` }} />
        </div>
      ))}
    </div>
  )
}

/** An error where it happened: one sentence and a way to try again. */
export function ErrorLine({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <p className="error-line" role="alert">
      <span>{message}</span>
      {onRetry ? (
        <button type="button" className="text-button" onClick={onRetry}>
          Try again
        </button>
      ) : null}
    </p>
  )
}

export function EmptyLine({ children }: { children: ReactNode }) {
  return <p className="empty-line">{children}</p>
}
