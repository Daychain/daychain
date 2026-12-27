// What the factory achieves, counted from its own records. No model is asked
// and nothing is estimated: what cannot be known is null, never zero.

import type { Attempt, DecisionClass, Goal, Id, Millis, Question, RefusalReason, Role, Task } from "../contract"
import { PERSON_CLASSES } from "../core/rules"
import type { Signal } from "./signals"

export type Merge = { task: Id; goal: Id; at: Millis }

export interface OutcomeSource {
  merges(): Merge[]
  attempts(): Attempt[]
  questions(): Question[]
  goals(): Pick<Goal, "id" | "created">[]
  signals(): Pick<Signal, "goal" | "firstSeen">[]
}

/** A merged task does not change afterwards, so its last change is the merge. */
export const mergesFrom = (tasks: Pick<Task, "id" | "goal" | "stage" | "updated">[]): Merge[] =>
  tasks.filter(task => task.stage === "merged").map(task => ({ task: task.id, goal: task.goal, at: task.updated }))

export type Spread = { n: number; median: Millis; p90: Millis; longest: Millis }

export type Outcomes = {
  from: Millis
  to: Millis
  merges: number
  /** From the first report to each merge that answers it. Null when no merged work came from a report. */
  signalToMerge: Spread | null
  goalToMerge: Spread | null
  /** Attempts at tests and code for the tasks merged in this period, also those made before it. */
  triesPerMerge: number | null
  /** Everything spent in this period, including lost work, for each merge. */
  costPerMerge: number | null
  spent: number
  /** Finished attempts without a price, for example on a subscription. They make the cost look lower than it is. */
  unpriced: number
  /** Share of money and of agent time that went into attempts that were refused. */
  refusedShare: { cost: number | null; time: number | null }
  lostToInfrastructure: number
  questions: { asked: number; perMerge: number | null; avoidable: number; bySubject: Partial<Record<DecisionClass, number>> }
  refusals: { reason: RefusalReason | "unknown"; role: Role; count: number; cost: number; ms: number }[]
}

export function outcomes(source: OutcomeSource, from: Millis, to: Millis): Outcomes {
  const within = (at: Millis | null): boolean => at !== null && at >= from && at < to
  const merged = source.merges().filter(m => within(m.at)), all = source.attempts(), ended = all.filter(a => within(a.ended))
  const refused = ended.filter(a => a.outcome === "refused")
  const cost = (list: Attempt[]): number => list.reduce((sum, a) => sum + a.cost, 0)
  const time = (list: Attempt[]): number => list.reduce((sum, a) => sum + ((a.ended ?? a.started) - a.started), 0)
  const per = (amount: number, count: number): number | null => (count ? amount / count : null)

  const created = new Map(source.goals().map(g => [g.id, g.created])), reported = new Map<Id, Millis>()
  for (const { goal, firstSeen } of source.signals()) if (goal) reported.set(goal, Math.min(firstSeen, reported.get(goal) ?? Infinity))
  const waits = (start: Map<Id, Millis>): Spread | null => spread(merged.flatMap(m => { const at = start.get(m.goal); return at === undefined ? [] : [m.at - at] }))

  const mergedTasks = new Set(merged.map(m => m.task)), authors: ReadonlySet<Role> = new Set(["tester", "coder", "senior"])
  const tries = all.filter(a => a.task !== null && mergedTasks.has(a.task) && authors.has(a.role) && (a.outcome === "accepted" || a.outcome === "refused"))

  const asked = source.questions().filter(q => within(q.at)), bySubject: Outcomes["questions"]["bySubject"] = {}
  for (const q of asked) bySubject[q.class] = (bySubject[q.class] ?? 0) + 1

  const causes = new Map<string, Outcomes["refusals"][number]>()
  for (const a of refused) {
    const reason = a.reason ?? "unknown", key = `${reason} ${a.role}`, row = causes.get(key) ?? { reason, role: a.role, count: 0, cost: 0, ms: 0 }
    causes.set(key, { ...row, count: row.count + 1, cost: row.cost + a.cost, ms: row.ms + time([a]) })
  }

  return {
    from, to, merges: merged.length, signalToMerge: waits(reported), goalToMerge: waits(created),
    triesPerMerge: per(tries.length, merged.length), costPerMerge: per(cost(ended), merged.length), spent: cost(ended),
    unpriced: ended.filter(a => a.cost === 0 && (a.outcome === "accepted" || a.outcome === "refused")).length,
    refusedShare: { cost: per(cost(refused), cost(ended)), time: per(time(refused), time(ended)) },
    lostToInfrastructure: ended.filter(a => a.outcome === "infra").length,
    questions: { asked: asked.length, perMerge: per(asked.length, merged.length), bySubject, avoidable: asked.filter(q => !PERSON_CLASSES.includes(q.class) || q.state === "withdrawn").length },
    refusals: [...causes.values()].sort((a, b) => b.count - a.count || b.cost - a.cost),
  }
}

/** Nearest rank, so every number shown is one that really happened. */
function spread(values: number[]): Spread | null {
  const sorted = [...values].sort((a, b) => a - b), at = (share: number): number => sorted[Math.max(0, Math.ceil(share * sorted.length) - 1)] ?? 0
  return sorted.length ? { n: sorted.length, median: at(0.5), p90: at(0.9), longest: at(1) } : null
}
