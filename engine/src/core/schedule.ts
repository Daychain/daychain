// Decides what starts next. A pure function of what it is given: no clock, no
// database, no models. The same input always gives the same answer.
//
// Work that is further along goes first, then the order people see in the app:
// that of the goals, and within a goal that of its tasks.
// Work that could start but has to wait for a path or for money keeps its claim,
// so later and smaller work cannot overtake it for ever.

import type { Id, Millis, Role, Route, TaskSpec } from "../contract"
import { exclusive, overlaps } from "./globs"
import type { Share } from "./people"
import { GROWING, IMPROVEMENTS, nameOf } from "./rules"
import type { GoalRow, JobStage, Lease, TaskRow } from "./store"
import { span } from "../text"

export type Start = { goal: Id; task: Id | null; stage: JobStage; role: Role | null; route: Route | null; reserveUsd: number; writes: string[] }

export type ScheduleInput = {
  now: Millis
  goals: (GoalRow & { spentUsd: number })[]
  tasks: TaskRow[]
  running: Lease[]
  /** Goals and tasks that may not start now, with the reason in plain words. */
  blocked: ReadonlyMap<Id, string>
  /** Files several tasks may edit at once. */
  shared: string[]
  slots: number
  memory: { freeMb: number; perJobMb: number }
  budget: { capUsd: number; spentUsd: number }
  /** When each other computer was started that needs room beside those of the steps. */
  beside?: readonly Millis[]
  /** What single persons may spend in a day, for those who have such a limit. */
  people?: readonly Share[]
  /** What one task may cost, and what this one has cost since its budget began. */
  taskUsd: number
  spentOn(task: TaskRow): number
  roleOf(task: TaskRow, stage: JobStage): Role | null
  /** The model for this step and what to set aside for it, or why there is none right now. `slots` when its provider takes only so many sessions at a time. */
  quote(role: Role, goal: GoalRow, task: TaskRow | null): { route: Route; usd: number; slots?: number } | string
  /** Running steps for each provider. */
  busy?: ReadonlyMap<string, number>
  /** Something that the factory wants to make for itself, under this goal. */
  own?: { goal: Id; role: Role } | null
}

export type Schedule = {
  start: Start[]
  /** `on` is what it waits for, when that is known here: the kinds are those of look/waiting.ts. Without it no model could be chosen. */
  waiting: { id: Id; why: string; on?: { kind: "task" | "limit" | "hold" | "model" | "place"; id: string | null } }[]
  /** Goals whose own budget cannot pay for their next step. */
  short: Id[]
  /** Tasks whose budget is used up. */
  spent: Id[]
  /** What a step usually costs that is more than a whole day may, or null. It would wait for ever. */
  overDay: number | null
}

const KEEP_FREE_MB = 1024
/** A job that just started has not taken its memory yet, so the measured free memory still includes it. */
const SETTLING_MS = 60_000
export const LEAST_RESERVE_USD = 0.05
const ENOUGH_SAMPLES = 10
/** The part of a task's budget that those who write tests and code may use. The rest is for judging the result. */
const MAKERS_SHARE = 0.75
/** A maker needs at least this part of its share, or what such a session usually costs if that is less. Anything smaller is only wasted. */
const WORTH_STARTING = 0.25
const makes = (stage: JobStage): boolean => stage === "tests" || stage === "code"

/** What a task may have cost at the end of this step. */
export const budgetFor = (taskUsd: number, stage: JobStage): number => (makes(stage) ? Math.max(taskUsd * MAKERS_SHARE, LEAST_RESERVE_USD) : taskUsd)

/** What to set aside for one session: what nine in ten sessions of this role and model cost, never more than one task may cost. */
export function reservation(costs: number[], taskUsd: number): number {
  const sorted = costs.toSorted((a, b) => a - b)
  // With few samples the tail is not visible yet, so the dearest one seen counts.
  const high = sorted.length < ENOUGH_SAMPLES ? sorted.at(-1) : sorted[Math.ceil(sorted.length * 0.9) - 1]
  return Math.min(Math.max(high ?? 0, LEAST_RESERVE_USD), taskUsd)
}

/** The step a task takes when it starts. Tests come before code. */
export const nextStage = (task: Pick<TaskRow, "stage" | "spec">): JobStage => (task.stage === "ready" ? (task.spec.testPaths.length ? "tests" : "code") : task.stage)

/** Steps that change files, or the branch they end up on. The others only read and run side by side. */
const writesOf = (stage: JobStage, spec: TaskSpec, shared: readonly string[]): string[] =>
  stage === "tests" || stage === "code" || stage === "merge" ? exclusive([...spec.paths, ...spec.testPaths], shared) : []

export const collide = (a: readonly string[], b: readonly string[]): boolean => a.some(x => b.some(y => overlaps(x, y)))

/** Nobody asked for it, so everything that somebody did ask for goes first, however far along this is. */
const byItself = (goal: Pick<GoalRow, "by">): boolean => goal.by === IMPROVEMENTS || goal.by === GROWING

const ORDER: JobStage[] = ["validate", "plan", "merge", "sign", "review", "check", "rescue", "code", "tests", "ready"]

/** How many more computers may start now. `started`: when each of those that run was. */
export function placesIn({ now, slots: most, memory, started }: { now: Millis; slots: number; memory: ScheduleInput["memory"]; started: readonly Millis[] }): { places: number; noPlace: string } {
  const fits = Math.floor((memory.freeMb - KEEP_FREE_MB) / memory.perJobMb) - started.filter(at => now - at < SETTLING_MS).length, slots = most - started.length
  // With nothing running, one job may always try: a pessimistic memory reading must not stop everything.
  const places = Math.min(slots, Math.max(fits, started.length ? 0 : 1))
  return { places, noPlace: slots <= places ? "Waiting for a free slot." : "Waiting for free memory." }
}

export function schedule(input: ScheduleInput): Schedule {
  const { now, running } = input
  const start: Start[] = [], waiting: Schedule["waiting"] = [], short = new Set<Id>(), spent: Id[] = []
  let overDay: number | null = null
  const goals = new Map(input.goals.map(goal => [goal.id, goal])), tasks = new Map(input.tasks.map(task => [task.id, task]))
  const finished = (id: Id): boolean => { const status = tasks.get(id)?.status; return status === "done" || status === "canceled" }

  const room = placesIn({ now, slots: input.slots, memory: input.memory, started: [...running.map(lease => lease.started), ...input.beside ?? []] })
  let places = room.places
  const { noPlace } = room

  const claims = running.map(({ writes, task }) => ({ writes, by: task }))
  const dayHeld = { usd: sum(running), claimed: 0 }, goalHeld = new Map(input.goals.map(goal => [goal.id, { usd: sum(running.filter(lease => lease.goal === goal.id)), claimed: 0 }]))
  const people = new Map((input.people ?? []).flatMap(share => { const held = { share, usd: sum(running.filter(lease => share.goals.has(lease.goal))), claimed: 0 }; return [...share.goals].map(goal => [goal, held] as const) }))
  const turns = new Map(input.busy)
  let merging = running.find(lease => lease.stage === "merge")?.task ?? null

  const jobs = [
    ...input.goals.filter(goal => ["draft", "contract", "validating"].includes(goal.state) && !running.some(lease => lease.goal === goal.id && lease.task === null))
      .map(goal => ({ goal, task: null, stage: (goal.state === "validating" ? "validate" : "plan") as JobStage, rank: 0 })),
    ...input.tasks.filter(task => task.status !== "done" && task.status !== "canceled" && !running.some(lease => lease.task === task.id))
      .map(task => ({ goal: goals.get(task.goal)!, task, stage: nextStage(task), rank: ORDER.indexOf(task.stage) })),
    ...input.goals.filter(goal => goal.id === input.own?.goal && !running.some(lease => lease.goal === goal.id)).map(goal => ({ goal, task: null, stage: "grow" as JobStage, rank: ORDER.length })),
  ].sort((a, b) => Number(byItself(a.goal)) - Number(byItself(b.goal)) || a.rank - b.rank || a.goal.position - b.goal.position || (a.task?.position ?? 0) - (b.task?.position ?? 0))

  for (const { goal, task, stage } of jobs) {
    const subject = task ?? goal, wait = (why: string, on?: Schedule["waiting"][number]["on"]): void => { waiting.push({ id: subject.id, why, ...(on ? { on } : {}) }) }
    const blocked = input.blocked.get(subject.id)
    if (blocked) { wait(blocked, { kind: "hold", id: subject.id }); continue }
    if (subject.held) { wait(`${subject.held.why} Trying again within ${span(subject.held.retryAt - now)}.`, { kind: "hold", id: subject.id }); continue }
    const open = task?.spec.depends.filter(id => !finished(id)) ?? []
    if (open.length) { wait(`Waiting for ${open.join(", ")}.`, { kind: "task", id: open[0]! }); continue }

    const role = task ? input.roleOf(task, stage) : stage === "grow" ? input.own!.role : stage === "plan" ? "planner" : "user_tester"
    const quote = role ? input.quote(role, goal, task) : null
    if (typeof quote === "string") { wait(quote); continue }
    let usd = quote?.usd ?? 0
    const ofGoal = goalHeld.get(goal.id)!
    if (usd > 0 && task) {
      const whole = budgetFor(input.taskUsd, stage), left = whole - input.spentOn(task)
      if (left < Math.max(LEAST_RESERVE_USD, makes(stage) ? Math.min(usd, whole * WORTH_STARTING) : 0)) { spent.push(task.id); wait("The task's budget is used up.", { kind: "limit", id: task.id }); continue }
      usd = Math.min(usd, left)
    }
    // Money that is really gone cannot come back, so waiting for it would only block others.
    if (usd > 0 && goal.spentUsd + usd > goal.budgetUsd) { short.add(goal.id); wait("The goal's budget cannot pay for the next step.", { kind: "limit", id: goal.id }); continue }
    if (usd > 0 && input.budget.spentUsd + usd > input.budget.capUsd) {
      if (input.budget.spentUsd + dayHeld.usd > 0 || input.budget.capUsd < LEAST_RESERVE_USD) {
        if (usd > input.budget.capUsd) overDay = Math.max(overDay ?? 0, usd)
        wait("Too little is left of today's limit for this step.", { kind: "limit", id: "day" }); continue
      }
      // A fresh day has no more to give than this, so waiting would never end. The session gets the whole day as its limit.
      usd = input.budget.capUsd
    }
    const theirs = people.get(goal.id), mine = theirs && ({ kind: "limit", id: theirs.share.person } as const)
    if (usd > 0 && theirs && theirs.share.used + usd > theirs.share.usd) {
      const { person, usd: most, used } = theirs.share
      if (used + theirs.usd > 0 || most < LEAST_RESERVE_USD) { wait(`${nameOf(person)} may spend $${most} a day, and too little of it is left for this step.`, mine); continue }
      // The same as for the day of all: with nothing used yet there will never be more.
      usd = most
    }

    // Nothing further down can start either, so there is no claim to keep.
    if (places <= 0) { wait(noPlace, { kind: "place", id: null }); continue }

    const writes = task ? writesOf(stage, task.spec, input.shared) : []
    const claim = (why: string, on: Schedule["waiting"][number]["on"]): void => { claims.push({ writes, by: subject.id }); wait(why, on) }
    if (stage === "merge" && merging) { claim("Waiting for another merge to finish.", { kind: "task", id: merging }); continue }
    const other = writes.length ? claims.find(other => collide(other.writes, writes)) : undefined
    if (other) { claim("Waiting for other work on the same files.", { kind: "task", id: other.by }); continue }
    const provider = quote?.route.pick.provider, slots = quote?.slots ?? Infinity, taken = provider ? turns.get(provider) ?? 0 : 0
    if (taken >= slots) { claim(`Waiting for ${provider}, which does ${slots === 1 ? "one thing" : `${slots} things`} at a time.`, { kind: "model", id: provider ?? null }); continue }
    if (usd > 0 && theirs && theirs.share.used + theirs.usd + theirs.claimed + usd > theirs.share.usd) {
      // What is kept free here is only this person's. The work of others goes on.
      theirs.claimed += usd
      claim(`Waiting for other work of ${nameOf(theirs.share.person)} to give back the money set aside for it.`, mine)
      continue
    }
    if (usd > 0 && (goal.spentUsd + ofGoal.usd + ofGoal.claimed + usd > goal.budgetUsd || input.budget.spentUsd + dayHeld.usd + dayHeld.claimed + usd > input.budget.capUsd)) {
      ofGoal.claimed += usd; dayHeld.claimed += usd
      claim("Waiting for running work to give back the money set aside for it.", { kind: "limit", id: null })
      continue
    }

    if (provider) turns.set(provider, taken + 1)
    places--; claims.push({ writes, by: subject.id }); ofGoal.usd += usd; dayHeld.usd += usd; if (theirs) theirs.usd += usd; if (stage === "merge") merging = subject.id
    start.push({ goal: goal.id, task: task?.id ?? null, stage, role, route: quote?.route ?? null, reserveUsd: usd, writes })
  }
  return { start, waiting, short: [...short], spent, overDay }
}

const sum = (leases: Lease[]): number => leases.reduce((total, lease) => total + lease.reservedUsd, 0)
