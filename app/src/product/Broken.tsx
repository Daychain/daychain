// What customers have does not work. It stands above everything else, says what still works, what we do and what a person can
// do, and going back is the only strong button. Nothing here guesses: what nobody knows is not said.

import { useState } from "react"
import { useCan } from "../calls"
import { useNow } from "../format"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { SAY } from "../words"
import { Became } from "./Became"
import { useDoes } from "./read"
import type { Back } from "./GoBack"
import { losesData, moment, PLACE, type LivePlace, type Release } from "./words"

type Props = {
  project: string
  /** What the product is called, in front of what is wrong with it. */
  name: string
  place: LivePlace
  live: Release | null
  /** What was looked at since it is live. */
  lines: readonly string[]
  back: Back
  /** It is on the list already, so nobody has to report it once more. */
  reported: boolean
}

export function Broken({ project, name, place, live, lines, back, reported }: Props) {
  const now = useNow()
  const report = useDoes("signals.report", project)
  const can = useCan("signals.report", project) === "yes"
  const [waits, setWaits] = useState(false)
  const down = place.state === "down"
  const until = place.backMinutes !== null && live?.at && live.replaces && !losesData(live) ? live.at + place.backMinutes * 60_000 : 0
  const send = async (): Promise<void> => {
    const title = `${name} ${down ? "does not work for customers" : "is slow or shows errors to customers"}`.slice(0, 200)
    const end = await report.send({ project, kind: "fault", title, text: [place.says, ...lines].filter(Boolean).join("\n"), severity: down ? 3 : 2, ...(live ? { version: live.commit.slice(0, 7) } : {}) }, { says: "your report" })
    if (end.is === "done") say("It is on the list of improvements")
  }
  return (
    <section className="product-broken" role="alert" aria-label={`${name}: ${PLACE[place.state].word}`}>
      <h2>
        <bdi>{name}</bdi> {down ? "does not work for your customers" : "is slow, or shows errors to your customers"}
      </h2>
      {place.says ? <p dir="auto">{place.says}</p> : null}
      <dl>
        <dt>{SAY.stillWorks}</dt>
        <dd>
          {down ? "Everything else here: your goals and your team." : "It answers. Some customers wait long, or see an error."} {live?.replaces ? `Version ${live.replaces} is kept.` : ""}
        </dd>
        <dt>{SAY.weDo}</dt>
        <dd>{back.going ? `Customers get version ${back.to} again.` : until > now ? `We look whether it comes back. Until ${moment(until, now)} it may go back by itself.` : "We look whether it comes back. It does not go back by itself."}</dd>
        {back.going ? null : (
          <>
            <dt>{SAY.youCan}</dt>
            <dd>
              {back.to
                ? `Go back to version ${back.to}. ${live?.back ?? ""}`
                : live?.replaces
                  ? "Ask somebody of the team who may go back to the version before."
                  : "There is no version before it. Let your team repair it, or take it off the network until it works."}
            </dd>
          </>
        )}
      </dl>
      {waits && !back.going ? (
        <p className="product-quiet" role="status">
          You wait for the repair. You can still go back at any time.
        </p>
      ) : null}
      <Buttons>
        {back.to && !back.going ? (
          <Button kind="main" busy={back.busy} off={back.off} onPress={back.press}>
            Go back to version {back.to}…
          </Button>
        ) : null}
        {can && !reported ? (
          <Button busy={report.busy} off={report.off} onPress={() => void send()}>
            Let your team repair it
          </Button>
        ) : back.to && !waits && !back.going ? (
          <Button onPress={() => setWaits(true)}>Wait for the repair</Button>
        ) : null}
      </Buttons>
      <Became of={report.now} />
      {back.view}
    </section>
  )
}

