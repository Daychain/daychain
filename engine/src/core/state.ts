// Whether the engine as a whole may start work, and what it shows about itself.
// Only a few things stop everything: a person's pause, the daily limit, missing
// credentials, a damaged record, that no computer can be made, and a hold from
// outside (holds.ts). All else holds up one task.

import type { EngineHold, EngineSnapshot, Goal, HoldReason, Id, Millis, ModelPick, Profile, Role, Route } from "../contract"
import { proposalsIn } from "./agreement"
import type { Flow } from "./flow"
import { hold, inOrder, nothingOutside, type Outside } from "./holds"
import { nameOf } from "./rules"
import { LEAST_RESERVE_USD, reservation, schedule, type Schedule } from "./schedule"
import { sharesIn } from "./people"
import type { GoalRow, Store, TaskRow } from "./store"

export type StopCause = "person" | "credentials" | "integrity" | "environment"
export const stopName = (cause: StopCause): string => `stop.${cause}`

export type EngineState = Pick<EngineSnapshot, "state" | "reason">

/** What a person reads after the reason itself: how it ends. */
const WAY_ON: Record<HoldReason, string> = {
  moved: "Nothing starts here any more.", integrity: "Check it, then resume.", restored: "Look at it, then resume.", update: "Work goes on by itself after that.", person: "Resume to continue.",
  credentials: "Once that is put right, work goes on by itself.", environment: "It is tried again by itself.", limit: "Work goes on after midnight, or when a person raises the limit.",
}
export const wayOn = (reason: HoldReason): string => WAY_ON[reason]
/** Somebody meant these. The others are troubles. */
const MEANT: readonly HoldReason[] = ["person", "update", "restored"]

/** Everything that keeps new work from starting, the most important first. `goesOn` when some models take nothing from the limit in dollars. */
export function engineHolds(store: Store, flow: Flow, goesOn = false, outside: Outside = nothingOutside): EngineHold[] {
  const stops = (["person", "credentials", "integrity", "environment"] as const).flatMap(cause => {
    const value = store.setting(stopName(cause)), { why, at } = value ? JSON.parse(value) as { why: string; at?: Millis } : { why: "", at: undefined }
    return value ? [hold(cause, why, at ?? null)] : []
  })
  const used = goesOn ? null : usedUp(store, flow)
  return inOrder([...outside.look(), ...stops, ...(used ? [hold("limit", used, null)] : [])])
}
function usedUp(store: Store, flow: Flow): string | null {
  const spent = store.spentToday(), cap = flow.capUsd()
  if (spent + LEAST_RESERVE_USD <= cap) return null
  return spent >= cap ? `Today's limit of $${cap} is used up ($${spent.toFixed(2)} spent).` : `$${spent.toFixed(2)} of today's limit of $${cap} is spent, and what is left is too little for another step.`
}

/** `goesOn` when some models take nothing from the limit in dollars, so that work remains when it is used up. */
export function engineState(store: Store, flow: Flow, goesOn = false, outside: Outside = nothingOutside): EngineState {
  const [first] = engineHolds(store, flow, goesOn, outside)
  if (first) return { state: MEANT.includes(first.reason) ? "paused" : "stopped", reason: `${first.why} ${WAY_ON[first.reason]}` }
  const used = usedUp(store, flow)
  return { state: "running", reason: used ? `${used} Until midnight only models that take nothing from it work.` : "" }
}

/** Where a hold on one goal shows. A goal that waits for a person or is over says that first. */
const GOES_ON: readonly Goal["state"][] = ["draft", "contract", "running", "validating"]
/** A goal as others see it: held by somebody, it is paused, whatever step it stood at. Inside the engine its own state stays, so that it goes on from there. */
export const shownGoal = <T extends Goal>(goal: T): T =>
  goal.paused && GOES_ON.includes(goal.state) ? { ...goal, state: "paused", reason: `Held by ${nameOf(goal.paused.by)}.${goal.paused.why ? ` ${goal.paused.why}` : ""}` } : goal

export function snapshot(store: Store, flow: Flow, profile: Profile, goesOn = false, outside: Outside = nothingOutside): EngineSnapshot {
  // The cursor is read first: events that arrive meanwhile are then seen twice rather than never.
  const cursor = store.cursor(), { sessions, ms } = store.unpricedToday(), goals = store.goals()
  return {
    name: profile.name, ...engineState(store, flow, goesOn, outside), holds: engineHolds(store, flow, goesOn, outside), working: store.leases().length,
    spend: { today: store.spentToday(), cap: flow.capUsd(), total: store.spentTotal(), unpriced: { sessions, minutes: Math.ceil(ms / 6_000) / 10, cap: profile.budgets.dayMinutes }, people: sharesIn(store).map(({ person, usd, used }) => ({ person, usd, used })) },
    branch: profile.branch, goalUsd: profile.budgets.goalUsd ?? null,
    goals: goals.map(shownGoal), tasks: store.tasks(), questions: store.questions(), taken: store.taken(), proposed: proposalsIn(store, goals), held: store.holds(), cursor, can: ["programs", "settle"],
  }
}

/** Whether something that costs no money may start: only a hold that is about money or models leaves it alone. */
export const heldFor = (store: Store, flow: Flow, outside: Outside = nothingOutside): EngineHold | null => engineHolds(store, flow, true, outside).find(({ reason }) => reason !== "limit" && reason !== "credentials") ?? null

/** Reads the store and asks the scheduler what to start now. Nothing starts while the engine is stopped. */
export function nextWork(o: {
  store: Store; flow: Flow; profile: Profile; now: Millis; freeMb: number
  /** When each computer was started that belongs to no step. */
  beside?: readonly Millis[]
  /** The model to use, or a sentence saying why none is available right now. */
  choose(role: Role, goal: GoalRow, task: TaskRow | null): Route | string
  /** What is known about a model beside its route. Left out: it is held by its dollars and any number of sessions may run. */
  terms?(pick: ModelPick): { dollars: boolean; slots: number }
  goesOn?: boolean
  /** What the factory wants to make for itself: it says which model, and takes no more money than this. */
  own?: { goal: Id; role: Role; usd: number; choose(): Route | string } | null
  /** Read here and not earlier: a hold that was put on a moment ago counts for this work already. */
  outside?: Outside
}): Schedule {
  const { store, flow, profile } = o, leases = store.leases(), busy = new Map<string, number>()
  if (engineHolds(store, flow, o.goesOn, o.outside).length) return { start: [], waiting: [], short: [], spent: [], overDay: null }
  // What a running step may still spend, which is more than was set aside once its session has a limit.
  const promised = new Map(store.promises().map(item => [item.lease, item.usd]))
  for (const { attempt } of leases) {
    const provider = attempt === null ? null : store.attempt(attempt)!.pick.provider
    if (provider) busy.set(provider, (busy.get(provider) ?? 0) + 1)
  }
  const goals = store.goals().map(goal => ({ ...goal, spentUsd: store.spentOnGoal(goal.id) }))
  return schedule({
    now: o.now, goals, tasks: store.tasks(), busy, beside: o.beside ?? [], own: o.own ?? null, running: leases.map(lease => ({ ...lease, reservedUsd: promised.get(lease.id) ?? 0 })), blocked: flow.blocked(), shared: profile.paths.shared, slots: profile.limits.slots,
    memory: { freeMb: o.freeMb, perJobMb: profile.recipe.limits.memoryMb }, budget: { capUsd: flow.capUsd(), spentUsd: store.spentToday() }, people: sharesIn(store), taskUsd: profile.budgets.taskUsd, spentOn: task => store.spentOnTask(task.id), roleOf: flow.roleOf,
    quote: (role, goal, task) => {
      const own = goal.id === o.own?.goal ? o.own : null, route = own ? own.choose() : o.choose(role, goal, task)
      if (typeof route === "string") return route
      const { pick } = route, { dollars, slots } = o.terms?.(pick) ?? { dollars: true, slots: Infinity }
      const usd = dollars ? reservation(store.costs(role, pick.model, pick.provider ?? null), profile.budgets.taskUsd) : 0
      // For work of its own nobody is asked for more money, so it never wants more than a day has.
      return { route, slots, usd: own ? Math.min(usd, own.usd, flow.capUsd()) : usd }
    },
  })
}
