// The tables of the window on GitHub, in the same database as the list of improvements, so that an issue and its report are written together or
// not at all. Which messages were taken already is in the list's own table (Loop.once).

import type { Database } from "bun:sqlite"
import type { Id, Millis } from "../protocol"

/**
 * reads     issues come in
 * remarks   one comment of ours under each issue, and closing with proof
 * issues    new improvements become issues
 */
export type Switch = "reads" | "remarks" | "issues"
export const SWITCHES: readonly Switch[] = ["reads", "remarks", "issues"]

/** One project and the one place it is connected to. The row stays after the connection ends, so that the same place finds its own texts again. */
export type Link = {
  project: Id
  tracker: string
  /** The number of the place. Everything is bound to it. */
  place: string
  name: string
  owner: string
  url: string
  public: 0 | 1
  /** The name of the key in the vault. Never the key. */
  key: string
  /** What the key opens beyond this place, as JSON: said to the person who connected. */
  too_much: string
  /** Makes our marks our own, also when two factories write to the same place with the same account. */
  salt: string
  made: Millis
  /** The person who connected it. */
  by_id: Id
  by_name: string
  ended: Millis | null
  reads: 0 | 1
  remarks: 0 | 1
  issues: 0 | 1
  /** Why the writing switches went off by themselves. The person is asked with this. */
  asks: string | null
  /** Why nothing can be written there now, although it is the right place: it is an archive, it takes no issues. */
  held: string | null
  cursor: string
  looked: Millis | null
  /** Reading and writing fail apart, because they need different rights. Not before; how often in a row; what did not work, in a sentence. */
  read_next: Millis
  read_fails: number
  read_why: string | null
  write_next: Millis
  write_fails: number
  write_why: string | null
}

export type Row = {
  place: string
  number: number
  project: Id
  /** Null: the list was full, and it is tried again. */
  improvement: number | null
  url: string
  /** 1: the factory wrote this issue. */
  ours: 0 | 1
  open: 0 | 1
  /** What its words were when they were last taken over, as a digest. */
  words: string
  /** The number of our comment and its text as it stands there. */
  remark: string | null
  said: string | null
  /** The revision with which we closed it. One proof closes an issue once. */
  closed_with: string | null
  /** 1: it is closed, and we did it. */
  closed_ours: 0 | 1
  /** Why nothing is written here any more. */
  stopped: string | null
  /** 1: a person said that our next text goes over what somebody else made of it. */
  over: 0 | 1
  /** Something that a person here should know of it. */
  note: string | null
  /** What a person did there, and who it was, while the list could not take it over yet. */
  wants: "done" | "dropped" | "open" | null
  wants_by: string | null
  due: 0 | 1
  looked: Millis
}

/**
 * sent     it left, and nobody knows whether it arrived
 * there    it stands there
 * never    it was looked for and is not there
 * refused  the tracker said no
 */
export type OutState = "sent" | "there" | "never" | "refused"
export type What = "issue" | "remark" | "change" | "close" | "open"
export type Out = { id: number; place: string; project: Id; improvement: number; issue: number | null; what: What; title: string; text: string; mark: string; state: OutState; at: Millis; ended: Millis | null; why: string; url: string }

const FORM = `
  CREATE TABLE IF NOT EXISTS github_link(
    project TEXT NOT NULL, tracker TEXT NOT NULL, place TEXT NOT NULL, name TEXT NOT NULL, owner TEXT NOT NULL, url TEXT NOT NULL, public INTEGER NOT NULL, key TEXT NOT NULL, too_much TEXT NOT NULL, salt TEXT NOT NULL,
    made INTEGER NOT NULL, by_id TEXT NOT NULL, by_name TEXT NOT NULL, ended INTEGER, reads INTEGER NOT NULL DEFAULT 0, remarks INTEGER NOT NULL DEFAULT 0, issues INTEGER NOT NULL DEFAULT 0, asks TEXT, held TEXT,
    cursor TEXT NOT NULL DEFAULT '', looked INTEGER, read_next INTEGER NOT NULL DEFAULT 0, read_fails INTEGER NOT NULL DEFAULT 0, read_why TEXT,
    write_next INTEGER NOT NULL DEFAULT 0, write_fails INTEGER NOT NULL DEFAULT 0, write_why TEXT, PRIMARY KEY(project, place)
  ) STRICT, WITHOUT ROWID;
  CREATE UNIQUE INDEX IF NOT EXISTS github_link_one ON github_link(project) WHERE ended IS NULL;
  CREATE TABLE IF NOT EXISTS github_issue(
    place TEXT NOT NULL, number INTEGER NOT NULL, project TEXT NOT NULL, improvement INTEGER, url TEXT NOT NULL, ours INTEGER NOT NULL, open INTEGER NOT NULL, words TEXT NOT NULL, remark TEXT, said TEXT, closed_with TEXT, closed_ours INTEGER NOT NULL DEFAULT 0, stopped TEXT, over INTEGER NOT NULL DEFAULT 0,
    note TEXT, wants TEXT, wants_by TEXT, due INTEGER NOT NULL DEFAULT 0, looked INTEGER NOT NULL, PRIMARY KEY(project, place, number)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS github_issue_improvement ON github_issue(improvement);
  CREATE TABLE IF NOT EXISTS github_out(
    id INTEGER PRIMARY KEY AUTOINCREMENT, place TEXT NOT NULL, project TEXT NOT NULL, improvement INTEGER NOT NULL, issue INTEGER, what TEXT NOT NULL, title TEXT NOT NULL, text TEXT NOT NULL, mark TEXT NOT NULL,
    state TEXT NOT NULL CHECK(state IN ('sent', 'there', 'never', 'refused')), at INTEGER NOT NULL, ended INTEGER, why TEXT NOT NULL DEFAULT '', url TEXT NOT NULL DEFAULT ''
  ) STRICT;
  CREATE INDEX IF NOT EXISTS github_out_improvement ON github_out(improvement, id);
  CREATE INDEX IF NOT EXISTS github_out_open ON github_out(project, place, state, at);
  -- Improvements of which a person said that this one is to become an issue. The row goes when its text went out.
  CREATE TABLE IF NOT EXISTS github_asked(project TEXT NOT NULL, place TEXT NOT NULL, improvement INTEGER NOT NULL, by_name TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(project, place, improvement)) STRICT, WITHOUT ROWID;
`

type Value = string | number | null
export function openGitHubStore(db: Database) {
  db.run(FORM)
  const all = <T>(sql: string, ...with_: Value[]): T[] => db.query(sql).all(...with_) as T[]
  const one = <T>(sql: string, ...with_: Value[]): T | null => (db.query(sql).get(...with_) as T | null) ?? null
  const change = (table: string, where: string, keys: Value[], to: Record<string, unknown>) => {
    const names = Object.keys(to)
    if (names.length) db.query(`UPDATE ${table} SET ${names.map(name => `${name} = ?`).join(", ")} WHERE ${where}`).run(...(Object.values(to) as Value[]), ...keys)
  }
  const store = {
    link: (project: Id): Link | null => one<Link>("SELECT * FROM github_link WHERE project = ? AND ended IS NULL", project),
    links: (): Link[] => all<Link>("SELECT * FROM github_link WHERE ended IS NULL ORDER BY project"),
    /** Also one that ended. */
    before: (project: Id, place: string): Link | null => one<Link>("SELECT * FROM github_link WHERE project = ? AND place = ?", project, place),
    putLink(link: Link) {
      const names = Object.keys(link)
      db.query(`INSERT OR REPLACE INTO github_link(${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`).run(...(Object.values(link) as Value[]))
    },
    setLink: (link: Pick<Link, "project" | "place">, to: Partial<Link>) => change("github_link", "project = ? AND place = ?", [link.project, link.place], to),

    row: (link: Pick<Link, "project" | "place">, number: number): Row | null => one<Row>("SELECT * FROM github_issue WHERE project = ? AND place = ? AND number = ?", link.project, link.place, number),
    rows: (link: Pick<Link, "project" | "place">, where = "1"): Row[] => all<Row>(`SELECT * FROM github_issue WHERE project = ? AND place = ? AND ${where} ORDER BY number`, link.project, link.place),
    putRow(row: Row) {
      const names = Object.keys(row)
      db.query(`INSERT OR REPLACE INTO github_issue(${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`).run(...(Object.values(row) as Value[]))
    },
    setRow: (row: Pick<Row, "project" | "place" | "number">, to: Partial<Row>) => change("github_issue", "project = ? AND place = ? AND number = ?", [row.project, row.place, row.number], to),

    /** Those that a person wants as issues, whatever the switch says. */
    asked: (link: Pick<Link, "project" | "place">): number[] => all<{ improvement: number }>("SELECT improvement FROM github_asked WHERE project = ? AND place = ? ORDER BY at, improvement", link.project, link.place).map(({ improvement }) => improvement),
    ask: (link: Pick<Link, "project" | "place">, improvement: number, by: string, at: Millis): void => void db.query("INSERT OR IGNORE INTO github_asked VALUES (?, ?, ?, ?, ?)").run(link.project, link.place, improvement, by, at),
    /** Without a number: all of them. The place is not the one any more that the person said yes to. */
    askNoMore: (link: Pick<Link, "project" | "place">, improvement?: number): void => void db.query(`DELETE FROM github_asked WHERE project = ? AND place = ?${improvement === undefined ? "" : " AND improvement = ?"}`).run(link.project, link.place, ...(improvement === undefined ? [] : [improvement])),

    send: (out: Omit<Out, "id" | "state" | "ended" | "why" | "url">): number =>
      Number(db.query("INSERT INTO github_out(place, project, improvement, issue, what, title, text, mark, state, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'sent', ?)").run(out.place, out.project, out.improvement, out.issue, out.what, out.title, out.text, out.mark, out.at).lastInsertRowid),
    setOut: (id: number, to: Partial<Out>) => change("github_out", "id = ?", [id], to),
    out: (id: number): Out | null => one<Out>("SELECT * FROM github_out WHERE id = ?", id),
    /** Those of which nobody knows whether they arrived. */
    unknown: (link: Pick<Link, "project" | "place">): Out[] => all<Out>("SELECT * FROM github_out WHERE project = ? AND place = ? AND state = 'sent' ORDER BY id", link.project, link.place),
    /** The last one that went out with this mark. */
    byMark: (link: Pick<Link, "project" | "place">, mark: string): Out | null => one<Out>("SELECT * FROM github_out WHERE project = ? AND place = ? AND mark = ? ORDER BY state = 'there' DESC, id DESC LIMIT 1", link.project, link.place, mark),
    texts: (improvement: number): Out[] => all<Out>("SELECT * FROM github_out WHERE improvement = ? ORDER BY id", improvement),
    /** Every time something was sent counts, also what never arrived: GitHub counts it as well. */
    sentSince: (link: Pick<Link, "project" | "place">, at: Millis, what?: What): number =>
      one<{ n: number }>(`SELECT count(*) n FROM github_out WHERE project = ? AND place = ? AND at > ?${what ? " AND what = ? AND state IN ('sent', 'there')" : ""}`, link.project, link.place, at, ...(what ? [what] : []))!.n,
    /** Everything about a project that is taken off the list. What stands on GitHub stays there. */
    forget: (project: Id): void => { for (const table of ["github_link", "github_issue", "github_out", "github_asked"]) db.query(`DELETE FROM ${table} WHERE project = ?`).run(project) },
    together: <T>(work: () => T): T => db.transaction(work).immediate(),
  }
  return store
}
export type GitHubStore = ReturnType<typeof openGitHubStore>
