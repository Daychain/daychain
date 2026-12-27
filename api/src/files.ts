// Files that somebody sends for a later call. They go straight to the disk and are never held in memory, and a file that nothing used is gone
// after a day.

import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, writeSync } from "node:fs"
import { join } from "node:path"
import { LIMITS, type Id } from "../contract"
import type { Output } from "../operations"
import { refuse } from "./refuse"
import { newId, type ApiStore, type Row } from "./store"

const DAY = 24 * 3_600_000
/** Everything together that waits to be used. */
const ALL_BYTES = 4 * LIMITS.fileBytes
type Sent = Output<"files.send">
export type Files = {
  take(o: { name: string; purpose: string; who: string; body: ReadableStream<Uint8Array>; signal: AbortSignal }): Promise<Sent>
  /** The text of a file that this caller sent for this purpose. */
  text(id: Id, o: { purpose: string; who: string; most: number }): string
  used(id: Id): void
  /** Where it lies, for a part of the service that reads it itself. Null: there is none, or somebody else sent it. */
  where(id: Id, who: string): string | null
  sweep(): void
}

export function createFiles(o: { store: ApiStore; folder: string; now(): number }): Files {
  const { store, now, folder } = o
  const path = (id: Id): string => join(folder, id)
  return {
    async take({ name, purpose, who, body, signal }) {
      mkdirSync(folder, { recursive: true, mode: 0o700 })
      const id = newId("fl"), hash = new Bun.CryptoHasher("sha256"), waiting = store.one("SELECT COALESCE(SUM(bytes), 0) n FROM file")!.n as number, file = openSync(path(id), "wx", 0o600), reader = body.getReader()
      let bytes = 0, whole = false
      try {
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          bytes += value.length
          if (bytes > LIMITS.fileBytes) refuse("too-large", `A file can have at most ${LIMITS.fileBytes / 1_000_000} MB.`)
          if (waiting + bytes > ALL_BYTES) refuse("too-large", "Too many files wait to be used already. Each is deleted a day after it came.")
          if (signal.aborted) refuse("not-now", "The line broke before the whole file was here.")
          hash.update(value)
          for (let at = 0; at < value.length; ) at += writeSync(file, value, at)
        }
        whole = true
      } finally { closeSync(file); await reader.cancel().catch(() => {}); if (!whole) rmSync(path(id), { force: true }) }
      const sent: Sent = { file: id, bytes, sha256: hash.digest("hex"), ends: now() + DAY }
      store.run("INSERT INTO file VALUES(?,?,?,?,?,?,?,?)", id, name, purpose, who, bytes, sent.sha256, now(), sent.ends)
      return sent
    },
    text(id, { purpose, who, most }) {
      const row: Row = store.one("SELECT * FROM file WHERE id = ? AND who = ? AND ends > ?", id, who, now()) ?? refuse("not-found", "There is no such file. A file is kept for a day, and only whoever sent it can use it.", { at: "file" })
      if (row.purpose !== purpose) refuse("wrong", `This file was sent for something else: ${row.purpose}.`, { at: "file" })
      if (row.bytes > most * 4) refuse("too-large", `The file has ${row.bytes} bytes, and here there is room for ${most} characters.`, { at: "file" })
      return readFileSync(path(id), "utf8")
    },
    used(id) { store.run("DELETE FROM file WHERE id = ?", id); rmSync(path(id), { force: true }) },
    where: (id, who) => (store.one("SELECT 1 FROM file WHERE id = ? AND who = ? AND ends > ?", id, who, now()) ? path(id) : null),
    sweep() {
      store.run("DELETE FROM file WHERE ends <= ?", now())
      if (!existsSync(folder)) return
      // Also what a break left half written. A file that is coming in now is younger than its row will be, so only old ones go.
      const known = new Set(store.all("SELECT id FROM file").map(row => row.id as string))
      for (const name of readdirSync(folder)) if (!known.has(name) && Bun.file(path(name)).lastModified < Date.now() - DAY) rmSync(path(name), { force: true })
    },
  }
}
