// Long work, and requests that wait for a person: both go on by themselves after their call was answered. This follows them
// to their end. What is on the way shows with `useRead("jobs.get", { job })` like everything else.

import { isOver, type Ask, type Job } from "./line"
import type { Got, Reads } from "./read"

/** An end can come without an event: a request ends when its time is over. */
const LOOK_MS = 15_000

/** Follows one thing until `done`, and gives it as it was then. Null: it is not there any more. */
function until<T>(watch: (view: () => void) => () => void, get: () => Got<T>, look: () => void, done: (now: T) => boolean): Promise<T | null> {
  return new Promise((resolve) => {
    let stop = (): void => {}
    let ended = false
    const end = (value: T | null): void => {
      ended = true
      stop()
      clearInterval(timer)
      resolve(value)
    }
    const see = (): void => {
      if (ended) return
      const got = get()
      if (got.is === "there" && done(got.data)) end(got.data)
      // Not there, or not for this person. When it only could not be read, it is read again.
      else if (got.is === "failed" && got.why.retry === null && got.why.code !== "away") end(null)
    }
    const timer = setInterval(look, LOOK_MS)
    stop = watch(see)
    see()
    if (ended) stop()
  })
}

export const createEnds = (reads: Reads) => ({
  async ask(ask: Ask): Promise<Ask> {
    if (ask.state !== "open") return ask
    const input = { ask: ask.id }
    return (await until((view) => reads.watch("asks.get", input, view), () => reads.get("asks.get", input), () => reads.look("asks.get", input), isOver)) ?? { ...ask, state: "ended" }
  },
  async job(job: Job): Promise<Job> {
    if (job.ended) return job
    const input = { job: job.id }
    return (await until((view) => reads.watch("jobs.get", input, view), () => reads.get("jobs.get", input), () => reads.look("jobs.get", input), ({ ended }) => ended !== null)) ?? { ...job, state: "stopped" }
  },
})

/** What is wrong with a job that did not end well, in the words of the service. */
export const faultOf = ({ error, says }: Job): string => (error && typeof error === "object" && "detail" in error && typeof error.detail === "string" ? error.detail : says)
