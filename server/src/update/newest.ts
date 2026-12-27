// Looking for a newer version, and fetching it. Both go to the address that an owner gave and to no other. The list there and the program are signed, and
// the key for that is in this program. What is sent is an ordinary request for a file: no version, no name, no number of this factory.

import { createHash } from "node:crypto"
import { closeSync, fsyncSync, openSync, rmSync, statfsSync, writeSync } from "node:fs"
import { dirname } from "node:path"
import { LIST_BYTES, listName, type Newest, readNewest } from "../../../linux/src/program/newest"
import { mb } from "../../../linux/src/backup/run"
import { MOST_BYTES, trusted } from "../../../linux/src/program/release"

export type Asked = { host: string; bytes: number }
const HEADERS = { "user-agent": "Daychain", accept: "*/*" }
const LIST_MS = 20_000, FETCH_MS = 60 * 60_000
/** Stays free while a program is fetched. The record of the factory lies on the same disk. */
const SPARE = 100 * 1024 * 1024

async function open(url: string, signal: AbortSignal): Promise<Response> {
  let answer: Response
  try { answer = await fetch(url, { headers: HEADERS, signal, credentials: "omit" }) } catch (error) {
    if (signal.aborted) throw error
    throw new Error(`${new URL(url).host} does not answer.`)
  }
  // It may send on to another place, as stores of files do, but not to one that anybody on the way can read.
  const at = new URL(answer.url || url)
  if (at.protocol !== "https:" && new URL(url).protocol === "https:") throw new Error(`${new URL(url).host} leads to an address without https, so nothing was fetched.`)
  if (!answer.ok) throw new Error(answer.status === 404 ? `There is no list or program for this computer at ${new URL(url).host}.` : `${new URL(url).host} answered with ${answer.status}.`)
  return answer
}

/** Throws a sentence when it cannot be found out. */
export async function newestAt(address: string, key: string, system: string, left: (asked: Asked) => void): Promise<Newest> {
  const url = `${address}/${listName(system)}`, answer = await open(url, AbortSignal.timeout(LIST_MS)), parts: Uint8Array[] = []
  let bytes = 0
  for await (const part of answer.body!) { parts.push(part); if ((bytes += part.length) > LIST_BYTES) throw new Error("What lies at the address for new versions is no list of Daychain.") }
  left({ host: new URL(url).host, bytes })
  return readNewest(Buffer.concat(parts).toString("utf8"), key, system)
}

/** Writes the program to `file` and checks it. Nothing stays when it is not exactly what was signed. `far`: how much of it is there, from 0 to 1. */
export async function fetchProgram(address: string, newest: Newest, o: { key: string; file: string; signal: AbortSignal; far(part: number): void; left(asked: Asked): void }): Promise<void> {
  if (newest.bytes > MOST_BYTES) throw new Error("The program at that address is larger than any Daychain, so it was not fetched.")
  const { bavail, bsize } = statfsSync(dirname(o.file)), free = bavail * bsize
  if (free < newest.bytes + SPARE) throw new Error(`There is not enough disk space for the new program: ${mb(newest.bytes + SPARE)} is needed, and ${mb(free)} is free.`)
  const url = `${address}/${newest.file}`, signal = AbortSignal.any([o.signal, AbortSignal.timeout(FETCH_MS)]), answer = await open(url, signal), hash = createHash("sha256"), out = openSync(o.file, "w", 0o600)
  let bytes = 0
  try {
    try {
      for await (const part of answer.body!) {
        signal.throwIfAborted()
        if ((bytes += part.length) > newest.bytes) break
        hash.update(part)
        for (let at = 0; at < part.length;) at += writeSync(out, part, at)
        o.far(bytes / newest.bytes)
      }
      fsyncSync(out)
    } finally { closeSync(out) }
    if (bytes !== newest.bytes || hash.digest("hex") !== newest.sha256) throw new Error("What was fetched is not the program that the list speaks of, so it is not used. Try it again.")
    const release = trusted(o.file, o.key)
    if (release.version !== newest.version || release.system !== newest.system) throw new Error(`The program that was fetched is Daychain ${release.version} for ${release.system}, and the list speaks of ${newest.version} for ${newest.system}. It is not used.`)
  } catch (error) {
    rmSync(o.file, { force: true })
    if ((error as { code?: string }).code === "ENOSPC") throw new Error(`There is not enough disk space for the new program: ${mb(newest.bytes)}.`)
    throw error
  } finally { o.left({ host: new URL(url).host, bytes }) }
}
