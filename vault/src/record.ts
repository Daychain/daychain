// Who used which secret, when and for what, and who changed one. SQLite, and it is
// only added to: the database itself refuses to change or delete a line. A use is
// written before anything is sent, so a full disk stops the sending. What came of
// it is a second line that points to the first.

import { Database } from "bun:sqlite"
import { chmodSync, closeSync, openSync } from "node:fs"
import type { ChangeLine, Id, Millis, Owner, SecretName, UseLine } from "../contract"

export type Result = UseLine["result"]
export type NewUse = Omit<UseLine, "id" | "at" | "result">

export interface VaultRecord {
  /** Throws when it cannot be written. Then nothing may be sent. */
  begin(use: NewUse): number
  /** What came of it. When this cannot be written, the line stays without an answer, which is true as far as anybody can prove. */
  end(line: number, result: Result): void
  /** Something that was refused before anything was sent. */
  refused(use: NewUse, why: Result): void
  /**
   * Holds off every other program that changes the vault, does `work`, and writes the line. When the line cannot be written, `undo`
   * puts things back. `work` gives null when there was nothing to change.
   */
  changing<T>(work: () => { line: Omit<ChangeLine, "id" | "at"> | null; undo(): void; result: T }): T
  /** `said` is the last answer that the service gave to the present value, whatever it was. */
  last(secret: SecretName, owner: Owner): { used: UseLine | null; refused: UseLine | null; said: UseLine | null }
  lines(ask: { secret?: SecretName; factory?: Id; task?: Id; before?: number; limit: number }): { uses: UseLine[]; changes: ChangeLine[] }
  close(): void
}

const FORM = `
CREATE TABLE IF NOT EXISTS line (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, what TEXT NOT NULL CHECK (what IN ('use', 'change')),
  secret TEXT NOT NULL, owner TEXT NOT NULL, factory TEXT, task TEXT, more TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS answer (line INTEGER PRIMARY KEY REFERENCES line (id), result TEXT NOT NULL, refused INTEGER NOT NULL) STRICT;
CREATE INDEX IF NOT EXISTS line_secret ON line (secret, owner, id);
CREATE INDEX IF NOT EXISTS line_task ON line (task, id) WHERE task IS NOT NULL;
${["line", "answer"].flatMap(table => ["UPDATE", "DELETE"].map(what => `CREATE TRIGGER IF NOT EXISTS ${table}_no_${what.toLowerCase()} BEFORE ${what} ON ${table} BEGIN SELECT RAISE(ABORT, 'The record is only added to.'); END;`)).join("\n")}
`
type Row = { id: number; at: number; what: "use" | "change"; secret: string; owner: string; factory: string | null; task: string | null; more: string; result: string | null }
const ROWS = "SELECT line.*, answer.result FROM line LEFT JOIN answer ON answer.line = line.id"

/** The same owner always gives the same text. */
export const ownerKey = (owner: Owner): string =>
  JSON.stringify(owner.kind === "machine" ? ["machine"] : owner.kind === "factory" ? ["factory", owner.factory] : owner.kind === "project" ? ["project", owner.factory, owner.project] : ["person", owner.person])
const ownerOf = (key: string): Owner => {
  const [kind, first, second] = JSON.parse(key) as string[]
  return kind === "machine" ? { kind } : kind === "factory" ? { kind, factory: first! } : kind === "project" ? { kind, factory: first!, project: second! } : { kind: "person", person: first as `person:${string}` }
}
/** 401: the service does not know this key. 403 is about what the key may do, so the key itself is fine. */
const isRefusal = (result: Result): boolean => typeof result === "number" ? result === 401 : result !== "handed" && result !== "no_answer"

export function openRecord(file: string, now: () => Millis): VaultRecord {
  // SQLite gives its two helper files the rights of this one.
  closeSync(openSync(file, "a", 0o600))
  chmodSync(file, 0o600)
  const db = new Database(file, { strict: true })
  db.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON;")
  db.transaction(() => db.exec(FORM)).immediate()

  const add = db.query<{ id: number }, [number, string, string, string, string | null, string | null, string]>("INSERT INTO line (at, what, secret, owner, factory, task, more) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id")
  const answer = db.query("INSERT INTO answer (line, result, refused) VALUES (?, ?, ?)")
  const begin = ({ secret, owner, factory, task, ...more }: NewUse): number => add.get(now(), "use", secret, ownerKey(owner), factory, task, JSON.stringify(more))!.id
  const end = (line: number, result: Result): void => void answer.run(line, JSON.stringify(result), isRefusal(result) ? 1 : 0)

  const useOf = ({ id, at, secret, owner, factory, task, more, result }: Row): UseLine => ({ id, at, secret, owner: ownerOf(owner), factory: factory!, task, ...(JSON.parse(more) as Pick<UseLine, "by" | "role" | "attempt" | "person" | "host" | "how">), result: result === null ? "no_answer" : (JSON.parse(result) as Result) })
  const changeOf = ({ id, at, secret, owner, more }: Row): ChangeLine => ({ id, at, secret, owner: ownerOf(owner), ...(JSON.parse(more) as Pick<ChangeLine, "by" | "what" | "note">) })
  const newest = (where: string) => db.query<Row, [string, string]>(`${ROWS} WHERE secret = ? AND owner = ? AND what = 'use' AND ${where} ORDER BY id DESC LIMIT 1`)
  const latest = newest("(answer.refused IS NULL OR answer.refused = 0)"), latestRefused = newest("answer.refused = 1"), latestSaid = newest("answer.result GLOB '[0-9]*'")
  const latestValue = db.query<{ id: number | null }, [string, string]>("SELECT MAX(id) AS id FROM line WHERE secret = ? AND owner = ? AND what = 'change' AND json_extract(more, '$.what') IN ('added', 'replaced', 'signed_in', 'renewed')")

  return {
    begin,
    end(line, result) { try { end(line, result) } catch { /* Then it reads "no_answer". */ } },
    refused(use, why) { try { db.transaction(() => end(begin(use), why)).immediate() } catch { /* Nothing was sent, so nothing has to be known. */ } },
    changing(work) {
      let undo: (() => void) | null = null
      try {
        return db.transaction(() => {
          const done = work()
          undo = done.undo
          if (done.line) { const { secret, owner, ...more } = done.line; add.get(now(), "change", secret, ownerKey(owner), null, null, JSON.stringify(more)) }
          return done.result
        }).immediate()
      } catch (error) {
        ;(undo as (() => void) | null)?.()
        throw error
      }
    },
    last(secret, owner) {
      const of = (row: Row | null): UseLine | null => row && useOf(row), key = ownerKey(owner), since = latestValue.get(secret, key)?.id ?? 0, said = latestSaid.get(secret, key)
      return { used: of(latest.get(secret, key)), refused: of(latestRefused.get(secret, key)), said: said && said.id > since ? useOf(said) : null }
    },
    lines({ secret, factory, task, before, limit }) {
      const wanted = [["secret", secret], ["factory", factory], ["task", task]].filter((pair): pair is [string, string] => pair[1] !== undefined)
      const most = Math.max(1, Math.min(1000, Math.floor(limit)))
      const rows = (what: Row["what"]): Row[] => {
        // A change belongs to a secret and to no factory or task.
        if (what === "change" && (factory !== undefined || task !== undefined)) return []
        const where = ["what = ?", ...wanted.map(([name]) => `${name} = ?`), ...(before === undefined ? [] : ["id < ?"])]
        return db.query<Row, (string | number)[]>(`${ROWS} WHERE ${where.join(" AND ")} ORDER BY id DESC LIMIT ?`).all(what, ...wanted.map(([, value]) => value), ...(before === undefined ? [] : [before]), most)
      }
      return { uses: rows("use").map(useOf), changes: rows("change").map(changeOf) }
    },
    close() { db.close() },
  }
}
