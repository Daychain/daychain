// What the factory achieved in a stretch of time. The counting is that of
// loop/outcomes.ts. This only hands it the rows that such a stretch needs, so
// that a year of work is not read to answer for a week.

import type { Attempt, Id, Millis, Question } from "../contract"
import { outcomes, type Outcomes } from "../loop/outcomes"
import type { Signal } from "../loop/signals"
import type { Book, Row } from "./record"

export function outcomesOf(book: Book, from: Millis, to: Millis, signals: () => Pick<Signal, "goal" | "firstSeen">[] = () => []): Outcomes {
  // A merged task does not change afterwards, so its last change is the merge.
  const merged = book.all("SELECT n, goal, updated FROM task WHERE stage = 'merged' AND updated >= ? AND updated < ?", from, to)
  return outcomes({
    merges: () => merged.map(({ n, goal, updated }) => ({ task: `T${n}`, goal: `G${goal}`, at: updated })),
    // What ended in this time, and every try at what was merged in it, also those from before.
    attempts: () => book.all(
      `SELECT a.id, a.goal, a.task, a.role, a.outcome, a.reason, a.started, a.ended, COALESCE(SUM(s.cost), 0) cost FROM attempt a LEFT JOIN spend s ON s.attempt = a.id
       WHERE (a.ended >= ? AND a.ended < ?) OR a.task IN (SELECT value FROM json_each(?)) GROUP BY a.id`, from, to, JSON.stringify(merged.map(row => row.n))).map(tried),
    questions: () => book.all("SELECT class, state, at FROM question WHERE at >= ? AND at < ?", from, to) as Question[],
    goals: () => book.all("SELECT n, created FROM goal WHERE n IN (SELECT value FROM json_each(?))", JSON.stringify([...new Set(merged.map(row => row.goal))])).map(({ n, created }): { id: Id; created: Millis } => ({ id: `G${n}`, created })),
    signals,
  }, from, to)
}

/** Only what is counted. The rest of an attempt, its route above all, would cost more to read than all the counting. */
const tried = (row: Row): Attempt => ({ ...row, goal: `G${row.goal}`, task: row.task === null ? null : `T${row.task}` }) as unknown as Attempt
