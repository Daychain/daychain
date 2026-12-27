import { IconDots } from "@tabler/icons-react"
import { useState, type ReactNode } from "react"
import type { Id } from "@protocol"
import { useName } from "../ask/name"
import { wordsOf } from "../calls"
import type { Going } from "../calls/index"
import { useOpen } from "../place"
import { say } from "../ui"
import { Button } from "../ui/Button"
import { Field } from "../ui/Field"
import { Icon } from "../ui/Icon"
import { MenuButton, type MenuItem } from "../ui/Menu"
import { Window } from "../ui/Window"
import { SAY } from "../words"
import { Outcome } from "./Reading"
import { leftAlone } from "./steps"
import { useDoing } from "./use"
import { pointsSaid, stateOf, type Agent, type Planned, type Task } from "./words"

type Props = {
  project: Id
  task: Task
  /** Who is at it now. */
  busy: Agent | undefined
  steps: readonly Planned[]
  tasks: readonly Task[]
  /** The ids of the points, in their order. */
  points: readonly { id: string }[]
  /** It is open already, so the menu does not offer it. */
  here?: boolean
}

const LAST = 100_000

/** What can be done with a piece of the plan, as a menu with the windows that follow from it. */
export function TaskMenu({ project, task, busy, steps, tasks, points, here = false }: Props) {
  const open = useOpen()
  const factory = useName()
  const move = useDoing("tasks.move", project)
  const retry = useDoing("tasks.retry", project)
  const cancel = useDoing("tasks.cancel", project)
  const stop = useDoing("agents.stop", project)
  const [asked, setAsked] = useState<"again" | "out" | "stop" | null>(null)
  const state = stateOf(task)
  const over = state === "done" || state === "canceled"
  const waits = !busy && (state === "todo" || state === "blocked")

  const told = (sent: Going<unknown>, done: string) => {
    if (sent.is === "done") say(done)
    else if (sent.is === "no" || sent.is === "lost") {
      const { what, now } = wordsOf(sent.why, factory)
      say([what, now].filter(Boolean).join(" "))
    }
  }
  // It says only that it was kept: where it stands now is told by the plan, because another one can have been put first before it.
  const put = async (position: number) => told(await move.send({ project, task: task.id, position }, { says: "the new order" }), `“${task.title}” has a new place in the plan.`)

  const items: MenuItem[] = []
  if (!here) items.push({ id: "open", label: "Open it", onSelect: () => open(`goal-task:${task.id}`, { ws: project, beside: true }) })
  if (waits && move.drawn) {
    items.push({ id: "first", label: "Do it first", says: "Before everything else that waits", disabled: !!move.off, title: move.off, onSelect: () => void put(0) })
    items.push({ id: "last", label: "Do it last", disabled: !!move.off, title: move.off, onSelect: () => void put(LAST) })
  }
  // One that somebody is at, or that was never begun, has nothing to try again. One that waits for an answer goes on after it.
  if (!over && !busy && !task.waiting && retry.drawn && (task.tries > 0 || state === "stuck")) items.push({ id: "again", label: "Try it again…", says: "With fresh tries, and with what you say", disabled: !!retry.off, title: retry.off, onSelect: () => setAsked("again") })
  if (busy?.attempt != null && stop.drawn) items.push({ id: "stop", label: `Stop ${busy.name} here…`, divided: items.length > 0, disabled: !!stop.off, title: stop.off, onSelect: () => setAsked("stop") })
  if (!over && cancel.drawn) items.push({ id: "out", label: "Leave it out…", divided: !busy, disabled: !!cancel.off, title: cancel.off, onSelect: () => setAsked("out") })
  if (!items.length) return null

  const alone = leftAlone(task.id, steps, tasks).map((id) => points.findIndex((point) => point.id === id) + 1).filter(Boolean)
  const close = () => setAsked(null)
  return (
    <>
      <MenuButton label={`What you can do with “${task.title}”`} items={items}>
        <Icon of={IconDots} />
      </MenuButton>
      <Say
        open={asked === "again"}
        title={`Try “${task.title}” again?`}
        asks="What should be different this time? You can leave it empty."
        reader="Whoever takes it reads this first."
        yes="Try it again"
        doing={retry}
        send={(note) => retry.send({ project, task: task.id, ...note }, { says: "your wish to try it again" })}
        done={(sent) => told(sent, `“${task.title}” is tried again.`)}
        onClose={close}
      >
        <p>It gets fresh tries. What was made so far stays on the record.</p>
      </Say>
      <Say
        open={asked === "out"}
        title={`Leave “${task.title}” out?`}
        asks="Why? You can leave it empty."
        reader="Everybody in this goal can read it."
        yes="Leave it out"
        doing={cancel}
        send={(note) => cancel.send({ project, task: task.id, ...note }, { says: "your answer" })}
        done={(sent) => told(sent, `“${task.title}” is left out.`)}
        onClose={close}
      >
        <p>What was made for it so far is not used. It does not come back by itself.</p>
        {alone.length ? <p>Then nobody makes {pointsSaid(alone)} of what you agreed with.</p> : null}
      </Say>
      {busy?.attempt != null ? (
        <Say
          open={asked === "stop"}
          title={`Stop ${busy.name}?`}
          asks="What should be different? You can leave it empty."
          reader="Whoever goes on reads it."
          yes={`Stop ${busy.name}`}
          doing={stop}
          send={(note) => stop.send({ project, attempt: busy.attempt!, ...note }, { says: "your wish to stop" })}
          done={(sent) => told(sent, `${busy.name} was stopped.`)}
          onClose={close}
        >
          <p>This try ends now, and what was not finished is lost. The task stays in the plan, and somebody begins with it again.</p>
        </Say>
      ) : null}
    </>
  )
}

type SayProps = {
  open: boolean
  title: string
  asks: string
  reader: string
  yes: string
  doing: { now: Going<unknown>; busy: boolean; off?: string | undefined }
  send: (note: { note?: string }) => Promise<Going<unknown>>
  done: (sent: Going<unknown>) => void
  onClose: () => void
  children: ReactNode
}

/** A window before something that cannot simply be taken back: what it means, a few words along, and one button. */
export function Say({ open, title, asks, reader, yes, doing, send, done, onClose, children }: SayProps) {
  const [text, setText] = useState("")
  const go = async () => {
    const note = text.trim()
    const sent = await send(note ? { note } : {})
    if (sent.is !== "done") return
    setText("")
    onClose()
    done(sent)
  }
  return (
    <Window
      open={open}
      onClose={onClose}
      title={title}
      foot={
        <div className="buttons">
          <Button kind="main" onPress={() => void go()} busy={doing.busy} off={doing.off}>
            {yes}
          </Button>
          <Button kind="bare" onPress={onClose}>
            {SAY.neverMind}
          </Button>
        </div>
      }
    >
      <div className="goal-say">
        {children}
        <Field label={asks} says={reader} value={text} onChange={setText} onEnter={() => void go()} />
        <Outcome of={doing.now} says="this" />
      </div>
    </Window>
  )
}
