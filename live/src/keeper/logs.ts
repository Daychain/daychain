// What the products say, for the people of the factory. One file a day for each
// place, with a limit, kept as long as the owner wants. Text from a product is
// only data: it may hold names of customers, so it is never given to a model.

import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs"
import { join } from "node:path"
import type { Id, LogLine, Millis, PlaceId } from "../../contract"
import type { Book } from "./book"
import type { Box } from "./box"

const MOST_DAY = 20 * 1024 * 1024, MOST_LINE = 4_000, DAY = 86_400_000
const day = (at: Millis) => new Date(at).toISOString().slice(0, 10)

export function createLogs(o: { box: Box; book: Book; home: string }) {
  const folder = (place: PlaceId) => join(o.home, "logs", place)
  return {
    /** Takes what a container said since the last time. The place it came to is written down, so nothing is taken twice. */
    async take(place: PlaceId, release: Id, container: string, service: string): Promise<void> {
      const mark = `log:${container}`, since = o.book.mark(mark) ?? "0", { out, err } = await o.box.logs(container, since)
      let last = since, byDay = new Map<string, string[]>()
      for (const [from, text] of [["out", out], ["err", err]] as const) for (const line of text.split("\n")) {
        const space = line.indexOf(" "), stamp = space < 0 ? line : line.slice(0, space)
        // Docker gives the lines of the same moment again.
        if (!stamp || (since !== "0" && stamp <= since) || !/^\d{4}-\d\d-\d\dT/.test(stamp)) continue
        if (last === "0" || stamp > last) last = stamp
        const entry: LogLine = { at: Date.parse(stamp), release, service, from, text: line.slice(space + 1, space + 1 + MOST_LINE) }
        byDay.set(day(entry.at), [...(byDay.get(day(entry.at)) ?? []), JSON.stringify(entry)])
      }
      if (last === since) return
      mkdirSync(folder(place), { recursive: true, mode: 0o700 })
      for (const [name, entries] of byDay) {
        const file = join(folder(place), `${name}.jsonl`), size = existsSync(file) ? statSync(file).size : 0
        if (size < MOST_DAY) appendFileSync(file, entries.join("\n") + "\n", { mode: 0o600 })
      }
      byDay = new Map()
      o.book.setMark(mark, last)
    },
    read(place: PlaceId, q: { from: Millis | null; until: Millis | null; words: string; most: number }): LogLine[] {
      if (!existsSync(folder(place))) return []
      const words = q.words.toLowerCase(), found: LogLine[] = [], most = Math.min(Math.max(1, q.most), 5_000)
      for (const file of readdirSync(folder(place)).sort().reverse()) {
        const name = file.slice(0, 10)
        if ((q.from !== null && name < day(q.from)) || (q.until !== null && name > day(q.until))) continue
        const lines = readFileSync(join(folder(place), file), "utf8").split("\n").filter(Boolean).map(line => JSON.parse(line) as LogLine)
          .filter(line => (q.from === null || line.at >= q.from) && (q.until === null || line.at <= q.until) && (!words || line.text.toLowerCase().includes(words)))
        found.unshift(...lines.sort((a, b) => a.at - b.at))
        if (found.length >= most) break
      }
      return found.slice(-most)
    },
    /** Files older than the owner wants to keep. */
    forget(place: PlaceId, days: number, now: Millis): void {
      if (existsSync(folder(place))) for (const file of readdirSync(folder(place))) if (file.slice(0, 10) < day(now - days * DAY)) rmSync(join(folder(place), file))
    },
    drop: (place: PlaceId) => rmSync(folder(place), { recursive: true, force: true }),
    /** Every place of which something is kept. A place that is gone keeps nothing. */
    places: (): PlaceId[] => (existsSync(join(o.home, "logs")) ? readdirSync(join(o.home, "logs")) : []),
  }
}
export type Logs = ReturnType<typeof createLogs>
