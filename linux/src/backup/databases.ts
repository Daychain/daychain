// Copies of databases that are in use, and putting them back.

import { Database } from "bun:sqlite"
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { flush, flushTree, remove } from "../update/files"
import { rebuilt, survey } from "./survey"

const PRIVATE = { recursive: true, mode: 0o700 } as const
const TAILS = ["-wal", "-shm", "-journal"]

/** One exact moment of each database, taken while others write to it. A plain copy would miss what is still in its journal. */
export function copyDatabases(live: string, into: string, names: string[]): void {
  for (const name of names) {
    const target = join(into, name)
    mkdirSync(dirname(target), PRIVATE)
    const db = new Database(join(live, name), { readwrite: true, create: false })
    try { db.exec("PRAGMA busy_timeout = 30000"); db.query("VACUUM INTO ?").run(target) } finally { db.close() }
    checkDatabase(target, name)
  }
}

export function checkDatabase(file: string, name: string): void {
  const db = new Database(file, { readonly: true })
  try {
    const said = (db.query("PRAGMA integrity_check").all() as { integrity_check: string }[]).map(row => row.integrity_check)
    if (said.join() !== "ok") throw new Error(`The database ${name} is damaged: ${said.slice(0, 3).join("; ")}`)
    if (db.query("PRAGMA foreign_key_check").get()) throw new Error(`The database ${name} has entries that point nowhere.`)
  } finally { db.close() }
}

export const sizeOf = (root: string, names: string[]): number => names.flatMap(name => ["", ...TAILS].map(tail => statSync(join(root, name + tail), { throwIfNoEntry: false })?.size ?? 0)).reduce((sum, size) => sum + size, 0)

// ── The way back of an update ────────────────────────────────────────────────

const LIST = "databases.json"
/** The ids of the copies in the data folder that are whole. */
export const savedIn = (data: string): string[] => readdirSync(data).flatMap(name => (name.startsWith("before-") && existsSync(join(data, name, LIST)) ? [name.slice("before-".length)] : []))

/** Copies every database of a stopped factory to `saved`, which exists only when it is whole. */
export function save(live: string, saved: string): void {
  const half = `${saved}.partial`, names = survey(live).databases
  remove(half)
  mkdirSync(half, PRIVATE)
  copyDatabases(live, half, names)
  writeFileSync(join(half, LIST), JSON.stringify(names))
  flushTree(half)
  renameSync(half, saved)
  flush(dirname(saved))
}

/**
 * Moves the saved databases back. It moves and does not copy, because the disk may be full by now. After an interruption it
 * goes on with what is still in `saved`, so nobody may start the service in between: the update takes its program away first.
 * Once it is done the list is gone, and a second time it changes nothing: the factory may have worked on since.
 */
export function putBack(saved: string, live: string, step = (_name: string): void => {}): void {
  if (!existsSync(join(saved, LIST))) return
  const names = JSON.parse(readFileSync(join(saved, LIST), "utf8")) as string[], now = survey(live).databases
  // What only the new version knows, and what the old one builds again by itself.
  for (const name of [...now.filter(name => !names.includes(name)), ...rebuilt(live, now)]) { drop(join(live, name)); step(`gone ${name}`) }
  for (const name of names) {
    const target = join(live, name)
    if (!existsSync(join(saved, name))) continue
    // Its journal goes with it, or the newer one would be replayed over the older database.
    drop(target)
    flush(dirname(target))
    step(`off ${name}`)
    renameSync(join(saved, name), target)
    flush(dirname(target))
    step(`back ${name}`)
  }
  rmSync(join(saved, LIST))
  flush(saved)
}
const drop = (file: string): void => { for (const tail of [...TAILS, ""]) rmSync(file + tail, { force: true }) }
