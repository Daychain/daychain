// A look inside what is chosen in the box, before anything is opened. It is fetched when the box opens for the first time,
// and it reads what the thing itself reads: what was looked at here is there at once when it is opened.

import type { ReactNode } from "react"
import { lineOf } from "../ask/line"
import { agreementIn, whyYours } from "../ask/classes"
import { useRead } from "../calls"
import { useGoalNow } from "../goal/use"
import { doing, namesOf } from "../goal/words"
import { markOf, type Work } from "../goals"
import { FactoryContext } from "../here"
import { STATES } from "../states"
import { splitTab } from "../tabs"
import { AgentFace } from "../ui/Faces"
import { StateMark } from "../ui/StateMark"
import { saysOfGoal } from "../work/entries"
import type { Entry } from "./search"

export function Inside({ entry }: { entry: Entry }) {
  const { open } = entry
  const inside = entry.kind === "goal" && open?.ws ? <Goal project={open.ws} goal={splitTab(open.id).arg} title={entry.name} /> : <Short entry={entry} />
  return (
    <aside className="inside" aria-live="polite">
      {open ? <FactoryContext value={open.factory}>{inside}</FactoryContext> : inside}
    </aside>
  )
}

/** A goal: what happens in it, and how each promise stands. */
function Goal({ project, goal, title }: { project: string; goal: string; title: string }) {
  const { goal: read, points, agents, known } = useGoalNow(project, goal)
  if (!read.data) return <Words title={title} />
  // Only this goal is looked at, and nothing is said about where it is: the row beside it does that.
  const work = { project: { id: project, name: "" }, goal: read.data.goal, tasks: read.data.tasks, agents, picture: read.data } as unknown as Work
  return (
    <Words title={read.data.goal.title} says={saysOfGoal(work)}>
      {known && points.length ? (
        <ul className="inside-points">
          {points.map((point) => (
            <li key={point.id}>
              <StateMark of={point.state} />
              <span>{point.title}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p>{STATES[markOf(work)].word}</p>
      )}
    </Words>
  )
}

function Short({ entry }: { entry: Entry }) {
  const { thing, kind, name, note, where, hint } = entry
  if (thing) {
    const { title, says } = lineOf(thing)
    // The question that comes with a list is written for a terminal. Here the list itself is shown, as on its card.
    if (thing.kind === "question" && thing.question.about?.kind === "goal" && agreementIn(thing.question)) return <Goal project={thing.question.project} goal={thing.question.about.id} title={title} />
    return thing.kind === "question" ? (
      <Words title={title} says={thing.question.body}>
        <p className="inside-quiet">{whyYours(thing.question) || says}</p>
      </Words>
    ) : (
      <Words title={title} says={says} />
    )
  }
  if (kind === "agent") return <Colleague entry={entry} />
  return (
    <Words title={name} says={note}>
      {hint ? <kbd className="kbd">{hint}</kbd> : null}
      {entry.state && kind !== "workstream" ? <p>{STATES[entry.state].word}</p> : null}
      {where ? <p className="inside-quiet">{where}</p> : null}
    </Words>
  )
}

function Colleague({ entry }: { entry: Entry }) {
  const { ws, id } = entry.open!
  const place = splitTab(id).arg
  const { data } = useRead("agents.list", ws ? { project: ws, limit: 200 } : null)
  const now = data?.items.find((agent) => agent.id === place)
  const task = useRead("tasks.get", ws && now?.task ? { project: ws, task: now.task } : null).data?.task
  return (
    <>
      <div className="inside-who">
        <AgentFace id={place} name={entry.name} state={entry.state} size="l" quiet />
        <div>
          <h3>{entry.name}</h3>
          <p>{entry.note}</p>
        </div>
      </div>
      <p>{(now && (!now.task || task) && doing(now, namesOf({ contract: null, tasks: task ? [task] : [] }))) || (entry.state ? STATES[entry.state].word : "")}</p>
    </>
  )
}

function Words({ title, says, children }: { title: string; says?: string; children?: ReactNode }) {
  return (
    <>
      <h3>{title}</h3>
      {says ? <p>{says}</p> : null}
      {children}
    </>
  )
}
