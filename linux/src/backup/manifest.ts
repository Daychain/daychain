// The list of what a backup holds. A folder without it is not a backup: it is written last.

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto"
import { closeSync, constants, existsSync, fstatSync, lstatSync, openSync, readFileSync, readSync } from "node:fs"
import { join } from "node:path"
import { SECRET_NAME } from "../commands/settings"
import type { LeftOut, Places } from "../contract"
import { writeWhole } from "../update/files"
import { type Put, staysInside } from "./parcel"

export type { LeftOut }
/** The factory that it is a copy of: what people call it, and the public half of its key. */
export type Who = { name: string; key: string }
/** What only the factory's own side can tell of a copy. Older copies say none of it. */
export type About = { who?: Who; left?: LeftOut[] }
export type Manifest = { v: 1; factory: string; made: number; version: string; /** The names of the secrets that the factory had. Their values are in no backup. */ secrets: string[]; files: Record<string, Put> } & About
export const LIST = "manifest.json"
export const shortOf = (where: Places): string => where.user.slice("daychain-".length)
/** The factory's files have a folder of their own, so that none of them can have the name of the list. */
export const FILES = "files"

export function readManifest(folder: string): Manifest {
  const file = join(folder, LIST)
  if (!lstatSync(file, { throwIfNoEntry: false })?.isFile()) throw new Error(`${folder} is not a finished backup: it has no ${LIST}.`)
  let list: Manifest
  try { list = JSON.parse(readFileSync(file, "utf8")) as Manifest } catch { throw new Error(`The list in ${folder} cannot be read, so this backup is not used.`) }
  if (list.v !== 1) throw new Error("This backup was made by a newer Daychain. Update this factory first.")
  if (typeof list.files !== "object" || !list.files || !Object.entries(list.files).every(([name, put]) => staysInside(name) && Number.isSafeInteger(put?.bytes) && typeof put.sha256 === "string")) throw new Error(`The list in ${folder} cannot be read, so this backup is not used.`)
  const { who, left, ...rest } = list
  return { ...rest, ...aboutIn({ who, left }), secrets: Array.isArray(list.secrets) ? list.secrets.filter(name => typeof name === "string" && SECRET_NAME.test(name)) : [] }
}
export const bytesOf = ({ files }: Manifest): number => Object.values(files).reduce((sum, { bytes }) => sum + bytes, 0)

/** So many that the last line of a parcel stays short: 16 KB is the most there. */
const MOST_LEFT = 50
/** Takes only what has the right form, whoever said it: on a server the factory's user, who may be somebody else by then, and on a disk whoever had it. */
export function aboutIn(said: unknown): About {
  const { who, left } = (said ?? {}) as { who?: Partial<Who>; left?: unknown }, short = (text: unknown): string => String(text ?? "").replace(/\p{Cc}+/gu, " ").trim().slice(0, 60)
  const found = (Array.isArray(left) ? left : []).slice(0, MOST_LEFT).flatMap((one: Partial<LeftOut> | null): LeftOut[] => (one && typeof one.id === "string" && one.id && ["away", "unreadable", "tidied"].includes(one.why!) ? [{ id: short(one.id), name: short(one.name) || short(one.id), why: one.why! }] : []))
  return { ...(typeof who?.key === "string" && /^[A-Za-z0-9_-]{43}$/.test(who.key) ? { who: { name: short(who.name) || "Daychain", key: who.key } } : {}), ...(found.length ? { left: found } : {}) }
}

/** For the owner, in the words of the copy: "it". Empty when nothing is missing. */
export const leftOut = (left: LeftOut[]): string => left.map(({ name, why }) => (why === "tidied" ? `Some finished work of "${name}" is not in it, because it is on no branch there any more.` : `The project "${name}" is not in it, because ${why === "away" ? "its folder is not there. Connect the disk that it is on, or say where it is now" : "git cannot read its repository"}.`)).join(" ")

// ── Who wrote the list ───────────────────────────────────────────────────────

/** Beside the list. */
const CLOSED = "manifest.closed"
/** A copy often lies on a disk that others can write on, and whoever changes a file there can write a list that fits. So the list is closed with a key that never leaves this machine and is in no copy. */
const listKey = (where: Places): string => join(where.admin, "list.key")
const closing = (folder: string, key: Uint8Array): Buffer => createHmac("sha256", key).update("daychain-list-1\n").update(readFileSync(join(folder, LIST))).digest()

export function closeList(where: Places, folder: string): void {
  if (!existsSync(listKey(where))) writeWhole(listKey(where), randomBytes(32).toString("hex"))
  writeWhole(join(folder, CLOSED), closing(folder, keyOf(where)!).toString("hex"))
}
const keyOf = (where: Places): Buffer | null => { try { const key = Buffer.from(readFileSync(listKey(where), "utf8"), "hex"); return key.length === 32 ? key : null } catch { return null } }
/** True when this machine wrote the list and nobody has changed it since. */
export function isOurs(where: Places, folder: string): boolean {
  const key = keyOf(where)
  try { const said = Buffer.from(readFileSync(join(folder, CLOSED), "utf8"), "hex"), is = key && closing(folder, key); return !!is && said.length === is.length && timingSafeEqual(said, is) } catch { return false }
}

/** Reads every file of a backup once and compares it with the list. `each` gets the bytes as they are read, before it is known whether the file is right. */
export async function readFiles(folder: string, { files }: Manifest, each?: (name: string, bytes: number) => Promise<(part: Uint8Array) => Promise<void>>): Promise<void> {
  const part = Buffer.alloc(256 * 1024)
  for (const [name, { bytes, sha256 }] of Object.entries(files)) {
    const wrong = new Error(`${name} in this backup is missing or was changed. Nothing of it was used.`), hash = createHash("sha256")
    let file: number
    try { file = openSync(join(folder, FILES, name), constants.O_RDONLY | constants.O_NOFOLLOW) } catch { throw wrong }
    try {
      const about = fstatSync(file)
      if (!about.isFile() || about.size !== bytes) throw wrong
      const give = await each?.(name, bytes)
      for (let at = 0; at < bytes;) {
        const got = readSync(file, part, 0, Math.min(part.length, bytes - at), at)
        if (!got) throw wrong
        hash.update(part.subarray(0, got))
        // A copy, because the buffer is used again before the other side has read it.
        await give?.(Uint8Array.from(part.subarray(0, got)))
        at += got
      }
      if (hash.digest("hex") !== sha256) throw wrong
    } finally { closeSync(file) }
  }
}
