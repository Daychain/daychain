// What it may use, what it used, and where that went. This is the page with money on it.

import { useState } from "react"
import { useCalls, useCan, useRead } from "../calls"
import { useDoingSoon, useReadSoon } from "../change/soon"
import { openOperation } from "../every/open"
import { money, plural, useNow } from "../format"
import { saveAs } from "../native"
import { usePick } from "../remember"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Segments } from "../ui/Choices"
import { Icon } from "../ui/Icon"
import { MenuButton } from "../ui/Menu"
import { PageHead, Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { IconChevronDown } from "@tabler/icons-react"
import { crewOf } from "../start/crew"
import { useAround } from "./around"
import { Entries } from "./Entries"
import { Read } from "./Read"

export function Limits() {
  const { project } = useAround()
  return (
    <>
      <PageHead title="Limits and use" says="You see money here and nowhere else. Work stops when a limit is reached, and goes on when you raise it or a new day begins." />
      {project ? (
        <>
          <Used project={project.id} />
          <Went project={project.id} />
        </>
      ) : null}
      <Entries page="money" title="Limits" first={["budgets.goalUsd", "budgets.taskUsd", "limits.slots"]} />
      <Person />
    </>
  )
}

const DAY = 86_400_000
const monthFrom = (now: number): number => {
  const day = new Date(now)
  return new Date(day.getFullYear(), day.getMonth(), 1).getTime()
}
const dayFrom = (now: number, back = 0): number => new Date(now - back * DAY).setHours(0, 0, 0, 0)

/** Today, and what is open now, against their limits. */
function Used({ project }: { project: string }) {
  const limits = useRead("limits.get", { project })
  return (
    <Read of={limits} what="What was used">
      {({ lines }) => {
        const day = lines.find((line) => line.of === "day")
        const goals = lines.filter((line) => line.of === "goal")
        const minutes = lines.find((line) => line.of.startsWith("minutes"))
        const most = Number(/(\d+) minutes/.exec(minutes?.who ?? "")?.[1])
        return (
          <div className="set-uses">
            {day ? <Use name="Today" used={day.used} most={day.usd} /> : null}
            {minutes && (minutes.used > 0 || Number.isFinite(most)) ? <Use name="Today, with models that have no price" used={minutes.used} most={Number.isFinite(most) ? most : null} minutes /> : null}
            {/* The number of the goal stands before its name, and says nothing to a person. */}
            {goals.map((goal, i) => (
              <Use key={i} name={(goal.who ?? "A goal").replace(/^[A-Z]+\d+\s+/, "")} used={goal.used} most={goal.usd} />
            ))}
          </div>
        )
      }}
    </Read>
  )
}

function Use({ name, used, most, minutes = false }: { name: string; used: number; most: number | null; minutes?: boolean }) {
  const say = (value: number): string => (minutes ? plural(Math.round(value), "minute", "minutes") : money(value))
  const part = most ? Math.min(1, used / most) : 0
  return (
    <div className="set-use">
      <span>
        <b>{name}</b>
        <span>{most === null ? `${say(used)}, without a limit` : `${say(used)} of ${say(most)}`}</span>
      </span>
      {most === null ? null : <meter min={0} max={1} high={0.8} optimum={0} value={part} aria-label={`${name}: ${Math.round(part * 100)} percent used`} />}
    </div>
  )
}

const SPANS = { month: "This month", week: "The last seven days", today: "Today", all: "Everything so far" } as const
type Span = keyof typeof SPANS
const WAYS = { goal: "Goals", role: "Colleagues", person: "People", model: "Models", day: "Days" } as const
type Way = keyof typeof WAYS
const isSpan = (value: unknown): value is Span => typeof value === "string" && Object.hasOwn(SPANS, value)
const isWay = (value: unknown): value is Way => typeof value === "string" && Object.hasOwn(WAYS, value)
const MANY = 8

function Went({ project }: { project: string }) {
  const now = useNow()
  const [span, setSpan] = usePick<Span>("settings/spent/span", "month", isSpan)
  const [way, setWay] = usePick<Way>("settings/spent/way", "goal", isWay)
  const [all, setAll] = useState(false)
  // Asked from the first moment of a day, so that the same question is not a new one with every minute.
  const from = { month: monthFrom(now), week: dayFrom(now, 6), today: dayFrom(now), all: undefined }[span]
  const input = { project, ...(from ? { from } : {}) }
  const mayGet = useCan("spending.get", project)
  const split = useReadSoon("spending.split", way === "goal" || way === "person" ? { ...input, by: way } : null, project)
  const canSplit = split !== null
  const by = !canSplit && (way === "goal" || way === "person") ? "role" : way
  const plain = useRead("spending.get", (mayGet === "yes" || mayGet === "away") && by !== "goal" && by !== "person" ? { ...input, by } : null)
  if (mayGet === "no" || mayGet === "role") return null
  const ways = (Object.keys(WAYS) as Way[]).filter((each) => canSplit || (each !== "goal" && each !== "person"))
  return (
    <Section
      title="Where it went"
      act={
        <MenuButton label={`From when: ${SPANS[span]}`} className="text-button" title="Another span of time" placement="bottom-end" items={(Object.keys(SPANS) as Span[]).map((id) => ({ id, label: SPANS[id], checked: id === span, onSelect: () => setSpan(id) }))}>
          {SPANS[span]} <Icon of={IconChevronDown} size={12} />
        </MenuButton>
      }
    >
      <div className="set-tools">
        <Segments label="By what" of={ways.map((id) => ({ id, name: WAYS[id] }))} value={by} onChoose={(next) => (setWay(next), setAll(false))} />
      </div>
      <Read of={by === "goal" || by === "person" ? split! : plain} what="Where it went">
        {(spend) => {
          const parts = [...spend.parts].sort((a, b) => (by === "day" ? b.by.localeCompare(a.by) : b.cost - a.cost))
          const shown = all ? parts : parts.slice(0, MANY)
          return (
            <>
              {parts.length ? (
                <RowList label={`Where it went, by ${WAYS[by].toLowerCase()}`}>
                  {shown.map((part, i) => (
                    <Row key={i} title={nameOf(by, part.by)} says={saysOf(part)} end={<b className="set-money">{money(part.cost)}</b>} />
                  ))}
                </RowList>
              ) : (
                <p className="set-news">{span === "all" ? "Nothing was used yet." : "Nothing was used in this time."}</p>
              )}
              {parts.length > shown.length ? (
                <Button kind="bare" onPress={() => setAll(true)}>{`Show all ${parts.length}`}</Button>
              ) : null}
              {spend.wasted > 0 ? <p className="set-news">{`${money(spend.wasted)} of it went into work that was sent back or lost.`}</p> : null}
              {spend.unpriced.sessions > 0 ? <p className="set-news">{`Not counted: ${plural(Math.round(spend.unpriced.minutes), "minute", "minutes")} of work with models that have no known price.`}</p> : null}
            </>
          )
        }}
      </Read>
      <Ahead project={project} />
      <Take input={input} project={project} />
    </Section>
  )
}
const nameOf = (by: Way, name: string): string => {
  if (by === "goal") return name.replace(/^[A-Z]+\d+\s+/, "") || name
  if (by === "role") return crewOf([{ name, about: "" }])[0]?.name ?? name
  return name.charAt(0).toUpperCase() + name.slice(1)
}
const saysOf = ({ attempts, accepted }: { attempts: number; accepted: number }): string => (attempts ? `${plural(attempts, "piece of work", "pieces of work")}, ${accepted === attempts ? "all" : accepted || "none"} taken over` : "")

/** What the open goals will probably need. Not drawn where the factory cannot say it. */
function Ahead({ project }: { project: string }) {
  const got = useReadSoon("spending.forecast", { project }, project)
  if (!got?.data) return null
  const { low, likely, high, from } = got.data
  if (!high) return null
  return <p className="set-news">{`The open goals will probably need ${money(likely)} more, between ${money(low)} and ${money(high)}.${from ? ` This is worked out from ${plural(from, "finished task", "finished tasks")}.` : " No task was finished yet, so this is only a guess from the limits."}`}</p>
}

function Take({ input, project }: { input: { project: string; from?: number }; project: string }) {
  const calls = useCalls()
  const can = useCan("spending.export", project)
  const [busy, setBusy] = useState(false)
  if (can !== "yes") return null
  const go = async (): Promise<void> => {
    setBusy(true)
    const answer = await calls.file("spending.export", input)
    setBusy(false)
    if (answer.got !== "file") return say("The file could not be made. Try it again in a moment.")
    const name = await saveAs("What it cost.csv", await answer.file.text()).catch(() => null)
    if (name) say(`Kept as ${name}.`)
  }
  return (
    <Buttons>
      <Button busy={busy} onPress={() => void go()}>
        Keep it as a table
      </Button>
    </Buttons>
  )
}

/** A limit for one person. The factory cannot say which ones there are, so this only leads to where one is set. */
function Person() {
  const give = useDoingSoon("limits.give")
  if (!give.drawn) return null
  return (
    <Buttons>
      <Button off={give.off} onPress={() => openOperation("limits.give")}>
        A limit for one person…
      </Button>
    </Buttons>
  )
}
