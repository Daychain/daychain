// What the factory knows about its own growing: what was missing, what was made
// of it, what that cost, and which parts are used. A file of its own in the state
// folder. Nothing of the factory itself is in here; that is in its files.

import { Database } from "bun:sqlite"
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import type { Id, Millis, Missing, Proposal, Wish } from "../contract"

const TABLES = `
CREATE TABLE IF NOT EXISTS missing (n INTEGER PRIMARY KEY, wish INTEGER NOT NULL, attempt INTEGER NOT NULL, task TEXT, role TEXT NOT NULL, kind TEXT NOT NULL, what TEXT NOT NULL, instead TEXT NOT NULL, minutes INTEGER NOT NULL, strangers INTEGER NOT NULL, at INTEGER NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS wish (n INTEGER PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL, words TEXT NOT NULL, state TEXT NOT NULL, proposal INTEGER, part TEXT, tries INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '') STRICT;
CREATE TABLE IF NOT EXISTS proposal (n INTEGER PRIMARY KEY, wish INTEGER NOT NULL, value TEXT NOT NULL, texts TEXT NOT NULL, stage TEXT NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS spent (n INTEGER PRIMARY KEY, wish INTEGER NOT NULL, usd REAL NOT NULL, what TEXT NOT NULL, at INTEGER NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS part (name TEXT PRIMARY KEY, by TEXT NOT NULL, since INTEGER NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS used (part TEXT NOT NULL, attempt INTEGER NOT NULL, task TEXT, what TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (part, attempt, what)) STRICT, WITHOUT ROWID;
`
type Row = Record<string, any>
/** How far a proposal is. "ready" waits for an answer or went in. */
export type Stage = "review" | "trial" | "ready"
/** The files of a change, in both forms: new to write it, old to take it back. */
export type Sides = Record<string, { before: string | null; after: string | null }>
export type Kept = { proposal: Proposal; sides: Sides; stage: Stage }
export type KeptWish = Wish & { kind: Missing["kind"]; words: string[]; /** The part that came out of it, for example "skills/release-notes". */ part: string | null; tries: number }

const number = (id: Id, letter: string): number => { const found = new RegExp(`^${letter}([1-9]\\d{0,14})$`).exec(id); if (!found) throw new Error("There is no such entry."); return Number(found[1]) }

export type Store = ReturnType<typeof openStore>
export function openStore(folder: string) {
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  const db = new Database(join(folder, "grow.db"), { create: true, strict: true })
  db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 5000;")
  db.exec(TABLES)
  const one = (sql: string, ...values: any[]): Row | null => db.query(sql).get(...values) as Row | null
  const all = (sql: string, ...values: any[]): Row[] => db.query(sql).all(...values) as Row[]
  const run = (sql: string, ...values: any[]): void => void db.query(sql).run(...values)
  const add = (sql: string, ...values: any[]): number => Number(db.query(sql).run(...values).lastInsertRowid)
  const note = (row: Row): Missing => ({ id: `N${row.n}`, attempt: row.attempt, task: row.task, role: row.role, kind: row.kind, what: row.what, instead: row.instead, minutes: row.minutes, afterStrangers: !!row.strangers, at: row.at })
  const wish = (row: Row): KeptWish => {
    const notes = all("SELECT n, task, attempt FROM missing WHERE wish = ? ORDER BY n", row.n)
    // A session without a task counts for itself.
    return { id: `W${row.n}`, title: row.title, missing: notes.map(item => `N${item.n}`), tasks: new Set(notes.map(item => item.task ?? `attempt ${item.attempt}`)).size, state: row.state, proposal: row.proposal === null ? null : `P${row.proposal}`, kind: row.kind, words: JSON.parse(row.words), part: row.part, tries: row.tries, note: row.note }
  }
  const kept = (row: Row): Kept => ({ proposal: JSON.parse(row.value), sides: JSON.parse(row.texts), stage: row.stage })

  return {
    close: () => db.close(),
    together: <T>(work: () => T): T => db.transaction(work).immediate(),

    note: (item: Omit<Missing, "id">, to: Id): Missing => note(one("SELECT * FROM missing WHERE n = ?", add("INSERT INTO missing (wish, attempt, task, role, kind, what, instead, minutes, strangers, at) VALUES (?,?,?,?,?,?,?,?,?,?)", number(to, "W"), item.attempt, item.task, item.role, item.kind, item.what, item.instead, item.minutes, item.afterStrangers ? 1 : 0, item.at))!),
    notes: (of: Id): Missing[] => all("SELECT * FROM missing WHERE wish = ? ORDER BY n", number(of, "W")).map(note),
    ofSession: (attempt: number): number => one("SELECT COUNT(*) n FROM missing WHERE attempt = ?", attempt)!.n,

    newWish: (kind: Missing["kind"], title: string, words: string[]): KeptWish => wish(one("SELECT * FROM wish WHERE n = ?", add("INSERT INTO wish (kind, title, words, state) VALUES (?,?,?,'collecting')", kind, title, JSON.stringify(words)))!),
    wish: (id: Id): KeptWish | null => { const row = one("SELECT * FROM wish WHERE n = ?", number(id, "W")); return row && wish(row) },
    wishes: (): KeptWish[] => all("SELECT * FROM wish ORDER BY n").map(wish),
    setWish: (id: Id, to: Partial<Pick<KeptWish, "state" | "proposal" | "part" | "tries" | "note">>): void => { for (const [key, value] of Object.entries(to)) run(`UPDATE wish SET ${key} = ? WHERE n = ?`, key === "proposal" && value !== null ? number(value as Id, "P") : value, number(id, "W")) },

    /** `make` gets the id it will have. */
    newProposal: (of: Id, make: (id: Id) => Proposal, sides: Sides, stage: Stage): Kept => { const n = add("INSERT INTO proposal (wish, value, texts, stage) VALUES (?, '{}', ?, ?)", number(of, "W"), JSON.stringify(sides), stage), proposal = make(`P${n}`); run("UPDATE proposal SET value = ? WHERE n = ?", JSON.stringify(proposal), n); return { proposal, sides, stage } },
    proposal: (id: Id): Kept | null => { const row = one("SELECT * FROM proposal WHERE n = ?", number(id, "P")); return row && kept(row) },
    setProposal: ({ proposal, sides, stage }: Kept): void => run("UPDATE proposal SET value = ?, texts = ?, stage = ? WHERE n = ?", JSON.stringify(proposal), JSON.stringify(sides), stage, number(proposal.id, "P")),

    /** Written down before it is spent. What it really was comes afterwards. */
    spend: (of: Id, usd: number, what: string, at: Millis): number => add("INSERT INTO spent (wish, usd, what, at) VALUES (?,?,?,?)", number(of, "W"), usd, what, at),
    really: (line: number, usd: number): void => run("UPDATE spent SET usd = ? WHERE n = ?", usd, line),
    spentSince: (at: Millis): number => one("SELECT COALESCE(SUM(usd), 0) usd FROM spent WHERE at > ?", at)!.usd,
    spentOn: (of: Id): number => Number(one("SELECT COALESCE(SUM(usd), 0) usd FROM spent WHERE wish = ?", number(of, "W"))!.usd.toFixed(6)),

    part: (name: string): { by: "factory" | "person"; since: Millis } | null => one("SELECT by, since FROM part WHERE name = ?", name) as { by: "factory" | "person"; since: Millis } | null,
    setPart: (name: string, by: "factory" | "person", since: Millis): void => run("INSERT INTO part (name, by, since) VALUES (?,?,?) ON CONFLICT DO UPDATE SET by = excluded.by, since = excluded.since", name, by, since),
    dropPart: (name: string): void => run("DELETE FROM part WHERE name = ?", name),
    use: (part: string, attempt: number, task: Id | null, what: string, at: Millis): void => run("INSERT INTO used (part, attempt, task, what, at) VALUES (?,?,?,?,?) ON CONFLICT DO NOTHING", part, attempt, task, what, at),
    usesOf: (part: string, since: Millis): { offered: number; opened: number; helped: number; lastOpened: Millis | null } => { const row = one("SELECT SUM(what = 'offered') offered, SUM(what = 'opened') opened, SUM(what = 'helped') helped, MAX(CASE WHEN what = 'opened' THEN at END) last FROM used WHERE part = ? AND at >= ?", part, since)!; return { offered: row.offered ?? 0, opened: row.opened ?? 0, helped: row.helped ?? 0, lastOpened: row.last } },
    tasksOffered: (part: string, after: Millis): number => one("SELECT COUNT(DISTINCT COALESCE(task, 'attempt ' || attempt)) n FROM used WHERE part = ? AND what = 'offered' AND at > ?", part, after)!.n,
  }
}
