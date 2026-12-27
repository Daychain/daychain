// Files as one stream, between the administrator's command and the process of the factory's user. Neither opens a file in a
// folder of the other: a broken-in factory could put a link there and have the administrator read or write any file.
//
// Each file is a line of JSON, { name, bytes }, and then its bytes. The last line is { end: true }: without it the parcel is not whole. Beside it can stand
// `about`: what the sender says about all of it. An older reader leaves that out.

import { closeSync, fstatSync, openSync, readSync, writeSync } from "node:fs"
import { createHash } from "node:crypto"

export type Put = { bytes: number; sha256: string }
const PART = 256 * 1024
const LONGEST_LINE = 16 * 1024

/** A name that stays inside the folder it is put in. */
export const staysInside = (name: string): boolean => name.length > 0 && name.length <= 4096 && !name.includes("\0") && name.split("/").every(part => part !== "" && part !== "." && part !== ".." && Buffer.byteLength(part) <= 255)

// ── The factory's side works one step after the other, on its own standard input and output ──

/** A pipe that is full or empty for now says so with EAGAIN. */
function patient<T>(work: () => T): T {
  for (;;) try { return work() } catch (error) {
    if ((error as { code?: string }).code !== "EAGAIN") throw error
    Bun.sleepSync(2)
  }
}
export function writeAll(file: number, bytes: Uint8Array): void {
  for (let at = 0; at < bytes.length;) at += patient(() => writeSync(file, bytes, at))
}
const line = (value: object): Buffer => Buffer.from(`${JSON.stringify(value)}\n`)

/** Sends one file. Null when it is gone: whatever may go at any time was only there for a moment. */
export function sendFile(to: number, name: string, path: string): Put | null {
  if (!staysInside(name)) throw new Error(`The name ${JSON.stringify(name)} cannot be used in a backup.`)
  let file: number
  try { file = openSync(path, "r") } catch (error) {
    if ((error as { code?: string }).code === "ENOENT") return null
    throw error
  }
  try {
    const bytes = fstatSync(file).size, hash = createHash("sha256"), part = Buffer.alloc(Math.min(PART, bytes))
    for (let at = 0; at < bytes;) {
      const got = readSync(file, part, 0, Math.min(part.length, bytes - at), at)
      if (!got) throw new Error(`${name} became shorter while it was copied. Try again.`)
      if (!at) {
        if (!name.endsWith(".db") && part.subarray(0, 16).toString("latin1") === "SQLite format 3\0") throw new Error(`${name} is a database without ".db" at its end, so it cannot be copied while the factory uses it.`)
        writeAll(to, line({ name, bytes }))
      }
      hash.update(part.subarray(0, got))
      writeAll(to, part.subarray(0, got))
      at += got
    }
    if (!bytes) writeAll(to, line({ name, bytes }))
    return { bytes, sha256: hash.digest("hex") }
  } finally { closeSync(file) }
}
export const sendEnd = (to: number, about?: object): void => writeAll(to, line({ end: true, ...(about ? { about } : {}) }))

// ── Reading, for both sides ──────────────────────────────────────────────────

export type Take = (name: string, bytes: number) => { write(part: Uint8Array): void; end(): void }

/** Gives every file to `take`, and at the end what stands in its last line. Throws when the parcel is not whole or not one. */
export async function readParcel(from: AsyncIterable<Uint8Array>, take: Take): Promise<unknown> {
  let head: Uint8Array[] = [], waiting = 0, left = 0, file: ReturnType<Take> | null = null, ended = false, said: unknown = null
  for await (let part of from) {
    while (part.length) {
      if (ended) throw new Error("There is something behind the end of these files.")
      if (file) {
        const mine = part.subarray(0, left)
        file.write(mine)
        part = part.subarray(mine.length)
        if (!(left -= mine.length)) { file.end(); file = null }
        continue
      }
      const end = part.indexOf(10)
      head.push(part.slice(0, end < 0 ? part.length : end))
      waiting += head.at(-1)!.length
      if (waiting > LONGEST_LINE) throw new Error("This is not a list of files.")
      if (end < 0) break
      part = part.subarray(end + 1)
      const { name, bytes, end: last, about } = JSON.parse(Buffer.concat(head).toString("utf8")) as { name?: unknown; bytes?: unknown; end?: unknown; about?: unknown }
      head = []
      waiting = 0
      if (last === true) { ended = true; said = about ?? null; continue }
      if (typeof name !== "string" || !staysInside(name) || !Number.isSafeInteger(bytes) || (bytes as number) < 0) throw new Error("One of these files has a name or a size that cannot be used.")
      file = take(name, left = bytes as number)
      if (!left) { file.end(); file = null }
    }
  }
  if (!ended) throw new Error("The files did not arrive whole.")
  return said
}
