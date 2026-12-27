import { IconChevronRight } from "@tabler/icons-react"
import { useState, type ReactNode } from "react"
import { clock, dayLabel, useNow } from "../format"
import { stateOf } from "../goal/words"
import { Icon } from "../ui/Icon"
import { StateMark } from "../ui/StateMark"
import { Clock } from "./Clock"
import { useKnownFacts } from "./facts"
import type { Message } from "./outbox"
import { lineOf } from "./plain"
import type { Row } from "./rows"
import { STATES } from "../states"

// What is only one line in a room: the steps of the work, a task with its state, and a day on which nobody wrote.

type Is<K extends Row["is"]> = Extract<Row<ReactNode>, { is: K }>

/** "6 steps, 10:20 to 10:41", and what they were when it is opened. */
export function Steps({ of, more }: { of: readonly Message[]; /** Older ones come with the part before. */ more: boolean }) {
  const { tasks } = useKnownFacts()
  const [open, setOpen] = useState(false)
  const [first, last] = [of[0]!, of.at(-1)!]
  const [from, to] = [clock(first.at), clock(last.at)]
  const task = new Set(of.map(({ thread }) => thread)).size === 1 ? tasks.find(({ id }) => id === first.thread) : undefined
  return (
    <div className="lined">
      <button type="button" className="lined-go" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon of={IconChevronRight} size={14} />
        <span>
          {of.length === 1 ? lineOf(first.body, 120) : `${of.length} ${more ? "steps and more" : "steps"}`}
          {task ? <> on “{task.title}”</> : null}, {from === to ? from : `${from} to ${to}`}
        </span>
      </button>
      {open ? (
        <ol className="lined-inside">
          {of.map((step) => {
            const its = task ? undefined : tasks.find(({ id }) => id === step.thread)
            return (
              <li key={step.id}>
                <Clock at={step.at} />
                <span>
                  {lineOf(step.body, 300)}
                  {its ? <span className="lined-of"> “{its.title}”</span> : null}
                </span>
              </li>
            )
          })}
        </ol>
      ) : null}
    </div>
  )
}

/** A task is a thread of its goal. Here stands how it is, and how much was said about it. */
export function ThreadLine({ row, onOpen }: { row: Is<"thread">; onOpen: () => void }) {
  const { thread, task } = row
  const state = task && stateOf(task)
  return (
    <button type="button" className="lined-thread" onClick={onOpen}>
      {state ? <StateMark of={state} quiet /> : null}
      <b>{lineOf(task?.title ?? thread.title, 200)}</b>
      {state ? <span>{STATES[state].word}</span> : null}
      {thread.new ? <em>{thread.new} new</em> : <span>{thread.count === 1 ? "1 message" : `${thread.count} messages`}</span>}
      <Clock at={thread.last} />
    </button>
  )
}

/** "Monday 21 December · 84 steps · 3 talks". It opens at its place. */
export function QuietDay({ row, children }: { row: Is<"quiet">; children: () => ReactNode }) {
  const now = useNow()
  const [open, setOpen] = useState(false)
  const held = [row.steps ? `${row.steps === 1 ? "1 step" : `${row.steps} steps`}` : "", row.talks ? (row.talks === 1 ? "1 talk of colleagues" : `${row.talks} talks of colleagues`) : ""].filter(Boolean).join(" · ")
  return (
    <div className="lined lined-day">
      <button type="button" className="lined-go" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon of={IconChevronRight} size={14} />
        <span>
          <b>{dayLabel(row.at, now)}</b> {held}
          {row.part ? " and more" : ""}
        </span>
      </button>
      {open ? <div className="lined-day-inside">{children()}</div> : null}
    </div>
  )
}
