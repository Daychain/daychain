// The steps of long work, as they happen. The factory says one sentence at a time and keeps only the last, so what was said
// before is kept here for as long as the window lives.

import { useEffect, useReducer } from "react"
import { useStatus, type Job } from "../calls"
import { StateMark } from "../ui/StateMark"
import { When } from "../ui/When"
import { useJob } from "./read"

type Step = { says: string; at: number }
const heard = new Map<string, Step[]>()
const MOST = 40

/** Notes a sentence once. True: it is a new one. */
export function hear(job: string, says: string, at: number): boolean {
  const steps = heard.get(job) ?? []
  if (!says || steps.at(-1)?.says === says) return false
  heard.set(job, [...steps, { says, at }].slice(-MOST))
  return true
}
export const stepsOf = (job: string): readonly Step[] => heard.get(job) ?? NONE
const NONE: readonly Step[] = []

type Props = {
  job: Job
  title: string
  /** It cannot answer for a while in the middle of it, and nobody has to worry. */
  silent?: string
}

export function Steps({ job: first, title, silent }: Props) {
  const got = useJob(first.id)
  const job = got.data ?? first
  const away = useStatus().is === "away"
  const [, draw] = useReducer((turn: number) => turn + 1, 0)
  const { id, says, made } = job
  useEffect(() => {
    if (hear(id, says, stepsOf(id).length ? Date.now() : made)) draw()
  }, [id, says, made])
  const steps = stepsOf(id)
  const over = job.state === "done" || job.state === "failed" || job.state === "stopped"
  return (
    <section className="product-steps" aria-label={title}>
      <h2>{title}</h2>
      <ol aria-live="polite">
        {(steps.length ? steps : [{ says: says || "It has begun.", at: made }]).map((step, i, all) => {
          const last = i === all.length - 1
          return (
            <li key={`${step.at}-${i}`}>
              <StateMark of={!last || job.state === "done" ? "done" : over ? "wrong" : "working"} quiet />
              <span>{step.says}</span>
              <When at={step.at} />
            </li>
          )
        })}
      </ol>
      {job.part !== null && !over ? <progress max={1} value={job.part} aria-label={`${Math.round(job.part * 100)} percent`} /> : null}
      <p className="product-quiet">{away && silent ? silent : "It goes on by itself. You can close this."}</p>
    </section>
  )
}
