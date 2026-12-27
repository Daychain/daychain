// Runs the checks that somebody asked for by themselves, one at a time, in a
// computer of its own that holds no secret. It takes the room of one step while
// it runs. A check changes nothing, so one that was cut off simply runs again.

import type { CheckRun, Id, Millis } from "../contract"
import { heldFor, placesIn, type Flow, type ScheduleInput } from "../core"
import type { Outside } from "../core/holds"
import { carry, type StepDeps } from "./shared"
import type { Place } from "./workshop"

export type Asked = ReturnType<typeof createAsked>

export function createAsked({ store, profile, repository, workshop }: Pick<StepDeps, "store" | "profile" | "repository" | "workshop">, o: { flow: Flow; outside: Outside; now(): Millis; /** What its computer is called. */ name(run: Id): string; /** It is over, so there is room again. */ over(): void; failed(error: unknown): void }) {
  let current: { id: Id; since: Millis; place: Place | null; done: Promise<void> } | null = null, closing = false

  /** What is laid on top of the branch: the tests and the code of the task as they are at this moment. */
  async function changeOf(run: CheckRun, revision: string) {
    if (run.task === null) return { patches: [], digest: null }
    const parts = (["tests", "code"] as const).flatMap(part => store.change(run.task!, part) ?? []), patches = []
    if (!parts.length || store.task(run.task)!.status === "done") throw new Error(`${run.task} has no change any more that is not on the branch.`)
    for (const part of parts) {
      if (!part.patch.files.length) continue
      const moved = await carry(repository, part, revision)
      if (!moved.ok) throw new Error(moved.detail)
      patches.push(moved.patch)
    }
    return { patches, digest: parts.at(-1)!.patch.digest }
  }

  async function run(one: CheckRun, mine: NonNullable<typeof current>): Promise<void> {
    try {
      const revision = await repository.head(), { patches, digest } = await changeOf(one, revision)
      store.beginCheck(one.id, revision, digest)
      const { ok, output } = await workshop.use(o.name(one.id), revision, patches, async place => {
        mine.place = place
        if (closing) throw new Error("The engine is being stopped.")
        return workshop.check(place.computer, one.name)
      })
      store.endCheck(one.id, ok ? "passed" : "failed", output)
    } catch (error) {
      // Cut off by the end of the engine it has no result, and the next start runs it anew.
      if (closing) store.againCheck(one.id)
      else store.endCheck(one.id, "broken", error instanceof Error ? error.message : String(error))
    }
  }

  return {
    /** When it was started, for whoever counts the room that is left. */
    started: (): Millis[] => (current ? [current.since] : []),
    /** Starts the next one when there is room. Before other work: somebody waits for it, and it is over soon. */
    look(room: { started: readonly Millis[]; memory: ScheduleInput["memory"] }): void {
      const open = store.openChecks()
      for (const run of open) if (run.state === "running" && run.id !== current?.id) store.againCheck(run.id)
      if (current || closing || !open[0] || heldFor(store, o.flow, o.outside) || placesIn({ now: o.now(), slots: profile.limits.slots, ...room }).places < 1) return
      const one = open[0], mine = { id: one.id, since: o.now(), place: null, done: Promise.resolve() }
      current = mine
      mine.done = run(one, mine).catch(o.failed).finally(() => { current = null; if (!closing) o.over() })
    },
    async close(): Promise<void> {
      closing = true
      await current?.place?.computer.destroy().catch(() => {})
      await current?.done
    },
  }
}
