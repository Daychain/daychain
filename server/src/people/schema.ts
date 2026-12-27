// The tables for people and what belongs to them, and the step that gives every sign-in from before its person.
// It is one entry of MIGRATIONS in store.ts, so it is never edited once a version with it is out. What comes later is a new entry.

import type { Database } from "bun:sqlite"

export const PEOPLE = `
  -- An id is never given twice, also not after somebody left: the record says "anna" and means one person.
  CREATE TABLE person(
    id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL, added INTEGER NOT NULL, removed INTEGER
  ) STRICT;
  -- More or less than the role in the factory, in one project. An owner of the factory is an owner everywhere.
  CREATE TABLE project_role(person TEXT NOT NULL REFERENCES person(id), project TEXT NOT NULL, role TEXT NOT NULL, PRIMARY KEY(person, project)) STRICT, WITHOUT ROWID;
  -- Who decides about what. No line for a kind: any owner.
  CREATE TABLE decides(class TEXT NOT NULL, person TEXT NOT NULL REFERENCES person(id), PRIMARY KEY(class, person)) STRICT, WITHOUT ROWID;
  -- One question given to one person.
  CREATE TABLE turn(
    project TEXT NOT NULL, question TEXT NOT NULL, person TEXT REFERENCES person(id), given_by TEXT NOT NULL, at INTEGER NOT NULL, reminded INTEGER,
    PRIMARY KEY(project, question)
  ) STRICT, WITHOUT ROWID;

  -- A sign-in is a device of a person. Its role is the most it may do: never more than the person, sometimes less.
  ALTER TABLE token ADD COLUMN person TEXT REFERENCES person(id);
  ALTER TABLE token ADD COLUMN surface TEXT NOT NULL DEFAULT 'browser';
  ALTER TABLE token ADD COLUMN way TEXT NOT NULL DEFAULT 'https';
  ALTER TABLE token ADD COLUMN login TEXT;
  ALTER TABLE token ADD COLUMN invite TEXT;
  ALTER TABLE token ADD COLUMN invited_by TEXT;
  ALTER TABLE token ADD COLUMN signed_out INTEGER;

  -- "person" is somebody who is here and gets a further device. "name" and "role" are somebody new. "by_person" is null for one made on the server.
  CREATE TABLE invite(
    id TEXT PRIMARY KEY, hash TEXT NOT NULL UNIQUE, person TEXT REFERENCES person(id), name TEXT, role TEXT, form TEXT NOT NULL,
    by_person TEXT REFERENCES person(id), by_device TEXT, made INTEGER NOT NULL, ends INTEGER NOT NULL, wrong INTEGER NOT NULL DEFAULT 0,
    state TEXT NOT NULL, device TEXT
  ) STRICT;

  -- What one device asked for, and the answer, so that asking twice does it once.
  CREATE TABLE action(
    device TEXT NOT NULL, id TEXT NOT NULL, call TEXT NOT NULL, at INTEGER NOT NULL, status INTEGER, answer TEXT,
    PRIMARY KEY(device, id)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX action_time ON action(at);

  -- "" for the project means the whole factory.
  CREATE TABLE looked(person TEXT NOT NULL, project TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(person, project)) STRICT, WITHOUT ROWID;
  CREATE TABLE aside(person TEXT NOT NULL, item TEXT NOT NULL, until INTEGER, at INTEGER NOT NULL, PRIMARY KEY(person, item)) STRICT, WITHOUT ROWID;

  -- "news" names what happened, so that one thing is told once to one person. "called" is null while it waits for the end of the quiet hours.
  CREATE TABLE notice(
    id INTEGER PRIMARY KEY AUTOINCREMENT, person TEXT NOT NULL, project TEXT, kind TEXT NOT NULL, about TEXT NOT NULL, says TEXT NOT NULL,
    news TEXT NOT NULL, at INTEGER NOT NULL, called INTEGER, read INTEGER, UNIQUE(person, news)
  ) STRICT;
  CREATE INDEX notice_person ON notice(person, id);
  CREATE TABLE notice_choice(person TEXT PRIMARY KEY, about TEXT NOT NULL, ways TEXT NOT NULL, quiet_from TEXT, quiet_to TEXT) STRICT;
  CREATE TABLE mute(person TEXT NOT NULL, about TEXT NOT NULL, until INTEGER NOT NULL, PRIMARY KEY(person, about)) STRICT, WITHOUT ROWID;

  CREATE TABLE share(
    id TEXT PRIMARY KEY, project TEXT NOT NULL, goal TEXT NOT NULL, by_person TEXT NOT NULL REFERENCES person(id), form TEXT NOT NULL,
    hash TEXT, made INTEGER NOT NULL, ends INTEGER NOT NULL, opened INTEGER NOT NULL DEFAULT 0, ended INTEGER
  ) STRICT;

  -- What left the factory, one line for each hour, address and reason.
  CREATE TABLE outside(
    hour INTEGER NOT NULL, project TEXT NOT NULL, host TEXT NOT NULL, why TEXT NOT NULL, allowed_by TEXT NOT NULL,
    calls INTEGER NOT NULL, bytes INTEGER NOT NULL, refused INTEGER NOT NULL,
    PRIMARY KEY(hour, project, host, why, allowed_by)
  ) STRICT, WITHOUT ROWID;

  -- The lowest role that may answer one item, when its kind alone asks too little, and how far an answer got: saved, received, continued.
  ALTER TABLE attention ADD COLUMN needs TEXT;
  ALTER TABLE attention ADD COLUMN answered TEXT;
  -- What was said, until the engine has it: { option, text, as }.
  ALTER TABLE attention ADD COLUMN reply TEXT;

  -- Who began a conversation, and who said something in it.
  ALTER TABLE chat_session ADD COLUMN person TEXT;
  ALTER TABLE chat_message ADD COLUMN person TEXT;

  -- The record: which person, through which program, with which yes and which request, and whether it was done.
  ALTER TABLE audit ADD COLUMN person TEXT NOT NULL DEFAULT '';
  ALTER TABLE audit ADD COLUMN program TEXT NOT NULL DEFAULT '';
  ALTER TABLE audit ADD COLUMN acts_for TEXT NOT NULL DEFAULT '';
  ALTER TABLE audit ADD COLUMN ask TEXT NOT NULL DEFAULT '';
  ALTER TABLE audit ADD COLUMN request TEXT NOT NULL DEFAULT '';
  ALTER TABLE audit ADD COLUMN ok INTEGER NOT NULL DEFAULT 1;
  CREATE INDEX audit_action ON audit(action, id);
`

/** Ids that would be read as something else than a person: in the record, in an actor of the engine, in an address. */
const TAKEN = new Set(["system", "orchestrator", "unknown", "service", "factory", "server", "me", "person", "program", "agent", "nobody"])
const LONGEST = 40

/**
 * An id from a name: "Anna de Vries" becomes "anna-de-vries". It fits what the engine accepts as an actor. A name without any letter from a to z
 * becomes "person". When `used` knows it already, a number follows, so two people with one name are never one.
 */
export function idFrom(name: string, used: (id: string) => boolean): string {
  const plain = name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, LONGEST).replace(/-+$/, "")
  const first = plain && !TAKEN.has(plain) ? plain : plain ? `${plain}-1` : "person-1"
  if (!used(first)) return first
  const stem = first.replace(/-\d+$/, "") || "person"
  for (let n = 2; ; n++) if (!used(`${stem}-${n}`)) return `${stem}-${n}`
}

type Old = { id: string; label: string; role: string; user: string; created: number; used: number | null; revoked: number }
const RANK = ["viewer", "member", "owner"]

/**
 * Every sign-in from before was a name on a key. The keys with one name become one person, with the highest role of the keys that still work.
 * Somebody whose keys were all withdrawn is a person who left: they stand in the record and are no owner who could be the last one.
 */
export function adopt(db: Database): void {
  const tokens = db.query("SELECT * FROM token WHERE person IS NULL ORDER BY created, id").all() as Old[]
  const people = new Map<string, Old[]>()
  for (const token of tokens) {
    const key = token.user.trim().toLowerCase()
    people.set(key, [...(people.get(key) ?? []), token])
  }
  const known = db.query("SELECT 1 FROM person WHERE id=?")
  for (const mine of people.values()) {
    const live = mine.filter(token => !token.revoked), count = live.length ? live : mine
    const id = idFrom(mine[0]!.user, id => known.get(id) !== null)
    const role = RANK[Math.max(...count.map(token => RANK.indexOf(token.role)))] ?? "viewer"
    const last = Math.max(...mine.map(token => token.used ?? token.created))
    db.query("INSERT INTO person VALUES(?,?,?,?,?)").run(id, mine.at(-1)!.user, role, Math.min(...mine.map(token => token.created)), live.length ? null : last)
    for (const token of mine) db.query("UPDATE token SET person=?, signed_out=? WHERE id=?").run(id, token.revoked ? (token.used ?? token.created) : null, token.id)
  }
  // The app beside the service is the one sign-in that was not made in a browser.
  db.exec("UPDATE token SET surface='desktop', way='here' WHERE id=(SELECT value FROM kv WHERE key='token:desktop')")
}
