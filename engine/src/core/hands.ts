// What the parts of the kernel share: stopping a step, naming a task that is
// still open, and leaving a note where whoever goes on will read it.

import type { ActionResult, EngineAction, Id, Millis, ModelPick, Patch, Principal, Profile } from "../contract"
import { withoutWords } from "../talk/quiet"
import type { Flow } from "./flow"
import { isText } from "./rules"
import type { GoalRow, Lease, Store, TaskRow } from "./store"

/** What has to be told to running sessions once the change is on record. */
export type Later = (() => Promise<void>)[]

/** What had to be looked up in the repository before an action, because the kernel itself never waits for anything. */
export type Prepared = {
  /** Who asked, when a person said yes to what a program wanted. What is made or taken keeps this name. */
  asker?: Principal
  /** Work that was begun outside, on the commit it was made on. */
  begun?: { base: string; patch: Patch }
  /** What takes a merged change out again, on the branch as it is now. `conflicts` when later work changed the same lines. */
  reverse?: { base: string; patch: Patch; conflicts: string[] }
  /** Where the work so far lies for whoever takes a piece. */
  taken?: { branch: string; commit: string }
}

/** Undoes the transaction it is thrown in and carries the answer out. */
export class Undo extends Error { constructor(readonly result: ActionResult) { super(result.note) } }

export const CLOSED: readonly GoalRow["state"][] = ["done", "done_with_exceptions", "canceled"]
export const noteOf = (value: unknown): string => (isText(value, 8000) ? value.trim() : "")
export const many = (count: number, one: string, more = `${one}s`): string => `${count} ${count === 1 ? one : more}`

/** What the record keeps of a command: the person who said yes to it before everything, of a patch only how long it was, because it may have held a key, and nothing that was said to anybody. */
export function bodyOf(action: EngineAction, yes: Principal | null): object {
  const base = (action as { base?: { patch?: unknown } | null } | null)?.base
  return { ...(yes ? { yes } : {}), ...withoutWords(action), ...(typeof base?.patch === "string" ? { base: { ...base, patch: `${base.patch.length} characters` } } : {}) }
}

/** A person as the maker of a change. The record keeps one attempt for each piece of work, whoever did it. */
export const byHand = (actor: Principal): ModelPick => ({ harness: "person", model: actor, effort: "medium" })

export type Hands = ReturnType<typeof createHands>
export function createHands({ store, flow, profile, now, tellSession }: { store: Store; flow: Flow; profile: Profile; now: () => Millis; tellSession: (attempt: number, why: string) => Promise<void> }) {
  const landing = (lease: Lease | null): boolean => lease !== null && store.steps(lease.id).some(step => step.step === "land" && step.state === "intent")

  /** Ends a running step now. The session is told afterwards; whatever it still sends is refused, because its lease is gone. */
  function stop(lease: Lease, why: string, later: Later): void {
    flow.settle(lease, { kind: "stopped", detail: why })
    if (lease.attempt !== null) { const attempt = lease.attempt; later.push(() => tellSession(attempt, why)) }
  }

  return {
    store, flow, profile, now, landing, stop,
    openTask(id: unknown): TaskRow | string {
      const task = isText(id, 60) ? store.task(id) : null
      return !task ? `There is no task ${String(id)}.` : task.status === "done" || task.status === "canceled" ? `${task.id} is already ${task.status}.` : task
    },
    openGoal(id: unknown): GoalRow | string {
      const goal = isText(id, 60) ? store.goal(id) : null
      return !goal ? `There is no goal ${String(id)}.` : CLOSED.includes(goal.state) ? `${goal.id} is already ${goal.state.replaceAll("_", " ")}.` : goal
    },
    leasesOf: (goal: Id): Lease[] => store.leases().filter(lease => lease.goal === goal),
    /** Keeps a note with its task, so that whoever works on it next can read it. */
    tell: (from: Principal, task: Id, note: string): void => { if (note) store.addMessage({ from, to: [], task, kind: "notice", body: note }) },
    /** Happens as a whole or not at all: what was stopped or changed before a refusal is put back, and nobody is told of it. */
    whole(later: Later, work: () => ActionResult): ActionResult {
      const before = later.length
      try { return store.write(() => { const result = work(); if (!result.ok) throw new Undo(result); return result }) } catch (error) {
        if (!(error instanceof Undo)) throw error
        later.length = before
        return error.result
      }
    },
  }
}
