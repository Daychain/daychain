// Picks the model for the next attempt from what past attempts really did.
// Counts, not opinions: the cheapest model that is likely enough to land the
// task, or the one with the lowest cost per success when none is.

import type { Attempt, Features, Id, Millis, ModelPick, Profile, RefusalReason, Role, Route, TaskSpec } from "../contract"
import { isTaskFault, sameTwice, TASK_FAULT_LIMIT } from "../core/rules"
import { pickName } from "../judges"
import { breakerKey, type Breaker } from "./breaker"

/** Attempts that weigh as much as the model's overall rate when judging one kind of task. */
const PRIOR = 10

/** One finished attempt, reduced to what routing needs. */
export type Sample = { role: Role; model: string; kind: TaskSpec["kind"]; difficulty: TaskSpec["difficulty"]; priorRefusals: number; landed: boolean; /** Dollars, on a subscription by the price list. Null when no price is known. */ cost: number | null }

export const modelKey = (pick: ModelPick): string => `${breakerKey(pick)}/${pick.effort}`

/**
 * Turns history into samples. Attempts that failed for reasons outside the model,
 * including refusals that show the task was wrong, say nothing about the model.
 */
export function samplesFrom(attempts: Attempt[], specOf: (task: Id) => Pick<TaskSpec, "kind" | "difficulty"> | null): Sample[] {
  const refusals = new Map<string, number>(), samples: Sample[] = []
  for (const a of [...attempts].sort((x, y) => x.id - y.id)) {
    if (a.task === null || (a.outcome !== "accepted" && a.outcome !== "refused") || isTaskFault(a.reason)) continue
    const spec = specOf(a.task), key = `${a.role} ${a.task}`, priorRefusals = refusals.get(key) ?? 0
    if (a.outcome === "refused") refusals.set(key, priorRefusals + 1)
    if (spec) samples.push({ role: a.role, model: modelKey(a.pick), kind: spec.kind, difficulty: spec.difficulty, priorRefusals, landed: a.outcome === "accepted", cost: (a.billing === "subscription" ? a.shadow : a.cost) || null })
  }
  return samples
}

export interface History {
  /** Recent samples for one role, for example the last 90 days. */
  samples(role: Role): Sample[]
}

/** What already happened with this task in this role, oldest first. */
export type Tried = { pick: ModelPick; reason: RefusalReason; detail?: string }

export type Choice =
  | { kind: "route"; route: Route }
  /** More tries of this task as it is are a waste. */
  | { kind: "rescue"; why: string }
  /** Every model that could do it is unreachable. Only this task waits. */
  | { kind: "wait"; until: Millis; why: string }

type Candidate = { pick: ModelPick; index: number; /** Tries left on this task. */ tries: number; p: number; perTry: number; n: number; cost: number }

export function createRouter(deps: { history: History; breaker: Breaker; random: () => number; routing: Profile["routing"]; attemptsPerModel: number; /** Runs on hardware of the owner, so using it costs nothing. Left out: nothing does. */ free?: (pick: ModelPick) => boolean }) {
  const { routing, attemptsPerModel, breaker } = deps

  /** `picks` are the role's models from cheapest to strongest. */
  return function choose(features: Features, picks: ModelPick[], tried: Tried[]): Choice {
    const recent = tried.slice(-TASK_FAULT_LIMIT)
    if (recent.length === TASK_FAULT_LIMIT && recent.every(t => isTaskFault(t.reason))) return { kind: "rescue", why: `The last ${TASK_FAULT_LIMIT} attempts stopped because of the task itself, so another model would not help.` }

    const weak = tried.filter(t => !isTaskFault(t.reason)), own = (pick: ModelPick): Tried[] => weak.filter(t => modelKey(t.pick) === modelKey(pick))
    // The same refusal twice says as much as all its tries together.
    const used = (pick: ModelPick): number => (sameTwice(own(pick)) ? attemptsPerModel : own(pick).length)
    // A model weaker than one that already failed has less chance still.
    const floor = Math.max(0, ...picks.map((pick, index) => (used(pick) ? index : 0)))
    const possible = picks.map((pick, index) => ({ pick, index, tries: attemptsPerModel - used(pick) })).filter(c => c.index >= floor && c.tries > 0)
    if (!possible.length) return { kind: "rescue", why: picks.length ? "Every model for this work has used up its tries on this task." : "No model is configured for this work." }

    const waiting = possible.flatMap(c => { const stop = breaker.blocked(c.pick); return stop ? [{ ...stop, index: c.index }] : [] })
    const open = possible.filter(c => !waiting.some(w => w.index === c.index))
    if (!open.length) {
      const soonest = waiting.reduce((a, b) => (b.until < a.until ? b : a))
      return { kind: "wait", until: soonest.until, why: `No model for this work can be reached now: ${soonest.why}` }
    }

    // Counted here the same way as in the samples, so like is compared with like.
    const like = { ...features, priorRefusals: weak.length }
    const samples = deps.history.samples(features.role)
    const known = picks.map(pick => ({ ...measure(samples.filter(s => s.model === modelKey(pick)), like), ...(deps.free?.(pick) ? { cost: 0 } : {}) }))
    const candidates = open.map((c): Candidate => {
      const m = known[c.index] ?? measure([], like)
      return { ...c, perTry: m.p, n: m.n, p: landing(m.p, c.tries), cost: costOf(known, c.index) }
    })

    const able = candidates.filter(c => c.p >= routing.threshold)
    const best = able.length ? least(able, c => c.cost) : least(candidates, c => c.cost / c.perTry, c => -c.p)
    const curious = candidates.filter(c => c !== best && c.n < routing.minSamples)
    const explored = curious.length > 0 && deps.random() < routing.explore ? least(curious, c => c.n) : null
    const chosen = explored ?? best
    const source = explored ? "explore" : candidates.length === 1 ? "only" : chosen.n >= routing.minSamples ? "measured" : "prior"
    return { kind: "route", route: { pick: chosen.pick, p: chosen.p, n: chosen.n, source, why: explain(chosen, source, able.length > 0, weak.length > 0 && chosen.index > floor, routing.threshold) } }
  }
}

/** Chance that at least one of the tries lands. */
const landing = (perTry: number, tries: number): number => 1 - (1 - perTry) ** tries

/** Refusals beyond two are rare and alike, so they share one group. */
const bucket = (refusals: number): number => Math.min(refusals, 2)

function measure(own: Sample[], f: Features): { p: number; n: number; cost: number | null } {
  // One success and one failure are assumed, so a single result never reads as always or never.
  const overall = (own.filter(s => s.landed).length + 1) / (own.length + 2)
  const alike = own.filter(s => s.kind === f.kind && s.difficulty === f.difficulty && bucket(s.priorRefusals) === bucket(f.priorRefusals))
  const smooth = (sum: number, prior: number): number => (sum + PRIOR * prior) / (alike.length + PRIOR)
  const spent = (list: Sample[]): number => list.reduce((total, s) => total + (s.cost ?? 0), 0)
  // Runs without a known price say nothing about cost, and a model with only such runs is never taken for a cheap one.
  const priced = own.filter(s => s.cost !== null), alikePriced = alike.filter(s => s.cost !== null)
  const cost = !own.length ? null : !priced.length ? Infinity : (spent(alikePriced) + PRIOR * (spent(priced) / priced.length)) / (alikePriced.length + PRIOR)
  return { p: smooth(alike.filter(s => s.landed).length, overall), n: alike.length, cost }
}

/** Infinity when its runs have no price. A model nobody measured yet costs at least as much as the ones listed before it, because the list runs from cheap to strong. */
function costOf(known: { cost: number | null }[], index: number): number {
  const own = known[index]?.cost
  if (own !== null && own !== undefined) return own
  return Math.max(0, ...known.slice(0, index).map(m => m.cost ?? 0))
}

/** The earlier one wins a full tie, so the profile's own order decides between equals. */
const least = <T>(list: T[], by: (item: T) => number, then: (item: T) => number = () => 0): T =>
  list.reduce((a, b) => (by(b) < by(a) || (by(b) === by(a) && then(b) < then(a)) ? b : a))

function explain(c: Candidate, source: Route["source"], able: boolean, steppedUp: boolean, threshold: number): string {
  const chance = `${Math.round(c.p * 100)}% within ${c.tries} ${c.tries === 1 ? "try" : "tries"}`
  const basis = c.n ? `from ${c.n} similar ${c.n === 1 ? "attempt" : "attempts"}` : "estimated, because nothing similar was tried yet"
  const up = steppedUp ? "after a weaker model was refused, " : ""
  const reason = source === "explore" ? `is tried on purpose to learn how well it does this work (${chance}, ${basis})`
    : source === "only" ? `is the only model left for this work (${chance}, ${basis})`
    : able ? `is the cheapest model likely enough to finish this (${chance}, ${basis})`
    : `costs the least per success, though no model reaches ${Math.round(threshold * 100)}% (${chance}, ${basis})`
  return `${up ? up[0]?.toUpperCase() + up.slice(1) : ""}${pickName(c.pick)} ${reason}.`
}
