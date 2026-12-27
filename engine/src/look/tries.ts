// What one try handed in, and what differs between two of them. Two tries often
// start from different commits. What others did in between is nobody's work
// here, so the first one is carried to the commit of the second before the two
// are compared.

import type { Id, Patch } from "../contract"
import type { Part } from "../core/store"
import { withScratch, type HostGit } from "../git/command"
import { applyPatch, pickFiles, rebasePatch, treePatch } from "../git/patch"
import { CannotLook, type Book, type Row } from "./record"

export type Try = { attempt: number; task: Id; part: Part; /** The commit it was made on. */ base: string; patch: Patch }
/** `apart`: the first try does not fit the commit of the second, so what others changed in the same files is in it too. */
export type Between = { part: Part; patch: Patch; apart: boolean }

/** Null when it handed nothing in, or ended before every try was kept. */
export function tryOf(book: Book, attempt: number): Try | null {
  const row = book.one("SELECT m.*, a.task FROM made m JOIN attempt a ON a.id = m.attempt WHERE m.attempt = ?", attempt) ?? book.one("SELECT * FROM change WHERE attempt = ?", attempt)
  return row && { attempt, task: `T${row.task}`, part: row.part, base: row.base, patch: patchOf(row) }
}

/** Those that every try leaves are kept small. The one that counts lies open, because the work goes on with it. */
const patchOf = ({ patch }: Row): Patch => JSON.parse(typeof patch === "string" ? patch : new TextDecoder().decode(Bun.gunzipSync(patch)))

export async function between(host: HostGit, one: Try, other: Try): Promise<Between> {
  if (one.task !== other.task) throw new CannotLook(`Attempt ${one.attempt} worked on ${one.task} and attempt ${other.attempt} on ${other.task}. Only tries of one task can be compared.`)
  if (one.part !== other.part) throw new CannotLook(`Attempt ${one.part === "tests" ? one.attempt : other.attempt} wrote the tests and the other one the code, so there is nothing to compare.`)
  for (const { attempt, patch } of [one, other]) if (patch.files.length && !patch.text) throw new CannotLook(`What attempt ${attempt} handed in was too large to be kept. Only its files are known.`)
  try {
    const carried = one.base === other.base ? { ok: true as const, patch: one.patch } : await rebasePatch(host, one.patch, one.base, other.base)
    const touched = new Set([...one.patch.files, ...other.patch.files].map(file => file.path))
    const patch = await withScratch(host, false, async git => treePatch(git, carried.ok ? await applyPatch(git, other.base, carried.patch) : await applyPatch(git, one.base, one.patch), await applyPatch(git, other.base, other.patch)))
    return { part: other.part, patch: carried.ok ? patch : pickFiles(patch, path => touched.has(path)), apart: !carried.ok }
  } catch (error) {
    throw new CannotLook(`The two tries cannot be put side by side: ${error instanceof Error ? error.message : String(error)}`)
  }
}
