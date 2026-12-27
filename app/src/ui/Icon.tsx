import type { ComponentType } from "react"

/** One of the icons of @tabler/icons-react. */
export type TablerIcon = ComponentType<{ size?: number | string; stroke?: number | string; className?: string; "aria-hidden"?: boolean }>

/** Every icon at the same weight. The size is for normal text, and it grows with the text. */
export function Icon({ of: Of, size = 16, className }: { of: TablerIcon; size?: number; className?: string }) {
  return <Of size={`${size / 16}rem`} stroke={1.75} className={className ? `icon ${className}` : "icon"} aria-hidden />
}
