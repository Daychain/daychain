// What a place may do without anybody being asked. Both are off until an owner turns them on, both ask for a yes when they
// are, and turning them off again asks nobody.

import { useState } from "react"
import { useNow } from "../format"
import { Line, Lines } from "../settings/Line"
import { Choices, Segments, Switch } from "../ui/Choices"
import { Section } from "../ui/Page"
import { Became } from "./Became"
import { useAct } from "./read"
import { Sure } from "./Sure"
import { moment, type LivePlace } from "./words"

const MINUTES = [
  { id: "10", name: "10 minutes" },
  { id: "30", name: "30 minutes" },
  { id: "120", name: "2 hours" },
  { id: "1440", name: "A day" },
] as const
type Minutes = (typeof MINUTES)[number]["id"]
/** "in the first 30 minutes" */
export const firstOf = (minutes: number): string => (minutes >= 1_440 ? "day" : minutes >= 120 && minutes % 60 === 0 ? `${minutes / 60} hours` : `${minutes} minutes`)

const DAY = 86_400_000
const UNTIL = [
  { id: "7", title: "For a week" },
  { id: "30", title: "For 30 days" },
  { id: "90", title: "For 90 days", says: "Longer is not possible. After that you are asked again." },
] as const

/** The switch for going back alone also stands beside the offer to go live. */
export function BackAlone({ project, place }: { project: string; place: LivePlace }) {
  const allow = useAct("places.allow_alone", project)
  const on = place.backMinutes !== null
  const set = (backMinutes: number | null): void => void allow.send({ project, place: place.id, backMinutes }, { says: "what it may do alone" })
  return (
    <Line title={on ? `Goes back by itself if it fails in the first ${firstOf(place.backMinutes!)}` : "Go back by itself if it fails in the first 30 minutes"} says={on ? "Only when nothing that customers entered would be lost." : "Off until you turn it on. It never does it when something that customers entered would be lost."} below={<Became of={allow.now} />}>
      {allow.drawn ? (
        <>
          {on ? <Segments<Minutes> label="How long after going live" of={MINUTES} value={(MINUTES.find(({ id }) => Number(id) === place.backMinutes)?.id ?? "") as Minutes} onChoose={(id) => set(Number(id))} /> : null}
          <Switch label="Go back by itself" on={on} off={allow.off !== undefined || allow.busy} onTurn={(to) => set(to ? 30 : null)} />
        </>
      ) : (
        <span className="product-quiet">{on ? "On" : "Off"}</span>
      )}
    </Line>
  )
}

export function Alone({ project, place }: { project: string; place: LivePlace }) {
  const now = useNow()
  const allow = useAct("places.allow_alone", project)
  const [asked, setAsked] = useState(false)
  const [days, setDays] = useState("30")
  /** Asked for from the same moment as long as the window is open: it is part of what the yes is about. */
  const [from, setFrom] = useState(0)
  const until = place.liveUntil !== null && place.liveUntil > now ? place.liveUntil : null
  if (place.kind !== "live") return null
  return (
    <Section title="What it may do without asking you">
      <Lines label="What it may do without asking you">
        <BackAlone project={project} place={place} />
        <Line
          title="Go live by itself"
          says={until ? `Until ${moment(until, now)}. A version that changes data, addresses, services or keys, or has something that is not proven, still asks you.` : "Off. Every version waits for your yes."}
          below={asked ? null : <Became of={allow.now} />}
        >
          {allow.drawn ? (
            <Switch
              label="Go live by itself"
              on={until !== null}
              off={allow.off !== undefined || allow.busy}
              onTurn={(to) => (to ? (setFrom(Date.now()), setAsked(true)) : void allow.send({ project, place: place.id, liveUntil: null }, { says: "what it may do alone" }))}
            />
          ) : (
            <span className="product-quiet">{until ? "On" : "Off"}</span>
          )}
        </Line>
      </Lines>
      <Sure open={asked} onClose={() => setAsked(false)} title="Let new versions go live by themselves?" name="places.allow_alone" input={{ project, place: place.id, liveUntil: from + Number(days) * DAY }} of={allow} yes="Allow it" says="what it may do alone">
        <p>A version that is wholly proven then goes to your customers without asking you. One that changes data, addresses, services, keys or protection still asks. The first one that goes back ends it.</p>
        <Choices label="How long" of={UNTIL} value={days} onChoose={setDays} />
      </Sure>
    </Section>
  )
}
