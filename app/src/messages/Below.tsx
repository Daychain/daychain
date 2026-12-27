import type { ReactNode } from "react"
import "../styles/messages.css"

/** One quiet line below the words. What stands in it comes from the program, and never from a model. */
export function Below({ children, act, bad }: { children: ReactNode; act?: ReactNode; bad?: boolean }) {
  return (
    <p className="under" data-bad={bad || undefined}>
      <span>{children}</span>
      {act}
    </p>
  )
}
