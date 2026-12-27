// One switch per harness, provider and model. A route that keeps failing for its own
// reasons is left alone for a while; every other route carries on.

import type { Millis, ModelPick } from "../contract"
import type { BreakerRow, Store } from "../core/store"

/** The engine's own store. */
export type BreakerStore = Pick<Store, "breakers" | "saveBreaker">

const FAILURES = 3, FIRST_WAIT = 30_000, LONGEST_WAIT = 30 * 60_000
/** A trial that never reports back must not hold the switch for ever. */
const TRIAL = 45 * 60_000

export const breakerKey = ({ harness, provider, model }: Pick<ModelPick, "harness" | "model" | "provider">): string => `${harness}${provider ? `@${provider}` : ""}/${model}`

/** Null when the route may be used now, otherwise when to look again and why. */
export function closed(row: BreakerRow, now: Millis): { until: Millis; why: string } | null {
  // A pause that ends later than any pause can last was written while the clock was wrong.
  if (row.openUntil === null || row.openUntil > now + LONGEST_WAIT) return null
  if (row.openUntil > now) return { until: row.openUntil, why: row.why }
  if (row.trialUntil !== null && row.trialUntil > now && row.trialUntil <= now + TRIAL) return { until: row.trialUntil, why: `one trial attempt is running after: ${row.why}` }
  return null
}

export type Breaker = ReturnType<typeof createBreaker>

export function createBreaker(deps: { store: BreakerStore; now: () => Millis; /** All that the project uses. */ picks?: readonly ModelPick[] }) {
  // Nothing runs yet when this is made, so a trial that was out at the last stop never reports back.
  const rows = new Map(deps.store.breakers().map(row => [row.key, { ...row, trialUntil: null } as BreakerRow]))
  const save = (row: BreakerRow): void => { rows.set(row.key, row); deps.store.saveBreaker(row) }
  const rowOf = (pick: ModelPick): BreakerRow => rows.get(breakerKey(pick)) ?? { key: breakerKey(pick), failures: 0, trips: 0, openUntil: null, trialUntil: null, why: "" }

  /** One that failed is on record, and one that never did is only in the profile. */
  const known = (name: string): boolean => (deps.picks ?? []).some(pick => breakerKey(pick) === name)

  return {
    /**
     * Somebody has one that is left alone tried again now. One attempt goes out, and the others wait for how it ends. When that fails as
     * well, it is left alone for longer than the last time. It is only written down here: whoever asked may still be told no, and `reread`
     * makes it count once that is certain.
     */
    wake(name: string): { ok: boolean; note: string; woken: ((pick: ModelPick) => boolean) | null } {
      const now = deps.now(), all = deps.store.breakers(), row = all.find(row => row.key === name), found = row && closed(row, now)
      const others = all.filter(row => closed(row, now)).map(row => row.key)
      if (!row && !known(name)) return { ok: false, woken: null, note: `There is no model called ${name} here. ${others.length ? `Left alone now: ${others.join(", ")}.` : "None is left alone now."}` }
      if (!found) return { ok: true, woken: null, note: `${name} is not left alone. It can be used.` }
      if (row!.openUntil! <= now) return { ok: true, woken: null, note: `${name} is being tried at this moment. How that ends decides whether it is used again.` }
      deps.store.saveBreaker({ ...row!, openUntil: now, trialUntil: null })
      return { ok: true, woken: pick => breakerKey(pick) === name, note: `${name} is tried again now, with one attempt. When that fails as well, it is left alone for longer.` }
    },
    /** Takes over what stands on record. */
    reread(name: string): void { const row = deps.store.breakers().find(row => row.key === name); if (row) rows.set(name, row) },
    /** Null when the route may be used now, otherwise when to look again and why. */
    blocked: (pick: ModelPick) => closed(rowOf(pick), deps.now()),
    /** Call when an attempt starts. After a pause only this one attempt goes out until it reports. One that was chosen before the pause began is not that trial. */
    started(pick: ModelPick): void {
      const row = rowOf(pick)
      if (row.openUntil !== null && row.openUntil <= deps.now()) save({ ...row, trialUntil: deps.now() + TRIAL })
    },
    /** The route answered. A refused result still counts, because the route itself worked. */
    worked(pick: ModelPick): void {
      const row = rowOf(pick)
      if (row.failures || row.openUntil !== null) save({ ...row, failures: 0, trips: 0, openUntil: null, trialUntil: null, why: "" })
    },
    failed(pick: ModelPick, why: string): void {
      const row = rowOf(pick), failures = row.failures + 1, onTrial = row.openUntil !== null
      // Attempts that were already out when it opened say nothing new.
      if (row.openUntil !== null && row.openUntil > deps.now() && row.openUntil <= deps.now() + LONGEST_WAIT) return
      if (!onTrial && failures < FAILURES) return save({ ...row, failures, why })
      save({ ...row, failures, trips: row.trips + 1, openUntil: deps.now() + Math.min(LONGEST_WAIT, FIRST_WAIT * 2 ** row.trips), trialUntil: null, why })
    },
    /** The attempt was stopped by hand: neither good nor bad, so the next one may try. */
    dropped(pick: ModelPick): void {
      const row = rowOf(pick)
      if (row.trialUntil !== null) save({ ...row, trialUntil: null })
    },
  }
}
