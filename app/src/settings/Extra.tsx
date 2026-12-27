// Rows that are no setting of the map: how the app looks on this device, and what it tells you about. The same row stands on
// its page and in what a search found.

import { LOOK, lookStore, setLook, type Look } from "../look"
import { useStore } from "../store"
import { Button } from "../ui/Button"
import { Segments, Switch } from "../ui/Choices"
import { AlertRow, QuietRow, type AlertKind } from "./alerting"
import { Line } from "./Line"
import { placeOf } from "./places"

type Go = ((page: string) => void) | undefined

export function ExtraRow({ id, onPlace }: { id: string; onPlace?: Go }) {
  const [page = "", part = ""] = id.split(".")
  const place = onPlace && placeOf(page)
  const leads = place ? (
    <Button kind="link" onPress={() => onPlace(place.id)}>
      {place.title}
    </Button>
  ) : null
  if (page === "look") return <LookRow part={part as keyof Look} leads={leads} />
  return part === "quiet" ? <QuietRow leads={leads} /> : <AlertRow kind={part as AlertKind} leads={leads} />
}

export function LookRow({ part, leads }: { part: keyof Look; leads?: React.ReactNode }) {
  const look = useStore(lookStore, (state) => state)
  const it = LOOK.find((each) => each.part === part)
  if (!it) return null
  const { title, does, choices, first } = it
  const now = look[part]
  const back = choices.find(({ id }) => id === first)!
  return (
    <Line
      name={`look.${part}`}
      title={title}
      says={does}
      from={[
        leads,
        "Only on this device",
        now === first ? null : (
          <Button kind="link" onPress={() => setLook(part, first)}>
            {`Back to “${back.label}”`}
          </Button>
        ),
      ]}
    >
      {part === "hints" ? <Switch label={title} on={now === "on"} onTurn={(on) => setLook("hints", on ? "on" : "off")} /> : <Segments label={title} of={choices.map(({ id, label }) => ({ id: id as string, name: label }))} value={now} onChoose={(id) => setLook(part, id as never)} />}
    </Line>
  )
}
