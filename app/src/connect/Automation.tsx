// One automation, from the right: when it begins, what it does, what became of it each time, and starting, resting and ending it.

import { useState } from "react"
import { useList, type Got, type Listed, type ListName } from "../calls"
import { useCanSoon } from "../change/soon"
import { money, plural, useNow } from "../format"
import { Read } from "../settings/Read"
import type { State } from "../states"
import { useStore } from "../store"
import { say, setQuestion } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Facts, Fold } from "../ui/Facts"
import { Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"
import { When } from "../ui/When"
import { After } from "./After"
import { automation, making } from "./asked"
import { sayNext, useTurnAuto, type Auto } from "./Automations"
import { Side } from "./Side"
import { isThere, useDo, type Row as Of } from "./use"
import { sayTrigger, triggerOf, wordsIn } from "./when"

type Run = Of<"automations.runs">
const PART = 25
const CAUSE: Record<Run["cause"], string> = { schedule: "At its time", "catch-up": "Later than planned, because the factory was off", event: "Because something happened", person: "Somebody started it", program: "An outside agent started it" }
const RAN: Record<Run["state"], { mark: State; says: string }> = { running: { mark: "working", says: "It is at it" }, done: { mark: "done", says: "Done" }, failed: { mark: "wrong", says: "It did not work" }, skipped: { mark: "todo", says: "Left out" } }

export function Automation({ all }: { all: readonly Auto[] }) {
  const open = useStore(automation, (id) => id)
  const shown = all.find(({ id }) => id === open) ?? null
  const [last, setLast] = useState<Auto | null>(shown)
  if (shown && shown !== last) setLast(shown)
  return shown ? <Sheet key={shown.id} of={shown} /> : <Side open={false} onClose={close} title={last?.name ?? "An automation"}>{null}</Side>
}
const close = (): void => automation.set(null)

function Sheet({ of }: { of: Auto }) {
  const now = useNow()
  const turn = useTurnAuto(of)
  const run = useDo("automations.run", of.project)
  const change = useDo("automations.change", of.project)
  const remove = useDo("automations.remove", of.project)
  const at = { project: of.project, automation: of.id }
  const on = of.state === "active"
  const it = triggerOf(of.trigger)
  const what = wordsIn(of.does)
  const edit = (): void => making.set({ id: of.id, version: of.version, name: of.name, what, starts: it?.type === "event" ? "event" : "time", cron: it?.type === "schedule" ? it.cron : "", event: it?.type === "event" ? it.event : null, usdPerRun: String(of.limits.usdPerRun), runsPerDay: String(of.limits.runsPerDay) })
  const end = (): void =>
    setQuestion({
      title: `Delete “${of.name}”?`,
      text: "It never starts by itself again. What it did stays written down.",
      yes: "Delete it",
      no: "Keep it",
      run: () =>
        void remove.send(at, { says: "deleting it" }).then((done) => {
          if (done.is !== "done") return
          say("It is deleted")
          close()
        }),
    })
  return (
    <Side
      open
      onClose={close}
      title={of.name}
      foot={
        run.drawn || change.drawn || turn.drawn || remove.drawn ? (
          <Buttons
            aside={
              remove.drawn ? (
                <Button kind="bare" busy={remove.busy} off={remove.off} onPress={end}>
                  Delete it…
                </Button>
              ) : undefined
            }
          >
            {turn.drawn ? (
              <Button busy={turn.busy} off={turn.off} onPress={() => turn.turn(!on)}>
                {on ? "Let it rest" : "Let it go on"}
              </Button>
            ) : null}
            {run.drawn ? (
              <Button kind="bare" busy={run.busy} off={run.off} onPress={() => void run.send(at, { says: "starting it" }).then((done) => void (done.is === "done" && say("It has begun")))}>
                Do it once now
              </Button>
            ) : null}
            {change.drawn ? (
              <Button kind="bare" off={change.off} onPress={edit}>
                Change it…
              </Button>
            ) : null}
          </Buttons>
        ) : undefined
      }
    >
      <div className="connect-one">
        <p className="connect-how" data-first tabIndex={-1}>
          <StateMark of={of.state === "failing" ? "stuck" : on ? "done" : "paused"} quiet />
          <span>
            <b>{on ? `${sayTrigger(of.trigger)}.` : `${sayNext(of, now)}.`}</b> {of.state === "failing" ? "Look below what went wrong, then let it go on." : !on ? "It does not start by itself until you let it go on." : ""}
          </span>
        </p>
        <After of={turn.pause} still="It goes on as before." />
        <After of={turn.resume} still="It still rests." />
        <After of={run} still="It was not started." />
        <After of={remove} still="It is still there." />
        <Facts
          of={[
            ["What it does", what || of.name],
            ...(on ? [] : [["Starts", sayTrigger(of.trigger)] as const]),
            ...(of.next && on ? [["Next time", <When key="next" at={of.next} withTime />] as const] : []),
            ["Set up by", of.by.name],
          ]}
        />
        <Runs of={of} />
        <Fold>
          <Facts of={[["At most in a day", plural(of.limits.runsPerDay, "time", "times")], ["At most for one time", money(of.limits.usdPerRun)], ...(it?.type === "schedule" ? [["As a line", `${it.cron}${it.zone ? `, ${it.zone}` : ""}`] as const] : [])]} />
        </Fold>
      </div>
    </Side>
  )
}

function Runs({ of }: { of: Auto }) {
  const can = isThere(useCanSoon("automations.runs", of.project))
  const [got, readMore] = useList("automations.runs" as ListName, (can ? { project: of.project, automation: of.id, limit: PART } : null) as never)
  if (!can) return null
  return (
    <Section title="What became of it">
      <Read of={got as unknown as Got<Listed<Run>>} what="What became of it" holds="It starts by itself as before.">
        {({ items, more }) =>
          items.length ? (
            <>
              <RowList label="What became of it">
                {items.map((run) => (
                  <Row key={run.id} lead={<StateMark of={RAN[run.state].mark} quiet />} title={run.note || RAN[run.state].says} says={[run.note ? RAN[run.state].says : "", CAUSE[run.cause]].filter(Boolean).join(". ")} end={<When at={run.at} withTime />} />
                ))}
              </RowList>
              {more ? (
                <div className="connect-more">
                  <Button onPress={readMore}>Show earlier ones too</Button>
                </div>
              ) : null}
            </>
          ) : (
            <p className="connect-says">It has not started yet.</p>
          )
        }
      </Read>
    </Section>
  )
}
