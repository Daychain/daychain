// The list at the address of the owner that says which version is the newest: one small file for each system, signed with the key of the releases. It is
// read before anything is fetched. Nobody who can only write at that address can have a factory fetch something else. They can keep an older list in place,
// and say so that there is nothing new. So the day on which it was signed is in it, and a factory takes none that names less than it has seen: olderThan().

import { sign, verify, type KeyObject } from "node:crypto"
import { mkdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { writeWhole } from "../update/files"
import { newer, publicKey, VERSION } from "./release"

export type Newest = { v: 1; version: string; /** "darwin-arm64" */ system: string; /** The name of the program beside the list. */ file: string; bytes: number; sha256: string; /** What changes, for a person. */ notes: string; /** When this list was signed. */ made: number }

export const listName = (system: string): string => `daychain-${system}.json`
/** Longer than any list. */
export const LIST_BYTES = 64 * 1024
const FILE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/
/** A signature for a program can never pass for one of these. */
const signed = (statement: string): Buffer => Buffer.from(`daychain-newest-1\n${statement}`)

export function writeNewest(newest: Newest, key: KeyObject): string {
  const statement = JSON.stringify(newest)
  return `${JSON.stringify({ statement, signature: sign(null, signed(statement), key).toString("base64url") })}\n`
}

/** Throws a sentence. Nothing of it is believed before the signature was checked. */
export function readNewest(text: string, key: string, system: string): Newest {
  let list: { statement?: unknown; signature?: unknown }
  try { list = JSON.parse(text) as typeof list } catch { throw new Error("What lies at the address for new versions is no list of Daychain.") }
  if (typeof list?.statement !== "string" || typeof list.signature !== "string") throw new Error("What lies at the address for new versions is no list of Daychain.")
  if (!verify(null, signed(list.statement), publicKey(key), Buffer.from(list.signature, "base64url"))) throw new Error("The list of versions at that address was not signed by Daychain, so it is not used.")
  const newest = JSON.parse(list.statement) as Newest
  if (newest.v !== 1) throw new Error("The list of versions is written in a newer form than this Daychain can read. Get the new version by hand.")
  if (newest.system !== system || !VERSION.test(newest.version) || !FILE.test(newest.file) || !Number.isSafeInteger(newest.bytes) || newest.bytes <= 0 || !/^[0-9a-f]{64}$/.test(newest.sha256) || typeof newest.notes !== "string" || !Number.isSafeInteger(newest.made)) throw new Error(`The list of versions at that address is not one for ${system}.`)
  return newest
}

/** Beside the data and not in it, so that no copy that is put back makes the factory forget it. */
const seenIn = (data: string): string => join(data, "newest-seen")
/** The newest version that such a list has ever named here, when that is newer than this one. Null: then this one is written down as that. */
export function olderThan(data: string, { version }: Pick<Newest, "version">): string | null {
  let seen: string | null = null
  try { seen = readFileSync(seenIn(data), "utf8").trim() } catch { /* Nobody has looked before. */ }
  if (seen !== null && VERSION.test(seen) && newer(seen, version)) return seen
  if (seen !== version) { mkdirSync(data, { recursive: true, mode: 0o700 }); writeWhole(seenIn(data), version) }
  return null
}
