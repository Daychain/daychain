// What the goals of one person may cost in a day, all of them together. A
// program counts as the person it works for, because it spends their money. The
// daily limit of the engine holds everybody besides.

import type { ActionResult, EngineAction, Id, Principal } from "../contract"
import { done, onlyPerson, refuse } from "./flow"
import type { Hands, Later } from "./hands"
import { isPerson, isText, nameOf, programOf } from "./rules"
import type { Reader } from "./store"

const LIMITS = "budget.people"
/** Whose money a goal costs. Null: nobody's in particular, as for what the factory began itself. */
export const personOf = (by: Principal): Principal | null => { const found = programOf(by); return found ? `person:${found.person}` : isPerson(by) ? by : null }

/** One person with a limit: how much it is, what is used of it today, and by which goals. */
export type Share = { person: Principal; usd: number; used: number; goals: ReadonlySet<Id> }
type Books = Pick<Reader, "setting" | "goals" | "spentTodayByGoal">
const limitsIn = (store: Books): Record<Principal, number> => JSON.parse(store.setting(LIMITS) ?? "{}") as Record<Principal, number>

function shareOf(store: Books, person: Principal, usd: number, today = store.spentTodayByGoal(), all = store.goals()): Share {
  const goals = all.filter(goal => personOf(goal.by) === person).map(goal => goal.id)
  return { person, usd, used: goals.reduce((sum, goal) => sum + (today.get(goal) ?? 0), 0), goals: new Set(goals) }
}
/** Everybody who has a limit of their own. */
export function sharesIn(store: Books): Share[] {
  const limits = Object.entries(limitsIn(store)) as [Principal, number][]
  if (!limits.length) return []
  const today = store.spentTodayByGoal(), all = store.goals()
  return limits.map(([person, usd]) => shareOf(store, person, usd, today, all))
}
/** The limit that holds this goal besides its own budget and the day, if there is one. */
export const shareOn = (store: Books, goal: Id): Share | null => sharesIn(store).find(share => share.goals.has(goal)) ?? null
export const usedUp = ({ person, usd }: Pick<Share, "person" | "usd">): string => `The $${usd} that ${nameOf(person)} may spend in a day are used up.`

export function createPeople({ store, stop }: Hands) {
  /** Whoever works for this person right now is stopped when nothing is left. A merge costs nothing, so it goes on. */
  function set({ person, dayUsd: to }: Extract<EngineAction, { kind: "budget.person" }>, actor: Principal, later: Later): ActionResult {
    if (!isText(person, 200) || !isPerson(person)) return refuse('Name a person as the engine knows them, for example "person:ana".')
    if (to !== null && (typeof to !== "number" || !Number.isFinite(to) || to < 0)) return refuse("The limit must be an amount of $0 or more, or null for none.")
    const limits = limitsIn(store), before = limits[person] ?? null, name = nameOf(person), share = shareOf(store, person, to ?? Infinity)
    if (before === to) return done(to === null ? `${name} has no limit of their own.` : `${name} may spend $${to} a day already.`)
    if (!isPerson(actor)) {
      if (before !== null && (to === null || to > before)) return onlyPerson(`Only a person lets ${name} spend more than $${before} in a day.`)
      if (to !== null && to <= share.used) return onlyPerson(`${name} has used that much today already, so all of their work would stop. Only a person can do that.`)
    }
    const { [person]: _, ...others } = limits
    store.setSetting(LIMITS, JSON.stringify(to === null ? others : { ...others, [person]: to }))
    const running = store.leases().filter(lease => lease.attempt !== null && share.goals.has(lease.goal)), stops = to !== null && share.used >= to
    if (stops) for (const lease of running) stop(lease, usedUp({ person, usd: to }), later)
    const says = to === null ? `Only the daily limit holds ${name} now.` : `${name} may spend $${to} a day.`
    store.addDecision({ class: "spend_limit", by: actor, summary: says, why: before === null ? "There was no limit of their own before." : `It was $${before}.`, task: null })
    store.event("engine", "engine", `${says} Set by ${nameOf(actor)}`)
    return done(`${says}${stops ? ` $${share.used.toFixed(2)} is used today, so nothing of theirs starts until midnight.${running.length ? ` What ran was stopped, and goes on then.` : ""}` : ""}`)
  }
  return { set }
}
