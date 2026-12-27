// Writing an automation: what to do, when it begins, and how far it may go. What was said in one sentence stands here as it was
// understood, and only what stands here is sent.

import { useState } from "react"
import { Schedule } from "../every/Moment"
import { useTrial } from "../every/trial"
import type { ChangeName } from "../calls"
import { useAround } from "../settings/around"
import { useStore } from "../store"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Choices, Segments } from "../ui/Choices"
import { Fold } from "../ui/Facts"
import { Field } from "../ui/Field"
import { Window } from "../ui/Window"
import { SAY } from "../words"
import { After } from "./After"
import { automation, making, type Draft } from "./asked"
import { Text } from "./Text"
import { useDo } from "./use"
import { HAPPENS, nameFor, oftenEnough, sayTrigger, zoneHere, type Understood } from "./when"

/** What one run may cost until somebody says something else. */
const USD = "2"

export const drafted = ({ cron, event, what }: Understood): Draft => ({ id: null, version: null, name: "", what, starts: event ? "event" : "time", cron: cron ?? "", event, usdPerRun: USD, runsPerDay: "" })

export function Making() {
  const draft = useStore(making, (all) => all)
  return draft ? <Form key={`${draft.id} ${draft.said}`} draft={draft} /> : null
}
const close = (): void => making.set(null)
const amount = (text: string): number => Number(text.trim().replace(",", "."))

function Form({ draft }: { draft: Draft }) {
  const { project } = useAround()
  const create = useDo("automations.create", project?.id)
  const change = useDo("automations.change", project?.id)
  const does = draft.id ? change : create
  const [now, setNow] = useState(draft)
  const set = (more: Partial<Draft>): void => setNow((before) => ({ ...before, ...more }))
  const cron = now.starts === "time" ? now.cron : ""
  const name = now.name.trim() || nameFor(now.what)
  const runs = now.runsPerDay.trim() ? amount(now.runsPerDay) : oftenEnough(cron || null)
  const usd = amount(now.usdPerRun)
  const wrongRuns = Number.isInteger(runs) && runs >= 1 && runs <= 1000 ? undefined : "Write a whole number from 1 to 1000."
  const wrongUsd = now.usdPerRun.trim() && Number.isFinite(usd) && usd > 0 ? undefined : "Write an amount above 0."
  const when = now.starts === "time" ? (cron ? { cron, zone: zoneHere() } : null) : now.event ? { event: now.event as "signal" } : null
  const fields = when && now.what.trim() && !wrongRuns && !wrongUsd ? { name, what: now.what.trim(), ...when, usdPerRun: usd, runsPerDay: runs } : null
  const off = !now.what.trim() ? "Write what should happen." : !when ? "Choose when it starts." : (wrongRuns ?? wrongUsd)
  const tried = useTrial(does.drawn ? ("automations.create" as unknown as ChangeName) : null, fields && !draft.id && project ? { project: project.id, ...fields } : null, null)
  const trial = tried.is === "there" ? tried.trial : null
  const trigger = now.starts === "time" ? { type: "schedule", cron, zone: zoneHere() } : { type: "event", event: now.event }

  const send = async (): Promise<void> => {
    if (!fields || !project) return
    const at = { project: project.id, ...fields }
    const end = draft.id ? await change.send({ ...at, automation: draft.id }, { if: draft.version, says: "your change" }) : await create.send(at, { says: "the automation" })
    if (end.is !== "done") return
    draft.done?.()
    say(draft.id ? "Saved" : `${sayTrigger(end.data.trigger)}: ${end.data.name}`)
    close()
    if (draft.id) automation.set(end.data.id)
  }
  return (
    <Window
      open
      onClose={close}
      title={draft.id ? "Change what starts by itself" : "Something that starts by itself"}
      foot={
        <Buttons>
          <Button kind="main" busy={does.busy} off={off ?? (trial && !trial.possible ? "The factory says this cannot be done." : does.off)} onPress={() => void send()}>
            {draft.id ? "Keep it like this…" : "Let it start by itself…"}
          </Button>
          <Button onPress={close}>{SAY.neverMind}</Button>
        </Buttons>
      }
    >
      <div className="connect-form">
        {now.said ? <p className="connect-says">{when ? "This is how we understood it. Change what is not right." : "We did not find when it should start. Choose it here."}</p> : null}
        <Text label="What should happen" value={now.what} onChange={(what) => set({ what })} example="Tell me what customers asked for this week." first={!now.what} />
        <div className="connect-when">
          <span className="field-name">When it starts</span>
          <Segments label="What starts it" of={[{ id: "time", name: "At a time" }, { id: "event", name: "When something happens" }]} value={now.starts} onChoose={(starts) => set({ starts })} />
          {now.starts === "time" ? <Schedule label="How often" value={now.cron || undefined} onChange={(to) => set({ cron: to ?? "" })} wrong={false} /> : <Choices label="What has to happen" of={HAPPENS.map(({ id, name: title, says }) => ({ id, title, says }))} value={now.event} onChoose={(event) => set({ event })} />}
        </div>
        {fields ? (
          <p className="connect-sum" role="status">
            <b>{sayTrigger(trigger)}</b> it does this. It never begins twice at once, and after three failures it rests until you look at it.
          </p>
        ) : null}
        {trial && (trial.would.length || trial.problem) ? <ul className="connect-list">{(trial.possible ? trial.would : [trial.problem?.detail || trial.would[0] || "This cannot be done."]).map((each) => <li key={each}>{each}</li>)}</ul> : null}
        <Fold>
          <div className="connect-form">
            <Field label="Its name" value={now.name} onChange={(to) => set({ name: to })} example={name || "Its first words"} />
            <Field label="At most so often in a day" value={now.runsPerDay} onChange={(to) => set({ runsPerDay: to })} example={String(oftenEnough(cron || null))} wrong={now.runsPerDay.trim() ? wrongRuns : undefined} />
            <Field label="At most for one time, in dollars" value={now.usdPerRun} onChange={(to) => set({ usdPerRun: to })} says="What is more expensive is stopped, and you are told." wrong={wrongUsd} />
          </div>
        </Fold>
        <After of={does} still={draft.id ? "It stays as it was." : "Nothing starts by itself."} />
      </div>
    </Window>
  )
}
