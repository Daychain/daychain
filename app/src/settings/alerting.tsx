// What somebody is told about, and when it is quiet. The factory keeps it for each person, so it is the same on every device.

import { useState, type ReactNode } from "react"
import { NeedsYes } from "../ask/NeedsYes"
import { useRead, type Input, type Output } from "../calls"
import { useDoing } from "../goal/use"
import { useWhy, Wrong } from "../start/Shape"
import { Switch } from "../ui/Choices"
import { Line } from "./Line"

export type AlertKind = Output<"notices.settings">["about"][number]
type Rules = Output<"notices.settings">

const NOTHING = {} as const
/** In the order of how much they matter. The words are those of docs/product.md, 5.13 and 9. */
export const ALERTS: readonly { kind: AlertKind; title: string; says: string }[] = [
  { kind: "question", title: "When a question waits for you", says: "Something that only a person can decide. The rest goes on." },
  { kind: "trouble", title: "When something does not work", says: "Something is stuck, or a part of the factory does not answer." },
  { kind: "goal-done", title: "When a goal is finished", says: "You can look at what came of it." },
  { kind: "release", title: "When something went live", says: "Your customers have it, or the version before is back." },
  { kind: "limit", title: "When a limit is near", says: "Before work stops because of it, and when it did." },
  { kind: "answer", title: "When somebody answers you", says: "You asked, and left before the answer came. What was answered is not said." },
  { kind: "message", title: "When somebody writes to you", says: "A person or a colleague called you by name in a talk." },
]

/** The rules as they are, and how they are changed. */
export function useAlerts() {
  const rules = useRead("notices.settings", NOTHING)
  const change = useDoing("notices.change")
  const why = useWhy(change.now)
  const send = (input: Input<"notices.change">): void => void change.send(input, { says: "your change" })
  return { rules, send, why, off: !change.drawn || !!change.off || change.busy, ask: change.now.is === "asks" ? change.now.ask : null }
}
const notRead = (rules: { is: string }): string | null => (rules.is === "failed" ? "This could not be read" : null)
const TOLD = "For you, on all your devices"

export function AlertRow({ kind, leads }: { kind: AlertKind; leads?: ReactNode }) {
  const { rules, send, why, off, ask } = useAlerts()
  const it = ALERTS.find((each) => each.kind === kind)!
  const about = rules.data?.about
  return (
    <Line name={`alerts.${kind}`} title={it.title} says={it.says} from={[leads, notRead(rules) ?? TOLD]} below={<Below why={why} ask={ask} />}>
      {about ? <Switch label={it.title} on={about.includes(kind)} off={off} onTurn={(on) => send({ about: on ? [...about, kind] : about.filter((each) => each !== kind) })} /> : null}
    </Line>
  )
}

const NIGHT = { from: "22:00", to: "07:00" } as const

export function QuietRow({ leads }: { leads?: ReactNode }) {
  const { rules, send, why, off, ask } = useAlerts()
  const quiet = rules.data?.quiet ?? null
  return (
    <Line
      name="alerts.quiet"
      title="Quiet hours"
      says="Nothing calls you in between. At the end comes one message about all of it."
      from={[leads, notRead(rules) ?? TOLD]}
      below={<Below why={why} ask={ask} />}
    >
      {rules.data ? (
        <>
          {quiet ? <Hours key={`${quiet.from} ${quiet.to}`} quiet={quiet} off={off} onSet={(next) => send({ quietFrom: next.from, quietTo: next.to })} /> : null}
          {/* The same hour twice means that it is never quiet. */}
          <Switch label="Quiet hours" on={!!quiet} off={off} onTurn={(on) => send(on ? { quietFrom: NIGHT.from, quietTo: NIGHT.to } : { quietFrom: "00:00", quietTo: "00:00" })} />
        </>
      ) : null}
    </Line>
  )
}

/** A time counts when somebody leaves the field, and not with every number they type. */
function Hours({ quiet, off, onSet }: { quiet: NonNullable<Rules["quiet"]>; off: boolean; onSet: (quiet: NonNullable<Rules["quiet"]>) => void }) {
  const [now, setNow] = useState(quiet)
  const leave = (): void => {
    if (now.from && now.to && (now.from !== quiet.from || now.to !== quiet.to)) onSet(now)
  }
  return (
    <span className="set-hours">
      {(["from", "to"] as const).map((end) => (
        <label key={end}>
          <span>{end === "from" ? "from" : "to"}</span>
          <input className="field" type="time" value={now[end]} disabled={off} onChange={(event) => setNow({ ...now, [end]: event.target.value })} onBlur={leave} onKeyDown={(event) => event.key === "Enter" && leave()} />
        </label>
      ))}
    </span>
  )
}

const Below = ({ why, ask }: { why: ReturnType<typeof useWhy>; ask: ReturnType<typeof useAlerts>["ask"] }) => (
  <>
    {why ? <Wrong {...why} /> : null}
    {ask ? <NeedsYes ask={ask} /> : null}
  </>
)
