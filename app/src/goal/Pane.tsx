import type { ReactNode } from "react"
import { useTabScroll } from "../remember"
import { Page } from "../ui/Page"
import "../styles/goal.css"

type Props = {
  /** Under which name the place in it is remembered. With the project and the kind in front. */
  keep: string
  wide?: boolean
  /** What stays at the bottom, such as a field to write in. */
  foot?: ReactNode
  children: ReactNode
}

/** One part of a goal in its pane: it scrolls by itself, and stands where it was left. */
export function Pane({ keep, wide, foot, children }: Props) {
  const scroll = useTabScroll<HTMLDivElement>(keep)
  return (
    <div className="goal-pane">
      <div className="goal-body" ref={scroll}>
        <Page wide={wide}>{children}</Page>
      </div>
      {foot ? <div className="goal-foot">{foot}</div> : null}
    </div>
  )
}
