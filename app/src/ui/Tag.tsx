import type { ReactNode } from "react"

/** One word about the thing beside it: "Advised", "Test copy", "Later". It is never a button and never in the accent colour. */
export function Tag({ children, later = false }: { children: ReactNode; later?: boolean }) {
  return <span className={later ? "tag tag-later" : "tag"}>{children}</span>
}

/** How many wait. Ink on paper: the accent belongs to the things themselves. Nothing stands there for none. */
export function Count({ of, says }: { of: number; says: string }) {
  if (of <= 0) return null
  return (
    <span className="count">
      <span aria-hidden="true">{of > 99 ? "99+" : of}</span>
      <span className="sr-only">{says}</span>
    </span>
  )
}
