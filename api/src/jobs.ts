// Long work that goes on by itself. It is written down, so a caller can come back for it. After a restart nobody is at it any more, and a job that
// says otherwise would be waited for in vain: so it is "failed", with what is known.

import { LIMITS, type Caller, type Id, type Problem } from "../contract"
import { problem } from "../ends"
import type { Name, Output } from "../operations"
import { asJson } from "./fit"
import { brokenBy, isRefusal, problemOf, refuse } from "./refuse"
import { newId, type ApiStore, type Row } from "./store"

export type Job = Output<"jobs.get">
export type Work = {
  id: Id
  signal: AbortSignal
  /** How far it is, for whoever looks. */
  says(text: string, part?: number): void
  /** From here on somebody outside of the service does it, for example an exchange of its program. The end of the service does not end it. */
  stays(): void
}
type Doing = (job: Work) => Promise<{ says: string; result: unknown }>
/** One that stayed. After the start `work` follows it to its end. Its line may be missing: data from before it began can be back in place. */
export type Stayed = { job: Job; who: string; work: Doing }
export type Jobs = {
  start(name: Name, o: { who: string; by: Job["by"]; project: Id | null; says: string }, work: Doing): Job
  get(id: Id): { job: Job; who: string } | null
  list(): { job: Job; who: string }[]
  stop(id: Id): Job
  /** Its end, or how it stands when the time is over. */
  end(id: Id, seconds: number, signal?: AbortSignal): Promise<Job>
  /** Stops those of somebody who was shut out. */
  drop(who: string): void
  sweep(): void
  close(): Promise<void>
}

export function createJobs(o: { store: ApiStore; now(): number; told(job: Job, who: string): void; log(line: string): void; stayed?: Stayed[] }): Jobs {
  const { store, now } = o, running = new Map<Id, { stop: AbortController; done: Promise<void>; stays: boolean }>()
  const shown = (row: Row): Job => ({
    id: row.id, operation: row.operation, project: row.project, by: JSON.parse(row.by_whom), state: row.state, says: row.says, part: row.part, result: row.result ? JSON.parse(row.result) : null, error: row.error ? JSON.parse(row.error) : null, made: row.made, ended: row.ended,
  })
  const row = (id: Id): Row | null => store.one("SELECT * FROM job WHERE id = ?", id)
  const over = (id: Id, state: Job["state"], says: string, more: { result?: unknown; error?: Problem } = {}): void => {
    if (store.run("UPDATE job SET state = ?, says = ?, result = ?, error = ?, ended = ? WHERE id = ? AND ended IS NULL", state, says.slice(0, 4_000), more.result === undefined ? null : JSON.stringify(asJson(more.result)), more.error ? JSON.stringify(more.error) : null, now(), id)) { const found = row(id)!; o.told(shown(found), found.who) }
  }
  function run(id: Id, name: Name, work: Doing): void {
    const stop = new AbortController(), mine = { stop, stays: false, done: Promise.resolve() }
    running.set(id, mine)
    mine.done = Promise.resolve().then(() => work({ id, signal: stop.signal, stays: () => { mine.stays = true }, says: (text, part) => { store.run("UPDATE job SET says = ?, part = ? WHERE id = ? AND ended IS NULL", text.slice(0, 4_000), part ?? null, id) } })).then(
      ({ says, result }) => over(id, "done", says, { result }),
      (error: unknown) => {
        if (stop.signal.aborted) return over(id, "stopped", "It was stopped. What was done until then stays.")
        if (!(isRefusal(error))) o.log(`Job ${id} (${name}) broke: ${error instanceof Error ? error.stack ?? error.message : String(error)}`)
        const why = isRefusal(error) ? problemOf(error, id) : brokenBy(error, id)
        over(id, "failed", why.detail, { error: why })
      },
    ).catch(error => o.log(`Job ${id} could not be written down: ${String(error)}`)).finally(() => running.delete(id))
  }
  const insert = (job: Pick<Job, "id" | "operation" | "project" | "by" | "says" | "made">, who: string): boolean => store.run("INSERT INTO job(id, operation, project, who, by_whom, state, says, made) VALUES(?,?,?,?,?,'running',?,?) ON CONFLICT DO NOTHING", job.id, job.operation, job.project, who, JSON.stringify(job.by), job.says, job.made) > 0
  for (const { job, who, work } of o.stayed ?? []) {
    insert(job, who)
    if (row(job.id)!.ended === null) run(job.id, job.operation as Name, work)
  }
  for (const left of store.all("SELECT * FROM job WHERE ended IS NULL")) if (!running.has(left.id)) over(left.id, "failed", `The factory was started again while this ran. The last that is known: ${left.says}`, { error: problem("broken", "The factory was started again while this ran. Look at how things stand before you begin it anew.") })

  return {
    start(name, { who, by, project, says }, work) {
      const id = newId("job")
      insert({ id, operation: name, project, by, says, made: now() }, who)
      run(id, name, work)
      return shown(row(id)!)
    },
    get: id => { const found = row(id); return found && { job: shown(found), who: found.who } },
    list: () => store.all("SELECT * FROM job ORDER BY made DESC, id LIMIT 2000").map(found => ({ job: shown(found), who: found.who })),
    stop(id) {
      const found = row(id) ?? refuse("not-found", "There is no such job.")
      if (found.ended === null && running.get(id)?.stays) refuse("not-now", "It cannot be stopped any more, because the factory changes over at this moment. It ends by itself, and when something is wrong, everything goes back to what it was.")
      if (found.ended === null) { running.get(id)?.stop.abort(); over(id, "stopped", "It was stopped. What was done until then stays.") }
      return shown(row(id)!)
    },
    async end(id, seconds, signal) {
      const job = running.get(id)
      if (job) {
        let timer: ReturnType<typeof setTimeout> | undefined, gone = (): void => {}
        await Promise.race([job.done, new Promise<void>(done => { timer = setTimeout(done, Math.min(seconds, LIMITS.waitSeconds) * 1_000); gone = () => done(); signal?.addEventListener("abort", gone) })])
        clearTimeout(timer)
        signal?.removeEventListener("abort", gone)
      }
      return shown(row(id)!)
    },
    drop(who) { for (const left of store.all("SELECT id FROM job WHERE who = ? AND ended IS NULL", who)) if (!running.get(left.id)?.stays) this.stop(left.id) },
    sweep() { store.run("DELETE FROM job WHERE ended IS NOT NULL AND ended < ?", now() - 30 * 24 * 3_600_000) },
    async close() { const all = [...running.values()].filter(({ stays }) => !stays); for (const { stop } of all) stop.abort(); await Promise.all(all.map(({ done }) => Promise.race([done, new Promise(over => setTimeout(over, 2_000))]))) },
  }
}
/** Whose it is: a program sees its own, an owner every one. */
export const whoOf = (caller: Caller): string => (caller.kind === "program" ? `program:${caller.program.id}` : caller.kind === "person" ? `person:${caller.person.id}` : "nobody")
