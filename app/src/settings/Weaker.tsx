// Asked before something protects less. What stays as it is stands out, and the other button only leads on to the yes, which
// has to be proven in the window of the system. Until then nothing was sent.

import { useAppKey } from "../native/key"
import { useFactory } from "../here"
import { THIS } from "../start/where"
import { SystemWindow } from "../ui/SystemWindow"
import type { Fact } from "../ui/Facts"
import { shows } from "./shows"
import type { Setting } from "./map"
import type { Turn } from "./turn"
import { WHO } from "./whence"

type Props = { entry: Setting; now: unknown; of: NonNullable<Turn["weaker"]>; onYes: () => void; onNo: () => void }

export function Weaker({ entry, now, of: { value, trial }, onYes, onNo }: Props) {
  const inApp = useAppKey(useFactory()).is === "ready"
  const facts: Fact[] = [
    ["Now", shows(entry.holds, now) ?? "What stands there now"],
    ...(value === undefined ? [] : [["Then", shows(entry.holds, value) ?? "What you wrote"] as const]),
    ["What that means", entry.does],
    ...(trial.would.length ? [["What happens", trial.would.length > 1 ? <ul key="would">{trial.would.map((each, i) => <li key={i}>{each}</li>)}</ul> : trial.would[0]!] as const] : []),
    ...(trial.costs ? [["What it costs", trial.costs] as const] : []),
    ["Who has to say yes", `${WHO[entry.who]}, with a proof that it is a person. ${inApp ? "macOS asks for it next." : "It is asked for next."}`],
  ]
  return (
    <SystemWindow
      open
      weaker
      place={inApp ? THIS : "this device"}
      title={entry.page === "money" ? `A higher limit: ${entry.title}` : `Less protection: ${entry.title.replace(/"(.+?)"/g, "“$1”")}`}
      facts={facts}
      yes={entry.page === "money" ? "Raise it…" : "Make it weaker…"}
      onYes={onYes}
      onNo={onNo}
    />
  )
}
