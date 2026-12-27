// What became of it: on its way, waiting for a yes, going on by itself, done with its answer, or not done and why.

import { IconRotate } from "@tabler/icons-react"
import type { ReactNode } from "react"
import { factsOf } from "../ask/Request"
import { whoAsked } from "../ask/words"
import { detailsOf, fateOf, useRead, wordsOf, type Ask, type Job, type Problem } from "../calls"
import { copy } from "../actions"
import { useWayToYes } from "../native/way"
import { useSeat } from "../shell/seat"
import { Button, Buttons } from "../ui/Button"
import { Facts } from "../ui/Facts"
import { StateMark } from "../ui/StateMark"
import type { State } from "../states"
import { SAY } from "../words"
import { Answer } from "./Answer"
import { areaOf, operation, type Name } from "./book"
import type { Now } from "./doing"
import { backOf, pressOf } from "./sentences"
import type { Trial } from "./trial"
import { at, type Values } from "./things"

type Props = {
  name: Name
  now: Now
  /** What was said beforehand would happen. */
  trial: Trial | null
  /** What was sent. */
  input: Values
  more: (() => void) | null
  moreWhy: Problem | null
  onAgain: () => void
  onOpen: (name: Name, filled?: Values) => void
}

function Told({ mark, title, children }: { mark: State; title: string; children?: ReactNode }) {
  return (
    <div className="every-told" role="status">
      <StateMark of={mark} quiet />
      <div>
        <h3>{title}</h3>
        {children}
      </div>
    </div>
  )
}

/**
 * Fields of the operation that takes it back, as far as this one knows them. What was just made is what it is about there. Its
 * id only goes where that kind of thing belongs: the id of an invitation is not the id of the person.
 */
export function carried(back: Name, input: Values, data: unknown): Values {
  const kind = areaOf(back).replace(/s$/, "")
  const made = operation(back).command.args.flatMap((field) => {
    const value = at(data, field) ?? (field === kind || field === "id" ? at(data, "id") : undefined)
    return input[field] === undefined && typeof value === "string" ? [[field, value]] : []
  })
  return { ...input, ...Object.fromEntries(made) }
}

export function Result({ name, now, trial, input, more, moreWhy, onAgain, onOpen }: Props) {
  const { name: factory } = useSeat()
  const back = backOf(name)
  switch (now.is) {
    case "idle":
      return null
    case "sending":
      return <Told mark="working" title="On its way" />
    case "unsure": {
      const fate = fateOf({ says: `"${pressOf(name)}"`, is: "looking" })
      return (
        <Told mark="working" title={fate.what}>
          <p>{fate.now}</p>
        </Told>
      )
    }
    case "asks":
      return <Waiting ask={now.ask} />
    case "works":
      return <Working job={now.job} onOpen={onOpen} />
    case "no":
    case "lost": {
      const why = wordsOf(now.why, factory)
      return (
        <>
          <Told mark={now.is === "lost" ? "stuck" : "wrong"} title={now.is === "lost" ? why.what : "This was not done"}>
            {now.is === "lost" ? <p>{why.now}</p> : <p>{`${why.what} ${why.now}`.trim()}</p>}
          </Told>
          <Buttons>
            <Button kind={now.is === "no" ? "main" : "plain"} first onPress={onAgain}>
              Back to the form
            </Button>
            <Button kind="bare" onPress={() => void copy(detailsOf(now.why), "The details")}>
              {SAY.copyDetails}
            </Button>
          </Buttons>
        </>
      )
    }
    case "saved":
      return (
        <>
          <Told mark="done" title="The file is saved">
            <p>It is where your browser puts what you download.</p>
          </Told>
          <Buttons>
            <Button icon={IconRotate} first onPress={onAgain}>
              Do it again…
            </Button>
          </Buttons>
        </>
      )
    case "done":
      return (
        <>
          {trial ? (
            <Told mark="done" title="It is done">
              {trial.would.length ? <Would of={trial.would} /> : null}
            </Told>
          ) : null}
          <Answer
            name={name}
            data={now.data}
            more={
              more ? (
                <>
                  {moreWhy ? <p role="alert">The rest did not come. {wordsOf(moreWhy, factory).what}</p> : null}
                  <Button kind="link" onPress={more}>
                    {moreWhy ? "Try once more" : "Show more"}
                  </Button>
                </>
              ) : null
            }
          />
          <Buttons>
            <Button icon={IconRotate} first onPress={onAgain}>
              {trial ? "Do it again…" : "Look something else up"}
            </Button>
            {back.is === "by" ? (
              <Button kind="bare" onPress={() => onOpen(back.name, carried(back.name, input, now.data))}>
                Take it back…
              </Button>
            ) : null}
          </Buttons>
        </>
      )
  }
}

/** What would happen or did, in the sentences of the service. */
export function Would({ of }: { of: readonly string[] }) {
  return of.length === 1 ? (
    <p>{of[0]}</p>
  ) : (
    <ul className="every-would">
      {of.map((each, i) => (
        <li key={i}>{each}</li>
      ))}
    </ul>
  )
}

/** Nothing has happened yet: a person has to say yes, in the window that only a person can press in. */
function Waiting({ ask: first }: { ask: Ask }) {
  const ask = useRead("asks.get", { ask: first.id }).data ?? first
  const { button, more } = useWayToYes(ask)
  return (
    <>
      <Told mark="waiting" title="It waits for your yes">
        <p>Nothing has happened yet.{button ? " You say yes in a window of its own." : ""}</p>
      </Told>
      <Facts of={factsOf(ask, whoAsked(ask))} />
      {button ? <Buttons>{button}</Buttons> : null}
      {more}
    </>
  )
}

function Working({ job: first, onOpen }: { job: Job; onOpen: Props["onOpen"] }) {
  const job = useRead("jobs.get", { job: first.id }).data ?? first
  const part = typeof job.part === "number" ? Math.round(job.part * 100) : null
  return (
    <>
      <Told mark="working" title="It goes on by itself">
        <p>{job.says || "It has begun."} You can close this.</p>
        {part === null ? null : <progress className="every-part-done" max={100} value={part} aria-label="How far it is" />}
      </Told>
      <Buttons>
        <Button onPress={() => onOpen("jobs.stop", { job: job.id })}>Stop it…</Button>
      </Buttons>
    </>
  )
}
