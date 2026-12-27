// Every question that was ever asked, also those that are settled: who answered,
// what, and whether the work has gone on with it since.

import type { Id, Millis, Principal, Question } from "../contract"
import { numberOf, part, type Book, type Place, type Row } from "./record"

export type Settled = {
  /** Null when the record does not say it, as for an answer from before commands were kept. */
  by: Principal | null
  /** Key of the option that was chosen. Null for an answer in words only. */
  option: string | null
  words: string
  at: Millis
  /** "received": it is on record and counts for all that comes. "continued": the work has gone on with it. */
  state: "received" | "continued"
}
export type Asked = Question & { answered: Settled | null; /** When nobody needed the answer any more. */ withdrawn: Millis | null; /** Who took it back by hand, and what they said. Null: the engine itself did not need it any more. */ back: { by: Principal | null; words: string } | null }

export function questions(book: Book) {
  const open = (rows: Row[]): Asked[] => {
    const answers = commandsOf(rows.filter(row => row.state !== "open" && row.answer !== null).map(row => row.n))
    return rows.map(row => {
      const said = answers.get(row.n), at = row.answered ?? row.at
      return {
        id: `Q${row.n}`, class: row.class, task: row.task === null ? null : `T${row.task}`, goal: row.goal === null ? null : `G${row.goal}`, question: row.question, advice: row.advice, options: JSON.parse(row.options), card: row.card ? JSON.parse(row.card) : null, state: row.state, answer: row.answer, at: row.at,
        answered: row.state === "answered" ? { by: said?.by ?? null, option: said?.option ?? null, words: row.answer ?? "", at, state: goesOn(row, at) ? "continued" : "received" } : null, withdrawn: row.state === "withdrawn" ? at : null, back: row.state === "withdrawn" && row.answer !== null ? { by: said?.by ?? null, words: row.answer } : null,
      }
    })
  }

  /** The question itself does not say who answered. The command does that settled it, and the last one counts. When a program passed the answer on, that is the person who said yes to it. */
  function commandsOf(numbers: number[]): Map<number, { by: Principal; option: string | null }> {
    const found = !numbers.length ? [] : book.all(
      `SELECT COALESCE(json_extract(body, '$.yes'), actor) actor, json_extract(body, '$.question') question, json_extract(body, '$.option') option FROM command
       WHERE kind IN ('question.answer', 'question.correct', 'question.withdraw') AND ok = 1 AND json_valid(body) AND json_extract(body, '$.question') IN (SELECT 'Q' || value FROM json_each(?)) ORDER BY id`, JSON.stringify(numbers))
    return new Map(found.map(row => [Number(row.question.slice(1)), { by: row.actor, option: row.option }]))
  }

  /** Whether anything was done with the answer: a step began after it, what it was about is over, or it was about nothing that is worked on. */
  function goesOn({ task, goal }: Row, at: Millis): boolean {
    if (task === null && goal === null) return true
    const [table, column, n] = task === null ? ["goal", "goal", goal] : ["task", "task", task]
    const state = book.one(`SELECT ${table === "goal" ? "state" : "status"} state FROM ${table} WHERE n = ?`, n)?.state as string
    return ["done", "done_with_exceptions", "canceled"].includes(state) || book.one(`SELECT 1 FROM attempt WHERE ${column} = ? AND started >= ? LIMIT 1`, n, at) !== null
      || book.one(`SELECT 1 FROM lease WHERE ended IS NULL AND ${column} = ? AND started >= ? LIMIT 1`, n, at) !== null
  }

  return {
    list(place: Place & { /** "settled": answered or withdrawn. */ state?: Question["state"] | "settled" | undefined; goal?: Id | undefined }): Asked[] {
      const { where, order, value } = part("n", place), goal = place.goal === undefined ? null : numberOf("G", place.goal) ?? 0
      return open(book.all(`SELECT * FROM question WHERE ${where} AND (? IS NULL OR state = ? OR (? = 'settled' AND state <> 'open')) AND (? IS NULL OR goal = ? OR task IN (SELECT n FROM task WHERE goal = ?)) ORDER BY ${order} LIMIT ?`, value, place.state ?? null, place.state ?? null, place.state ?? null, goal, goal, goal, place.limit))
    },
    get: (id: Id): Asked | null => { const n = numberOf("Q", id), row = n === null ? null : book.one("SELECT * FROM question WHERE n = ?", n); return row && open([row])[0]! },
  }
}
