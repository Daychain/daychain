// Projects that lie in a folder of a person and not in the factory's data, as is usual on a computer. Their branches come along in a copy, so that the
// factory can go on when the computer is lost. What the person has not put into a commit is theirs and stays out, but for the factory's own files.
// Beside restore/rehome.ts this is the only place here that knows the table of projects (server/src/projects/db.ts).

import { Database } from "bun:sqlite"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { basename, join } from "node:path"
import { engineFolder } from "../../../server/src/engines/folder"
import type { LeftOut } from "./manifest"
import { standing } from "./repositories"

export const ELSEWHERE = "elsewhere"
export type Row = { id: string; name: string; folder: string | null; tree: string | null; part: string | null; ours: number; state: string }

export function projectsIn(root: string): Row[] {
  const file = join(root, "service.db")
  if (!existsSync(file)) return []
  const db = new Database(file, { readonly: true })
  try {
    db.exec("PRAGMA busy_timeout = 30000")
    return db.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'project'").get() ? db.query("SELECT id, name, folder, tree, part, ours, state FROM project").all() as Row[] : []
  } finally { db.close() }
}

/** `name`: where it lies in the copy. `title`: what people call it. */
type Here = { id: string; title: string; name: string; at: string }
/** `here`: where each one is now. `away`: those of which there is nothing to take, as with a disk that is not connected. Whoever makes a copy has to say so. */
export function elsewhere(root: string): { here: Here[]; away: LeftOut[] } {
  const here: Here[] = [], away: LeftOut[] = []
  for (const { id, name, folder, ours, state } of projectsIn(root)) {
    // One that is only being made, or that nobody has given a folder yet, has nothing. Those of our own are found in the data itself.
    if (!folder || state === "making") continue
    if (!existsSync(folder)) away.push({ id, name, why: "away" })
    else if (ours) continue
    else if (isRepository(folder)) here.push({ id, title: name, name: `${ELSEWHERE}/${id}`, at: folder })
    else away.push({ id, name, why: "unreadable" })
  }
  return { here, away }
}

export function isRepository(folder: string): boolean {
  try { standing(folder); return true } catch { return false }
}
/** Of what is changed in the folder of a person, only this belongs to the factory. */
export const ofFactory = (path: string): boolean => path.startsWith(".daychain/")

/** Whose record lies in a folder of `engines`: that folder's name, and the project. One that nobody has said yes to yet has none. */
export function recordsOf(root: string): Map<string, Row> {
  const read = <T>(file: string): T | null => { try { return JSON.parse(readFileSync(file, "utf8")) as T } catch { return null } }, trees = join(root, "trees")
  const met = (existsSync(trees) ? readdirSync(trees) : []).flatMap(name => read<{ tree?: string; factory?: string }>(join(trees, name)) ?? [])
  return new Map(projectsIn(root).flatMap(row => {
    // By its real path it can begin differently: /private/var for /var.
    const factory = row.tree === null ? undefined : met.find(({ tree }) => tree?.endsWith(row.tree!))?.factory
    if (!factory) return []
    const parts = row.part === null ? read<{ factory?: { projects?: { id: string }[] } }>(join(root, "factories", factory, "in-force.json"))?.factory?.projects?.map(({ id }) => id) ?? [] : [row.part]
    return parts.map(part => [basename(engineFolder(root, factory, part)), row] as const)
  }))
}
