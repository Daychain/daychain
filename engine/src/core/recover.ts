// Puts everything right after the engine stopped at any moment, without a person.
//
// Every change in the database is one transaction, so only unfinished leases need
// attention. All steps but one can simply run again: they touch a disposable
// computer or only read. The exception is moving the branch. There the repository
// is asked whether it happened, and nothing is repeated until it has answered.

import type { Id } from "../contract"
import type { Flow } from "./flow"
import type { Journal } from "./journal"
import { LEAST_RESERVE_USD } from "./schedule"
import type { Lease, Store } from "./store"

export type Recovered = {
  /** Work that starts again from its last finished step. */
  again: Lease[]
  /** Merges that had happened and are now recorded. */
  merged: { task: Id; commit: string }[]
  /** Merges the repository could not tell about yet. Call recover() again later; until then the task waits. */
  unsure: { task: Id; why: string }[]
  /** Why old computers could not be cleaned up, or null. It costs memory, not correctness, so work goes on. */
  leftovers: string | null
}

export type RecoverDeps = {
  store: Store
  flow: Flow
  journal: Journal
  /** Whether the process that wrote down this start mark still runs. */
  alive(pid: number, started: string): boolean
  /** The commit on the branch that landed exactly this task and attempt, or null when there is none. `intended` is the commit the merge wrote down before it moved the branch. */
  landed(task: Id, attempt: number, intended: string | null): Promise<string | null>
  /** Names this engine's computers. No other engine has the same one. */
  owner: string
  /** Removes computers whose lease is not in this set. Several engines may share one Docker, so the set also holds every name that is not ours. */
  sweep(live: ReadonlySet<string>): Promise<unknown>
}

/** Safe to call at every start and as often as needed after it. */
export async function recover({ store, flow, journal, alive, landed, owner, sweep }: RecoverDeps): Promise<Recovered> {
  journal.takeOver(alive)
  const result: Recovered = { again: [], merged: [], unsure: [], leftovers: null }
  const left = store.leases().filter(lease => store.leaseState(lease.id)?.boot !== journal.boot)

  const running = store.running(), limited = new Set(store.promises().filter(item => item.limited).map(item => item.lease))
  for (const lease of left) {
    // Many programs say only at the end what a session cost, and this one never got there. The money is gone all the same.
    const lost = limited.has(lease.id) ? running.findLast(attempt => store.leaseOfAttempt(attempt.id) === lease.id) : undefined
    let commit: string | null = null
    const landing = store.steps(lease.id).find(step => step.step === "land" && step.state === "intent")
    if (lease.task && landing) {
      const attempt = store.change(lease.task, "code")!.attempt, intended = (landing.data as { commit?: string } | null)?.commit ?? null
      try { commit = await landed(lease.task, attempt, intended) } catch (error) {
        const why = `Checking whether the last merge went through: ${error instanceof Error ? error.message : String(error)}`
        if (store.task(lease.task)!.reason !== why) store.setTask(lease.task, { reason: why }, why)
        result.unsure.push({ task: lease.task, why })
        continue
      }
    }
    store.write(() => {
      // From here on this process owns the lease, so a second recover() does not touch it.
      store.moveLease(lease.id, journal.boot)
      if (lost && store.spentBy(lost.id) === 0) store.assume(lost.id, lost.billing ?? "metered", Math.max(lease.reservedUsd, LEAST_RESERVE_USD))
      if (commit) journal.settle(lease, { kind: "ok", commit })
      else restart(store, flow, lease)
    })
    if (commit) result.merged.push({ task: lease.task!, commit })
    else result.again.push(lease)
  }

  // Extra sessions inside a step, for example a second model that checks a contract, have no lease of their own.
  const held = new Set(store.leases().map(lease => lease.attempt))
  for (const attempt of store.running()) if (!held.has(attempt.id)) store.endAttempt(attempt.id, "infra", null, "The engine restarted during this session.")

  try { await sweep(new OwnComputers(owner, [...store.leases().map(lease => leaseName(owner, lease)), ...store.openChecks().filter(run => run.state === "running").map(run => checkName(owner, run.id))])) } catch (error) { result.leftovers = error instanceof Error ? error.message : String(error) }
  return result
}

/** The name a computer gets as its lease, so leftovers can be found. */
export const leaseName = (owner: string, lease: Lease): string => `${owner}.lease-${lease.id}`

/** The same for a check that somebody had run by itself. */
export const checkName = (owner: string, run: Id): string => `${owner}.check-${run}`

/** Everything that is not ours counts as alive, so a sweep can only ever take our own leftovers. */
class OwnComputers extends Set<string> {
  constructor(readonly owner: string, live: string[]) { super(live) }
  override has(lease: string): boolean { return !lease.startsWith(`${this.owner}.`) || super.has(lease) }
}

/** The first restart costs no waiting time. If the same work keeps ending with the engine, the pauses grow like any other hold. */
function restart(store: Store, flow: Flow, lease: Lease): void {
  const before = (lease.task ? store.task(lease.task) : store.goal(lease.goal))!
  flow.settle(lease, { kind: "infra", detail: "The engine restarted during this step.", cause: "model" })
  if (before.heldTries > 0) return
  const after = (lease.task ? store.task(lease.task) : store.goal(lease.goal))!
  if (!after.held) return
  const change = { held: { ...after.held, retryAt: 0, same: 1 }, reason: "The engine restarted. This step starts again." }
  if (lease.task) store.setTask(lease.task, change, change.reason)
  else store.setGoal(lease.goal, change, change.reason)
}
