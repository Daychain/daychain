// A factory that follows a script: what loop/ needs of the engine and the service, and nothing else. It keeps its goals in a file of its own when it
// is given one, because an engine goes on while the service is killed.

import { Database } from "bun:sqlite"
import type { Factory, GoalNow, GoalOrder, Limits, Measured, News, Who } from "../../src/loop"

export const DAY = 86_400_000
/** A Sunday noon. Every test has a clock of its own that starts here. */
export const START = Date.UTC(2026, 11, 27, 12)
export const ANNA: Who = { kind: "person", id: "anna", name: "Anna" }
export const QUIN: Who = { kind: "foreman", id: "orchestrator", name: "Quin" }
export const STRANGER: Who = { kind: "outside", id: "u77", name: "mallory" }

/** How a goal ends when its turn comes. "open": it goes on. */
export type Ending = "done" | "partly" | "stopped" | "no-proof" | "canceled" | "open" | "paused"
export type Script = {
  /** One for each goal, in the order in which they are made. The last one is used again. */
  endings: Ending[]
  /** Why there is no time, or null. */
  busy: string | null
  limits: Limits
  guarded: (paths: string[]) => string | null
  /** The engine says no to every start, with this note. */
  says: string | null
  /** Starts after which the answer gets lost, although the goal was made. */
  lost: number
  /** It does not answer at all. */
  silent: boolean
  /** Versions that have a repair in them, by the commit of the repair. "?" is one that it knows nothing about. */
  has: (version: string, revision: string) => boolean | null
  /** Whether a repair is on the main branch. Null: nobody can read it. */
  main: boolean | null
  measure: (what: string, from: number, to: number) => Measured | null
  /** Names of people. */
  hide: string[]
}

type Row = { n: number; pointer: string; title: string; text: string; budget: number | null; by: string | null; state: string }

export function standIn(o: { file?: string; script?: Partial<Script> } = {}) {
  const db = new Database(o.file ?? ":memory:", { create: true })
  db.run("PRAGMA busy_timeout = 5000")
  // The real engine has to give the same: one goal for one pointer.
  db.run("CREATE TABLE IF NOT EXISTS goal(n INTEGER PRIMARY KEY, pointer TEXT NOT NULL UNIQUE, title TEXT NOT NULL, text TEXT NOT NULL, budget REAL, by TEXT, state TEXT NOT NULL, canceled TEXT)")
  db.run("CREATE TABLE IF NOT EXISTS told(n INTEGER PRIMARY KEY, news TEXT NOT NULL, kind TEXT NOT NULL, says TEXT NOT NULL)")
  const script: Script = {
    endings: ["done"], busy: null, limits: { goalUsd: 10, dayUsd: 40, spentUsd: 0 }, guarded: () => null, says: null, lost: 0, silent: false, has: () => false, main: false, measure: () => null, hide: [], ...o.script,
  }
  const calls: string[] = []
  const goals = (): Row[] => db.query("SELECT * FROM goal ORDER BY n").all() as Row[]
  const answer = (call: string): void => { calls.push(call); if (script.silent) throw new Error("The engine does not answer.") }
  const endingOf = (n: number): Ending => script.endings[Math.min(n, script.endings.length) - 1] ?? "done"

  const factory: Factory = {
    async start(_project, order: GoalOrder) {
      answer("start")
      if (script.says !== null) return { goal: null, note: script.says }
      db.run("INSERT OR IGNORE INTO goal(pointer, title, text, budget, by, state) VALUES(?,?,?,?,?,'open')", [order.pointer, order.title, order.text, order.budgetUsd, order.by])
      const { n } = db.query("SELECT n FROM goal WHERE pointer=?").get(order.pointer) as { n: number }
      if (script.lost > 0) { script.lost--; throw new Error("The line broke before the answer came.") }
      return { goal: `G${n}`, note: "The goal is created." }
    },
    async begun(_project, pointer) { answer("begun"); const found = db.query("SELECT n FROM goal WHERE pointer=?").get(pointer) as { n: number } | null; return found && `G${found.n}` },
    async goal(_project, goal): Promise<GoalNow | null> {
      answer("goal")
      const n = Number(goal.slice(1))
      if (!goals().some(row => row.n === n)) return null
      const ending = endingOf(n), point = (what: string, proven: boolean) => ({ what, proven }), base = { id: goal, ended: null, revision: null, reason: "", points: [], byPerson: false, still: null }
      if (goals().some(row => row.n === n && row.state === "canceled")) return { ...base, state: "canceled", byPerson: true, reason: "It was taken back." }
      if (ending === "open") return { ...base, state: "open", reason: "An agent works on it." }
      if (ending === "paused") return { ...base, state: "open", reason: "Its budget is used up.", still: "Its budget is used up." }
      if (ending === "canceled") return { ...base, state: "canceled", byPerson: true, reason: "Anna does not want it any more." }
      if (ending === "stopped") return { ...base, state: "partly", byPerson: true, reason: "A person stopped it when its budget was used up.", revision: `c${n}`, points: [point("Customers can pay on Fridays", false)] }
      if (ending === "no-proof") return { ...base, state: "done", revision: `c${n}` }
      return { ...base, state: ending, revision: `c${n}`, points: [point("Customers can pay on Fridays", true), point("The amount is right on every day", ending === "done")] }
    },
    async busy() { answer("busy"); return script.busy ?? (goals().some(row => row.state === "open" && ["open", "paused"].includes(endingOf(row.n))) ? "A goal is under way." : null) },
    async limits() { answer("limits"); return script.limits },
    async guarded(_project, paths) { answer("guarded"); return script.guarded(paths) },
    async contains(_project, version, revision) { answer("contains"); return script.has(version, revision) },
    async cancel(_project, goal, by, why) { answer("cancel"); if (db.run("UPDATE goal SET state='canceled', canceled=? WHERE n=?", [`${by}: ${why}`, Number(goal.slice(1))]).changes !== 1) throw new Error("There is no such goal.") },
    async onMain() { answer("onMain"); return script.main },
    async measure(_project, what, from, to) { answer("measure"); return script.measure(what, from, to) },
    // What is told again with the same name is told once, as notices/ does it.
    tell(news: News) { calls.push("tell"); if (!db.query("SELECT 1 FROM told WHERE news=?").get(news.news)) db.run("INSERT INTO told(news, kind, says) VALUES(?,?,?)", [news.news, news.kind, news.says]) },
    hide: () => ({ people: script.hide, words: [] }),
  }
  return { factory, script, calls, goals, told: () => db.query("SELECT news, kind, says FROM told ORDER BY n").all() as { news: string; kind: string; says: string }[], close: () => db.close() }
}
export type StandIn = ReturnType<typeof standIn>
