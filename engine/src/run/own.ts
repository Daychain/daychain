// The line in which a factory waits when it wants to make something for itself.
// Such a piece of work is a step like any other: it takes a place, a computer
// and money from the same limits, holds a lease and has an attempt on record.
// Everything that somebody asked for goes first, and it never asks for more money.

import type { Id, Role, Route } from "../contract"
import type { Lease, Result, Store } from "../core"
import { GROWING } from "../core/rules"
import type { Asking } from "./sessions"

export type Order<T> = {
  role: Role
  /** More it must not spend. */
  usd: number
  /** The model for it, or why there is none right now. */
  choose(): Route | string
  /** What it came to for the record, and what whoever ordered it gets. Without a value it failed. */
  work(lease: Lease, asking: Asking): Promise<{ result: Result; value?: T }>
}
type Waiting = Order<unknown> & { done(value: unknown): void; failed(why: string): void; /** What it came to, once its work is over. */ came: { value: unknown } | { why: string } }

const TITLE = "What this factory makes for itself"
const BODY = "Agents said what they lacked. Here the factory makes it, has it read by another model and tries it on tasks it did before. Nothing of this changes the project."

export type Own = ReturnType<typeof createOwn>

export function createOwn({ store, wake }: { store: Store; /** Something waits now. */ wake(): void }) {
  const waiting: Waiting[] = [], running = new Map<number, Waiting>()
  let closed: string | null = null

  /** Its money and its attempts need a goal. It is done from the start, so no other step ever begins on it. */
  const goalOf = (): Id => store.goals().find(goal => goal.by === GROWING)?.id ?? store.write(() => {
    const goal = store.addGoal({ title: TITLE, body: BODY, budgetUsd: 0, by: GROWING, origin: null })
    store.setGoal(goal, { state: "done", reason: "It has no end. The factory goes on whenever something is missing." }, "The factory begins to make things for itself")
    return goal
  })

  return {
    order<T>(order: Order<T>): Promise<T> {
      const { promise, resolve, reject } = Promise.withResolvers<T>()
      if (closed) reject(new Error(closed))
      else { waiting.push({ ...order, done: value => resolve(value as T), failed: why => reject(new Error(why)), came: { why: "This work was stopped." } }); wake() }
      return promise
    },
    /** What the scheduler may start when there is room for it. */
    next(): { goal: Id; role: Role; usd: number; choose(): Route | string } | null {
      const [first] = waiting
      if (!first || running.size) return null
      const goal = goalOf(), budgetUsd = Math.ceil((store.spentOnGoal(goal) + first.usd) * 100) / 100
      if (store.goal(goal)!.budgetUsd !== budgetUsd) store.setGoal(goal, { budgetUsd }, `The factory may spend $${first.usd.toFixed(2)} on the next thing it makes for itself`)
      return { goal, role: first.role, usd: first.usd, choose: first.choose }
    },
    begun(lease: Lease): void { running.set(lease.id, waiting.shift()!) },
    async run(lease: Lease, asking: Asking): Promise<Result> {
      const order = running.get(lease.id)
      if (!order) throw new Error("Nobody ordered this.")
      try {
        const { result, value } = await order.work(lease, asking)
        order.came = value === undefined ? { why: "detail" in result ? result.detail : "It gave nothing." } : { value }
        return result
      } catch (error) { order.came = { why: error instanceof Error ? error.message : String(error) }; throw error }
    },
    /** However the step ended, whoever waits for it hears of it. By now it is on record. */
    over(lease: Lease): void {
      const order = running.get(lease.id)
      running.delete(lease.id)
      if (order) { if ("why" in order.came) order.failed(order.came.why); else order.done(order.came.value) }
    },
    /** Whether this attempt works for the factory itself. It reaches nothing outside, and what it opens is not counted. */
    has: (attempt: number): boolean => { const lease = store.leaseOfAttempt(attempt); return lease !== null && running.has(lease) },
    close(why: string): void { closed = why; for (const order of waiting.splice(0)) order.failed(why) },
  }
}
