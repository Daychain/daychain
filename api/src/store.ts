// api.db: what the calls need to remember themselves. Everything about the work stays with the engine and the service's own store.
// Of a sign-in only its SHA-256 is here, and of a word only what argon2id makes of it.

import { Database, type SQLQueryBindings } from "bun:sqlite"
import { chmodSync } from "node:fs"

export type Row = Record<string, any>
type Bind = SQLQueryBindings
export type ApiStore = {
  all(sql: string, ...values: Bind[]): Row[]
  one(sql: string, ...values: Bind[]): Row | null
  /** How many rows it changed. */
  run(sql: string, ...values: Bind[]): number
  /** All of it or nothing. Calls may be nested. Nobody else writes in between. */
  write<T>(work: () => T): T
  get(name: string): string | null
  set(name: string, value: string | null): void
  close(): void
}

// One entry for each version, in order, and never changed afterwards.
const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE kv(name TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;

  CREATE TABLE program(
    id TEXT PRIMARY KEY, name TEXT NOT NULL, person TEXT NOT NULL, kind TEXT NOT NULL, says TEXT, trusts TEXT, rights TEXT NOT NULL,
    made INTEGER NOT NULL, used INTEGER, state TEXT NOT NULL
  ) STRICT;
  -- kind: "key" (its own), "access" and "renew" (given to a browser client). family: all that came from one yes.
  CREATE TABLE sign(
    hash TEXT PRIMARY KEY, program TEXT NOT NULL REFERENCES program(id), kind TEXT NOT NULL, client TEXT NOT NULL, resource TEXT NOT NULL, family TEXT NOT NULL,
    made INTEGER NOT NULL, ends INTEGER NOT NULL, spent INTEGER
  ) STRICT;
  CREATE INDEX sign_program ON sign(program);
  CREATE TABLE used(program TEXT NOT NULL, day TEXT NOT NULL, calls INTEGER NOT NULL DEFAULT 0, goals INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(program, day)) STRICT;
  -- What a program began: goals it started and tasks it had tried again. base: what it had cost by then. day_base: what it had cost when this day began.
  CREATE TABLE begun(
    project TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, program TEXT NOT NULL, at INTEGER NOT NULL, budget REAL, base REAL NOT NULL, total REAL NOT NULL,
    day TEXT NOT NULL, day_base REAL NOT NULL, open INTEGER NOT NULL, PRIMARY KEY(project, kind, id, program)
  ) STRICT;

  CREATE TABLE ask(
    id TEXT PRIMARY KEY, code TEXT NOT NULL, operation TEXT NOT NULL, input TEXT NOT NULL, same TEXT NOT NULL, guard TEXT, project TEXT, by_whom TEXT NOT NULL,
    program TEXT, person TEXT NOT NULL, own INTEGER NOT NULL, needs TEXT NOT NULL, does TEXT NOT NULL, costs TEXT, words TEXT, digest TEXT NOT NULL,
    made INTEGER NOT NULL, ends INTEGER NOT NULL, state TEXT NOT NULL, settled_by TEXT, settled INTEGER, result TEXT, proof TEXT, gives TEXT
  ) STRICT;
  CREATE INDEX ask_code ON ask(code, made);
  CREATE INDEX ask_open ON ask(ends) WHERE state = 'open';
  -- The same request again, for a while.
  CREATE TABLE allowed(program TEXT NOT NULL, same TEXT NOT NULL, until INTEGER NOT NULL, ask TEXT NOT NULL, PRIMARY KEY(program, same)) STRICT;

  CREATE TABLE proof(id TEXT PRIMARY KEY, person TEXT NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, data TEXT NOT NULL, made INTEGER NOT NULL, used INTEGER) STRICT;
  CREATE INDEX proof_person ON proof(person);
  CREATE TABLE challenge(value TEXT PRIMARY KEY, person TEXT NOT NULL, digest TEXT NOT NULL, ends INTEGER NOT NULL) STRICT;
  CREATE TABLE wrong(person TEXT NOT NULL, kind TEXT NOT NULL, tries INTEGER NOT NULL, until INTEGER NOT NULL, PRIMARY KEY(person, kind)) STRICT;

  -- state: "running", "done". run: which start of the service it belongs to.
  CREATE TABLE key(
    who TEXT NOT NULL, key TEXT NOT NULL, operation TEXT NOT NULL, body TEXT NOT NULL, state TEXT NOT NULL, run TEXT NOT NULL, at INTEGER NOT NULL,
    status INTEGER, answer TEXT, PRIMARY KEY(who, key)
  ) STRICT;
  CREATE INDEX key_at ON key(at);

  CREATE TABLE job(
    id TEXT PRIMARY KEY, operation TEXT NOT NULL, project TEXT, who TEXT NOT NULL, by_whom TEXT NOT NULL, state TEXT NOT NULL, says TEXT NOT NULL, part REAL,
    result TEXT, error TEXT, made INTEGER NOT NULL, ended INTEGER
  ) STRICT;

  -- AUTOINCREMENT: a number is never given twice, also not after old events went.
  CREATE TABLE event(n INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, type TEXT NOT NULL, project TEXT, id TEXT, says TEXT NOT NULL, data TEXT, only_for TEXT) STRICT;
  CREATE INDEX event_at ON event(at);
  CREATE TABLE place(project TEXT PRIMARY KEY, at TEXT NOT NULL) STRICT;

  CREATE TABLE hook(
    id TEXT PRIMARY KEY, url TEXT NOT NULL, types TEXT NOT NULL, projects TEXT, whole INTEGER NOT NULL, state TEXT NOT NULL, by_whom TEXT NOT NULL, made INTEGER NOT NULL,
    last TEXT, older_until INTEGER
  ) STRICT;
  CREATE TABLE delivery(
    id TEXT PRIMARY KEY, hook TEXT NOT NULL REFERENCES hook(id) ON DELETE CASCADE, type TEXT NOT NULL, at INTEGER NOT NULL, body TEXT NOT NULL, tries INTEGER NOT NULL,
    status INTEGER, state TEXT NOT NULL, says TEXT NOT NULL, next INTEGER
  ) STRICT;
  CREATE INDEX delivery_hook ON delivery(hook, at);
  CREATE INDEX delivery_next ON delivery(next) WHERE next IS NOT NULL;

  CREATE TABLE file(id TEXT PRIMARY KEY, name TEXT NOT NULL, purpose TEXT NOT NULL, who TEXT NOT NULL, bytes INTEGER NOT NULL, sha256 TEXT NOT NULL, made INTEGER NOT NULL, ends INTEGER NOT NULL) STRICT;
  `,
  `
  -- Remarks on changes. person: whose it is, also when a program of theirs wrote it. told: which agent heard of it at once.
  CREATE TABLE remark(
    n INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, project TEXT NOT NULL, change TEXT NOT NULL, by_whom TEXT NOT NULL, person TEXT NOT NULL, at INTEGER NOT NULL,
    file TEXT, line INTEGER, body TEXT NOT NULL, reply TEXT, told TEXT, settled INTEGER
  ) STRICT;
  CREATE INDEX remark_change ON remark(project, change);
  `,
  `
  -- Files that the service made. id: the job or the request that it belongs to. The file itself lies in the folder exports, under that name.
  CREATE TABLE made(id TEXT PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL, bytes INTEGER NOT NULL, sha256 TEXT NOT NULL, at INTEGER NOT NULL) STRICT;
  `,
  `
  -- text: all that a yes counts for, as the JSON whose digest is in \`digest\`. sign_in: whose own request it is, which device asked. One that was open
  -- before there was such a text has another digest, so it is over. Whoever asked asks again.
  ALTER TABLE ask ADD COLUMN text TEXT;
  ALTER TABLE ask ADD COLUMN sign_in TEXT;
  UPDATE ask SET state = 'stale' WHERE state = 'open';
  -- counts: from when this way counts, for one that was added because all the others were lost.
  ALTER TABLE proof ADD COLUMN counts INTEGER;
  `,
  `
  -- small: 1 for what another event says already, so that whoever reads along can leave it out.
  ALTER TABLE event ADD COLUMN small INTEGER;
  `,
]

export function openApiStore(path: string): ApiStore {
  const db = new Database(path, { create: true, strict: true })
  if (path !== ":memory:") chmodSync(path, 0o600)
  db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;")
  const version = (db.query("PRAGMA user_version").get() as { user_version: number }).user_version
  if (version > MIGRATIONS.length) { db.close(); throw new Error(`${path} was written by a newer Daychain. Update this one.`) }
  for (let n = version; n < MIGRATIONS.length; n++) db.transaction(() => { db.exec(MIGRATIONS[n]!); db.exec(`PRAGMA user_version = ${n + 1}`) }).immediate()

  const store: ApiStore = {
    all: (sql, ...values) => db.query<Row, Bind[]>(sql).all(...values),
    one: (sql, ...values) => db.query<Row, Bind[]>(sql).get(...values),
    run: (sql, ...values) => db.query<Row, Bind[]>(sql).run(...values).changes,
    write: work => (db.inTransaction ? work() : db.transaction(work).immediate()),
    get: name => store.one("SELECT value FROM kv WHERE name = ?", name)?.value ?? null,
    set: (name, value) => void (value === null ? store.run("DELETE FROM kv WHERE name = ?", name) : store.run("INSERT INTO kv VALUES(?, ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value", name, value)),
    close: () => db.close(),
  }
  return store
}

const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
/** 32 letters that nobody confuses, so five bits of each random byte pick one evenly. */
export const letters = (n: number): string => Array.from(crypto.getRandomValues(new Uint8Array(n)), byte => LETTERS[byte & 31]).join("")
export const newId = (kind: string): string => `${kind}_${letters(10).toLowerCase()}`
export const secretOf = (prefix: string, bytes = 32): string => prefix + Buffer.from(crypto.getRandomValues(new Uint8Array(bytes))).toString("base64url")
export const sha = (text: string): string => new Bun.CryptoHasher("sha256").update(text).digest("base64url")
