import { IconClock } from "@tabler/icons-react"
import { useCan, useChange, useStatus } from "../calls"
import { Icon } from "../ui/Icon"
import { MenuButton } from "../ui/Menu"
import type { Question } from "./classes"

const HOUR = 3_600_000
/** Tomorrow at eight, on the clock of whoever reads. */
export function tomorrow(now: number): number {
  const day = new Date(now)
  day.setDate(day.getDate() + 1)
  return day.setHours(8, 0, 0, 0)
}

/** Whether the factory says of a question that you put it aside. Until it does, putting one aside would change nothing on screen. */
export const saysAside = (of: Question): of is Question & { aside: { until: number | null } | null } => "aside" in of

/** Puts a question away for yourself, until a moment or until you take it back. For others it stays where it is. */
export function Later({ of }: { of: Question }) {
  const put = useChange("questions.put_aside")
  const can = useCan("questions.put_aside", of.project)
  const away = useStatus().is === "away"
  if (!saysAside(of) || can !== "yes") return null
  const until = (at?: number) => () => void put.send({ project: of.project, question: of.id, ...(at === undefined ? {} : { until: at }) }, { says: "that you put it aside" })
  if (away || put.busy) return null
  return (
    <MenuButton
      label="Answer later"
      items={() => [
        { id: "hour", label: "In an hour", onSelect: until(Date.now() + HOUR) },
        { id: "tomorrow", label: "Tomorrow morning", onSelect: until(tomorrow(Date.now())) },
        { id: "back", label: "When I take it back", onSelect: until() },
      ]}
    >
      <Icon of={IconClock} />
    </MenuButton>
  )
}
