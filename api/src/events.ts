// What happened, as one row of events with numbers of its own. Every project's engine has its own row; it is read from the stored place on and
// written down here, so a break of the service loses nothing. Events are kept for 14 days. Whoever comes back later than that is told so.

import { LIMITS, type EventType, type Id, type Millis, type ProjectPort, type StreamItem } from "../contract"
import type { Json, Output } from "../operations"
import { newId, type ApiStore, type Row } from "./store"

export type OneEvent = Output<"events.stream">
/** Who else than an owner may hear of it. `closed`: nobody else, no owner either, and no webhook: it was said in a room that is not open. */
export type Only = { people: Id[]; program: Id | null; closed?: true }
/** `only` null: whoever sees the project. */
export type NewEvent = { type: EventType; project: Id | null; id: Id | null; says: string; small?: true; data?: unknown; only?: Only | null; at?: Millis }
export type Seen = { event: OneEvent; only: Only | null; n: number }
export type Filter = (seen: Seen) => boolean
export type Events = {
  add(event: NewEvent): Seen
  mark(): string
  /** Null: what came after this mark is not kept any more, or it is no mark of this factory. */
  since(mark: string, filter: Filter, limit: number): { items: OneEvent[]; mark: string; more: boolean } | null
  /** Until `signal`. `live` is asked again and again: a sign-in that ended hears nothing more. */
  stream(after: string | null, filter: Filter, o: { signal: AbortSignal; live(): boolean }): AsyncIterable<StreamItem>
  hear(listener: (seen: Seen) => void): () => void
  /** The last one of this kind about this thing, as far back as they are kept. */
  last(type: EventType, project: Id | null, id: Id): OneEvent | null
  /** Reads the engines of these projects from now on. Called again when projects come or go. */
  follow(ports: ProjectPort[]): void
  sweep(): void
  close(): Promise<void>
}

const AGAIN_MS = [500, 2_000, 10_000, 30_000], PART = 500
/** A connection that stood this long was a good one. A quiet one ends by itself at times, and that is no trouble. */
const STOOD_MS = 5_000

export function createEvents(o: { store: ApiStore; now(): Millis; beatMs?: number; log(line: string): void }): Events {
  const { store, now } = o, listeners = new Set<(seen: Seen) => void>(), ports = new Map<Id, ProjectPort>(), pumps = new Map<Id, { port: ProjectPort; stop: AbortController; done: Promise<void> }>()
  // New for every api.db, so that a mark of another one is known as such.
  let name = store.get("marks")
  if (!name) { name = newId("m").slice(2, 6); store.set("marks", name) }
  let last = (store.one("SELECT seq n FROM sqlite_sequence WHERE name = 'event'")?.n as number | undefined) ?? 0
  const markOf = (n: number): string => `ev_${name}_${n}`
  const read = (mark: string): number | null => { const found = /^ev_([a-z0-9]{4})_(\d{1,15})$/.exec(mark.trim()); return found && found[1] === name && Number(found[2]) <= last ? Number(found[2]) : null }
  const seenOf = (row: Row): Seen => ({ n: row.n, only: row.only_for ? JSON.parse(row.only_for) : null, event: { mark: markOf(row.n), at: row.at, type: row.type, project: row.project, id: row.id, says: row.says, ...(row.small ? { small: true } : {}), ...(row.data ? { data: JSON.parse(row.data) as Json } : {}) } })
  const rows = (after: number): Seen[] => store.all("SELECT * FROM event WHERE n > ? ORDER BY n LIMIT ?", after, PART).map(seenOf)
  const kept = (after: number): boolean => after >= Number(store.get("events-gone") ?? 0)

  const add = (event: NewEvent): Seen => {
    const row = store.one("INSERT INTO event(at, type, project, id, says, data, only_for, small) VALUES(?,?,?,?,?,?,?,?) RETURNING *", event.at ?? now(), event.type, event.project, event.id, event.says.slice(0, 4_000), event.data === undefined ? null : JSON.stringify(event.data), event.only ? JSON.stringify(event.only) : null, event.small ? 1 : null)!
    last = row.n
    const seen = seenOf(row)
    // Told afterwards, when the row is surely written, and one that fails keeps it from nobody else.
    queueMicrotask(() => { for (const listener of [...listeners]) try { listener(seen) } catch (error) { o.log(`A listener failed: ${String(error)}`) } })
    return seen
  }

  // A project is read from its engine, and from the store of the service while its engine cannot be asked. The engine counts its events, the store has
  // only the time, so each has a place of its own. Three rows in one table: "<id>" is the engine's number, "store:<id>" the store's time, and
  // "since:<id>" when this project was seen before it had ever been read from an engine.
  const placeAt = (key: string): string | null => store.one("SELECT at FROM place WHERE project = ?", key)?.at ?? null
  const setPlace = (key: string, at: string): void => void store.run("INSERT INTO place VALUES(?, ?) ON CONFLICT(project) DO UPDATE SET at = excluded.at", key, at)
  const keyOf = (port: ProjectPort): string => (port.kind === "engine" ? port.id : `store:${port.id}`)
  function placeOf(port: ProjectPort): string | null {
    const kept = placeAt(keyOf(port)), since = placeAt(`since:${port.id}`)
    // A new project was there before its engine. What the engine did since then is news, and nobody has heard it.
    if (port.kind === "engine") return kept ?? (since === null ? null : `@${since}`)
    const counted = placeAt(port.id) !== null
    if (!counted && since === null) setPlace(`since:${port.id}`, String(now()))
    // What the engine told before it went silent is not told by the store once more.
    const told = counted ? (store.one("SELECT MAX(at) at FROM event WHERE project = ?", port.id)?.at as number | null) ?? 0 : 0
    return told > Number(kept ?? 0) ? String(told) : kept
  }
  /** What is over is told as over once, whichever of the two saw it, until something changed about it. */
  const OVER: Partial<Record<EventType, EventType>> = { "task.merged": "task.changed", "goal.done": "goal.changed", "goal.canceled": "goal.changed" }
  const isOld = ({ type, id }: { type: EventType; id: Id | null }, project: Id): boolean => OVER[type] !== undefined && store.one("SELECT type FROM event WHERE project = ? AND id IS ? AND type IN (?, ?) ORDER BY n DESC LIMIT 1", project, id, type, OVER[type]!)?.type === type

  async function pump(port: ProjectPort, signal: AbortSignal): Promise<void> {
    for (let tries = 0; !signal.aborted; tries++) {
      const began = Date.now()
      let why = "it closed the connection"
      try {
        for await (const event of port.events(placeOf(port), signal)) {
          if (signal.aborted) return
          tries = 0
          // Both or neither: a break in between must not tell it twice, and must not lose it.
          store.write(() => {
            if ((event.type !== "log" || event.says) && !isOld(event, port.id)) add({ type: event.type, project: port.id, id: event.id, says: event.says, ...(event.small && { small: true }), data: event.data })
            setPlace(keyOf(port), event.at)
          })
        }
      } catch (error) { why = error instanceof Error ? error.message : String(error) }
      // Begun again at once after a good one, so that nobody hears late what happens. Only one that does not come back is written down, once.
      if (Date.now() - began >= STOOD_MS) tries = 0
      else if (!signal.aborted && tries === 1) o.log(`The events of ${port.id} stopped, and it is tried again until they are back: ${why}`)
      if (!signal.aborted) await pause(AGAIN_MS[Math.min(tries, AGAIN_MS.length - 1)]!, signal)
    }
  }

  return {
    add, mark: () => markOf(last),
    since(mark, filter, limit) {
      const from = read(mark)
      if (from === null || !kept(from)) return null
      const items: OneEvent[] = []
      let at = from
      for (let part = rows(at); part.length; part = rows(at)) for (const seen of part) {
        if (filter(seen)) { if (items.length === limit) return { items, mark: markOf(at), more: true }; items.push(seen.event) }
        at = seen.n
      }
      return { items, mark: markOf(at), more: false }
    },
    async *stream(after, filter, { signal, live }) {
      let at = after === null ? last : read(after) ?? -1
      if (at < 0 || !kept(at)) { at = last; yield { gap: true, mark: markOf(at) } }
      let wake = (): void => {}, quiet = Date.now()
      const stop = (() => { const listener = (): void => wake(); listeners.add(listener); return () => void listeners.delete(listener) })(), end = (): void => wake()
      signal.addEventListener("abort", end)
      try {
        while (!signal.aborted && live()) {
          const part = rows(at)
          for (const seen of part) {
            at = seen.n
            if (!filter(seen)) continue
            quiet = Date.now()
            yield { id: seen.event.mark, data: seen.event }
            if (signal.aborted) return
          }
          if (part.length) continue
          if (!kept(at)) { at = last; yield { gap: true, mark: markOf(at) }; continue }
          const beat = o.beatMs ?? LIMITS.beatMs
          let timer: ReturnType<typeof setTimeout> | undefined
          await new Promise<void>(done => { wake = done; if (signal.aborted || last > at) return done(); timer = setTimeout(done, beat) })
          clearTimeout(timer)
          if (last === at && Date.now() - quiet >= beat * 0.9) { quiet = Date.now(); yield { still: true } }
        }
      } finally { stop(); signal.removeEventListener("abort", end) }
    },
    hear(listener) { listeners.add(listener); return () => void listeners.delete(listener) },
    last(type, project, id) { const row = store.one("SELECT * FROM event WHERE type = ? AND project IS ? AND id = ? ORDER BY n DESC LIMIT 1", type, project, id); return row && seenOf(row).event },
    follow(now) {
      ports.clear()
      for (const port of now) ports.set(port.id, port)
      // Another port for the same project: its engine came up, went silent, or moved to another socket. The one before would go on for ever and tell nothing.
      for (const [id, running] of pumps) if (ports.get(id) !== running.port) { running.stop.abort(); pumps.delete(id) }
      for (const [id, port] of ports) if (!pumps.has(id)) { const stop = new AbortController(); pumps.set(id, { port, stop, done: pump(port, stop.signal) }) }
    },
    sweep() {
      const most = (store.one("SELECT n FROM event ORDER BY n DESC LIMIT 1 OFFSET ?", LIMITS.events)?.n as number | undefined) ?? 0
      const old = (store.one("SELECT MAX(n) n FROM event WHERE at < ?", now() - LIMITS.eventMs)?.n as number | undefined) ?? 0, to = Math.max(most, old)
      if (to) store.write(() => { store.run("DELETE FROM event WHERE n <= ?", to); store.set("events-gone", String(Math.max(to, Number(store.get("events-gone") ?? 0)))) })
    },
    async close() { const running = [...pumps.values()]; pumps.clear(); for (const one of running) one.stop.abort(); await Promise.all(running.map(one => Promise.race([one.done, pause(2_000)]))) },
  }
}

export const pause = (ms: number, signal?: AbortSignal): Promise<void> => new Promise(done => {
  if (signal?.aborted) return done()
  const end = (): void => { clearTimeout(timer); signal?.removeEventListener("abort", end); done() }, timer = setTimeout(end, ms)
  signal?.addEventListener("abort", end)
})
