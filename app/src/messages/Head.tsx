import { IconDots } from "@tabler/icons-react"
import type { ReactNode } from "react"
import { AgentFace, PersonFace } from "../ui/Faces"
import type { Facts } from "./facts"
import { listed } from "./receiver"
import { Icon } from "../ui/Icon"
import { MenuButton, type MenuItem } from "../ui/Menu"

/** Whose room it is, at the top while the talk moves. `end` leads on, for example to the work of a colleague. */
export function RoomHead({ lead, name, says, end, items, note }: { lead: ReactNode; name: string; says?: ReactNode; end?: ReactNode; items?: readonly MenuItem[]; note?: string }) {
  return (
    <header className="talk-head">
      <span className="talk-lead">{lead}</span>
      <div>
        <h1 className="truncate">{name}</h1>
        {says ? <p className="truncate">{says}</p> : null}
      </div>
      {end}
      {items?.length ? (
        <MenuButton label={`What you can do with “${name}”`} items={[...items]} {...(note ? { note } : {})} placement="bottom-end">
          <Icon of={IconDots} />
        </MenuButton>
      ) : null}
    </header>
  )
}

/** The talk of a goal has its name above it already. Here stands only who reads it, and what can be done with the talk. */
export function RoomBar({ facts, items, onPeople }: { facts: Facts; items: readonly MenuItem[]; onPeople: () => void }) {
  const { people, agents } = facts
  const names = people.length > 2 ? [`${people.length} others`] : people.map(({ name }) => name)
  return (
    <div className="talk-bar">
      <button type="button" className="talk-who" title="Who is here" onClick={onPeople}>
        <span className="faces" aria-hidden="true">
          {people.slice(0, 2).map(({ id, name }) => (
            <PersonFace key={id} name={name} size="s" quiet />
          ))}
          {agents.slice(0, 3).map(({ id, name }) => (
            <AgentFace key={id} id={id} name={name} size="s" quiet />
          ))}
        </span>
        <span className="truncate">{listed(["You", ...names, "the team"])}</span>
      </button>
      {items.length ? (
        <MenuButton label="What you can do with this talk" items={[...items]} placement="bottom-end">
          <Icon of={IconDots} />
        </MenuButton>
      ) : null}
    </div>
  )
}
