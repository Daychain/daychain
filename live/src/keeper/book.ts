// The keeper's own record: places, what ran there, orders with their steps, copies
// and counts. Everything is written here before it is done, so whoever starts
// again reads what was going on. It holds no secret.

import { Database } from "bun:sqlite"
import { chmodSync } from "node:fs"
import type { Copy, Counted, DataChange, Fault, Found, HowItStarts, Id, LiveLimits, LivePlace, LiveStep, Millis, Moved, Order, OrderReport, Over, PlaceEvent, PlaceId, SecretName, Seconds, StepLine, Yes } from "../../contract"

/** One set of containers of a release at a place. */
export type Run = {
  place: PlaceId
  /** Counts up at a place. "Before" means a smaller one. */
  n: number
  /** The release, and "14-2" when it is put there a second time. Part of the names of its containers. */
  id: Id
  release: Id
  order: Id
  setup: Setup
  /**
   * - making: an order is working on it. live: visitors get it. kept: it ran before and can come back.
   * - left: visitors were taken back from it, so nobody goes back to it. gone: its containers are removed.
   */
  state: "making" | "live" | "kept" | "left" | "gone"
  /** What its change did to the data, and the copy that was made right before it. */
  data: DataChange["kind"]
  /** What only got another name with it. */
  moved: Moved[]
  copy: Id | null
  /** Fixed addresses in the closed network, by the name of the service. */
  addresses: Record<string, string>
  since: Millis | null
  /** From the start until it could be used, the last time that it was measured. */
  ms: Millis | null
}
export type Setup = { name: string; image: string; content: string; how: HowItStarts; settings: Record<string, string>; /** Those of them that came with the release. What the place says goes before. */ own: Record<string, string>; secrets: SecretName[]; hosts: string[]; limits: LiveLimits; over: Over }

export type PlaceRow = {
  id: PlaceId
  /** Which closed network it has. */
  net: number
  place: LivePlace
  wants: "running" | "stopped"
  /** Visitors wait. `plain`: they are told to come back, because it takes longer. */
  hold: { since: Millis; plain: boolean } | null
  /** For a trial: when it ends, and the digest of its word. */
  until: Millis | null
  word: string | null
}

export type OrderRow = {
  id: Id
  seq: number
  place: PlaceId
  order: Order
  at: Millis
  state: OrderReport["state"]
  /** It failed before the switch and is being taken back. This goes on after a new start. */
  undoing: string | null
  /** Notes that a later step or a new start needs. */
  notes: Record<string, string>
  says: string
  needs: string | null
  found: Found | null
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS place (id TEXT PRIMARY KEY, net INTEGER NOT NULL UNIQUE, body TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS run (place TEXT NOT NULL, n INTEGER NOT NULL, id TEXT NOT NULL, state TEXT NOT NULL, ord TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY (place, n), UNIQUE (place, id));
CREATE UNIQUE INDEX IF NOT EXISTS one_live ON run (place) WHERE state = 'live';
CREATE TABLE IF NOT EXISTS ord (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, place TEXT NOT NULL, state TEXT NOT NULL, body TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS one_order ON ord (place) WHERE state = 'running';
CREATE TABLE IF NOT EXISTS step (ord TEXT NOT NULL, step TEXT NOT NULL, state TEXT NOT NULL, at INTEGER NOT NULL, ms INTEGER, says TEXT NOT NULL, PRIMARY KEY (ord, step));
CREATE TABLE IF NOT EXISTS copy (id TEXT PRIMARY KEY, place TEXT NOT NULL, at INTEGER NOT NULL, body TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS counted (place TEXT NOT NULL, release TEXT NOT NULL, at INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY (place, release, at));
CREATE TABLE IF NOT EXISTS fault (key TEXT PRIMARY KEY, place TEXT NOT NULL, until INTEGER, body TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS event (id INTEGER PRIMARY KEY AUTOINCREMENT, place TEXT NOT NULL, at INTEGER NOT NULL, body TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS mark (name TEXT PRIMARY KEY, value TEXT NOT NULL);
`
const VERSION = 1

export type Book = ReturnType<typeof openBook>
/** What an event says besides its number, its time and its place. */
type News = PlaceEvent extends infer E ? (E extends PlaceEvent ? Omit<E, "id" | "at" | "place"> : never) : never

export function openBook(path: string, now: () => Millis = Date.now) {
  const db = new Database(path, { create: true, strict: true })
  if (path !== ":memory:") chmodSync(path, 0o600)
  db.run("PRAGMA journal_mode = WAL")
  db.run("PRAGMA synchronous = FULL")
  const version = (db.query("PRAGMA user_version").get() as { user_version: number }).user_version
  if (version > VERSION) throw new Error("The record of this server was written by a newer keeper. Use that version.")
  db.run(SCHEMA)
  db.run(`PRAGMA user_version = ${VERSION}`)
  const news = new Set<() => void>()
  const body = <T>(row: unknown): T | null => (row ? (JSON.parse((row as { body: string }).body) as T) : null)
  const bodies = <T>(rows: unknown[]): T[] => rows.map(row => body<T>(row)!)

  const book = {
    db,
    /** All or nothing. */
    together: <T>(work: () => T): T => db.transaction(work)(),
    close: () => db.close(),

    // ── Places ──
    place: (id: PlaceId) => body<PlaceRow>(db.query("SELECT body FROM place WHERE id = ?").get(id)),
    places: (factory?: string) => bodies<PlaceRow>(db.query("SELECT body FROM place ORDER BY id").all()).filter(row => !factory || row.place.factory === factory),
    savePlace: (row: PlaceRow) => void db.query("INSERT INTO place VALUES (?1, ?2, ?3) ON CONFLICT (id) DO UPDATE SET body = ?3").run(row.id, row.net, JSON.stringify(row)),
    changePlace(id: PlaceId, change: Partial<PlaceRow>) { const row = book.place(id); if (row) book.savePlace({ ...row, ...change }) },
    dropPlace(id: PlaceId) { for (const table of ["run", "counted", "fault"]) db.query(`DELETE FROM ${table} WHERE place = ?`).run(id); db.query("DELETE FROM place WHERE id = ?").run(id) },
    freeNet(): number { const taken = new Set((db.query("SELECT net FROM place").all() as { net: number }[]).map(row => row.net)); let n = 0; while (taken.has(n)) n++; return n },

    // ── Runs ──
    runs: (place: PlaceId) => bodies<Run>(db.query("SELECT body FROM run WHERE place = ? ORDER BY n").all(place)),
    live: (place: PlaceId) => body<Run>(db.query("SELECT body FROM run WHERE place = ? AND state = 'live'").get(place)),
    runOf: (order: Id) => body<Run>(db.query("SELECT body FROM run WHERE ord = ?").get(order)),
    run: (place: PlaceId, n: number) => body<Run>(db.query("SELECT body FROM run WHERE place = ? AND n = ?").get(place, n)),
    saveRun: (run: Run) => void db.query("INSERT INTO run VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT (place, n) DO UPDATE SET state = ?4, body = ?6").run(run.place, run.n, run.id, run.state, run.order, JSON.stringify(run)),
    changeRun(place: PlaceId, n: number, change: Partial<Run>) { const run = book.run(place, n); if (run) book.saveRun({ ...run, ...change }) },

    // ── Orders ──
    order: (id: Id) => body<OrderRow>(db.query("SELECT body FROM ord WHERE id = ?").get(id)),
    /** Going back is first in the row, then who came first. */
    waiting: (place: PlaceId) => bodies<OrderRow>(db.query("SELECT body FROM ord WHERE place = ? AND state = 'waiting' ORDER BY seq").all(place)).sort((a, b) => Number(b.order.do === "back") - Number(a.order.do === "back"))[0] ?? null,
    running: (place: PlaceId) => body<OrderRow>(db.query("SELECT body FROM ord WHERE place = ? AND state = 'running'").get(place)),
    unfinished: () => (db.query("SELECT DISTINCT place FROM ord WHERE state IN ('waiting', 'running')").all() as { place: PlaceId }[]).map(row => row.place),
    lastOrder: (place: PlaceId) => body<OrderRow>(db.query("SELECT body FROM ord WHERE place = ? ORDER BY seq DESC LIMIT 1").get(place)),
    addOrder(order: Order): OrderRow {
      const { seq } = db.query("INSERT INTO ord (id, place, state, body) VALUES (?, ?, 'waiting', '{}') RETURNING seq").get(order.id, order.place) as { seq: number }
      const row: OrderRow = { id: order.id, seq, place: order.place, order, at: now(), state: "waiting", undoing: null, notes: {}, says: "It waits for its turn.", needs: null, found: null }
      db.query("UPDATE ord SET body = ? WHERE seq = ?").run(JSON.stringify(row), seq)
      return row
    },
    changeOrder(id: Id, change: Partial<OrderRow>): OrderRow {
      const row = { ...book.order(id)!, ...change }
      db.query("UPDATE ord SET state = ?, body = ? WHERE id = ?").run(row.state, JSON.stringify(row), id)
      return row
    },
    note(id: Id, name: string, value: string) { book.changeOrder(id, { notes: { ...book.order(id)!.notes, [name]: value } }) },
    /** The last daily copy that was tried. */
    lastDaily: (place: PlaceId) => body<OrderRow>(db.query("SELECT body FROM ord WHERE place = ? AND id LIKE 'daily-%' ORDER BY seq DESC LIMIT 1").get(place)),
    /** Whether an order for going live was given with this very yes. */
    used: (place: PlaceId, yes: Yes) => bodies<OrderRow>(db.query("SELECT body FROM ord WHERE place = ?").all(place)).some(({ order }) => order.do === "live" && order.yes.offer === yes.offer && order.yes.seen === yes.seen && order.yes.at === yes.at && order.yes.by === yes.by),
    steps: (order: Id) => (db.query("SELECT step, state, at, ms, says FROM step WHERE ord = ? ORDER BY rowid").all(order) as StepLine[]),
    step: (order: Id, step: LiveStep, state: StepLine["state"], ms: number | null, says: string) => void db.query("INSERT INTO step VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT (ord, step) DO UPDATE SET state = ?3, at = ?4, ms = ?5, says = ?6").run(order, step, state, now(), ms, says),
    report(id: Id): OrderReport | null {
      const row = book.order(id)
      return row && { id, place: row.place, state: row.state, steps: book.steps(id), says: row.says, needs: row.needs, again: row.notes.again === "yes", found: row.found }
    },

    // ── Copies, counts, faults ──
    copy: (id: Id) => body<Copy>(db.query("SELECT body FROM copy WHERE id = ?").get(id)),
    copies: (place: PlaceId) => bodies<Copy>(db.query("SELECT body FROM copy WHERE place = ? ORDER BY at DESC").all(place)),
    allCopies: () => bodies<Copy>(db.query("SELECT body FROM copy").all()),
    /** Not found to be damaged since it was made. */
    sound: (id: Id): boolean => (db.query("SELECT json_extract(body, '$.checked.ok') AS ok FROM copy WHERE id = ?").get(id) as { ok: number | null } | null)?.ok !== 0,
    saveCopy: (copy: Copy) => void db.query("INSERT INTO copy VALUES (?1, ?2, ?3, ?4) ON CONFLICT (id) DO UPDATE SET body = ?4").run(copy.id, copy.place, copy.at, JSON.stringify(copy)),
    dropCopy: (id: Id) => void db.query("DELETE FROM copy WHERE id = ?").run(id),
    saveCounted: (one: Counted) => void db.query("INSERT INTO counted VALUES (?1, ?2, ?3, ?4) ON CONFLICT (place, release, at) DO UPDATE SET body = ?4").run(one.place, one.release, one.at, JSON.stringify(one)),
    counted: (place: PlaceId, since: Millis) => bodies<Counted>(db.query("SELECT body FROM counted WHERE place = ? AND at >= ? ORDER BY at").all(place, since)),
    forgetCounted: (before: Millis) => void db.query("DELETE FROM counted WHERE at < ?").run(before),
    faults: (place: PlaceId) => bodies<Fault>(db.query("SELECT body FROM fault WHERE place = ? AND until IS NULL").all(place)),
    /** Also those that are over, for as long as they are remembered. */
    allFaults: (place: PlaceId) => bodies<Fault>(db.query("SELECT body FROM fault WHERE place = ?").all(place)),
    forgetFaults: (before: Millis) => void db.query("DELETE FROM fault WHERE until < ?").run(before),
    fault: (key: string) => body<Fault>(db.query("SELECT body FROM fault WHERE key = ?").get(key)),
    saveFault: (fault: Fault) => void db.query("INSERT INTO fault VALUES (?1, ?2, ?3, ?4) ON CONFLICT (key) DO UPDATE SET until = ?3, body = ?4").run(fault.key, fault.place, fault.until, JSON.stringify(fault)),

    // ── News ──
    tell(place: PlaceId, event: News) {
      db.query("INSERT INTO event (place, at, body) VALUES (?, ?, ?)").run(place, now(), JSON.stringify(event))
      queueMicrotask(() => { for (const one of [...news]) one() })
    },
    events: (after: number, factory: string, most = 500): PlaceEvent[] =>
      (db.query("SELECT id, place, at, body FROM event WHERE id > ? AND substr(place, 1, ?) = ? ORDER BY id LIMIT ?").all(after, factory.length + 1, `${factory}.`, most) as { id: number; place: string; at: number; body: string }[]).map(row => ({ id: row.id, at: row.at, place: row.place, ...(JSON.parse(row.body) as object) }) as PlaceEvent),
    onNews(hear: () => void) { news.add(hear); return () => void news.delete(hear) },
    mark: (name: string) => (db.query("SELECT value FROM mark WHERE name = ?").get(name) as { value: string } | null)?.value ?? null,
    setMark: (name: string, value: string) => void db.query("INSERT INTO mark VALUES (?1, ?2) ON CONFLICT (name) DO UPDATE SET value = ?2").run(name, value),
  }
  return book
}

/**
 * What going back from the live run costs, read from what the runs since then did to the data. It goes to the last other version: the
 * same one with older settings would bring back whatever is wrong with it.
 */
export type CostOfBack = { to: Run; data: "kept" | "lost_since_copy" | "not_possible"; copy: Id | null }
export function costOfBack(runs: Run[], hasCopy: (id: Id) => boolean): CostOfBack | null {
  const live = runs.find(run => run.state === "live"), to = live && runs.filter(run => run.state === "kept" && run.n < live.n && run.release !== live.release).at(-1)
  if (!live || !to) return null
  // The first change that the older one cannot live with, and the copy from right before it. Where visitors were taken back from, the data went back too.
  const breaking = runs.find(run => run.n > to.n && run.n <= live.n && run.state !== "making" && run.state !== "left" && run.since !== null && run.data !== "none" && run.data !== "adds")
  if (!breaking) return { to, data: "kept", copy: null }
  return breaking.copy && hasCopy(breaking.copy) ? { to, data: "lost_since_copy", copy: breaking.copy } : { to, data: "not_possible", copy: null }
}

/** About how long visitors wait for it, from what was measured here. Two times a copy when the data goes back too: one of now, and the older one into its place. Null: something in it was never measured. */
export function waitOfBack({ to, data }: CostOfBack, live: Run, copies: Copy[]): Seconds | null {
  if (data !== "lost_since_copy" && to.setup.over === "beside" && live.setup.over === "beside") return 0
  const copy = data === "lost_since_copy" ? (copies[0]?.ms ?? null) : 0
  return to.ms === null || copy === null ? null : Math.ceil((to.ms + 2 * copy) / 1000) + 1
}

/** The runs of the version that is live, since it went live. More than one means that its settings were changed. */
export function streakOf(runs: Run[]): Run[] {
  const past = runs.filter(run => run.since !== null && run.state !== "left"), live = past.findIndex(run => run.state === "live"), streak: Run[] = []
  for (let i = live; i >= 0 && past[i]!.release === past[live]!.release; i--) streak.unshift(past[i]!)
  return streak
}
