// Files that the service makes for somebody: the record written out, or a goal to be shown to people outside. Each belongs to the job or to the
// request that it came from. Whoever may see that one fetches the file with files.get, also from another computer.

import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs"
import { join } from "node:path"
import type { Id } from "../contract"
import type { ApiStore, Row } from "./store"

const KEPT_MS = 30 * 24 * 3_600_000
export type MadeFile = { name: string; type: string; bytes: number; sha256: string }
export type Made = {
  /** Writes what comes to the disk, piece by piece, under the job or request that it belongs to. One that broke off leaves nothing. */
  keep(of: Id, o: { name: string; type: string }, pieces: AsyncIterable<string | Uint8Array>): Promise<MadeFile>
  get(of: Id): (MadeFile & { body(): ReadableStream<Uint8Array> }) | null
  sweep(): void
}

export function createMade(o: { store: ApiStore; folder: string; now(): number }): Made {
  const { store, folder, now } = o, path = (of: Id): string => join(folder, of)
  return {
    async keep(of, { name, type }, pieces) {
      mkdirSync(folder, { recursive: true, mode: 0o700 })
      const file = Bun.file(path(of)).writer({ highWaterMark: 256_000 }), hash = new Bun.CryptoHasher("sha256")
      let bytes = 0, whole = false
      try {
        for await (const piece of pieces) { hash.update(piece); bytes += Buffer.byteLength(piece); file.write(piece); await file.flush() }
        whole = true
      } finally { await file.end(); if (!whole) rmSync(path(of), { force: true }) }
      const kept = { name, type, bytes, sha256: hash.digest("hex") }
      store.run("INSERT INTO made VALUES(?,?,?,?,?,?)", of, name, type, bytes, kept.sha256, now())
      return kept
    },
    get(of) {
      const row: Row | null = store.one("SELECT name, type, bytes, sha256 FROM made WHERE id = ?", of)
      return row && existsSync(path(of)) ? { ...(row as MadeFile), body: () => Bun.file(path(of)).stream() } : null
    },
    sweep() {
      store.run("DELETE FROM made WHERE at < ?", now() - KEPT_MS)
      if (!existsSync(folder)) return
      const known = new Set(store.all("SELECT id FROM made").map(row => row.id)), busy = new Set(store.all("SELECT id FROM job WHERE ended IS NULL").map(row => row.id))
      // A request that is being carried out writes its file before anything is known of it.
      for (const name of readdirSync(folder)) if (/^(job|ask)_/.test(name) && !known.has(name) && !busy.has(name) && Bun.file(path(name)).lastModified < now() - 24 * 3_600_000) rmSync(path(name), { force: true })
    },
  }
}
