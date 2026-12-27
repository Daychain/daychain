// Which projects there are, in service.db. A row says where a project is and nothing about what is in it: that is in its own files.

import type { Database } from "bun:sqlite"
import type { Id, Millis } from "../protocol"

export type Row = {
  id: Id
  name: string
  /** Where its repository is on this computer. Null: nobody has said it yet. */
  folder: string | null
  /** Daychain made this folder, in its own. False: it is a folder of a person. */
  ours: boolean
  /** The folder with factory.yaml, and which project of that factory this is. Null: there is none yet. */
  tree: string | null
  part: string | null
  starter: "web" | "api" | "cli" | null
  /** making: it is being copied. new: its questions are open. set: it has its factory files. */
  state: "making" | "new" | "set"
  /** What the person said that the files do not. */
  said: { check?: string; start?: string; port?: number; /** The files that its set-up is writing now. Found at a start, it was cut off. */ began?: string[] }
  made: Millis
  archived: Millis | null
}
type Raw = Omit<Row, "ours" | "said"> & { ours: number; said: string }

export function openRegistry(db: Database) {
  const read = ({ ours, said, ...rest }: Raw): Row => ({ ...rest, ours: ours === 1, said: JSON.parse(said) as Row["said"] })
  const put = db.query("INSERT OR REPLACE INTO project(id, name, folder, ours, tree, part, starter, state, said, made, archived) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
  const registry = {
    all: (): Row[] => (db.query("SELECT * FROM project ORDER BY made, id").all() as Raw[]).map(read),
    get: (id: Id): Row | null => { const found = db.query("SELECT * FROM project WHERE id = ?").get(id) as Raw | null; return found && read(found) },
    put: (row: Row): Row => { put.run(row.id, row.name, row.folder, row.ours ? 1 : 0, row.tree, row.part, row.starter, row.state, JSON.stringify(row.said), row.made, row.archived); return row },
    change(id: Id, to: Partial<Row>): Row {
      const row = registry.get(id)
      if (!row) throw new Error(`There is no project ${id}.`)
      return registry.put({ ...row, ...to })
    },
    remove: (id: Id): void => void db.query("DELETE FROM project WHERE id = ?").run(id),
  }
  return registry
}
export type Registry = ReturnType<typeof openRegistry>

/** "garden-shop" for "Garden shop", and "garden-shop-2" when that is taken. */
export function idFor(name: string, taken: (id: Id) => boolean): Id {
  const plain = name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 28).replace(/-+$/, "") || "project"
  for (let n = 1; ; n++) { const id = n === 1 ? plain : `${plain}-${n}`; if (!taken(id)) return id }
}
