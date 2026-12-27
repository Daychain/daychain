// The versions of a note. Git keeps every one of them, and the file as it is now
// is the newest. A version has a name that changes with whatever a reader sees.

import type { Millis, Principal } from "../contract"
import { git } from "../git/plain"
import { sha256 } from "../text"
import type { MemoryEntry, MemoryStore } from "./store"

/** `version` changes with whatever a reader sees of it. */
export type Note = MemoryEntry & { version: string }
/** `made`: who wrote this version and when. The note itself keeps the name of whoever wrote it first. */
export type Older = Note & { made: { by: Principal; at: Millis } }

/** The versions that are looked up. Nobody reads further back, and a note changes a few times at most. */
const VERSIONS = 100

export const versionOf = ({ title, body, status, scope, by, at, evidence, supersedes, reviewBy, problem, dispute, adopted }: MemoryEntry): string =>
  sha256(JSON.stringify([title, body, status, scope, by, at, evidence, supersedes, reviewBy, problem, dispute, adopted])).slice(0, 12)
export const noted = (entry: MemoryEntry): Note => ({ ...entry, version: versionOf(entry) })

/** What it was before, the newest first, each with its file as it was. A commit that changed nothing a reader sees is no version. */
export async function versionsOf(o: { store: Pick<MemoryStore, "parse">; dir: string }, entry: MemoryEntry): Promise<(Older & { content: Uint8Array })[]> {
  const run = git(o.dir), text = new TextDecoder(), log = text.decode(await run(["log", `--max-count=${VERSIONS}`, "--format=%H%x1f%ct%x1f%an", "--", entry.path]).catch(() => new Uint8Array()))
  const commits = log.split("\n").filter(Boolean).map(line => line.split("\x1f") as [string, string, string])
  if (!commits.length) return []
  const files = blobs(await run(["cat-file", "--batch"], commits.map(([commit]) => `${commit}:${entry.path}\n`).join(""))), found: (Older & { content: Uint8Array })[] = []
  let newer = versionOf(entry)
  for (const [i, [, at, by]] of commits.entries()) {
    const content = files[i]
    if (!content) continue
    const older = noted(o.store.parse(entry.path, content))
    if (older.version !== newer) found.push({ ...older, content, made: { by: by as Principal, at: Number(at) * 1000 } })
    newer = older.version
  }
  return found
}

/** The answer of `cat-file --batch`: a line with the size, the content and a line end, or one line that says that it is missing. */
function blobs(raw: Uint8Array): (Uint8Array | null)[] {
  const found: (Uint8Array | null)[] = []
  for (let at = 0; at < raw.length;) {
    const end = raw.indexOf(10, at), size = /^[0-9a-f]+ blob (\d+)$/.exec(new TextDecoder().decode(raw.subarray(at, end)))?.[1]
    if (size === undefined) { found.push(null); at = end + 1; continue }
    found.push(raw.subarray(end + 1, end + 1 + Number(size)))
    at = end + 2 + Number(size)
  }
  return found
}
