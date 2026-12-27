import { IconChevronRight } from "@tabler/icons-react"
import { useState, type ReactNode } from "react"
import { SAY } from "../words"
import { Icon } from "./Icon"
import "../styles/page.css"

export type Fact = readonly [name: string, value: ReactNode]

/** A few facts, each with its name in front. */
export function Facts({ of }: { of: readonly Fact[] }) {
  return (
    <dl className="facts">
      {of.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

/**
 * Something that is folded until a person wants it. Without a name it is "For who wants to know more": the only place on a
 * page for ids, models, file names and amounts of money.
 */
export function Fold({ name = SAY.more, open = false, onTurn, children }: { name?: string; open?: boolean; onTurn?: (open: boolean) => void; children: ReactNode }) {
  const [shown, setShown] = useState(open)
  return (
    <div className="fold">
      <button
        type="button"
        className="fold-name"
        aria-expanded={shown}
        onClick={() => {
          setShown(!shown)
          onTurn?.(!shown)
        }}
      >
        <Icon of={IconChevronRight} size={12} />
        <span>{name}</span>
      </button>
      {shown ? <div className="fold-inside">{children}</div> : null}
    </div>
  )
}
