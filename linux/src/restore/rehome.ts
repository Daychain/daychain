// Data that comes back lies in another folder than before, and after a move on another machine. A few things in it are written down with their whole
// path, and those are put right here: where each project is, which factory files were met where, and where the approved copy works. Without it the
// engines would go on in the folder of before, and the factory would ask for every yes again.

import { Database } from "bun:sqlite"
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { metAt } from "../../../factory/src/state"
import { ELSEWHERE, isRepository, projectsIn, type Row } from "../backup/elsewhere"
import { remove } from "../update/files"

const TREE = "/.daychain"
type Move = [from: string, to: string]
const move = (text: string, moves: Move[]): string => { const found = moves.find(([from]) => text === from || text.startsWith(`${from}/`)); return found ? found[1] + text.slice(found[0].length) : text }
const deep = (value: unknown, moves: Move[]): unknown =>
  typeof value === "string" ? move(value, moves) : Array.isArray(value) ? value.map(item => deep(item, moves)) : value !== null && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([name, item]) => [name, deep(item, moves)])) : value
/** The longest first, because one folder can lie in another. */
const sorted = (moves: Map<string, string>): Move[] => [...moves].filter(([from, to]) => from !== to).sort(([a], [b]) => b.length - a.length)
const cut = (text: string | null, end: string): string | null => (text?.endsWith(end) && text.length > end.length ? text.slice(0, -end.length) : null)
const list = (folder: string): string[] => { try { return readdirSync(folder).sort() } catch { return [] } }

/** `folder` holds the data now, `real` is where it will lie, and `home` is what the service is started with. Gives the projects that got a folder of the factory's own. */
export function rehome(folder: string, real: string, home: string): string[] {
  const rows = projectsIn(folder), trees = list(join(folder, "trees")).flatMap(name => { const met = readJson<{ tree?: unknown; factory?: unknown }>(join(folder, "trees", name)); return typeof met?.tree === "string" ? [{ name, met: { ...met, tree: met.tree } }] : [] })
  /** What the service was started with then, and where that really was. The two differ where a link leads to the data. */
  const said = new Map<string, string>(), was = new Map<string, string>()
  for (const { id, folder: at, ours } of rows) { const base = ours ? cut(at, `/projects/${id}`) : null; if (base) { said.set(base, home); was.set(base, real) } }
  for (const { met } of trees) { const found = /^(.+)\/projects\/([^/]+)\/\.daychain$/.exec(met.tree); if (found && existsSync(join(folder, "projects", found[2]!))) was.set(found[1]!, real) }

  const brought = list(join(folder, ELSEWHERE)).flatMap(id => { const row = rows.find(row => row.id === id && row.folder); return row ? [row as Row & { folder: string }] : [] }).filter(row => bringIn(folder, row))
  for (const { id, folder: at, tree } of brought) {
    said.set(at, join(home, "projects", id))
    was.set(at, join(real, "projects", id))
    // The same folder by its real path, for example /private/var for /var.
    const met = trees.find(({ met }) => tree !== null && met.tree.endsWith(tree)), really = met && cut(met.met.tree, TREE)
    if (really) was.set(really, join(real, "projects", id))
  }
  remove(join(folder, ELSEWHERE))

  if (said.size) {
    const db = new Database(join(folder, "service.db"), { readwrite: true, create: false }), moves = sorted(said)
    try {
      const ours = new Set(brought.map(({ id }) => id)), put = db.query("UPDATE project SET folder = ?, tree = ?, ours = ? WHERE id = ?")
      db.transaction(() => { for (const row of rows) put.run(row.folder && move(row.folder, moves), row.tree && move(row.tree, moves), row.ours || ours.has(row.id) ? 1 : 0, row.id) })()
      // The copy is sent on as one file.
      db.run("PRAGMA wal_checkpoint(TRUNCATE)")
    } finally { db.close() }
  }
  const moves = sorted(was)
  if (moves.length) {
    for (const { name, met } of trees) {
      const tree = move(met.tree, moves)
      if (tree === met.tree) continue
      rmSync(join(folder, "trees", name))
      writeJson(join(folder, metAt(tree)), { ...met, tree })
    }
    for (const id of list(join(folder, "factories"))) {
      const file = join(folder, "factories", id, "in-force.json"), kept = readJson(file)
      if (kept !== null) writeJson(file, deep(kept, moves))
    }
    const places = join(folder, "places.yaml")
    if (existsSync(places)) try { writeFileSync(places, `${Bun.YAML.stringify(deep(Bun.YAML.parse(readFileSync(places, "utf8")), moves), null, 2)}\n`, { mode: 0o600 }) } catch { /* It is damaged, and the service says so. */ }
  }
  return brought.map(({ id }) => id)
}

/**
 * The folder of a person is left alone where it still is: it knows more than the copy. Where it is not, the project goes on in a folder of the
 * factory's own, with everything that was in a commit.
 */
function bringIn(folder: string, { id, folder: at }: Row & { folder: string }): boolean {
  if (existsSync(at) && isRepository(at)) return false
  const own = join(folder, "projects", id)
  if (existsSync(own)) return false
  mkdirSync(dirname(own), { recursive: true, mode: 0o700 })
  renameSync(join(folder, ELSEWHERE, id), own)
  return true
}

function readJson<T = unknown>(file: string): T | null { try { return JSON.parse(readFileSync(file, "utf8")) as T } catch { return null } }
/** The way of factory/src/state.ts. */
const writeJson = (file: string, value: unknown): void => writeFileSync(file, `${JSON.stringify(value, null, 1)}\n`, { mode: 0o600 })
