// The engine's database. Migrations only go forward and are never edited once
// released; a change to the schema is a new entry at the end.

import type { Database } from "bun:sqlite"

export const MIGRATIONS = [`
CREATE TABLE setting(name TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;

CREATE TABLE goal(
  n INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, body TEXT NOT NULL, state TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '',
  budget REAL NOT NULL, by TEXT NOT NULL, origin TEXT, created INTEGER NOT NULL,
  planned INTEGER, closed INTEGER NOT NULL DEFAULT 0, tries INTEGER NOT NULL DEFAULT 0,
  held_why TEXT, held_until INTEGER, held_tries INTEGER NOT NULL DEFAULT 0, held_same INTEGER NOT NULL DEFAULT 0) STRICT;

CREATE TABLE contract(
  goal INTEGER NOT NULL REFERENCES goal(n), version INTEGER NOT NULL, frozen_at INTEGER NOT NULL, digest TEXT NOT NULL, assertions TEXT NOT NULL,
  PRIMARY KEY(goal, version)) STRICT;
CREATE TRIGGER contract_is_frozen BEFORE UPDATE ON contract BEGIN SELECT RAISE(ABORT, 'A frozen contract cannot be edited.'); END;
CREATE TRIGGER contract_is_kept BEFORE DELETE ON contract BEGIN SELECT RAISE(ABORT, 'A frozen contract cannot be removed.'); END;

CREATE TABLE task(
  n INTEGER PRIMARY KEY AUTOINCREMENT, goal INTEGER NOT NULL REFERENCES goal(n), spec TEXT NOT NULL, status TEXT NOT NULL, stage TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '', position REAL NOT NULL, commit_id TEXT, updated INTEGER NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0, rescues INTEGER NOT NULL DEFAULT 0, parked INTEGER NOT NULL DEFAULT 0,
  held_why TEXT, held_until INTEGER, held_tries INTEGER NOT NULL DEFAULT 0, held_same INTEGER NOT NULL DEFAULT 0) STRICT;
CREATE INDEX task_goal ON task(goal);
CREATE TRIGGER task_after_contract BEFORE INSERT ON task WHEN NOT EXISTS (SELECT 1 FROM contract WHERE goal = NEW.goal)
  BEGIN SELECT RAISE(ABORT, 'A task cannot exist before its contract is frozen.'); END;

CREATE TABLE attempt(
  id INTEGER PRIMARY KEY AUTOINCREMENT, goal INTEGER NOT NULL REFERENCES goal(n), task INTEGER REFERENCES task(n), stage TEXT NOT NULL, role TEXT NOT NULL, seat TEXT NOT NULL,
  harness TEXT NOT NULL, model TEXT NOT NULL, effort TEXT NOT NULL, route TEXT NOT NULL,
  outcome TEXT NOT NULL DEFAULT 'running', reason TEXT, detail TEXT NOT NULL DEFAULT '', started INTEGER NOT NULL, ended INTEGER,
  -- Whether the session called finish itself. Null when that was not asked of it, or when it was cut off.
  finished INTEGER) STRICT;
CREATE INDEX attempt_task ON attempt(task);
CREATE INDEX attempt_goal ON attempt(goal);
CREATE INDEX attempt_model ON attempt(role, model);
CREATE UNIQUE INDEX one_attempt_per_seat ON attempt(seat) WHERE outcome = 'running';

-- One row per attempt and day, so a session that runs past midnight counts on both days.
-- cost is what is really charged. shadow is what a subscription run would have cost, or null when no price is known.
CREATE TABLE spend(
  attempt INTEGER NOT NULL REFERENCES attempt(id), day INTEGER NOT NULL, billing TEXT NOT NULL, fresh INTEGER NOT NULL, cached INTEGER NOT NULL, output INTEGER NOT NULL,
  cost REAL NOT NULL, shadow REAL, PRIMARY KEY(attempt, day)) STRICT;
CREATE INDEX spend_day ON spend(day);

CREATE TABLE handoff(attempt INTEGER PRIMARY KEY REFERENCES attempt(id), body TEXT NOT NULL) STRICT;
CREATE TABLE message(id INTEGER PRIMARY KEY AUTOINCREMENT, sender TEXT NOT NULL, receivers TEXT NOT NULL, task INTEGER REFERENCES task(n), kind TEXT NOT NULL, body TEXT NOT NULL, at INTEGER NOT NULL) STRICT;
CREATE INDEX message_task ON message(task);
CREATE TABLE decision(id INTEGER PRIMARY KEY AUTOINCREMENT, class TEXT NOT NULL, by TEXT NOT NULL, summary TEXT NOT NULL, why TEXT NOT NULL, task INTEGER REFERENCES task(n), at INTEGER NOT NULL) STRICT;
CREATE TABLE finding(
  n INTEGER PRIMARY KEY AUTOINCREMENT, goal INTEGER NOT NULL REFERENCES goal(n), task INTEGER REFERENCES task(n), assertion TEXT, by_attempt INTEGER NOT NULL,
  severity TEXT NOT NULL, place TEXT NOT NULL, what TEXT NOT NULL, example TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'open') STRICT;

-- effects: for each option, the command that a person's answer carries out.
CREATE TABLE question(
  n INTEGER PRIMARY KEY AUTOINCREMENT, class TEXT NOT NULL, goal INTEGER REFERENCES goal(n), task INTEGER REFERENCES task(n), question TEXT NOT NULL, advice TEXT NOT NULL,
  options TEXT NOT NULL, effects TEXT NOT NULL, topic TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'open', answer TEXT, at INTEGER NOT NULL) STRICT;
CREATE UNIQUE INDEX one_question_per_topic ON question(topic) WHERE state = 'open';

-- The change a task has ready. Approvals belong to exactly this digest: a new change starts without any.
-- base is the commit it was made on, checked the one where it passed the gate.
CREATE TABLE change(
  task INTEGER NOT NULL REFERENCES task(n), part TEXT NOT NULL, attempt INTEGER NOT NULL REFERENCES attempt(id), digest TEXT NOT NULL, patch TEXT NOT NULL,
  base TEXT NOT NULL, checked TEXT,
  signed TEXT, approved TEXT, cleared TEXT, PRIMARY KEY(task, part)) STRICT;

-- What a rescuer found, so that the next one does not try the same again.
CREATE TABLE rescue(attempt INTEGER PRIMARY KEY REFERENCES attempt(id), task INTEGER NOT NULL REFERENCES task(n), way TEXT NOT NULL, cause TEXT NOT NULL, instruction TEXT NOT NULL) STRICT;
CREATE INDEX rescue_task ON rescue(task);

CREATE TABLE validation(id TEXT PRIMARY KEY, goal INTEGER NOT NULL REFERENCES goal(n), revision TEXT NOT NULL, started INTEGER NOT NULL, ended INTEGER NOT NULL,
  model TEXT NOT NULL, cost REAL NOT NULL, verdicts TEXT NOT NULL, discovered TEXT NOT NULL) STRICT;
CREATE TABLE evidence(run TEXT NOT NULL REFERENCES validation(id), id TEXT NOT NULL, kind TEXT NOT NULL, assertion TEXT, file TEXT NOT NULL, sha256 TEXT NOT NULL,
  bytes INTEGER NOT NULL, at INTEGER NOT NULL, note TEXT NOT NULL, PRIMARY KEY(run, id)) STRICT;
CREATE TABLE tool_call(id INTEGER PRIMARY KEY AUTOINCREMENT, attempt INTEGER NOT NULL REFERENCES attempt(id), tool TEXT NOT NULL, ok INTEGER NOT NULL, denied INTEGER NOT NULL,
  bytes INTEGER NOT NULL, ms INTEGER NOT NULL, at INTEGER NOT NULL, /* What was asked, or why it was refused. */ note TEXT NOT NULL) STRICT;
CREATE INDEX tool_call_attempt ON tool_call(attempt);

CREATE TABLE event(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, type TEXT NOT NULL, ref TEXT NOT NULL, text TEXT NOT NULL) STRICT;
-- Every command that was given, by whom, and what came of it. Refused ones too.
CREATE TABLE command(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, actor TEXT NOT NULL, kind TEXT NOT NULL, body TEXT NOT NULL, ok INTEGER NOT NULL, note TEXT NOT NULL) STRICT;

-- A model that keeps failing for its own reasons is left alone for a while, also across restarts.
CREATE TABLE breaker(key TEXT PRIMARY KEY, body TEXT NOT NULL) STRICT;

-- The one engine process that may write, with its heartbeat.
CREATE TABLE holder(one INTEGER PRIMARY KEY CHECK(one = 1), boot TEXT NOT NULL, pid INTEGER NOT NULL, beat INTEGER NOT NULL) STRICT;
CREATE TABLE lease(
  id INTEGER PRIMARY KEY AUTOINCREMENT, boot TEXT NOT NULL, goal INTEGER NOT NULL REFERENCES goal(n), task INTEGER REFERENCES task(n), stage TEXT NOT NULL,
  attempt INTEGER REFERENCES attempt(id), writes TEXT NOT NULL, reserved REAL NOT NULL, started INTEGER NOT NULL, ended INTEGER, outcome TEXT) STRICT;
CREATE UNIQUE INDEX one_lease_per_task ON lease(task) WHERE ended IS NULL AND task IS NOT NULL;
CREATE UNIQUE INDEX one_lease_per_goal ON lease(goal) WHERE ended IS NULL AND task IS NULL;
CREATE UNIQUE INDEX one_merge_at_a_time ON lease(stage) WHERE ended IS NULL AND stage = 'merge';
CREATE TABLE journal(lease INTEGER NOT NULL REFERENCES lease(id), seq INTEGER NOT NULL, step TEXT NOT NULL, state TEXT NOT NULL, data TEXT NOT NULL, at INTEGER NOT NULL,
  PRIMARY KEY(lease, seq)) STRICT;
CREATE UNIQUE INDEX one_open_step ON journal(lease) WHERE state = 'intent';
`, `
ALTER TABLE question ADD COLUMN answered INTEGER;
-- What a step may have spent when its running session ends. The part it has not used yet is not free for others.
ALTER TABLE lease ADD COLUMN allowed REAL NOT NULL DEFAULT 0;
-- Counted against the limits when a session ended without saying what it used. Never shown as a real cost.
ALTER TABLE spend ADD COLUMN assumed REAL NOT NULL DEFAULT 0;
-- The step an attempt belongs to. One step can have several, for example a second model that checks a contract.
ALTER TABLE attempt ADD COLUMN lease INTEGER REFERENCES lease(id);
CREATE INDEX attempt_lease ON attempt(lease);
-- Only attempts after this one count against the task's budget: a person who has it tried again gives it a new one.
ALTER TABLE task ADD COLUMN paid_until INTEGER NOT NULL DEFAULT 0;
`, `
-- Null for a program's own sign-in. The same model at two providers is counted twice, because it is not the same service.
ALTER TABLE attempt ADD COLUMN provider TEXT;
-- Model time of a session whose price nobody knows. Zero for every other session: those are held by their dollars.
ALTER TABLE spend ADD COLUMN ms INTEGER NOT NULL DEFAULT 0;
`, `
-- The start mark of the process that may write. A later process can get the same number, never the same mark.
ALTER TABLE holder ADD COLUMN started TEXT NOT NULL DEFAULT '';
-- Digest of the approved factory the attempt ran under. Null when the engine was started without one.
ALTER TABLE attempt ADD COLUMN factory TEXT;
`, `
-- What each try handed in, also one that was sent back. The table "change" has only the one that the work goes on with.
CREATE TABLE made(attempt INTEGER PRIMARY KEY REFERENCES attempt(id), part TEXT NOT NULL, base TEXT NOT NULL, patch BLOB NOT NULL) STRICT;
-- What a session was told when it began, by name and version: a note or a rule can be another one an hour later.
CREATE TABLE brief(attempt INTEGER PRIMARY KEY REFERENCES attempt(id), revision TEXT NOT NULL, bytes INTEGER NOT NULL, parts TEXT NOT NULL) STRICT;
`, `
-- The model that answered, as its provider names it. Null when nobody said. It may be another one than was asked for.
ALTER TABLE attempt ADD COLUMN answered TEXT;
`, `
-- Who called an action and under which name of their own, so that a call whose answer got lost is not carried out twice. Only for one that worked.
ALTER TABLE command ADD COLUMN once TEXT;
ALTER TABLE command ADD COLUMN answer TEXT;
CREATE UNIQUE INDEX command_once ON command(once) WHERE once IS NOT NULL;
-- The order in which goals get their turn. The goals that are there keep theirs.
ALTER TABLE goal ADD COLUMN position REAL NOT NULL DEFAULT 0;
UPDATE goal SET position = n;
-- Who holds this one goal, why and since when. The state of the goal stays what it was, so it goes on where it stood.
ALTER TABLE goal ADD COLUMN paused TEXT;
-- The model that somebody chose for writing the code of this task.
ALTER TABLE task ADD COLUMN pick TEXT;
-- Work that a person or their program does themselves for a while. It is over when it was given back or when its time has come.
CREATE TABLE taken(id INTEGER PRIMARY KEY AUTOINCREMENT, goal INTEGER NOT NULL REFERENCES goal(n), task INTEGER REFERENCES task(n), by TEXT NOT NULL, note TEXT NOT NULL,
  at INTEGER NOT NULL, until INTEGER NOT NULL, branch TEXT NOT NULL, commit_id TEXT NOT NULL, ended INTEGER) STRICT;
CREATE INDEX taken_open ON taken(until) WHERE ended IS NULL;
-- Work from outside that a maker goes on from: of a whole goal, or of one task.
CREATE TABLE begun(goal INTEGER NOT NULL REFERENCES goal(n), task INTEGER REFERENCES task(n), by TEXT NOT NULL, base TEXT NOT NULL, patch BLOB NOT NULL, at INTEGER NOT NULL) STRICT;
CREATE UNIQUE INDEX begun_goal ON begun(goal) WHERE task IS NULL;
CREATE UNIQUE INDEX begun_task ON begun(task) WHERE task IS NOT NULL;
`, `
-- For a call that changes something outside: what is sent, and to whom.
ALTER TABLE question ADD COLUMN card TEXT;
-- What a tool does, and for one of a service outside which connector it belongs to and where it goes.
ALTER TABLE tool_call ADD COLUMN effect TEXT;
ALTER TABLE tool_call ADD COLUMN connector TEXT;
ALTER TABLE tool_call ADD COLUMN host TEXT;
`, `
-- What stands beside the list and was agreed with it: what changes for people, and how what they left open was read.
ALTER TABLE contract ADD COLUMN beside TEXT;
`, `
-- A check of the project that somebody had run by itself, beside those that every change goes through.
CREATE TABLE checked(n INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, task INTEGER REFERENCES task(n), by TEXT NOT NULL, at INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'waiting', revision TEXT, digest TEXT, started INTEGER, ended INTEGER, output TEXT NOT NULL DEFAULT '') STRICT;
CREATE INDEX checked_open ON checked(n) WHERE ended IS NULL;
`, `
-- Talking. docs/messages.md, section 9. What anybody said is a message, and stands nowhere else. "origin" is the id that the service gave to it.
ALTER TABLE message ADD COLUMN origin TEXT;
ALTER TABLE message ADD COLUMN turn TEXT;
ALTER TABLE message ADD COLUMN exchange TEXT;
ALTER TABLE message ADD COLUMN about TEXT;
CREATE UNIQUE INDEX message_origin ON message(origin) WHERE origin IS NOT NULL;
CREATE INDEX message_exchange ON message(exchange) WHERE exchange IS NOT NULL;

-- Everything one person says to one colleague in one place until the answer is there. "told" is what the service knew about it: the person, the
-- room, and until the turn is over the talk before it. "taken_by" is who may answer: "attempt:118" or "run:7". It is only ever written where it is
-- null. "change" grows with every change of any row, so that a reader misses none of them.
CREATE TABLE talk_turn(
  id TEXT PRIMARY KEY, seat TEXT NOT NULL, goal INTEGER, task INTEGER, told TEXT NOT NULL, state TEXT NOT NULL, reason TEXT, taken_by TEXT,
  read INTEGER, attempt INTEGER, answer INTEGER REFERENCES message(id), as_of INTEGER, model TEXT, asks TEXT NOT NULL DEFAULT '[]',
  at INTEGER NOT NULL, last INTEGER NOT NULL, until INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 0, change INTEGER NOT NULL) STRICT;
CREATE INDEX talk_turn_change ON talk_turn(change);
CREATE INDEX talk_turn_open ON talk_turn(state) WHERE state IN ('waits', 'read', 'looking');
-- "read": the session that has the turn has these words.
CREATE TABLE talk_item(turn TEXT NOT NULL REFERENCES talk_turn(id), message INTEGER NOT NULL REFERENCES message(id), read INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(turn, message)) STRICT;
CREATE INDEX talk_item_message ON talk_item(message);

-- What colleagues say to each other about one thing. "next" is the seat that has to answer, or null. "version" is the digest of the change that was
-- judged, and "looked" says that this version had its other look. "cause" is the message of a person with which it all began.
CREATE TABLE talk_exchange(
  id TEXT PRIMARY KEY, goal INTEGER NOT NULL, task INTEGER, between_ TEXT NOT NULL, about TEXT NOT NULL, state TEXT NOT NULL, by TEXT, count INTEGER NOT NULL DEFAULT 0,
  cause TEXT, version TEXT, looked INTEGER NOT NULL DEFAULT 0, next TEXT, taken_by TEXT, tries INTEGER NOT NULL DEFAULT 0,
  opened INTEGER NOT NULL, ended INTEGER, change INTEGER NOT NULL) STRICT;
CREATE INDEX talk_exchange_change ON talk_exchange(change);

-- Work that a person holds. It stays when the engine stops: the attempt is lost then, and the task waits until somebody lets it go.
CREATE TABLE talk_hold(attempt INTEGER PRIMARY KEY REFERENCES attempt(id), seat TEXT NOT NULL, goal INTEGER NOT NULL, task INTEGER, state TEXT NOT NULL, by TEXT NOT NULL, turn TEXT, since INTEGER NOT NULL, until INTEGER NOT NULL) STRICT;

-- A short session. Not an attempt: that allows one session for a seat, and every lease belongs to a goal. "unpriced": nobody knows what the model costs.
CREATE TABLE talk_run(
  id INTEGER PRIMARY KEY AUTOINCREMENT, seat TEXT NOT NULL, kind TEXT NOT NULL, ref TEXT NOT NULL, cause TEXT, provider TEXT, model TEXT NOT NULL,
  started INTEGER NOT NULL, ended INTEGER, outcome TEXT NOT NULL, usd REAL NOT NULL DEFAULT 0, unpriced INTEGER NOT NULL DEFAULT 0, ms INTEGER NOT NULL DEFAULT 0) STRICT;
CREATE INDEX talk_run_started ON talk_run(started);
CREATE INDEX talk_run_cause ON talk_run(cause) WHERE cause IS NOT NULL;
`]

export const SCHEMA_VERSION = MIGRATIONS.length

/** Brings a database up to date. Each step is one transaction, so an interrupted upgrade continues where it stopped. */
export function migrate(db: Database, migrations: readonly string[] = MIGRATIONS): void {
  const version = (): number => (db.query("PRAGMA user_version").get() as { user_version: number }).user_version
  if (version() > migrations.length) throw new Error(`This database was written by a newer engine (version ${version()}, this one knows ${migrations.length}). Update the engine to open it.`)
  for (let next = version(); next < migrations.length; next++) {
    db.transaction(() => { db.exec(migrations[next]!); db.exec(`PRAGMA user_version = ${next + 1}`) }).immediate()
  }
}
