// The page "Automations": work that begins by itself, at a time or when something happens. And the two doors to the outside that
// belong to it: reports that other services send here, and addresses that hear what happens here.

import { IconBolt, IconClock } from "@tabler/icons-react"
import { useState } from "react"
import { useNow } from "../format"
import { useTabDraft } from "../remember"
import { Entries } from "../settings/Entries"
import { useAround } from "../settings/around"
import { Read } from "../settings/Read"
import { Wrong } from "../start/Shape"
import type { ScreenProps } from "../tabs"
import { say } from "../ui"
import { Button } from "../ui/Button"
import { Switch } from "../ui/Choices"
import { Empty } from "../ui/Empty"
import { Field } from "../ui/Field"
import { Icon } from "../ui/Icon"
import { Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"
import { automation, making } from "./asked"
import { Automation } from "./Automation"
import { Hooks } from "./Hooks"
import { Inlets } from "./Inlets"
import { drafted, Making } from "./Making"
import { Room } from "./Room"
import { isThere, useAll, useDo, type Row as Of } from "./use"
import { inside, sayTrigger, triggerOf, understand, wordsIn } from "./when"

export type Auto = Of<"automations.list">
/** What can be set of one automation stands in its own sheet. */
const IN_SHEET = ["on", "limits.usdPerRun", "limits.runsPerDay"].map((each) => `automations/<automation>/${each}`)

export function Automations({ tabId }: ScreenProps) {
  return (
    <Room tabId={tabId} title="Automations" says="Work that starts by itself, at a time or when something happens.">
      <Inside tabId={tabId} />
    </Room>
  )
}

function Inside({ tabId }: { tabId: string }) {
  const { project } = useAround()
  const { can, list } = useAll("automations.list", project ? { project: project.id } : null, project?.id)
  const all = list.data?.items ?? []
  return (
    <>
      {isThere(can) && project ? (
        <>
          <Read of={list} what="The automations" holds="What begins by itself goes on as before.">
            {() =>
              all.length ? (
                <RowList label="Automations">
                  {all.map((each) => (
                    <Line key={each.id} of={each} />
                  ))}
                </RowList>
              ) : (
                <Empty title="Nothing starts by itself yet">Say below what should happen and when, in your own words. You see how it was understood before it counts.</Empty>
              )
            }
          </Read>
          <SayIt tabId={tabId} />
        </>
      ) : null}
      <Inlets />
      <Hooks />
      <Entries page="automations" without={IN_SHEET} />
      <Automation all={all} />
      <Making />
    </>
  )
}

/** Letting it rest and go on, in a row and in its sheet. */
export function useTurnAuto(of: Pick<Auto, "id" | "project">) {
  const pause = useDo("automations.pause", of.project)
  const resume = useDo("automations.resume", of.project)
  const at = { project: of.project, automation: of.id }
  return {
    drawn: pause.drawn && resume.drawn,
    busy: pause.busy || resume.busy,
    off: pause.off ?? resume.off,
    pause,
    resume,
    turn: (on: boolean): void =>
      void (on ? resume.send(at, { says: "letting it go on" }) : pause.send(at, { says: "letting it rest" })).then((end) => void (end.is === "done" && say(on ? "It begins by itself again" : "It does not begin by itself any more"))),
  }
}

export function sayNext(of: Auto, now: number): string {
  if (of.state === "failing") return "It failed three times in a row, so it rests until somebody looks at it"
  if (of.state === "paused") return "It rests"
  return of.next ? `Next: ${inside(of.next, now)}` : ""
}

function Line({ of }: { of: Auto }) {
  const now = useNow()
  const turn = useTurnAuto(of)
  const trouble = turn.pause.why ?? turn.resume.why
  const does = wordsIn(of.does) || of.name
  return (
    <>
      <Row
        lead={of.state === "failing" ? <StateMark of="stuck" /> : <Icon of={triggerOf(of.trigger)?.type === "event" ? IconBolt : IconClock} />}
        title={sayTrigger(of.trigger)}
        says={of.state === "failing" ? sayNext(of, now) : does}
        end={of.state === "active" && of.next ? <span className="connect-next">{sayNext(of, now)}</span> : undefined}
        onOpen={() => automation.set(of.id)}
        act={turn.drawn ? <Switch label={`${sayTrigger(of.trigger)}: ${of.name}`} on={of.state === "active"} off={turn.busy || turn.off !== undefined} onTurn={turn.turn} /> : undefined}
      />
      {trouble ? (
        <li>
          <Wrong what={`It stays as it was. ${trouble.what}`} now={trouble.now} />
        </li>
      ) : null}
    </>
  )
}

/** One sentence. What was understood is shown in the form, and only that one can be sent. */
function SayIt({ tabId }: { tabId: string }) {
  const { project } = useAround()
  const create = useDo("automations.create", project?.id)
  const [text, setText] = useTabDraft(`${tabId}/say`)
  const [empty, setEmpty] = useState(false)
  if (!create.drawn) return null
  // Enter asks for it a moment later: the window has a field that takes the focus, and the same key would write a new line there.
  const go = (): void => {
    if (!text.trim()) return setEmpty(true)
    // The words stay in the field until something came of them.
    making.set({ ...drafted(understand(text)), said: text.trim(), done: () => setText("") })
  }
  return (
    <Section title="Add one">
      <div className="connect-say">
        <Field label="Say what should happen, and when" bare value={text} onChange={(to) => (setEmpty(false), setText(to))} onEnter={() => setTimeout(go)} example="Say it: “Every Friday, tell me what customers asked for”" wrong={empty ? "Write what should happen, and when." : undefined} />
        <Button onPress={go} off={create.off}>
          Add…
        </Button>
      </div>
    </Section>
  )
}
