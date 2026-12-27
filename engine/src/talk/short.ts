// Runs a short session that only talks. It has a row of its own instead of an attempt, no computer, and takes no place away from work.
//
// At a provider with few places, such as the one model on this machine, it goes in between two steps of whoever works there: a model that waits
// for the result of a tool does nothing, and its result is held back until the short session is over.

import type { Grant, Id, ModelPick } from "../contract"
import type { SessionGrant, Store } from "../core"
import { runSession } from "../harness/run"
import type { Harnesses } from "../run/harnesses"
import type { Sessions } from "../run/sessions"
import { modelKey } from "../route/router"
import type { Breaker } from "../route/breaker"
import type { Sources } from "../route/sources"
import type { Clock } from "../tools/clock"
import type { Ledger } from "../tools/ledger"
import type { ToolServer } from "../tools/server"

/** What a session counts as that was cut off before it said what it used, when nothing is known about its model. */
const UNKNOWN_USD = 0.01
/** Replies of the model: five look-ups, the small tools, the answer and a few to spare. */
const TURNS = 14
const WAIT_MS = 200

export type ShortDeps = { store: Store; harnesses: Harnesses; sources: Sources; breaker: Breaker; ledger: Ledger; clock: Clock; sessions: Pick<Sessions, "heldBy" | "at">; server(): ToolServer; /** Somebody's model waits for the result of a tool. Whoever needs a place there may begin now. */ gap(): void }
/** `text` is what it said last. "" when it used a tool and then said nothing. */
export type Said = { ok: true; text: string } | { ok: false; detail: string; /** The factory cut it off, so it says nothing about the model. */ stopped: boolean }
export type Order = { run: number; seat: Id; pick: ModelPick; grant: SessionGrant; system: string; brief: string; /** Time it may take. */ ms: number; usd: number }

export type Shorts = ReturnType<typeof createShorts>

export function createShorts({ store, harnesses, sources, breaker, ledger, clock, sessions, server, gap }: ShortDeps) {
  const running = new Map<number, { provider: string | null; stop(why: string): Promise<void> }>()
  /** Attempts whose model waits for results, and for how many. */
  const resting = new Map<number, number>()

  const using = (provider: string): number => [...running.values()].filter(one => one.provider === provider).length
  const places = (pick: ModelPick): number => (pick.provider ? sources.slots(pick) : Infinity)
  const taken = (provider: string, but: number | null = null): number => using(provider) + sessions.at(provider).filter(attempt => attempt !== but && !resting.has(attempt)).length

  return {
    using,
    /** Whether this model can be asked now without taking a place from work. */
    place: (pick: ModelPick): boolean => places(pick) === Infinity || taken(pick.provider!) < places(pick),
    /** The model of this attempt waits for a tool from now on. */
    rests(attempt: number): void { resting.set(attempt, (resting.get(attempt) ?? 0) + 1) },
    /** Comes back when it may go on: whoever went in between is done. */
    async goesOn(attempt: number, pick: ModelPick | null, alive: () => boolean): Promise<void> {
      const count = resting.get(attempt) ?? 0
      if (count <= 1 && pick?.provider && places(pick) !== Infinity) {
        gap()
        while (alive() && taken(pick.provider, attempt) >= places(pick) && using(pick.provider)) await new Promise<void>(resolve => clock.after(WAIT_MS, resolve))
      }
      const left = (resting.get(attempt) ?? 1) - 1
      if (left > 0) resting.set(attempt, left)
      else resting.delete(attempt)
    },

    /** Everything up to the place it takes happens at once, so that nobody comes in between. */
    async run(o: Order): Promise<Said> {
      const { pick, run } = o, held = sessions.heldBy(pick), key = -run
      let text = "", earlier = "", looked = false, used = false
      let stop = async (_why: string): Promise<void> => {}
      running.set(run, { provider: pick.provider ?? null, stop: why => stop(why) })
      breaker.started(pick)
      let how = "answered"
      try {
        const session = runSession({
          provider: harnesses.use(pick).provider, server: server(), ledger, clock, computer: null, pick, system: o.system, brief: o.brief,
          grant: { ...o.grant, attempt: key, actor: `agent:${o.seat}` } satisfies Grant, limits: { minutes: Math.max(1, o.ms) / 60_000, turns: TURNS, usd: o.usd },
          onEvent(event) {
            if (event.type === "text") text += event.delta
            // What it says on the way to something it looks up is not its answer. What it said before it handed something over is.
            if (event.type === "tool") { if (text.trim()) [earlier, text] = [text, ""]; looked = true; if (/look_up$/.test(event.name)) earlier = "" }
            if (event.type === "usage" && event.fresh + event.cached + event.output + event.cost > 0) { used = true; if (held === "dollars") store.runUsed(run, event.cost) }
          },
        })
        stop = session.stop
        const result = await session.done, last = (text.trim() || earlier.trim())
        if (result.end === "crashed" || result.end === "unavailable") {
          breaker.failed(pick, `${modelKey(pick)}: ${result.detail}`)
          how = result.detail
          return { ok: false, detail: result.detail, stopped: false }
        }
        if (held === "dollars" && !used) store.runUsed(run, store.dearest(pick.model) ?? UNKNOWN_USD)
        if (result.end === "stopped") { breaker.dropped(pick); how = result.detail; return { ok: false, detail: result.detail, stopped: true } }
        breaker.worked(pick)
        if (result.end === "limit" || (!last && !looked)) { how = result.detail || "It said nothing."; return { ok: false, detail: how, stopped: false } }
        return { ok: true, text: last }
      } catch (error) {
        how = (error as Error).message
        breaker.failed(pick, how)
        return { ok: false, detail: how, stopped: false }
      } finally {
        running.delete(run)
        store.endRun(run, how)
      }
    },
    stop: async (run: number, why: string): Promise<void> => { await running.get(run)?.stop(why).catch(() => {}) },
    async stopAll(why: string): Promise<void> { await Promise.allSettled([...running.values()].map(one => one.stop(why))) },
  }
}

/** Sessions that were cut off with the engine. What they used is gone all the same. */
export function closeLostRuns(store: Store): void {
  for (const run of store.openRuns()) {
    if (!run.unpriced && run.usd === 0) store.runUsed(run.id, store.dearest(run.model) ?? UNKNOWN_USD)
    store.endRun(run.id, "The engine was stopped in between.")
  }
}
