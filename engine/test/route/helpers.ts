import type { Features, ModelPick } from "../../src/contract"
import { createBreaker, type BreakerStore } from "../../src/route/breaker"
import type { BreakerRow } from "../../src/core"
import { createRouter, type History, type Sample } from "../../src/route/router"

export const pick = (model: string): ModelPick => ({ harness: "h", model, effort: "low" })
export const small = pick("small"), mid = pick("mid"), big = pick("big")

export const features = (over: Partial<Features> = {}): Features => ({ role: "coder", kind: "feature", difficulty: 1, files: 2, sensitive: false, priorRefusals: 0, lastRefusal: null, ...over })

/** `landed` successes out of `n`, all at one price. */
export const samples = (model: string, n: number, landed: number, cost: number, over: Partial<Sample> = {}): Sample[] =>
  Array.from({ length: n }, (_, i) => ({ role: "coder", model: `h/${model}/low`, kind: "feature", difficulty: 1, priorRefusals: 0, landed: i < landed, cost, ...over }))

export function breakerStore(): BreakerStore & { rows: Map<string, BreakerRow> } {
  const rows = new Map<string, BreakerRow>()
  return { rows, breakers: () => [...rows.values()], saveBreaker: row => { rows.set(row.key, row) } }
}

/** A repeatable random source, so a simulation gives the same answer every time. */
export function seeded(seed: number): () => number {
  let state = seed
  return () => { state = (state + 0x6d2b79f5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

export const setup = (all: Sample[] = [], o: { random?: () => number; explore?: number; threshold?: number } = {}) => {
  const clock = { now: 0 }, breaker = createBreaker({ store: breakerStore(), now: () => clock.now })
  const history: History = { samples: role => all.filter(s => s.role === role) }
  return { clock, breaker, choose: createRouter({ history, breaker, random: o.random ?? (() => 0.99), attemptsPerModel: 3, routing: { threshold: o.threshold ?? 0.7, minSamples: 20, explore: o.explore ?? 0.1 } }) }
}
