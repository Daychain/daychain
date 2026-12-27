// Runs in a sealed container without a network, beside the kept data of one place.
// A database that comes from a product is only opened in here, never on the server
// itself. It answers with one line of numbers and names, and never with a value.
//
// It gets one word, a Task as JSON. The data lies in /data/<store>, a copy is
// written to /out/<store> or read from /in/<store>. To find out what was set aside,
// the newer copy is in /in and the one that went back in /then. Only that answer
// holds what customers entered, so it goes into a file in memory and is not said.

import { constants, Database } from "bun:sqlite"
import { cpSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, closeSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { DataForm, DataLook, Moved, SetAside } from "../../../contract"

export type InsideStore = { name: string; /** The database file in its folder. Null for plain files. */ file: string | null }
export type Task = { do: "look" | "copy" | "restore" | "empty" | "aside"; stores: InsideStore[]; /** For "aside": what got another name between the two copies, one list for each version, the oldest first. */ moved?: Moved[][] }
export type Inside = { ok: true; look: DataLook; bytes: number } | { ok: false; why: "damaged" | "failed"; says: string }

const beside = (file: string) => new Set([file, `${file}-wal`, `${file}-shm`, `${file}-journal`])
const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`
const short = (text: string) => new Bun.CryptoHasher("sha256").update(text).digest("hex")

/** A disk of its own has this folder for repairs. It belongs to the system, and nobody else may open it. */
const REPAIRS = "lost+found"
/** Every plain file under a folder. Links and anything else are left out: they could lead out of it. */
function files(folder: string, under = ""): string[] {
  if (!existsSync(join(folder, under))) return []
  return readdirSync(join(folder, under)).filter(name => under || name !== REPAIRS).sort().flatMap(name => {
    const path = under ? `${under}/${name}` : name, info = lstatSync(join(folder, path))
    return info.isDirectory() ? files(folder, path) : info.isFile() ? [path] : []
  })
}
function copyFiles(from: string, to: string, except: Set<string>): void {
  mkdirSync(to, { recursive: true })
  for (const path of files(from)) if (!except.has(path)) cpSync(join(from, path), join(to, path), { recursive: true, preserveTimestamps: true })
}
function settle(folder: string): void {
  for (const path of [...files(folder), "."]) { const at = openSync(join(folder, path), "r"); try { fsyncSync(at) } finally { closeSync(at) } }
}

/** Adds up a number for each value, so that the order of the rows does not matter. */
const MASK = (1n << 64n) - 1n
const mark = (value: unknown): bigint => (value === null ? 1n : BigInt(Bun.hash(value instanceof Uint8Array ? value : `${typeof value}:${String(value)}`)))

const holds = (value: unknown): boolean => value !== null && value !== undefined && value !== "" && !(value instanceof Uint8Array && !value.length)

/** The checks written in the text of a table, whose own words the database does not list anywhere. */
function checks(sql: string): string[] {
  const found: string[] = []
  for (const match of sql.matchAll(/\bcheck\s*\(/gi)) {
    let depth = 0, end = match.index + match[0].length - 1
    for (; end < sql.length; end++) { if (sql[end] === "(") depth++; else if (sql[end] === ")" && --depth === 0) break }
    found.push(sql.slice(match.index, end + 1).replace(/\s+/g, " ").toLowerCase())
  }
  return found
}

function lookAt(store: string, path: string): DataLook {
  const form: DataForm = { store, columns: [], rules: [] }, look: DataLook = { form: [form], rows: [], sums: [] }
  if (!existsSync(path)) return look
  const db = new Database(path)
  try {
    db.run("PRAGMA busy_timeout = 5000")
    const bad = db.query("PRAGMA integrity_check(1)").values().map(row => String(row[0])).filter(line => line !== "ok")
    if (bad.length) throw new Damaged()
    const rule = (table: string, name: string, plain: boolean, text: string) => form.rules.push({ table, name, plain, text: `sha256:${short(text)}` })
    const tables = db.query("SELECT name, sql, type FROM sqlite_master WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY name").all() as { name: string; sql: string; type: string }[]
    for (const { name: table, sql, type } of tables) {
      if (type === "view") { rule(table, table, false, sql); continue }
      const columns = db.query(`PRAGMA table_xinfo(${quoted(table)})`).all() as { name: string; type: string; notnull: number; dflt_value: string | null; pk: number }[]
      for (const column of columns) form.columns.push({ table, column: column.name, type: column.type.toUpperCase(), required: !!column.notnull, hasDefault: column.dflt_value !== null || (column.pk === 1 && /^integer$/i.test(column.type)) })
      rule(table, "key", false, columns.filter(column => column.pk).sort((a, b) => a.pk - b.pk).map(column => column.name).join(","))
      if (/\bstrict\b[^)]*$|\bwithout\s+rowid\b[^)]*$/i.test(sql)) rule(table, "kind of table", false, sql.slice(sql.lastIndexOf(")")).toLowerCase())
      for (const [i, text] of checks(sql).entries()) rule(table, `check ${i + 1}`, false, text)
      for (const key of db.query(`PRAGMA foreign_key_list(${quoted(table)})`).all() as Record<string, unknown>[]) rule(table, `link from ${String(key.from)}`, false, JSON.stringify(key))
      for (const index of db.query(`PRAGMA index_list(${quoted(table)})`).all() as { name: string; unique: number; origin: string; partial: number }[]) {
        const fields = (db.query(`PRAGMA index_info(${quoted(index.name)})`).all() as { name: string | null }[]).map(field => field.name ?? "a formula").join(",")
        if (index.origin !== "pk") rule(table, index.origin === "u" ? `unique ${fields}` : index.name, !index.unique, `${index.unique}:${fields}:${index.partial}`)
      }
      // One pass over all rows. They stay in here; only the sums go out.
      const sums = columns.map(() => 0n), filled = columns.map(() => 0)
      let count = 0
      for (const row of db.query(`SELECT * FROM ${quoted(table)}`).iterate() as Iterable<Record<string, unknown>>) {
        count++
        columns.forEach((column, i) => { const value = row[column.name] ?? null; sums[i] = (sums[i]! + mark(value)) & MASK; if (holds(value)) filled[i]!++ })
      }
      look.rows.push({ store, table, count })
      columns.forEach((column, i) => look.sums.push({ store, table, column: column.name, sum: sums[i]!.toString(16), filled: filled[i]! }))
    }
    for (const trigger of db.query("SELECT name, tbl_name, sql FROM sqlite_master WHERE type = 'trigger' ORDER BY name").all() as { name: string; tbl_name: string; sql: string }[]) rule(trigger.tbl_name, trigger.name, false, trigger.sql)
    return look
  } finally { db.close() }
}

function lookFiles(store: string, folder: string): DataLook {
  const found = files(folder)
  let sum = 0n
  for (const path of found) sum = (sum + mark(path) + mark(readFileSync(join(folder, path)))) & MASK
  return { form: [{ store, columns: [], rules: [] }], rows: [{ store, table: "files", count: found.length }], sums: [{ store, table: "files", column: "content", sum: sum.toString(16), filled: found.length }] }
}

// ── What was set aside ──
/** For one table, one store, and all of it together. The rest is only counted. */
const MOST_ROWS = 1_000, MOST_FILES = 1_000, MOST_CELL = 2_000
export const MOST_TEXT = 2_500_000
export type Aside = Pick<SetAside, "tables" | "files">
/** What something was called in the older copy. The names come from a release, so whatever is not there is simply not found. */
export function before(moved: Moved[][], store: string, table: string, column: string | null = null): string {
  for (const list of [...moved].reverse()) {
    if (column !== null) column = list.find(one => one.store === store && one.column !== null && one.table === table && one.to === column)?.column ?? column
    table = list.find(one => one.store === store && one.column === null && one.to === table)?.table ?? table
  }
  return column ?? table
}
/** Takes entries until there is enough of them for a person, whatever a product put into one of them. */
export function taker(space: { left: number }) {
  const cell = (value: unknown): string | null => { if (value === null || value === undefined) return null; const text = value instanceof Uint8Array ? `(${value.length} bytes)` : String(value); return text.length > MOST_CELL ? `${text.slice(0, MOST_CELL)}…` : text }
  return (rows: (string | null)[][], values: unknown[]): void => {
    if (rows.length >= MOST_ROWS || space.left <= 0) return
    const row = values.map(cell)
    space.left -= row.reduce((sum, one) => sum + (one?.length ?? 4) + 3, 2)
    if (space.left > 0) rows.push(row)
  }
}
function asideTables(store: string, newer: string, older: string, take: ReturnType<typeof taker>, moved: Moved[][]): Aside["tables"] {
  if (!existsSync(newer)) return []
  // Copies are whole and nobody writes to them, and their folder can only be read here.
  const open = (path: string) => new Database(`file:${path.split("/").map(encodeURIComponent).join("/")}?immutable=1`, constants.SQLITE_OPEN_READONLY | constants.SQLITE_OPEN_URI), now = open(newer), then = existsSync(older) ? open(older) : null
  try {
    const tables = (db: Database) => (db.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY name").all() as { name: string }[]).map(row => row.name), fields = (db: Database, table: string) => (db.query(`PRAGMA table_xinfo(${quoted(table)})`).all() as { name: string }[]).map(row => row.name)
    const had = new Set(then ? tables(then) : [])
    return tables(now).flatMap(table => {
      const was = before(moved, store, table), columns = fields(now, table), old = new Set(had.has(was) ? fields(then!, was) : []), both = columns.filter(name => old.has(before(moved, store, table, name))), only = columns.filter(name => !both.includes(name)), seen = new Map<string, number>()
      const print = (row: Record<string, unknown>) => { let text = 0n; for (const [i, name] of both.entries()) text = (text * 1_099_511_628_211n + mark(row[name] ?? null) * BigInt(i + 1)) & MASK; return text.toString(36) }
      if (both.length) for (const row of then!.query(`SELECT ${both.map(name => `${quoted(before(moved, store, table, name))} AS ${quoted(name)}`).join(", ")} FROM ${quoted(was)}`).iterate() as Iterable<Record<string, unknown>>) { const one = print(row); seen.set(one, (seen.get(one) ?? 0) + 1) }
      const sure: (string | null)[][] = [], unsure: (string | null)[][] = []
      let all = 0, perhaps = 0
      for (const row of now.query(`SELECT * FROM ${quoted(table)}`).iterate() as Iterable<Record<string, unknown>>) {
        const one = both.length ? print(row) : "", left = seen.get(one) ?? 0, values = columns.map(name => row[name])
        if (!both.length || !left) { all++; take(sure, values); continue }
        seen.set(one, left - 1)
        if (only.some(name => holds(row[name]))) { perhaps++; if (perhaps <= MOST_ROWS) take(unsure, values) }
      }
      return all || perhaps ? [{ store, table, columns, rows: [...sure, ...unsure].slice(0, MOST_ROWS), all, perhaps }] : []
    })
  } finally { now.close(); then?.close() }
}
const asideFiles = (store: string, newer: string, older: string, except: Set<string>): Aside["files"] =>
  files(newer).filter(path => !except.has(path) && !(existsSync(join(older, path)) && lstatSync(join(older, path)).size === lstatSync(join(newer, path)).size && Bun.hash(readFileSync(join(older, path))) === Bun.hash(readFileSync(join(newer, path))))).slice(0, MOST_FILES).map(path => ({ store, path }))

class Damaged extends Error {}

export function carryOut(task: Task, root = ""): Inside {
  const all: DataLook = { form: [], rows: [], sums: [] }
  let bytes = 0
  try {
    if (task.do === "aside") {
      const found: Aside = { tables: [], files: [] }, take = taker({ left: MOST_TEXT })
      for (const { name, file } of task.stores) {
        const newer = `${root}/in/${name}`, older = `${root}/then/${name}`
        if (file) found.tables.push(...asideTables(name, join(newer, file), join(older, file), take, task.moved ?? []))
        found.files.push(...asideFiles(name, newer, older, file ? beside(file) : new Set()))
      }
      writeFileSync(`${root}/out/aside.json`, JSON.stringify(found))
      return { ok: true, look: all, bytes }
    }
    for (const { name, file } of task.stores) {
      const data = `${root}/data/${name}`, out = `${root}/out/${name}`, from = `${root}/in/${name}`
      if (task.do === "copy") {
        copyFiles(data, out, file ? beside(file) : new Set())
        if (file && existsSync(join(data, file))) {
          mkdirSync(out, { recursive: true })
          const db = new Database(join(data, file))
          // One moment of the database, whole, also while a product writes.
          try { db.run("PRAGMA busy_timeout = 10000"); db.run("VACUUM INTO ?", [join(out, file)]) } finally { db.close() }
        }
        settle(out)
      }
      if (task.do === "restore" || task.do === "empty") for (const entry of readdirSync(data)) if (entry !== REPAIRS) rmSync(join(data, entry), { recursive: true, force: true })
      if (task.do === "restore") { copyFiles(from, data, new Set()); settle(data) }
      const seen = task.do === "copy" ? out : data
      for (const path of files(seen)) bytes += lstatSync(join(seen, path)).size
      const look = file ? lookAt(name, join(seen, file)) : lookFiles(name, seen)
      all.form.push(...look.form)
      all.rows.push(...look.rows)
      all.sums.push(...look.sums)
    }
    return { ok: true, look: all, bytes }
  } catch (error) {
    const says = String((error as Error).message ?? error)
    // Only what the disk or the database itself says. Nothing that stands in the data.
    return { ok: false, why: error instanceof Damaged || /malformed|not a database/i.test(says) ? "damaged" : "failed", says: /full|ENOSPC|no space/i.test(says) ? "the disk is full" : /locked|busy/i.test(says) ? "the database was busy" : /malformed|not a database/i.test(says) ? "the database is damaged" : error instanceof Damaged ? "the database is damaged" : `it could not be read or written (${(error as NodeJS.ErrnoException).code ?? "no reason given"})` }
  }
}

if (import.meta.main) {
  console.log(JSON.stringify(carryOut(JSON.parse(process.argv.at(-1)!) as Task)))
}
