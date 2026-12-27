// The room of the first start: the steps above, one thing to do, and the two ways on below it.

import { useEffect, useRef, type ReactNode } from "react"
import { useName } from "../ask/name"
import { useCalls, useStatus, wordsOf, type Problem, type Said } from "../calls"
import { Button } from "../ui/Button"
import { StateMark } from "../ui/StateMark"
import type { Step } from "./begun"

const STEPS: readonly (readonly [Exclude<Step, "welcome">, string])[] = [
  ["models", "Your models"],
  ["project", "Your project"],
  ["team", "Your team"],
  ["wish", "Your first wish"],
]

/** Where somebody is on the way. It is only to be read: a step begins when the one before it is done. */
export function Steps({ at }: { at: Exclude<Step, "welcome"> }) {
  const now = STEPS.findIndex(([id]) => id === at)
  return (
    <ol className="start-steps" aria-label="Steps">
      {STEPS.map(([id, name], i) => (
        <li key={id} data-is={i < now ? "done" : i === now ? "now" : undefined} aria-current={i === now ? "step" : undefined}>
          <StateMark of={i < now ? "done" : i === now ? "in_progress" : "todo"} quiet />
          <span>
            {name}
            {i < now ? <span className="sr-only">, done</span> : null}
          </span>
        </li>
      ))}
    </ol>
  )
}

type Props = {
  at: Exclude<Step, "welcome">
  title: string
  says: ReactNode
  children?: ReactNode
  back?: { name?: string; go: () => void }
  /** The one thing that leads on. `off` says what is missing. */
  on?: { name: string; go: () => void; off?: string; busy?: boolean }
  /** Beside the way on: "Later. Show me the app". */
  aside?: ReactNode
}

export function Shape({ at, title, says, children, back, on, aside }: Props) {
  const head = useRef<HTMLHeadingElement | null>(null)
  // A new step is a new page: whoever hears it hears its title, and it begins at the top.
  useEffect(() => {
    head.current?.focus({ preventScroll: true })
    head.current?.closest(".start")?.scrollTo?.({ top: 0 })
  }, [at, title])
  return (
    <>
      <Steps at={at} />
      <h1 ref={head} tabIndex={-1}>
        {title}
      </h1>
      <p className="start-says">{says}</p>
      {children}
      <Away />
      {back || on || aside ? (
        <div className="start-end">
          {back ? (
            <Button kind="bare" onPress={back.go}>
              {back.name ?? "Back"}
            </Button>
          ) : null}
          <span className="start-on">
            {aside}
            {on ? (
              <Button kind="main" onPress={on.go} off={on.off} busy={on.busy}>
                {on.name}
              </Button>
            ) : null}
          </span>
        </div>
      ) : null}
    </>
  )
}

/** The line broke. It is said on every step, because every step needs the factory. */
export function Away() {
  const calls = useCalls()
  const name = useName()
  if (useStatus().is !== "away") return null
  return <Wrong what={`${name === "This factory" ? "The factory" : name} does not answer.`} now="What you chose is kept, and we try again by ourselves." act={<Button onPress={calls.tryNow}>Try it now</Button>} />
}

/** Why one of several things that belong together could not be read. */
export const whyNot = (...all: readonly { is: string; why?: Problem }[]): Problem | null => all.find(({ is }) => is === "failed")?.why ?? null

/** What to say about a change that was not done. Null as long as nothing went wrong. */
export function useWhy(now: { is: string; why?: Problem }): Said | null {
  const name = useName()
  return (now.is === "no" || now.is === "lost") && now.why ? wordsOf(now.why, name) : null
}

/** What went wrong with something that was pressed, above the buttons. */
export function Wrong({ what, now = "", act }: { what: string; now?: string; act?: ReactNode }) {
  return (
    <div className="start-wrong" role="alert">
      <StateMark of="stuck" quiet />
      <p>
        <b>{what}</b> {now}
      </p>
      {act}
    </div>
  )
}

/** Something that goes on by itself for a moment. */
export function Goes({ children }: { children: ReactNode }) {
  return (
    <p className="start-goes" role="status">
      <StateMark of="working" quiet />
      <span>{children}</span>
    </p>
  )
}
