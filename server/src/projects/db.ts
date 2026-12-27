// service.db: what the service knows of itself. Its projects, its log and what is wrong. The record of the work is in the databases of the
// engines, and people and what was read from engines are in control.db.

import { Database } from "bun:sqlite"
import { chmodSync } from "node:fs"

// One entry for each version of the form, applied in order and never changed afterwards.
const FORMS = [
  `
  CREATE TABLE project(
    id TEXT PRIMARY KEY, name TEXT NOT NULL, folder TEXT, ours INTEGER NOT NULL, tree TEXT, part TEXT, starter TEXT,
    state TEXT NOT NULL, said TEXT NOT NULL DEFAULT '{}', made INTEGER NOT NULL, archived INTEGER
  ) STRICT;
  CREATE TABLE line(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, level INTEGER NOT NULL, part TEXT NOT NULL, line TEXT NOT NULL) STRICT;
  CREATE INDEX line_part ON line(part, id);
  CREATE TABLE trouble(id TEXT PRIMARY KEY, since INTEGER NOT NULL) STRICT, WITHOUT ROWID;
  `,
]

export function openServiceDb(path: string): Database {
  const db = new Database(path, { create: true })
  try {
    if (path !== ":memory:") chmodSync(path, 0o600)
    db.run("PRAGMA busy_timeout = 5000")
    db.run("PRAGMA journal_mode = WAL")
    db.run("PRAGMA synchronous = NORMAL")
    const { user_version: at } = db.query("PRAGMA user_version").get() as { user_version: number }
    if (at > FORMS.length) throw new Error(`${path} was written by a newer Daychain. Start that one.`)
    for (let form = at; form < FORMS.length; form++) db.transaction(() => { db.run(FORMS[form]!); db.run(`PRAGMA user_version = ${form + 1}`) })()
    return db
  } catch (error) {
    db.close()
    throw error
  }
}
