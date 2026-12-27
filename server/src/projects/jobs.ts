// Long work that goes on by itself. api/ has a list of its own that outlives a restart, and takes this place as soon as it is there. Until then,
// and for tests, this one keeps what ran since the start.

import type { Caller } from "../../../api/contract"
import type { Name, Output } from "../../../api/operations"
import type { Jobs } from "../parts"
import type { Millis } from "../protocol"

type Job = Output<"jobs.get">
const KEPT = 200

export function ownJobs(now: () => Millis = Date.now): Jobs & { get(id: string): Job | null; stop(id: string): void; close(): Promise<void> } {
  const all = new Map<string, { job: Job; end: AbortController; over: Promise<void> }>()
  let count = 0
  return {
    start(operation, { project, by, says }, work) {
      const id = `job_${++count}`, end = new AbortController(), job: Job = { id, operation, project, by: actorOf(by), state: "running", says, part: null, result: null, error: null, made: now(), ended: null }
      const over = (async () => {
        try {
          const result = await work({ signal: end.signal, stays() { /* This list ends with the service. */ }, say(text, part = null) { job.says = text; job.part = part } })
          Object.assign(job, { state: "done", part: 1, result })
        } catch (error) {
          const { code = "broken", message } = error as Error & { code?: string }
          Object.assign(job, { state: end.signal.aborted ? "stopped" : "failed", says: message, error: { code, detail: message } })
        }
        job.ended = now()
      })()
      all.set(id, { job, end, over })
      if (all.size > KEPT) for (const [old, item] of all) if (item.job.ended !== null) { all.delete(old); break }
      return job
    },
    get: id => all.get(id)?.job ?? null,
    stop: id => all.get(id)?.end.abort(),
    async close() {
      for (const { end } of all.values()) end.abort()
      await Promise.all([...all.values()].map(({ over }) => over))
    },
  }
}

export function actorOf(by: Caller | null): Job["by"] {
  if (!by || by.kind === "nobody") return { kind: "service", id: "daychain", name: "Daychain", for: null, through: "factory" }
  return by.kind === "person" ? { kind: "person", id: by.person.id, name: by.person.name, for: null, through: by.surface } : { kind: "program", id: by.program.id, name: by.program.name, for: by.person.name, through: by.surface }
}
export type { Name }
