// The only place that writes to a repository: a change as a whole, or not at all.

import { randomUUID } from "node:crypto"
import { chmodSync, existsSync, lstatSync, mkdirSync, renameSync, rmSync, unlinkSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { collision, nameProblem } from "../../engine/src/git/names"
import type { FileChange, Problem, Result } from "./contract"
import { digest, linkFault, FilesFault, readPlain } from "./files"

const no = (file: string | null, what: string, fix: string): Problem => ({ level: "error", file, line: null, what, fix, spec: null })

/** A file as it is now, without following a link anywhere on the way to it. Null when there is none. */
export function current(root: string, path: string): Uint8Array | null {
  const parts = path.split("/")
  for (let depth = 1; depth <= parts.length; depth++) {
    const at = parts.slice(0, depth).join("/"), found = lstatSync(join(root, at), { throwIfNoEntry: false })
    if (!found) return null
    if (found.isSymbolicLink()) throw linkFault(at)
    if (depth < parts.length && !found.isDirectory()) throw new FilesFault(at, "is a file, and a folder is needed", "Move it out of the way")
  }
  return readPlain(join(root, path), path)
}

/** What a change that was cut off can leave next to a file or a folder. Nothing reads it. */
export const LEFTOVER = /\.daychain-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

/** `last` is the file without which there is no factory: it comes after all others. */
export function write(root: string, files: readonly FileChange[], last: string): Result<null> {
  const problems: Problem[] = [], old = new Map<string, Uint8Array | null>(), todo: FileChange[] = []
  const clash = collision(files.map(file => file.path))
  if (clash) problems.push(no(null, clash, "Rename one of them."))
  if (new Set(files.map(file => file.path)).size !== files.length) problems.push(no(null, "the change names a file twice", "Work the change out again."))
  for (const { path, content, before } of files) {
    const wrong = nameProblem(path)
    if (wrong) { problems.push(no(null, wrong, "Only files inside the repository can be written.")); continue }
    try {
      const now = current(root, path)
      // An earlier run that was cut off can have done this one already.
      if (now !== null && content !== null && digest(now) === digest(content)) continue
      todo.push({ path, content, before })
      if ((now === null ? null : digest(now)) !== before) problems.push(no(path, "this file has changed since the change was worked out", "Run the command again. It starts from the file as it is now."))
      old.set(path, now)
    } catch (error) {
      if (!(error instanceof FilesFault)) throw error
      problems.push(no(error.file, `this ${error.file === path ? "file" : "folder"} ${error.message}`, `${error.fix}.`))
    }
  }
  if (problems.length) return { ok: false, problems }

  // Everything is written next to its place first, a new folder as a whole. Then only names move, and those can be moved back.
  const fresh = new Map<string, string>(), done: string[] = [], beside = (path: string): string => `${join(root, path)}.daychain-${randomUUID()}`
  const put = (path: string, name: string, content: string | Uint8Array): void => {
    writeFileSync(name, content, { flag: "wx" })
    const before = lstatSync(join(root, path), { throwIfNoEntry: false })
    if (before) chmodSync(name, before.mode & 0o777)
  }
  /** The first folder on the way to a file that is not there yet, or the file itself. */
  const place = (path: string): string => { const parts = path.split("/"), depth = parts.findIndex((_, index) => !existsSync(join(root, ...parts.slice(0, index + 1)))); return depth < 0 ? path : parts.slice(0, depth + 1).join("/") }
  try {
    for (const { path, content } of todo) if (content !== null) {
      const top = place(path)
      if (!fresh.has(top)) fresh.set(top, beside(top))
      const name = `${fresh.get(top)!}${path.slice(top.length)}`
      if (path !== top) mkdirSync(dirname(name), { recursive: true })
      put(path, name, content)
    }
    const holds = (top: string): boolean => last === top || last.startsWith(`${top}/`)
    for (const path of [...todo.filter(file => file.content === null).map(file => file.path), ...[...fresh.keys()].sort((a, b) => Number(holds(a)) - Number(holds(b)))]) {
      if (fresh.has(path)) renameSync(fresh.get(path)!, join(root, path)); else unlinkSync(join(root, path))
      done.push(path)
    }
  } catch (error) {
    for (const path of done) {
      const before = old.get(path), name = beside(path)
      if (before) { put(path, name, before); renameSync(name, join(root, path)) } else renameSync(join(root, path), fresh.get(path)!)
    }
    for (const name of fresh.values()) rmSync(name, { recursive: true, force: true })
    throw error
  }
  return { ok: true, value: null }
}
