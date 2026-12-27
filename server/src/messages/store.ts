// The tables of messages. They live in service.db beside the others and keep their own number for their form, as the loop does. What people and colleagues
// said stands here once and nowhere else in the service: rooms, search, what is new and the talks with Quin are all readings of talk_message.

import type { Database } from "bun:sqlite"
import type { Id, Millis } from "../protocol"
import type { LinkRow, PromiseRow, Room, Row, TurnRow, WishRow } from "./types"

// One entry for each form, applied in order and never changed once a version with it is out.
const FORMS = [
  `
  CREATE TABLE talk_room(
    project TEXT NOT NULL, id TEXT NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, purpose TEXT NOT NULL DEFAULT '', open INTEGER NOT NULL,
    made_by TEXT, at INTEGER NOT NULL, closed INTEGER, PRIMARY KEY(project, id)
  ) STRICT;
  CREATE TABLE talk_member(project TEXT NOT NULL, room TEXT NOT NULL, who TEXT NOT NULL, since INTEGER NOT NULL, PRIMARY KEY(project, room, who)) STRICT;
  -- A talk with Quin, wherever it stands: in his own room each has a title, and in another room there is one for the room or for a thread of it.
  -- mark and spoke: how far he knew what had happened when he last spoke there.
  CREATE TABLE talk_thread(
    id TEXT PRIMARY KEY, project TEXT NOT NULL, room TEXT NOT NULL, thread TEXT, person TEXT, title TEXT NOT NULL, shared INTEGER NOT NULL,
    model TEXT, mark TEXT, spoke INTEGER, made INTEGER NOT NULL, updated INTEGER NOT NULL
  ) STRICT;
  CREATE UNIQUE INDEX talk_thread_place ON talk_thread(project, room, ifnull(thread, ''));

  CREATE TABLE talk_message(
    -- The order of arrival. AUTOINCREMENT, so that a number of a deleted one never comes back under a mark of somebody who had read up to it.
    n INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE,
    project TEXT NOT NULL, room TEXT NOT NULL, thread TEXT,
    author TEXT NOT NULL, name TEXT NOT NULL, acts_for TEXT, through TEXT NOT NULL,
    kind TEXT NOT NULL, body TEXT NOT NULL, whom TEXT NOT NULL DEFAULT '[]',
    quotes TEXT, answers TEXT, exchange TEXT, cause TEXT, origin TEXT UNIQUE,
    made_with TEXT, cost REAL, steps TEXT,
    -- Only for an answer of Quin that is being written, was stopped or came to nothing. may: the most that whoever asked could do then.
    state TEXT, error TEXT, may TEXT,
    at INTEGER NOT NULL, edited INTEGER, removed INTEGER
  ) STRICT;
  CREATE INDEX talk_message_room ON talk_message(project, room, n);
  CREATE INDEX talk_message_thread ON talk_message(project, thread, n) WHERE thread IS NOT NULL;
  CREATE INDEX talk_message_author ON talk_message(author, at);
  CREATE INDEX talk_message_exchange ON talk_message(exchange, n) WHERE exchange IS NOT NULL;
  CREATE INDEX talk_message_writing ON talk_message(state) WHERE state IS NOT NULL;
  CREATE TABLE talk_link(message TEXT NOT NULL, start INTEGER NOT NULL, length INTEGER NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL) STRICT;
  CREATE INDEX talk_link_message ON talk_link(message);
  CREATE TABLE talk_file(message TEXT NOT NULL, file TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, bytes INTEGER NOT NULL) STRICT;
  CREATE INDEX talk_file_message ON talk_file(message);
  -- What Quin wants to do and waits for a yes. It hangs on his answer.
  CREATE TABLE talk_card(
    seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, message TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL, detail TEXT NOT NULL,
    state TEXT NOT NULL, note TEXT NOT NULL, action TEXT NOT NULL
  ) STRICT;
  CREATE INDEX talk_card_message ON talk_card(message, seq);

  -- What one person says to one colleague until the answer. sent: how many of its messages the engine has said that it has.
  -- instead: the turn of Quin who took it over. because: the wish, or the turn, for which Quin has this one, so that it is not shown a second time.
  CREATE TABLE talk_turn(
    id TEXT PRIMARY KEY, project TEXT NOT NULL, room TEXT NOT NULL, thread TEXT, person TEXT NOT NULL, who TEXT NOT NULL,
    state TEXT NOT NULL, reason TEXT, answer TEXT, as_of INTEGER, asks TEXT NOT NULL DEFAULT '[]', at INTEGER NOT NULL, since INTEGER NOT NULL, until INTEGER NOT NULL,
    sent INTEGER NOT NULL DEFAULT 0, instead TEXT, because TEXT, usd REAL
  ) STRICT;
  CREATE UNIQUE INDEX talk_turn_open ON talk_turn(project, room, ifnull(thread, ''), person, who) WHERE state IN ('waits', 'read', 'looking');
  CREATE INDEX talk_turn_state ON talk_turn(state, project);
  CREATE INDEX talk_turn_day ON talk_turn(project, at);
  CREATE TABLE talk_turn_message(turn TEXT NOT NULL, message TEXT NOT NULL, PRIMARY KEY(turn, message)) STRICT;
  CREATE INDEX talk_turn_message_of ON talk_turn_message(message);
  CREATE TABLE talk_exchange(
    id TEXT PRIMARY KEY, project TEXT NOT NULL, room TEXT NOT NULL, thread TEXT, goal TEXT, task TEXT, between_seats TEXT NOT NULL, about TEXT NOT NULL,
    state TEXT NOT NULL, count INTEGER NOT NULL, cause TEXT, opened INTEGER NOT NULL, ended INTEGER, ended_by TEXT
  ) STRICT;
  -- doing: the goal that was asked for, before it was asked for. After a stop the same is asked again, and the catalogue makes it once.
  CREATE TABLE talk_wish(
    id TEXT PRIMARY KEY, message TEXT NOT NULL UNIQUE, project TEXT NOT NULL, person TEXT NOT NULL, via TEXT, line TEXT NOT NULL,
    state TEXT NOT NULL, became TEXT, because TEXT, doing TEXT, at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX talk_wish_open ON talk_wish(project, state);
  CREATE TABLE talk_promise(
    id TEXT PRIMARY KEY, project TEXT NOT NULL, person TEXT NOT NULL, room TEXT NOT NULL, message TEXT NOT NULL,
    about TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', until_state TEXT NOT NULL, at INTEGER NOT NULL, ended INTEGER, kept INTEGER
  ) STRICT;
  CREATE INDEX talk_promise_open ON talk_promise(project) WHERE ended IS NULL;
  CREATE INDEX talk_promise_message ON talk_promise(message);

  CREATE TABLE talk_read(person TEXT NOT NULL, project TEXT NOT NULL, room TEXT NOT NULL, n INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(person, project, room)) STRICT;
  CREATE TABLE talk_sign(message TEXT NOT NULL, who TEXT NOT NULL, sign TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(message, who, sign)) STRICT;
  CREATE TABLE talk_remind(person TEXT NOT NULL, message TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(person, message)) STRICT;
  CREATE TABLE talk_name(plain TEXT NOT NULL, name TEXT NOT NULL, holder TEXT NOT NULL, project TEXT, since INTEGER NOT NULL, until INTEGER) STRICT;
  CREATE UNIQUE INDEX talk_name_once ON talk_name(plain) WHERE until IS NULL;
  CREATE UNIQUE INDEX talk_name_holder ON talk_name(holder) WHERE until IS NULL;

  -- How far the record of an engine was copied. With a new record its numbers begin again.
  CREATE TABLE talk_follow(project TEXT PRIMARY KEY, epoch TEXT NOT NULL, messages INTEGER NOT NULL DEFAULT 0, turns INTEGER NOT NULL DEFAULT 0, exchanges INTEGER NOT NULL DEFAULT 0) STRICT;
  -- Texts that were deleted here and that an engine has not said yet to have removed.
  CREATE TABLE talk_forget(project TEXT NOT NULL, origin TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(project, origin)) STRICT;

  CREATE VIRTUAL TABLE talk_find USING fts5(body, content='talk_message', content_rowid='n', tokenize='trigram');
  CREATE TRIGGER talk_find_in AFTER INSERT ON talk_message BEGIN INSERT INTO talk_find(rowid, body) VALUES (new.n, new.body); END;
  CREATE TRIGGER talk_find_out AFTER DELETE ON talk_message BEGIN INSERT INTO talk_find(talk_find, rowid, body) VALUES ('delete', old.n, old.body); END;
  CREATE TRIGGER talk_find_new AFTER UPDATE OF body ON talk_message BEGIN
    INSERT INTO talk_find(talk_find, rowid, body) VALUES ('delete', old.n, old.body);
    INSERT INTO talk_find(rowid, body) VALUES (new.n, new.body);
  END;
  -- A deleted text goes out of the index at once, and not when it is tidied up some day.
  INSERT INTO talk_find(talk_find, rank) VALUES('secure-delete', 1);
  `,
]

export type Bind = string | number | null
type Raw = Record<string, any>
export type Tables = ReturnType<typeof openTables>

/** `write` is one step on the disk: what is in it is there whole or not at all. Inside another one it belongs to that one. */
export function openTables(db: Database) {
  const all = <T = Raw>(sql: string, ...args: Bind[]): T[] => db.query(sql).all(...args) as T[]
  const one = <T = Raw>(sql: string, ...args: Bind[]): T | null => db.query(sql).get(...args) as T | null
  const run = (sql: string, ...args: Bind[]): number => db.query(sql).run(...args).changes
  const write = <T>(work: () => T): T => (db.inTransaction ? work() : db.transaction(work).immediate())
  // What is deleted is written over in the file, also where a page is not used any more.
  db.run("PRAGMA secure_delete = ON")
  db.run("CREATE TABLE IF NOT EXISTS talk_form(number INTEGER NOT NULL) STRICT")
  const at = one<{ number: number }>("SELECT number FROM talk_form")?.number ?? 0
  if (at > FORMS.length) throw new Error("The messages in service.db were written by a newer Daychain. Start that one.")
  for (let form = at; form < FORMS.length; form++) write(() => { db.run(FORMS[form]!); run("DELETE FROM talk_form"); run("INSERT INTO talk_form VALUES(?)", form + 1) })
  /** What was deleted stands in the journal of the file until it is folded in. */
  const settle = (): void => { try { db.run("PRAGMA wal_checkpoint(TRUNCATE)") } catch { /* Somebody reads just now. The next one takes it along. */ } }
  return { all, one, run, write, settle }
}

export const roomOf = (row: Raw): Room => ({ project: row.project, id: row.id, kind: row.kind, name: row.name, purpose: row.purpose, open: row.open === 1, madeBy: row.made_by, at: row.at, closed: row.closed })
export type Kept = Row & { whom: Id[]; state: "streaming" | "stopped" | "failed" | null; error: string }
export const messageOf = (row: Raw): Kept => ({
  n: row.n, id: row.id, project: row.project, room: row.room, thread: row.thread, author: row.author, name: row.name, actsFor: row.acts_for, through: row.through, kind: row.kind, body: row.body, whom: JSON.parse(row.whom),
  quotes: row.quotes, answers: row.answers, exchange: row.exchange, cause: row.cause, origin: row.origin, madeWith: row.made_with, cost: row.cost, steps: row.steps ? JSON.parse(row.steps) : [], state: row.state, error: row.error ?? "",
  at: row.at, edited: row.edited, removed: row.removed,
})
/** As it is kept here: with what only the service has to know about it. */
export type Turned = TurnRow & { since: Millis; sent: number; instead: Id | null; because: Id | null; usd: number | null }
export type Wished = WishRow & { /** What is being asked of the catalogue for it, once that began. */ doing: string | null }
/** The title that the goal of a wish was asked for with, until the picture of the engine has it. */
export const titleAsked = ({ doing }: Pick<Wished, "doing">): string | null => (doing === null ? null : (JSON.parse(doing) as { title?: string }).title ?? null)
export const wishOf = (row: Raw): Wished => ({ id: row.id, message: row.message, project: row.project, person: row.person, via: row.via, line: row.line, state: row.state, became: row.became, because: row.because, doing: row.doing, at: row.at })
export type Promised = PromiseRow & { /** What it is about in words, as it was called then. */ title: string; kept: Millis | null }
export const promiseOf = (row: Raw): Promised => ({ title: row.title, id: row.id, project: row.project, person: row.person, room: row.room, message: row.message, about: row.about, until: row.until_state, at: row.at, ended: row.ended, kept: row.kept })
export const linksOf = (t: Tables, message: Id): LinkRow[] => t.all<LinkRow>("SELECT * FROM talk_link WHERE message = ? ORDER BY start", message)
export function turnOf(t: Tables, row: Raw): Turned {
  return {
    id: row.id, project: row.project, room: row.room, thread: row.thread, person: row.person, who: row.who, state: row.state, reason: row.reason, answer: row.answer, asOf: row.as_of, asks: JSON.parse(row.asks), at: row.at, since: row.since, until: row.until,
    sent: row.sent, instead: row.instead, because: row.because, usd: row.usd,
    messages: t.all<{ id: Id }>("SELECT m.id FROM talk_turn_message tm JOIN talk_message m ON m.id = tm.message WHERE tm.turn = ? ORDER BY m.n", row.id).map(({ id }) => id),
  }
}
export const turn = (t: Tables, id: Id): Turned | null => { const row = t.one("SELECT * FROM talk_turn WHERE id = ?", id); return row && turnOf(t, row) }
export const message = (t: Tables, id: Id): Kept | null => { const row = t.one("SELECT * FROM talk_message WHERE id = ?", id); return row && messageOf(row) }

const SIGNS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
/** "m_" and 26 signs: ten of the moment, so that ids grow with time, and sixteen that nobody can guess. */
export function newId(kind: "m" | "t" | "w" | "pr" | "r" | "ch", at: Millis): Id {
  let time = "", left = at
  for (let i = 0; i < 10; i++) { time = SIGNS[left % 32]! + time; left = Math.floor(left / 32) }
  return `${kind}_${time}${[...crypto.getRandomValues(new Uint8Array(16))].map(byte => SIGNS[byte % 32]).join("")}`
}

/** In a write. History that comes in late, such as talks from before and the record of an engine that was there already, takes its place by the hour. New
 * numbers are above all old ones, so nothing meets, and whoever had read up to a message has read up to it still. */
export function inOrder(t: Tables, project: Id): void {
  if (!t.one("SELECT 1 FROM (SELECT at, lag(at) OVER (ORDER BY n) before FROM talk_message WHERE project = ?) WHERE before > at", project)) return
  const most = t.one<{ seq: number }>("SELECT seq FROM sqlite_sequence WHERE name = 'talk_message'")?.seq ?? 0
  t.run("UPDATE talk_read SET n = -ifnull((SELECT ? + max(p.place) FROM (SELECT n, room, row_number() OVER (ORDER BY at, n) place FROM talk_message WHERE project = ?) p WHERE p.room = talk_read.room AND p.n <= talk_read.n), 0) WHERE project = ?", most, project, project)
  t.run("UPDATE talk_read SET n = -n WHERE project = ? AND n < 0", project)
  t.run("UPDATE talk_message SET n = ? + p.place FROM (SELECT id, row_number() OVER (ORDER BY at, n) place FROM talk_message WHERE project = ?) p WHERE p.id = talk_message.id", most, project)
  t.run("UPDATE sqlite_sequence SET seq = (SELECT max(n) FROM talk_message) WHERE name = 'talk_message'")
  // The index of the search hangs on the number.
  t.run("INSERT INTO talk_find(talk_find) VALUES('rebuild')")
}

export type NewMessage = Partial<Omit<Row, "n">> & Pick<Row, "project" | "room" | "author" | "name" | "body" | "at"> & { whom?: Id[]; state?: string | null; may?: string | null }
/** Writes it once: with an origin that is there already it gives back the one from before and changes nothing. */
export function keep(t: Tables, m: NewMessage): { id: Id; made: boolean } {
  const before = m.origin ? t.one<{ id: Id }>("SELECT id FROM talk_message WHERE origin = ?", m.origin) : null
  if (before) return { id: before.id, made: false }
  const id = m.id ?? newId("m", m.at)
  t.run(
    "INSERT INTO talk_message(id, project, room, thread, author, name, acts_for, through, kind, body, whom, quotes, answers, exchange, cause, origin, made_with, cost, steps, state, may, at, edited, removed) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    id, m.project, m.room, m.thread ?? null, m.author, m.name, m.actsFor ?? null, m.through ?? "factory", m.kind ?? "word", m.body, JSON.stringify(m.whom ?? []), m.quotes ?? null, m.answers ?? null, m.exchange ?? null, m.cause ?? null, m.origin ?? null,
    m.madeWith ?? null, m.cost ?? null, m.steps?.length ? JSON.stringify(m.steps) : null, m.state ?? null, m.may ?? null, m.at, m.edited ?? null, m.removed ?? null,
  )
  return { id, made: true }
}
