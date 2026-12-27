// Where the product runs for its customers: on which computer, under which addresses, with which settings, what it may do
// without anybody being asked, and how it is taken off the network again.

import { useState } from "react"
import { isThere } from "../connect/use"
import { useCanSoon } from "../change/soon"
import { useNow } from "../format"
import { Line, Lines } from "../settings/Line"
import { say } from "../ui"
import { Button } from "../ui/Button"
import { Facts, Fold } from "../ui/Facts"
import { Field } from "../ui/Field"
import { Section } from "../ui/Page"
import { StateWord } from "../ui/StateMark"
import { Addresses } from "./Addresses"
import { Alone } from "./Alone"
import { PlaceChange } from "./PlaceChange"
import { PlaceSetup } from "./PlaceSetup"
import type { Live } from "./ProductTab"
import { useAct } from "./read"
import { Sure } from "./Sure"
import { memoryOf, moment, PLACE, placeName, whereRuns, type LivePlace } from "./words"

export function WhereItRuns({ of: { project, places }, place }: { of: Live; place: LivePlace }) {
  const now = useNow()
  const change = useAct("places.change", project)
  const create = isThere(useCanSoon("places.create", project))
  const [changes, setChanges] = useState(false)
  const [another, setAnother] = useState(false)
  const own = Object.entries(place.settings)
  const { mark, word } = PLACE[place.state]
  return (
    <>
      <Section
        title={placeName(place)}
        act={
          change.drawn ? (
            <Button kind="bare" off={change.off} onPress={() => setChanges(true)}>
              Change…
            </Button>
          ) : null
        }
      >
        <Facts
          of={[
            ["How it is", <StateWord key="is" of={mark} says={word} />],
            ["Runs on", whereRuns(place)],
            ...(place.release ? ([["Has", `Version ${place.release}${place.since ? `, since ${moment(place.since, now)}` : ""}`]] as const) : []),
            ["May use", `${memoryOf(place.memoryMb)} of memory, and ${memoryOf(place.diskMb)} of disk for its data`],
            ["Settings", own.length ? own.map(([name]) => name).join(", ") : "None of its own"],
          ]}
        />
        {own.length ? (
          <Fold name="What they are set to">
            <Facts of={own.map(([name, value]) => [name, <bdi key={name}>{value}</bdi>])} />
          </Fold>
        ) : null}
      </Section>
      <Addresses project={project} place={place} />
      <Alone project={project} place={place} />
      <Off project={project} place={place} />
      {create ? (
        <Section title="Another place">
          <Lines label="Another place">
            <Line title="A place of its own to try things" says="The same product with other data. Your customers do not see it.">
              <Button onPress={() => setAnother(true)}>Make one…</Button>
            </Line>
          </Lines>
        </Section>
      ) : null}
      <PlaceChange project={project} place={place} change={change} open={changes} onClose={() => setChanges(false)} />
      <PlaceSetup project={project} taken={places.map(({ id }) => id)} open={another} onClose={() => setAnother(false)} />
    </>
  )
}

/** Taking it off the network for a while, and for good. */
function Off({ project, place }: { project: string; place: LivePlace }) {
  const stop = useAct("places.stop", project)
  const start = useAct("places.start", project)
  const close = useAct("places.remove", project)
  const [asked, setAsked] = useState<"stop" | "start" | "close" | null>(null)
  const [name, setName] = useState("")
  const stopped = place.state === "stopped"
  const customers = place.kind === "live"
  if (!stop.drawn && !start.drawn && !close.drawn) return null
  const shut = (): void => setAsked(null)
  return (
    <Section title="Taking it off the network">
      <Lines label="Taking it off the network">
        {stopped && start.drawn ? (
          <Line title="It is off the network" says={customers ? "Your customers see a page that says so. Its data is kept." : "Its data is kept."}>
            <Button off={start.off} onPress={() => setAsked("start")}>
              Let it run again…
            </Button>
          </Line>
        ) : stop.drawn && place.release ? (
          <Line title="For a while" says={customers ? "Your customers get a page that says so. Its data is kept, and you can let it run again." : "Its data is kept, and you can let it run again."}>
            <Button off={stop.off} onPress={() => setAsked("stop")}>
              Take it off…
            </Button>
          </Line>
        ) : null}
        {close.drawn ? (
          <Line title="For good" says="The place is closed. A copy of its data is made first and kept for 30 days.">
            <Button off={close.off} onPress={() => (setName(""), setAsked("close"))}>
              Close it for good…
            </Button>
          </Line>
        ) : null}
      </Lines>
      <Sure open={asked === "stop"} onClose={shut} title={customers ? "Take your product off the network?" : "Take it off the network?"} name="places.stop" input={{ project, place: place.id }} of={stop} yes="Take it off the network" says="taking it off the network" reason="Why, for the others" onDone={() => say("It is off the network")} />
      <Sure open={asked === "start"} onClose={shut} title="Let it run again?" name="places.start" input={{ project, place: place.id }} of={start} yes="Let it run again" says="letting it run again" onDone={() => say("It runs again")} />
      <Sure
        open={asked === "close"}
        onClose={shut}
        title="Close this place for good?"
        name="places.remove"
        input={{ project, place: place.id, name: place.id }}
        of={close}
        yes="Close it for good"
        says="closing the place"
        off={name.trim() === place.id ? undefined : `Write “${place.id}” first, so that it is not the wrong one.`}
        steps="The place is closed"
        onDone={() => say("The place is closed. The copy of its data is kept for 30 days.")}
      >
        <Field label={`Write “${place.id}” here, so that it is not the wrong one`} first value={name} onChange={setName} />
      </Sure>
    </Section>
  )
}
