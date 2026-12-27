// Which of several, for a list that is too long to stand open in a form.

import { IconChevronDown } from "@tabler/icons-react"
import type { ReactNode } from "react"
import { Icon } from "../ui/Icon"
import { MenuButton } from "../ui/Menu"

type Props = { name: string; of: readonly { id: string; title: string; says?: string }[]; value: string; onChoose: (id: string) => void; says?: ReactNode }

export function OneOf({ name, of, value, onChoose, says }: Props) {
  const now = of.find(({ id }) => id === value) ?? of[0]
  return (
    <div className="how-area">
      <span className="field-name" aria-hidden="true">
        {name}
      </span>
      <MenuButton label={`${name} ${now?.title}`} title={name} className="button how-pick" placement="bottom-start" items={of.map(({ id, title, says: more }) => ({ id: id || "none", label: title, says: more, checked: id === value, onSelect: () => onChoose(id) }))}>
        <span className="truncate">{now?.title}</span>
        <Icon of={IconChevronDown} size={12} />
      </MenuButton>
      {says ? <p className="field-says">{says}</p> : null}
    </div>
  )
}
