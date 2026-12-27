// Which file names may exist in a change. Agents run on Linux, people on macOS
// and Windows, so a name must mean the same single file on all of them.

import { fold } from "../core/globs"

/** Characters that HFS+ ignores when it compares names. */
const INVISIBLE = /[\u200c-\u200f\u202a-\u202e\u206a-\u206f\ufeff]/g
// Bidirectional and control characters can make a name read as another one.
const UNREADABLE = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/

/** Text safe to show in a message: control characters are visible instead of acted on. */
export const show = (name: string) => JSON.stringify(name.length > 200 ? `${name.slice(0, 200)}...` : name)

/** Says what is wrong with the path of a new or changed file, or null when it is fine. */
export const nameProblem = (path: string): string | null =>
  placeProblem(path) ?? (UNREADABLE.test(path) || path.includes("\ufffd") ? `${show(path)} contains characters that cannot be shown safely in a file name.` : null)

/** Whether a path leads out of the project or into git's own files. A name that is only hard to read is no such danger, and a project may have had it for long. */
export function placeProblem(path: string): string | null {
  if (!path || path.startsWith("/") || Buffer.byteLength(path) > 1024) return `${show(path)} is not a valid path inside the project.`
  for (const part of path.split("/")) {
    if (!part || part === "." || part === "..") return `${show(path)} leaves the project folder.`
    const plain = part.replace(INVISIBLE, "").toLowerCase().split(":")[0]!.replace(/[. ]+$/, "")
    if (plain === ".git" || /^git~\d+$/.test(plain)) return `${show(path)} would change git's own files.`
  }
  return null
}

/** Finds two paths, or folders of paths, that differ only in letter case or in how accents are stored. Two that are both among `old` are nobody's new mistake. */
export function collision(paths: Iterable<string>, old: Iterable<string> = []): string | null {
  const seen = new Map<string, string>(), had = new Set(old)
  for (const path of had) for (let at = path.length; at > 0; at = path.lastIndexOf("/", at - 1)) seen.set(fold(path.slice(0, at)), path.slice(0, at))
  for (const path of paths) {
    if (had.has(path)) continue
    let at = path.length
    // From the full path up to the first folder; stops at the first folder already known.
    while (at > 0) {
      const name = path.slice(0, at)
      const key = fold(name)
      const known = seen.get(key)
      if (known === name) break
      if (known !== undefined) return `${show(known)} and ${show(name)} differ only in letter case or accents. Some computers treat them as one file.`
      seen.set(key, name)
      at = path.lastIndexOf("/", at - 1)
    }
  }
  return null
}
