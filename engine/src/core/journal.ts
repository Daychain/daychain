// Who works on what, and how far it got. A job holds a lease; every step with an
// effect is written down before it happens and again when it is done. After a
// crash the record says exactly what may have happened, and recover.ts acts on it.
//
// Only one engine process writes. It shows that it is alive with a heartbeat,
// and a process that lost its place cannot write anything any more.

import type { Id, Millis, Role, Route } from "../contract"
import { type Flow, type Result } from "./flow"
import { collide, nextStage, type Start } from "./schedule"
import type { Lease, Step, Store } from "./store"

export const HEARTBEAT_MS = 10_000
const SILENT_MS = 3 * HEARTBEAT_MS

/** This job no longer owns its work: it was stopped, or another engine took over. Drop the result. */
export class LeaseLost extends Error {}
export class EngineBusy extends Error {}

export type Journal = ReturnType<typeof createJournal>

export function createJournal({ store, flow, boot, pid, started = "", now }: { store: Store; flow: Flow; /** A new random name for every process start. */ boot: string; pid: number; /** The start mark of this process, see processStart. */ started?: string; now: () => Millis }) {
  const own = (): void => { if (store.holder()?.boot !== boot) throw new LeaseLost("Another engine has taken over this project. This one stopped writing.") }
  const held = (lease: Lease): void => {
    own()
    const state = store.leaseState(lease.id)
    if (!state?.open || state.boot !== boot) throw new LeaseLost(`This work on ${lease.task ?? lease.goal} was stopped. Its result does not count.`)
  }
  const openStep = (lease: Lease): Step | null => store.steps(lease.id).find(step => step.state === "intent")?.step ?? null
  /** The lowest free number, so the same few agents are seen again and again. */
  const seat = (role: Role, but: Id[] = []): Id => {
    const taken = new Set([...store.running().map(attempt => attempt.seat), ...but])
    let n = 1
    while (taken.has(`${role}-${n}`)) n++
    return `${role}-${n}`
  }

  return {
    boot,
    /** A further session inside a running step, for example a second model that checks a contract. */
    extra: (lease: Lease, role: Role, route: Route): number => store.write(() => {
      held(lease)
      return store.addAttempt({ lease: lease.id, goal: lease.goal, task: lease.task, stage: lease.stage, role, seat: seat(role), route })
    }),

    /**
     * Makes this process the one that writes. Refused while another one is alive. `alive` is also given the start mark that process wrote
     * down, because after a restart of the machine another one can have its number.
     */
    takeOver(alive: (pid: number, started: string) => boolean): void {
      store.write(() => {
        const other = store.holder(), silent = other ? now() - other.beat : 0
        // A heartbeat from the future only says that the clock was set back. Without a start mark it counts as old.
        if (other && other.boot !== boot && silent < SILENT_MS && (silent >= 0 || other.started) && alive(other.pid, other.started)) throw new EngineBusy(`Another engine (process ${other.pid}) is working on this project and was seen ${Math.max(0, Math.round(silent / 1000))} seconds ago. Stop it first.`)
        store.setHolder(boot, pid, started)
      })
    },
    /** Leaves the place free at a clean stop. Does nothing when another engine has it. */
    release: (): void => store.dropHolder(boot),
    /** Call this every HEARTBEAT_MS. */
    beat: (): void => store.write(() => { own(); store.setHolder(boot, pid, started) }),

    /** Starts one piece of work: lease, attempt and task change together. Checks again what the scheduler assumed. */
    begin: (start: Start): Lease => store.write(() => {
      own()
      const task = start.task ? store.task(start.task) : null, subject = start.task ?? start.goal
      if (store.leases().some(lease => (start.task ? lease.task === start.task : lease.task === null && lease.goal === start.goal))) throw new Error(`${subject} is being worked on already.`)
      const closed = task ? task.status === "done" || task.status === "canceled" || nextStage(task) !== start.stage : start.task !== null || !(start.stage === "validate" ? ["validating"] : start.stage === "grow" ? ["done"] : ["draft", "contract"]).includes(store.goal(start.goal)?.state ?? "")
      if (closed) throw new Error(`${subject} is not ready for the step "${start.stage}".`)
      const blocked = flow.blocked().get(subject)
      if (blocked) throw new Error(`${subject} may not start: ${blocked}`)
      if (start.writes.length && store.leases().some(lease => collide(lease.writes, start.writes))) throw new Error(`Other work is changing the same files as ${subject}.`)
      const attempt = start.role && start.route ? store.addAttempt({ goal: start.goal, task: start.task, stage: start.stage, role: start.role, seat: seat(start.role, start.task ? store.looksAgain(start.task)?.between : []), route: start.route }) : null
      if (task && start.stage !== "plan" && start.stage !== "validate" && start.stage !== "grow") {
        const reviewing = ["review", "sign", "merge"].includes(start.stage)
        store.setTask(task.id, { stage: start.stage, status: reviewing ? "in_review" : "in_progress", reason: WORKING[start.stage] ?? "" }, WORKING[start.stage] ?? `Working on ${start.stage}`)
      }
      return store.addLease(boot, { goal: start.goal, task: start.task, stage: start.stage, attempt, writes: start.writes, reservedUsd: start.reserveUsd })
    }),

    /** Written before a step has any effect outside this database. */
    intent: (lease: Lease, step: Step, data?: unknown): void => store.write(() => {
      held(lease)
      const open = openStep(lease)
      if (open) throw new Error(`The step "${open}" is not finished, so "${step}" cannot start.`)
      store.addStep(lease.id, step, data)
    }),
    /** Adds what became known just before the effect of the open step, for example the commit a branch will point at. */
    note: (lease: Lease, step: Step, data: unknown): void => store.write(() => {
      held(lease)
      if (openStep(lease) !== step) throw new Error(`The step "${step}" was never started.`)
      store.noteStep(lease.id, data)
    }),
    done: (lease: Lease, step: Step, data?: unknown): void => store.write(() => {
      held(lease)
      if (openStep(lease) !== step) throw new Error(`The step "${step}" was never started.`)
      store.closeStep(lease.id, "done", data)
    }),

    /** Ends the lease. The last step, the attempt and the task or goal change in the same transaction. */
    settle: (lease: Lease, result: Result): void => store.write(() => { held(lease); flow.settle(lease, result) }),
    /** False once the work was stopped or taken over. */
    holds: (lease: Lease): boolean => { try { held(lease); return true } catch (error) { if (error instanceof LeaseLost) return false; throw error } },
  }
}

const WORKING: Record<string, string> = {
  tests: "A tester writes the tests.", code: "A coder works on it.", check: "The checks run.", review: "A reviewer reads the change.",
  sign: "The signer looks at it.", merge: "The last check runs before the merge.", rescue: "A rescuer looks for the cause.",
}
