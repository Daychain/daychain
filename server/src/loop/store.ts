// The tables of the list, and the only place that writes to them. They live in a database of the service that somebody else opened, beside its other
// tables, and keep their own number for their form. Every step of an improvement is one transaction here: killed before it or after it, never within.

import type { Database } from "bun:sqlite"
import { randomBytes } from "node:crypto"
import type { Id, Millis } from "../protocol"
import { isHole } from "./hole"
import type { About, Change, Issue, Kind, Proof, Severity, Source, State, Try, Way, Who } from "./types"

// One entry for each form, applied in order and never changed once a version with it is out.
const FORMS = [
  `
  CREATE TABLE improvement(
    number INTEGER PRIMARY KEY AUTOINCREMENT, project TEXT NOT NULL,
    -- title_by: "report 12" while it is the title of that report, else who wrote it.
    title TEXT NOT NULL, title_by TEXT NOT NULL, sentence TEXT NOT NULL DEFAULT '',
    -- kind and severity are null while the reports say it. was_bad: how bad it was when it was put aside.
    kind TEXT, severity INTEGER, about TEXT NOT NULL, measure TEXT, was_bad INTEGER NOT NULL DEFAULT 0,
    state TEXT NOT NULL, reason TEXT NOT NULL, since INTEGER NOT NULL,
    -- The highest pin stands first: the last one that a person put there.
    pin INTEGER, pin_by TEXT NOT NULL DEFAULT '',
    failed INTEGER NOT NULL DEFAULT 0, came_back INTEGER NOT NULL DEFAULT 0,
    -- held: why it does not start by itself, found out while trying. not_before: until then it is neither asked about nor tried again by itself.
    held TEXT, not_before INTEGER NOT NULL DEFAULT 0,
    stays TEXT, issue TEXT, issue_fact TEXT,
    -- Only outside accounts reported it so far. forgotten: how often it was in reports that are not kept any more.
    outside INTEGER NOT NULL, forgotten INTEGER NOT NULL DEFAULT 0, forgotten_outside INTEGER NOT NULL DEFAULT 0,
    into_number INTEGER REFERENCES improvement(number), joined_by TEXT, state_before TEXT, reason_before TEXT,
    made INTEGER NOT NULL, changed INTEGER NOT NULL, version INTEGER NOT NULL DEFAULT 1
  ) STRICT;
  CREATE INDEX improvement_state ON improvement(project, state);
  CREATE INDEX improvement_into ON improvement(into_number) WHERE into_number IS NOT NULL;
  CREATE INDEX improvement_issue ON improvement(project, issue_fact) WHERE issue_fact IS NOT NULL;

  -- improvement is the one that it was given to. It stays that, also while that one is part of another, so taking apart needs no guessing.
  CREATE TABLE report(
    id INTEGER PRIMARY KEY AUTOINCREMENT, project TEXT NOT NULL, source TEXT NOT NULL, key TEXT NOT NULL,
    improvement INTEGER NOT NULL REFERENCES improvement(number), kind TEXT NOT NULL, severity INTEGER NOT NULL, title TEXT NOT NULL, text TEXT NOT NULL,
    who TEXT NOT NULL, who_id TEXT NOT NULL, who_name TEXT NOT NULL, through TEXT, version TEXT, paths TEXT NOT NULL, hole INTEGER NOT NULL,
    -- Why a person has to decide it, and what of the factory it touches, as the words of the report tell. Null: nothing.
    personal TEXT, touches TEXT,
    first INTEGER NOT NULL, last INTEGER NOT NULL, times INTEGER NOT NULL, made INTEGER NOT NULL,
    UNIQUE(project, source, key)
  ) STRICT;
  CREATE INDEX report_improvement ON report(improvement);
  CREATE INDEX report_made ON report(project, source, made);
  CREATE TABLE report_fact(report INTEGER NOT NULL REFERENCES report(id) ON DELETE CASCADE, fact TEXT NOT NULL, says TEXT NOT NULL, PRIMARY KEY(report, fact)) STRICT, WITHOUT ROWID;
  CREATE INDEX report_fact_fact ON report_fact(fact, report);
  CREATE TABLE report_day(report INTEGER NOT NULL REFERENCES report(id) ON DELETE CASCADE, day INTEGER NOT NULL, times INTEGER NOT NULL, PRIMARY KEY(report, day)) STRICT, WITHOUT ROWID;
  -- What came when there was no room, as a number and nothing else.
  CREATE TABLE report_over(project TEXT NOT NULL, source TEXT NOT NULL, day INTEGER NOT NULL, times INTEGER NOT NULL, PRIMARY KEY(project, source, day)) STRICT, WITHOUT ROWID;
  -- Seen again after a repair, and nobody has looked yet whether that version has the repair in it.
  CREATE TABLE sighting(
    improvement INTEGER NOT NULL REFERENCES improvement(number), report INTEGER NOT NULL REFERENCES report(id) ON DELETE CASCADE, version TEXT NOT NULL, at INTEGER NOT NULL,
    PRIMARY KEY(improvement, report, version)
  ) STRICT, WITHOUT ROWID;
  -- A person said that these two are two.
  CREATE TABLE apart(one INTEGER NOT NULL, other INTEGER NOT NULL, by_name TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(one, other)) STRICT, WITHOUT ROWID;

  -- Written before the engine is asked. The pointer is part of it, so that asking again asks for the same goal.
  CREATE TABLE improvement_goal(
    id INTEGER PRIMARY KEY AUTOINCREMENT, improvement INTEGER NOT NULL REFERENCES improvement(number), project TEXT NOT NULL, pointer TEXT NOT NULL UNIQUE,
    itself INTEGER NOT NULL, by_id TEXT, by_name TEXT NOT NULL, title TEXT NOT NULL, text TEXT NOT NULL, budget REAL,
    at INTEGER NOT NULL, goal TEXT, state TEXT NOT NULL, says TEXT NOT NULL DEFAULT '', ended INTEGER
  ) STRICT;
  CREATE INDEX improvement_goal_of ON improvement_goal(improvement, id);
  -- At most one that is under way for one improvement, whoever asks at the same moment.
  CREATE UNIQUE INDEX improvement_goal_one ON improvement_goal(improvement) WHERE state IN ('asked', 'open');
  CREATE INDEX improvement_goal_open ON improvement_goal(project, state);
  CREATE TABLE improvement_proof(
    id INTEGER PRIMARY KEY AUTOINCREMENT, improvement INTEGER NOT NULL REFERENCES improvement(number), goal INTEGER REFERENCES improvement_goal(id),
    how TEXT NOT NULL, at INTEGER NOT NULL, began INTEGER NOT NULL, revision TEXT, on_main INTEGER NOT NULL DEFAULT 0, points TEXT NOT NULL, watch_until INTEGER NOT NULL,
    doubted INTEGER, numbers TEXT, verdict TEXT, ended INTEGER
  ) STRICT;
  CREATE INDEX improvement_proof_of ON improvement_proof(improvement, id);

  -- Only added to.
  CREATE TABLE improvement_event(
    id INTEGER PRIMARY KEY AUTOINCREMENT, project TEXT NOT NULL, improvement INTEGER NOT NULL, at INTEGER NOT NULL, what TEXT NOT NULL,
    who TEXT NOT NULL, who_id TEXT NOT NULL, who_name TEXT NOT NULL, through TEXT, says TEXT NOT NULL
  ) STRICT;
  CREATE INDEX improvement_event_of ON improvement_event(improvement, id);

  -- Which message was taken. A digest of its number and nothing of what it said.
  CREATE TABLE delivery(source TEXT NOT NULL, id TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(source, id)) STRICT, WITHOUT ROWID;
  CREATE TABLE loop_way(project TEXT PRIMARY KEY, way TEXT NOT NULL, by_name TEXT, at INTEGER, failed INTEGER NOT NULL DEFAULT 0, stopped TEXT) STRICT, WITHOUT ROWID;
  -- What a person has to hear. told is null until it was brought.
  CREATE TABLE loop_news(news TEXT PRIMARY KEY, project TEXT NOT NULL, improvement INTEGER NOT NULL, kind TEXT NOT NULL, says TEXT NOT NULL, at INTEGER NOT NULL, told INTEGER) STRICT, WITHOUT ROWID;
  `,
  `
  -- The one project that is Daychain itself.
  CREATE TABLE loop_home(one INTEGER PRIMARY KEY CHECK(one = 1), project TEXT NOT NULL) STRICT;
  `,
  `
  -- The program whose words stand here, or that joined something into it, while no person has looked since. Apart from held: whoever reads the words says
  -- nothing about a goal that somebody canceled.
  ALTER TABLE improvement ADD COLUMN words_by TEXT;
  UPDATE improvement SET words_by='A program', held=NULL WHERE held='A program changed it for a person here. Somebody has to say yes first.';
  UPDATE improvement SET words_by=(SELECT r.through FROM report r WHERE r.improvement=improvement.number AND r.title=improvement.title ORDER BY r.id LIMIT 1) WHERE title_by='report' AND words_by IS NULL;
  -- 0: nobody said how bad it is, and severity is only what is assumed until then.
  ALTER TABLE report ADD COLUMN judged INTEGER NOT NULL DEFAULT 1;
  UPDATE report SET judged=0, severity=0 WHERE source='github';
  -- What a program says for somebody is another report than the same words of that person.
  UPDATE report SET key=who_id||'/'||through||substr(key, length(who_id)+1) WHERE source='person' AND through IS NOT NULL AND substr(key, 1, length(who_id)+1)=who_id||':';
  -- Why it was taken back before the engine had answered. If the engine has the goal all the same, it is canceled there.
  ALTER TABLE improvement_goal ADD COLUMN stopped TEXT;
  -- Since when the goal stands still and waits for a person.
  ALTER TABLE improvement_goal ADD COLUMN still INTEGER;
  -- The person who said that the repair is in use, where nobody can see that it is on the main branch.
  ALTER TABLE improvement_proof ADD COLUMN used_by TEXT;
  -- Somebody said "not now". Until then nothing else is asked either.
  ALTER TABLE loop_way ADD COLUMN rest INTEGER NOT NULL DEFAULT 0;
  `,
]

export type ImprovementRow = {
  number: number; project: Id; title: string; title_by: string; sentence: string; kind: Kind | null; severity: Severity | null; about: About; measure: string | null; was_bad: number
  state: State; reason: string; since: Millis; pin: number | null; pin_by: string; failed: number; came_back: number; held: string | null; not_before: Millis
  stays: string | null; issue: string | null; issue_fact: string | null; outside: number; forgotten: number; forgotten_outside: number
  into_number: number | null; joined_by: string | null; state_before: State | null; reason_before: string | null; made: Millis; changed: Millis; version: number; words_by: string | null
}
export type ReportRow = {
  id: number; project: Id; source: Source; key: string; improvement: number; kind: Kind; severity: Severity; title: string; text: string
  who: Who["kind"]; who_id: string; who_name: string; through: string | null; version: string | null; paths: string; hole: number; personal: string | null; touches: string | null
  first: Millis; last: Millis; times: number; made: Millis; judged: number
}
export type GoalRow = { id: number; improvement: number; project: Id; pointer: string; itself: number; by_id: string | null; by_name: string; title: string; text: string; budget: number | null; at: Millis; goal: Id | null; state: Try["state"]; says: string; ended: Millis | null; stopped: string | null; still: Millis | null }
export type ProofRow = { id: number; improvement: number; goal: number | null; how: Proof["how"]; at: Millis; began: Millis; revision: string | null; on_main: number; points: string; watch_until: Millis; doubted: Millis | null; numbers: string | null; verdict: Proof["verdict"]; ended: Millis | null; used_by: string | null }
type EventRow = { id: number; project: Id; improvement: number; at: Millis; what: Change["what"]; who: Who["kind"]; who_id: string; who_name: string; through: string | null; says: string }

/** What the reports of one improvement say together, those of its parts included. */
export type Sum = {
  /** How often from inside and from outside. `lent`: so many of those from inside a program said for somebody. */
  inside: number
  lent: number
  outside: number
  /** What the people here and the factory say. A program counts only where they said nothing, and strangers only where nobody here did. */
  kind: Kind
  severity: Severity
  /** Somebody said how bad it is. No: `severity` is what is assumed until then. */
  judged: boolean
  first: Millis
  last: Millis
  /** The last time that counts as fresh. Outside, saying it again does not make it fresh. */
  fresh: Millis
  /** Somebody here asked for it, somebody outside did, the factory saw it. */
  member: boolean
  outsider: boolean
  own: boolean
  /** Somebody here said it without a program between, or the factory saw it. */
  direct: boolean
  /** The factory saw something that can be compared: a check that fails, a point that was agreed, a mistake in the live product. No words of anybody. */
  exact: boolean
  hole: boolean
  /** There is an issue for it outside. */
  posted: boolean
  personal: string | null
  touches: string | null
  pin: number | null
  pinBy: string
  cameBack: number
  /** Repairs that did not help, and why it does not begin by itself. Those of its parts count, or joining would be a way to try again. */
  failed: number
  held: string | null
  stays: string | null
}

export type Bind = string | number | null
export type Nudge = { project: Id; number: number; change: Change | null }
export const OPEN: readonly State[] = ["new", "ready", "working", "watching"]

export const whoOf = (row: { who: Who["kind"]; who_id: string; who_name: string; through: string | null }): Who =>
  ({ kind: row.who, id: row.who_id, name: row.who_name, ...(row.through && row.who === "person" ? { through: row.through } : {}) }) as Who
export const SERVICE: Who = { kind: "factory", id: "loop", name: "Daychain" }

export function openTables(db: Database): void {
  db.run("CREATE TABLE IF NOT EXISTS loop_form(form INTEGER PRIMARY KEY) STRICT")
  const { at } = db.query("SELECT coalesce(max(form), 0) at FROM loop_form").get() as { at: number }
  if (at > FORMS.length) throw new Error("The list of improvements was written by a newer Daychain. Start that one.")
  for (let form = at; form < FORMS.length; form++) db.transaction(() => { db.run(FORMS[form]!); db.run("INSERT INTO loop_form VALUES(?)", [form + 1]) }).immediate()
}

export type LoopStore = ReturnType<typeof openStore>
export function openStore(db: Database, now: () => Millis) {
  // Cascades are part of how this is written, whoever opened the database.
  db.run("PRAGMA foreign_keys = ON")
  openTables(db)
  const all = <T>(sql: string, ...args: Bind[]): T[] => db.query(sql).all(...args) as T[]
  const one = <T>(sql: string, ...args: Bind[]): T | null => db.query(sql).get(...args) as T | null
  const run = (sql: string, ...args: Bind[]): number => db.query(sql).run(...args).changes

  // ── Transactions, and telling others after them ──
  const hearers = new Set<(nudge: Nudge) => void>()
  let depth = 0, nudges: Nudge[] = []
  function flush(): void {
    const told = nudges
    nudges = []
    for (const nudge of told) for (const hear of [...hearers]) try { hear(nudge) } catch { /* Whoever listens has its own faults. What is written stays. */ }
  }
  /** One step: all of it or nothing. Inside another one it is part of that. */
  function write<T>(work: () => T): T {
    const from = nudges.length
    depth++
    try {
      return db.transaction(work).immediate()
    } catch (error) {
      nudges.length = Math.min(nudges.length, from)
      throw error
    } finally {
      // Somebody else's transaction can still be open around this one. Then it is told when that is over.
      if (--depth === 0 && nudges.length) db.inTransaction ? queueMicrotask(flush) : flush()
    }
  }

  const row = (number: number): ImprovementRow | null => one("SELECT * FROM improvement WHERE number=?", number)
  function rootOf(number: number): ImprovementRow {
    let at = row(number)!
    while (at.into_number !== null) at = row(at.into_number)!
    return at
  }

  function event(of: Pick<ImprovementRow, "number" | "project">, what: Change["what"], by: Who, says: string): void {
    const through = by.kind === "person" ? (by.through ?? null) : null
    const { id } = one<{ id: number }>("INSERT INTO improvement_event(project, improvement, at, what, who, who_id, who_name, through, says) VALUES(?,?,?,?,?,?,?,?,?) RETURNING id", of.project, of.number, now(), what, by.kind, by.id, by.name, through, says)!
    nudges.push({ project: of.project, number: of.number, change: { id, project: of.project, number: of.number, at: now(), what, by, says } })
  }
  const toChange = (r: EventRow): Change => ({ id: r.id, project: r.project, number: r.improvement, at: r.at, what: r.what, by: whoOf(r), says: r.says })

  /** Changes the row. `since` moves with the state. Counting up is no change that anybody decides by, so it does not come through here. */
  function set(number: number, to: Partial<Omit<ImprovementRow, "number" | "project">>): void {
    const names = Object.keys(to) as (keyof typeof to)[]
    run(`UPDATE improvement SET ${[...names.map(name => `${name}=?`), "changed=?", "version=version+1", ...(to.state && !names.includes("since") ? ["since=?"] : [])].join(",")} WHERE number=?`,
      ...names.map(name => to[name] as Bind), now(), ...(to.state && !names.includes("since") ? [now()] : []), number)
  }

  // ── What reports say together ──
  const PARTS = "WITH RECURSIVE part(root, member) AS (SELECT number, number FROM improvement WHERE $WHICH UNION ALL SELECT part.root, i.number FROM improvement i JOIN part ON i.into_number=part.member)"
  /** Whoever says something counts by who it is. What a program says for somebody is less than what that person says, and a stranger is less than both. */
  const RANKS = { direct: "(r.who='factory' OR (r.who='person' AND r.through IS NULL))", lent: "((r.who='person' AND r.through IS NOT NULL) OR r.who='foreman')", out: "r.who='outside'" } as const, INSIDE = "r.who<>'outside'"
  type Rank = keyof typeof RANKS
  type Raw = { root: number; inside: number; lent: number; outside: number; first: number; last: number; last_in: number | null; first_out: number | null; member: number; own: number; exact: number; hole: number; github: number; personal: string | null; touches: string | null }
    & Record<`${Rank}_${"any" | "fault" | "wish"}`, number> & Record<`${Rank}_${"worst" | "guess"}`, number | null>
  type Own = { root: number; pin: string | null; back: number; failed: number; held: string | null; forgotten: number; forgotten_outside: number; stays: string | null; issue: number; words: string }
  const BY_RANK = (Object.entries(RANKS) as [Rank, string][]).flatMap(([rank, is]) => [
    `max(${is}) ${rank}_any`, `max(${is} AND r.kind='fault') ${rank}_fault`, `max(${is} AND r.kind='wish') ${rank}_wish`, `max(CASE WHEN ${is} AND r.judged=1 THEN r.severity END) ${rank}_worst`, `max(CASE WHEN ${is} THEN r.severity END) ${rank}_guess`,
  ]).join(", ")
  function sums(which: string, ...args: Bind[]): Map<number, Sum> {
    const parts = PARTS.replace("$WHICH", which), found = new Map<number, Sum>()
    const raw = new Map(all<Raw>(`${parts} SELECT part.root root,
      sum(CASE WHEN ${INSIDE} THEN r.times ELSE 0 END) inside, sum(CASE WHEN ${RANKS.lent} THEN r.times ELSE 0 END) lent, sum(CASE WHEN ${RANKS.out} THEN r.times ELSE 0 END) outside, ${BY_RANK},
      min(r.first) first, max(r.last) last, max(CASE WHEN ${INSIDE} THEN r.last END) last_in, max(CASE WHEN ${RANKS.out} THEN r.first END) first_out,
      max(r.who='person') member, max(r.who='factory') own, max(r.who='factory' AND EXISTS(SELECT 1 FROM report_fact f WHERE f.report=r.id AND f.fact NOT LIKE 'refusal:%')) exact,
      max(r.hole) hole, max(r.source='github') github, min(CASE WHEN ${INSIDE} THEN r.personal END) personal, min(CASE WHEN ${INSIDE} THEN r.touches END) touches
      FROM part JOIN report r ON r.improvement=part.member GROUP BY part.root`, ...args).map(r => [r.root, r]))
    for (const own of all<Own>(`${parts} SELECT part.root root, max(CASE WHEN i.pin IS NOT NULL THEN printf('%015d|%s', i.pin, i.pin_by) END) pin, sum(i.came_back) back, sum(i.failed) failed, min(i.held) held, sum(i.forgotten) forgotten, sum(i.forgotten_outside) forgotten_outside, min(i.stays) stays, max(i.issue IS NOT NULL) issue,
      group_concat(i.title||char(10)||i.sentence, char(10)) words FROM part JOIN improvement i ON i.number=part.member GROUP BY part.root`, ...args)) {
      const r = raw.get(own.root), rank: Rank = r?.direct_any ? "direct" : r?.lent_any ? "lent" : "out", worst = r?.[`${rank}_worst`] ?? null
      found.set(own.root, {
        inside: (r?.inside ?? 0) + own.forgotten, lent: r?.lent ?? 0, outside: (r?.outside ?? 0) + own.forgotten_outside,
        kind: !r || r[`${rank}_fault`] ? "fault" : r[`${rank}_wish`] ? "wish" : "upkeep", severity: (worst ?? r?.[`${rank}_guess`] ?? 0) as Severity, judged: worst !== null,
        first: r?.first ?? 0, last: r?.last ?? 0, fresh: Math.max(r?.last_in ?? 0, r?.first_out ?? 0),
        member: !!r?.member, outsider: !!r?.out_any, own: !!r?.own, direct: !!r?.direct_any, exact: !!r?.exact, hole: !!r?.hole || isHole(own.words), posted: !!own.issue || !!r?.github,
        personal: r?.personal ?? null, touches: r?.touches ?? null, pin: own.pin === null ? null : Number(own.pin.slice(0, 15)), pinBy: own.pin?.slice(16) ?? "", cameBack: own.back, failed: own.failed, held: own.held, stays: own.stays,
      })
    }
    return found
  }
  /** The numbers of one improvement and those that are part of it. */
  const members = (number: number): number[] => all<{ member: number }>(`${PARTS.replace("$WHICH", "number=?")} SELECT member FROM part ORDER BY member`, number).map(r => r.member)

  return {
    db, all, one, run, write, row, rootOf, event, set, sums, members,
    sum: (number: number): Sum => sums("number=?", number).get(number)!,
    follow(hear: (nudge: Nudge) => void) { hearers.add(hear); return () => void hearers.delete(hear) },
    /** Only counted up. */
    nudge: (of: Pick<ImprovementRow, "number" | "project">) => void nudges.push({ project: of.project, number: of.number, change: null }),
    changes: (after: number, limit: number, project?: Id): Change[] => (project === undefined
      ? all<EventRow>("SELECT * FROM improvement_event WHERE id>? ORDER BY id LIMIT ?", after, limit)
      : all<EventRow>("SELECT * FROM improvement_event WHERE id>? AND project=? ORDER BY id LIMIT ?", after, project, limit)).map(toChange),
    events: (number: number): Change[] => all<EventRow>("SELECT * FROM improvement_event WHERE improvement=? ORDER BY id", number).map(toChange),
    /** Those of its parts as well: what was tried for them was tried for this. */
    goals: (number: number): GoalRow[] => all(`SELECT * FROM improvement_goal WHERE improvement IN (${members(number).join(",")}) ORDER BY id`),
    /** It helped, or a person looked at it. What went wrong before does not count against it any more. */
    forgive: (number: number): void => void run(`UPDATE improvement SET failed=0, held=NULL WHERE number IN (${members(number).join(",")})`),
    /** The last proof. Those before belong to repairs that did not hold. */
    proof: (number: number): ProofRow | null => one("SELECT * FROM improvement_proof WHERE improvement=? ORDER BY id DESC LIMIT 1", number),
    way: (project: Id): { way: Way; by_name: string | null; at: Millis | null; failed: number; stopped: string | null; rest: Millis } =>
      one("SELECT * FROM loop_way WHERE project=?", project) ?? { way: "off", by_name: null, at: null, failed: 0, stopped: null, rest: 0 },
    /** Something for a person, brought by progress.ts. Written with the step that it tells of, so that it is never lost and never told twice. */
    news(of: Pick<ImprovementRow, "number" | "project">, news: string, kind: string, says: string): void {
      run("INSERT OR IGNORE INTO loop_news VALUES(?,?,?,?,?,?,NULL)", news, of.project, of.number, kind, says, now())
    },
    home: (): Id | null => one<{ project: Id }>("SELECT project FROM loop_home")?.project ?? null,
    setHome(project: Id, is: boolean): void {
      if (is) run("INSERT INTO loop_home VALUES(1, ?) ON CONFLICT DO UPDATE SET project=excluded.project", project)
      else run("DELETE FROM loop_home WHERE project=?", project)
    },
    /** In one step, and in the order in which they point at each other. Which messages were taken stays, so that none of them is taken for a new one. */
    forget: (project: Id): void => write(() => {
      const mine = "(SELECT number FROM improvement WHERE project=?)"
      for (const table of ["sighting", "improvement_proof"]) run(`DELETE FROM ${table} WHERE improvement IN ${mine}`, project)
      run(`DELETE FROM apart WHERE one IN ${mine} OR other IN ${mine}`, project, project)
      for (const table of ["improvement_goal", "improvement_event", "report", "report_over", "loop_news", "loop_way", "loop_home"]) run(`DELETE FROM ${table} WHERE project=?`, project)
      run("UPDATE improvement SET into_number=NULL WHERE project=?", project)
      run("DELETE FROM improvement WHERE project=?", project)
    }),
    issueOf: (r: ImprovementRow): Issue | null => (r.issue === null ? null : (JSON.parse(r.issue) as Issue)),
    /** A name that nobody can guess and that is never given twice, also not after the database was put back from a copy. */
    pointer: (number: number): string => `improvement-${number}-${randomBytes(9).toString("hex")}`,
  }
}
