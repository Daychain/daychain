// Where is looked: Daychain's own list, and the public ones that somebody switched on.

import { useAround } from "../settings/around"
import { Line, Lines } from "../settings/Line"
import { settingOf, type Setting } from "../settings/map"
import { useTurn } from "../settings/turn"
import type { Held } from "../settings/whence"
import { Switch } from "../ui/Choices"
import { Tag } from "../ui/Tag"
import { After } from "./After"
import { keyOf, LISTS, OWN, type PublicList } from "./sources"

const OFF: Held = { value: false, from: "daychain", where: null, locked: false }

/** Which of the public lists are on. One that the factory says nothing about is off: that is how each of them begins. */
export function useListsOn(): readonly PublicList[] {
  const { told } = useAround()
  return LISTS.filter(({ id }) => told.get(keyOf(id))?.value === true)
}

export function Lists() {
  const entry = settingOf(keyOf(OWN.id))
  return (
    <Lines label="Where to look">
      <Line title={OWN.title} says={OWN.says}>
        <Tag>Always on</Tag>
      </Line>
      {entry ? LISTS.map((list) => <One key={list.id} list={list} entry={entry} />) : null}
    </Lines>
  )
}

function One({ list, entry }: { list: PublicList; entry: Setting }) {
  const { told } = useAround()
  const row = told.get(keyOf(list.id))
  const held: Held = row ? { value: row.value, from: row.from, where: row.where, locked: row.locked } : OFF
  const turn = useTurn(entry, keyOf(list.id), held)
  if (turn.may === "waits") return null
  const on = held.value === true
  return (
    <Line title={list.title} says={list.says} from={[list.leaves ? "What you look for is sent to this list" : "It is searched on the factory's computer, so nobody learns what you look for"]} below={<After of={{ now: turn.ask ? { is: "asks", ask: turn.ask } : { is: "idle" }, why: turn.why }} />}>
      {turn.may === "role" ? <Tag>{on ? "On" : "Off"}</Tag> : <Switch label={list.title} on={on} off={turn.busy || turn.may === "away"} onTurn={(to) => void turn.turn(to)} />}
    </Line>
  )
}
