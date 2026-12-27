import type { ReactNode } from "react"
import { Icon, type TablerIcon } from "../ui/Icon"
import { Tip } from "../ui/Tip"

type Props = {
  name: string
  icon?: TablerIcon
  /** A mark or a face in place of the icon. */
  lead?: ReactNode
  /** At the end: a number, or one sign. */
  end?: ReactNode
  /** What the end says, in words. In the column of icons it belongs to the name. */
  says?: string
  /** You are there. */
  current?: boolean
  /** Not a place but a way to more of them. */
  quiet?: boolean
  /** In the column of icons there is only the sign, and its name shows beside it. */
  small?: boolean
  /** Which thing it stands for. See `thingMark`. */
  thing?: Record<string, string>
  onGo: () => void
}

/** One line of the column. */
export function Line({ name, icon, lead, end, says, current, quiet, small, thing, onGo }: Props) {
  const line = (
    <button type="button" className="rail-row" data-row data-quiet={quiet || undefined} aria-current={current ? "page" : undefined} aria-label={small ? [name, says].filter(Boolean).join(". ") : undefined} {...thing} onClick={onGo}>
      {icon ? <Icon of={icon} size={small ? 18 : 16} className="rail-icon" /> : lead ? <span className="rail-lead">{lead}</span> : null}
      {small ? null : <span className="rail-name truncate">{name}</span>}
      {end}
    </button>
  )
  return small ? (
    <Tip says={name} named>
      {line}
    </Tip>
  ) : (
    line
  )
}
