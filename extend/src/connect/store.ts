// connectors.db of a factory: every call, every change outside with its content,
// and what a person said to it. And the approved texts, each in a file with the
// name of its digest.

import { Database } from "bun:sqlite"
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { randomUUID } from "node:crypto"
import { join } from "node:path"
import type { Role } from "../../../engine/src/contract"
import { digest } from "../../../factory/src/files"
import type { CallLine, Id, Millis, OutsideCall, Principal, ToolResult } from "../../contract"

const TABLES = `
CREATE TABLE IF NOT EXISTS call (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, connector TEXT NOT NULL, tool TEXT NOT NULL, attempt INTEGER NOT NULL, task TEXT, role TEXT NOT NULL, host TEXT NOT NULL,
  args TEXT NOT NULL, effect TEXT NOT NULL, ok INTEGER NOT NULL, why TEXT NOT NULL, bytes INTEGER NOT NULL, ms INTEGER NOT NULL, usd REAL NOT NULL) STRICT;
CREATE INDEX IF NOT EXISTS call_day ON call (connector, at);
CREATE INDEX IF NOT EXISTS call_attempt ON call (attempt, connector);
CREATE TABLE IF NOT EXISTS outside (n INTEGER PRIMARY KEY AUTOINCREMENT, connector TEXT NOT NULL, tool TEXT NOT NULL, args TEXT NOT NULL, digest TEXT NOT NULL, text TEXT NOT NULL, about TEXT NOT NULL, heavy INTEGER NOT NULL,
  attempt INTEGER NOT NULL, role TEXT NOT NULL, task TEXT, goal TEXT, by TEXT NOT NULL, person TEXT, strangers INTEGER NOT NULL, asked_at INTEGER NOT NULL, state TEXT NOT NULL, settled_by TEXT, settled_at INTEGER, answer TEXT) STRICT;
CREATE INDEX IF NOT EXISTS outside_task ON outside (task, state);
CREATE TABLE IF NOT EXISTS paused (connector TEXT PRIMARY KEY, by TEXT NOT NULL, at INTEGER NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS goal_yes (goal TEXT NOT NULL, connector TEXT NOT NULL, tool TEXT NOT NULL, text TEXT NOT NULL, by TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (goal, connector, tool, text)) STRICT;
CREATE TABLE IF NOT EXISTS strangers (attempt INTEGER PRIMARY KEY) STRICT;
`

type Row = Record<string, any>
/** What is kept besides: `text` is the digest of the tool it was asked of, `person` the one who gave the goal. */
export type Kept = OutsideCall & { text: string; role: Role; person: `person:${string}` | null }

export type Store = ReturnType<typeof openStore>

export function openStore(folder: string) {
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  const db = new Database(join(folder, "connectors.db"), { create: true, strict: true })
  db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 5000;")
  db.exec(TABLES)
  const one = (sql: string, ...values: any[]): Row | null => db.query(sql).get(...values) as Row | null
  const all = (sql: string, ...values: any[]): Row[] => db.query(sql).all(...values) as Row[]
  const run = (sql: string, ...values: any[]): number => db.query(sql).run(...values).changes
  const kept = (row: Row): Kept => ({
    id: `O${row.n}`, connector: row.connector, tool: row.tool, args: JSON.parse(row.args), digest: row.digest, about: row.about, heavy: !!row.heavy, attempt: row.attempt, task: row.task, goal: row.goal, by: row.by,
    afterStrangers: !!row.strangers, askedAt: row.asked_at, state: row.state, settled: row.settled_by === null ? null : { by: row.settled_by, at: row.settled_at }, answer: row.answer === null ? null : JSON.parse(row.answer),
    text: row.text, role: row.role, person: row.person,
  })
  const number = (id: Id): number => { const found = /^O([1-9]\d{0,14})$/.exec(id); if (!found) throw new Error("There is no such call."); return Number(found[1]) }

  return {
    /** Written before anything is sent, so that no call is ever missing. */
    begin: (line: Omit<CallLine, "id" | "ok" | "why" | "bytes" | "ms">): number =>
      Number(db.query("INSERT INTO call (at, connector, tool, attempt, task, role, host, args, effect, ok, why, bytes, ms, usd) VALUES (?,?,?,?,?,?,?,?,?,0,'no answer yet',0,0,?)").run(line.at, line.connector, line.tool, line.attempt, line.task, line.role, line.host, line.args, line.effect, line.usd).lastInsertRowid),
    end: (id: number, ok: boolean, why: string, bytes: number, ms: number): void => void run("UPDATE call SET ok = ?, why = ?, bytes = ?, ms = ? WHERE id = ?", ok ? 1 : 0, why, bytes, ms, id),
    /** The money of a call that was never sent. */
    free: (id: number): void => void run("UPDATE call SET usd = 0 WHERE id = ?", id),
    calls: ({ connector, before, limit }: { connector?: string; before?: number; limit: number }): CallLine[] =>
      all("SELECT * FROM call WHERE (?1 IS NULL OR connector = ?1) AND (?2 IS NULL OR id < ?2) ORDER BY id DESC LIMIT ?3", connector ?? null, before ?? null, Math.min(Math.max(1, limit), 500)).map(row => ({ ...row, ok: !!row.ok }) as CallLine),
    ofSession: (attempt: number, connector: string): number => one("SELECT COUNT(*) n FROM call WHERE attempt = ? AND connector = ?", attempt, connector)!.n,
    since: (connector: string, at: Millis): { calls: number; usd: number } => { const row = one("SELECT COUNT(*) n, COALESCE(SUM(usd), 0) usd FROM call WHERE connector = ? AND at >= ?", connector, at)!; return { calls: row.n, usd: row.usd } },

    ask: (call: Omit<Kept, "id" | "settled" | "answer">): Kept => {
      const n = Number(db.query("INSERT INTO outside (connector, tool, args, digest, text, about, heavy, attempt, role, task, goal, by, person, strangers, asked_at, state) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .run(call.connector, call.tool, JSON.stringify(call.args), call.digest, call.text, call.about, call.heavy ? 1 : 0, call.attempt, call.role, call.task, call.goal, call.by, call.person, call.afterStrangers ? 1 : 0, call.askedAt, call.state).lastInsertRowid)
      return kept(one("SELECT * FROM outside WHERE n = ?", n)!)
    },
    outside: (id: Id): Kept => { const row = one("SELECT * FROM outside WHERE n = ?", number(id)); if (!row) throw new Error("There is no such call."); return kept(row) },
    /** True for the one who changed it. A second answer to the same question changes nothing. */
    move: (id: Id, from: OutsideCall["state"], to: OutsideCall["state"], by: Principal, at: Millis): boolean => run("UPDATE outside SET state = ?, settled_by = ?, settled_at = ? WHERE n = ? AND state = ?", to, by, at, number(id), from) === 1,
    settle: (id: Id, state: OutsideCall["state"], answer: ToolResult): void => void run("UPDATE outside SET state = ?, answer = ? WHERE n = ?", state, JSON.stringify(answer), number(id)),
    /** The same call, asked before in the same work and not answered yet. */
    same: (digest: string, task: Id | null, attempt: number): Kept | null => { const row = one("SELECT * FROM outside WHERE digest = ? AND state = 'waiting' AND (task IS ? OR attempt = ?) ORDER BY n DESC LIMIT 1", digest, task, attempt); return row && kept(row) },
    /** Whether nobody knows if exactly this has happened already. */
    mayHaveHappened: (digest: string): boolean => one("SELECT 1 FROM outside WHERE digest = ? AND state = 'unknown'", digest) !== null,
    waiting: (attempt: number): number => one("SELECT COUNT(*) n FROM outside WHERE attempt = ? AND state = 'waiting'", attempt)!.n,
    answers: (task: Id): Kept[] => all("SELECT * FROM (SELECT * FROM outside WHERE task = ? AND answer IS NOT NULL ORDER BY n DESC LIMIT 20) ORDER BY n", task).map(kept),
    /** What was on its way when the service stopped. Nobody knows what became of it. */
    lost: (answer: ToolResult): number => run("UPDATE outside SET state = 'unknown', answer = ? WHERE state = 'sending'", JSON.stringify(answer)),

    paused: (connector: string): { by: Principal; at: Millis } | null => one("SELECT by, at FROM paused WHERE connector = ?", connector) as { by: Principal; at: Millis } | null,
    pause: (connector: string, by: Principal, at: Millis): void => void run("INSERT INTO paused VALUES (?,?,?) ON CONFLICT DO NOTHING", connector, by, at),
    resume: (connector: string): void => void run("DELETE FROM paused WHERE connector = ?", connector),
    goalYes: (goal: Id, connector: string, tool: string, text: string): Principal | null => one("SELECT by FROM goal_yes WHERE goal = ? AND connector = ? AND tool = ? AND text = ?", goal, connector, tool, text)?.by ?? null,
    sayGoalYes: (goal: Id, connector: string, tool: string, text: string, by: Principal, at: Millis): void => void run("INSERT INTO goal_yes VALUES (?,?,?,?,?,?) ON CONFLICT DO NOTHING", goal, connector, tool, text, by, at),
    readStrangers: (attempt: number): void => void run("INSERT INTO strangers VALUES (?) ON CONFLICT DO NOTHING", attempt),
    hasReadStrangers: (attempt: number): boolean => one("SELECT 1 FROM strangers WHERE attempt = ?", attempt) !== null,
    close: (): void => db.close(),
  }
}

// ── The approved texts ───────────────────────────────────────────────────────

export type Texts = { read(digest: string): string | null; keep(whole: string): void }
export function openTexts(folder: string): Texts {
  const place = (of: string): string => join(folder, "texts", `${of.slice(7)}.json`), known = (of: string): boolean => /^sha256:[0-9a-f]{64}$/.test(of)
  return {
    /** Only when it still is what the digest says. */
    read(of) {
      if (!known(of) || !existsSync(place(of))) return null
      const text = readFileSync(place(of), "utf8")
      return digest(text) === of ? text : null
    },
    keep(whole) {
      const of = digest(whole)
      if (this.read(of) !== null) return
      mkdirSync(join(folder, "texts"), { recursive: true, mode: 0o700 })
      const fresh = `${place(of)}.${randomUUID()}`
      writeFileSync(fresh, whole, { mode: 0o600, flag: "wx" })
      renameSync(fresh, place(of))
    },
  }
}
