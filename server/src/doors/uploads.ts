// Files that an app sends before it uses them: one git bundle for a new project. Written to disk as they come, never held in memory.

import { createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs"
import { join } from "node:path"
import { once } from "node:events"
import { randomUUID } from "node:crypto"
import { LIMITS } from "../../../shell/connect/contract/client-contract"
import { no } from "../no"
import type { Id, Millis } from "../protocol"

const UPLOAD = /^[A-Za-z0-9_-]{16,64}$/
/** What nobody used is thrown away after a day. */
const KEPT_MS = 24 * 3_600_000

export function openUploads(home: string, now: () => Millis = Date.now, most: number = LIMITS.transferBytes) {
  const folder = join(home, "uploads")
  const file = (id: Id) => join(folder, id)
  function sweep(): void {
    if (!existsSync(folder)) return
    for (const name of readdirSync(folder)) try { if (statSync(file(name)).mtimeMs < now() - KEPT_MS) rmSync(file(name), { force: true }) } catch { /* Somebody was faster. */ }
  }
  return {
    /** Sending to the same id again takes the place of what came before. Half a file is never there under its name. */
    async put(id: Id, body: ReadableStream<Uint8Array> | null): Promise<{ bytes: number }> {
      if (!UPLOAD.test(id)) no("wrong", "An upload is named by 16 to 64 letters, digits, - and _.")
      mkdirSync(folder, { recursive: true, mode: 0o700 })
      sweep()
      const fresh = file(`${id}.${randomUUID().slice(0, 8)}.part`), out = createWriteStream(fresh, { mode: 0o600, flags: "wx" })
      let bytes = 0
      const failed = once(out, "error").then(([error]) => { throw error })
      failed.catch(() => {})
      try {
        if (body) for await (const piece of body) {
          bytes += piece.length
          if (bytes > most) no("too-large", `A project can be sent up to ${Math.floor(most / 1024 ** 3)} GB.`)
          if (!out.write(piece)) await Promise.race([once(out, "drain"), failed])
        }
        out.end()
        await Promise.race([once(out, "close"), failed])
        renameSync(fresh, file(id))
        return { bytes }
      } catch (error) {
        out.destroy()
        rmSync(fresh, { force: true })
        throw error
      }
    },
    /** Where an upload lies, for whoever makes a project of it. */
    path: (id: Id): string | null => (UPLOAD.test(id) && existsSync(file(id)) ? file(id) : null),
    sweep,
  }
}
export type Uploads = ReturnType<typeof openUploads>
