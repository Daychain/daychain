// What the open goals will probably still cost. Nothing is guessed by a model:
// it is what finished tasks of the same kind did cost here, less what is spent
// already, and never more than a goal's own budget leaves, because the engine
// stops there and asks.

import type { Id } from "../contract"
import type { Book } from "./record"

export type Range = { low: number; likely: number; high: number }
export type Forecast = Range & { /** Finished tasks it is worked out from. */ from: number; /** Open goals. */ goals: (Range & { id: Id })[]; /** Whether that work cost no dollars, as on a subscription. */ free: boolean }

/** The latest ones say more about the models and prices of today than those of a year ago. */
const TASKS = 500, GOALS = 100
/** With fewer of the same kind, all finished tasks say more. */
const ENOUGH = 5
const SPENT = "COALESCE(SUM(s.cost), 0)"

export function forecast(book: Book): Forecast {
  const done = book.all(`SELECT json_extract(t.spec, '$.kind') || json_extract(t.spec, '$.difficulty') sort, ${SPENT} cost FROM task t LEFT JOIN attempt a ON a.task = t.n LEFT JOIN spend s ON s.attempt = a.id
    WHERE t.n IN (SELECT n FROM task WHERE status = 'done' ORDER BY updated DESC LIMIT ${TASKS}) GROUP BY t.n`)
  // Planning, reviews of the whole and trying out belong to a goal and to none of its tasks.
  const goals = book.all(`SELECT ${SPENT} cost, COALESCE(SUM(CASE WHEN a.task IS NULL THEN s.cost END), 0) own FROM goal g LEFT JOIN attempt a ON a.goal = g.n LEFT JOIN spend s ON s.attempt = a.id
    WHERE g.n IN (SELECT n FROM goal WHERE state IN ('done', 'done_with_exceptions') ORDER BY n DESC LIMIT ${GOALS}) GROUP BY g.n`)
  const costs = done.map(row => row.cost as number), all = rangeOf(costs), kinds = new Map([...new Set(done.map(row => row.sort as string))].map(sort => { const same = done.filter(row => row.sort === sort).map(row => row.cost as number); return [sort, same.length < ENOUGH ? all : rangeOf(same)] }))
  const whole = rangeOf(goals.map(row => row.cost)), own = rangeOf(goals.map(row => row.own))

  const open = book.all("SELECT n, budget, planned FROM goal WHERE state NOT IN ('done', 'done_with_exceptions', 'canceled') ORDER BY n").map(({ n, budget, planned }): Range & { id: Id } => {
    const spent = book.one(`SELECT ${SPENT} cost, COALESCE(SUM(CASE WHEN a.task IS NULL THEN s.cost END), 0) own, COALESCE(SUM(s.cost + COALESCE(s.shadow, 0) + s.assumed), 0) counted FROM attempt a JOIN spend s ON s.attempt = a.id WHERE a.goal = ?`, n)!
    const room = Math.max(0, budget - spent.counted), tasks = book.all(`SELECT json_extract(t.spec, '$.kind') || json_extract(t.spec, '$.difficulty') sort, ${SPENT} cost FROM task t LEFT JOIN attempt a ON a.task = t.n LEFT JOIN spend s ON s.attempt = a.id WHERE t.goal = ? AND t.status NOT IN ('done', 'canceled') GROUP BY t.n`, n)
    // Before there is a plan, nobody knows how many tasks it takes. Whole goals are what it can be compared with then.
    const parts = planned === null && !tasks.length ? [less(goals.length ? whole : all, spent.cost)] : [...tasks.map(task => less(kinds.get(task.sort) ?? all, task.cost)), less(own, spent.own)]
    const sum = parts.reduce((a, b) => ({ low: a.low + b.low, likely: a.likely + b.likely, high: a.high + b.high })), within = (usd: number): number => Math.min(usd, room)
    return done.length ? { id: `G${n}`, low: within(sum.low), likely: within(sum.likely), high: within(sum.high) } : { id: `G${n}`, low: 0, likely: room, high: room }
  })
  const total = (key: keyof Range): number => open.reduce((sum, goal) => sum + goal[key], 0)
  return { low: total("low"), likely: total("likely"), high: total("high"), from: done.length, goals: open, free: done.length > 0 && costs.every(cost => cost === 0) }
}

/** One in four cost less than `low` and one in ten more than `high`. The middle is the average, because only averages can be added up. */
function rangeOf(costs: number[]): Range {
  if (!costs.length) return { low: 0, likely: 0, high: 0 }
  const sorted = costs.toSorted((a, b) => a - b), at = (share: number): number => sorted[Math.max(0, Math.ceil(share * sorted.length) - 1)]!, average = costs.reduce((a, b) => a + b, 0) / costs.length
  return { low: Math.min(at(0.25), average), likely: average, high: Math.max(at(0.9), average) }
}
const less = (range: Range, spent: number): Range => ({ low: Math.max(0, range.low - spent), likely: Math.max(0, range.likely - spent), high: Math.max(0, range.high - spent) })
