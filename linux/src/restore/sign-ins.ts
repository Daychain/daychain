// Who may still come in after an older record came back: only who could then and still can now. An old record would let devices and programs in that
// were signed out since, and open links again that were ended. It works through the service's own stores, so it is run by the program of that
// factory and never by a newer one, which would change the record's form. linux/test/exchange/sign-ins.test.ts fails when there is a new way in.

import type { Database } from "bun:sqlite"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { type ApiStore, openApiStore } from "../../../api/src/store"
import { openBook } from "../../../server/src/people/book"
import { allows } from "../../../server/src/people/roles"
import { openServiceDb } from "../../../server/src/projects/db"
import { openStore, type Store } from "../../../server/src/store"
import type { RestoreOutcome } from "../contract"
import { writeWhole } from "../update/files"

/**
 * Both are data folders. The present record tells only when it knows every device of the older one: a fresh installation, another server or a damaged
 * record does not. Then everybody is signed out.
 */
export function signOut(restored: string, present: string): RestoreOutcome["signedOut"] {
  const signedOut = withBoth(openStore, "control.db", restored, present, people) ?? "everyone"
  withBoth(openApiStore, "api.db", restored, present, (then, now) => then.write(() => programs(then, signedOut === "everyone" ? null : now)))
  withBoth(openServiceDb, "service.db", restored, present, (then, now) => then.transaction(() => addresses(then, signedOut === "everyone" ? null : now))())
  keys(join(restored, KEYS), signedOut === "everyone" ? null : join(present, KEYS))
  return signedOut
}

/** Null when the older data has no such file. `now` is null when there is none here, or none that can be read. */
function withBoth<S extends { close(): void }, T>(open: (file: string) => S, name: string, restored: string, present: string, work: (then: S, now: S | null) => T): T | null {
  if (!existsSync(join(restored, name))) return null
  let now: S | null = null
  if (existsSync(join(present, name))) try { now = open(join(present, name)) } catch { /* Damaged, or of a newer version. */ }
  try {
    const then = open(join(restored, name))
    try { return work(then, now) } finally { then.close() }
  } finally { now?.close() }
}

function people(then: Store, now: Store | null): RestoreOutcome["signedOut"] {
  const book = openBook(then, Date.now), here = now && openBook(now, Date.now)
  /** Has left, or may do less in the factory or in one project. */
  const less = (id: string): boolean => [null, ...[...book.projectRoles(id), ...here!.projectRoles(id)].map(({ project }) => project)].some(project => {
    const had = book.role(id, project), has = here!.role(id, project)
    return had !== null && (has === null || !allows(has, had))
  })
  return then.transaction(() => {
    // Every code and invite is over by then.
    then.prunePairings(Number.MAX_SAFE_INTEGER)
    const devices = book.devices(), known = here !== null && devices.every(({ id }) => here.getDevice(id) !== null)
    for (const { id, person, signedOut } of devices) if (signedOut === null && (!known || here.getDevice(id)!.signedOut !== null || less(person))) book.signOut(id, false)
    for (const { id } of then.sql.all<{ id: string }>("SELECT id FROM share WHERE ended IS NULL")) if (!known || !now!.sql.one("SELECT 1 FROM share WHERE id=? AND ended IS NULL", id)) then.sql.run("UPDATE share SET ended=? WHERE id=?", Date.now(), id)
    return known ? "those-known-here" : "everyone"
  })
}

/** Programs with their sign-ins, what proves that a person is there, and where events are sent: each as it is now, and gone when it is gone. */
function programs(then: ApiStore, now: ApiStore | null): void {
  const asNow = (table: string, key: string, gone: (id: string) => void): void => {
    for (const { [key]: id } of then.all(`SELECT ${key} FROM ${table}`)) {
      const is = now?.one(`SELECT * FROM ${table} WHERE ${key} = ?`, id), names = Object.keys(is ?? {})
      if (is) then.run(`UPDATE ${table} SET ${names.map(name => `${name} = ?`).join(", ")} WHERE ${key} = ?`, ...names.map(name => is[name]), id)
      else gone(id)
    }
  }
  // Its name stays in the record.
  asNow("program", "id", id => then.run("UPDATE program SET state = 'ended' WHERE id = ?", id))
  for (const [table, key] of [["sign", "hash"], ["proof", "id"], ["hook", "id"]] as const) asNow(table, key, id => then.run(`DELETE FROM ${table} WHERE ${key} = ?`, id))
  then.run("DELETE FROM allowed")
}

/** Addresses to which other services send something, and trackers to which something is sent: closed and ended ones stay that. The tables are there once somebody has used them. */
function addresses(then: Database, now: Database | null): void {
  const has = (db: Database | null, table: string): db is Database => !!db?.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)
  if (has(then, "inlet")) for (const { id } of then.query("SELECT id FROM inlet").all() as { id: string }[]) {
    const is = has(now, "inlet") ? now.query("SELECT * FROM inlet WHERE id = ?").get(id) as Record<string, string | number | null> | null : null, names = Object.keys(is ?? {})
    if (is) then.query(`UPDATE inlet SET ${names.map(name => `${name} = ?`).join(", ")} WHERE id = ?`).run(...names.map(name => is[name]!), id)
    else for (const [table, key] of [["inlet_delivery", "inlet"], ["inlet", "id"]]) then.query(`DELETE FROM ${table} WHERE ${key} = ?`).run(id)
  }
  if (has(then, "github_link")) for (const { project, place } of then.query("SELECT project, place FROM github_link WHERE ended IS NULL").all() as { project: string; place: string }[])
    if (!has(now, "github_link") || !now.query("SELECT 1 FROM github_link WHERE project = ? AND place = ? AND ended IS NULL").get(project, place)) then.query("UPDATE github_link SET ended = ? WHERE project = ? AND place = ?").run(Date.now(), project, place)
}

/** What webhooks and those addresses are signed with, by names such as "inlet/in_abc" and "inlet/in_abc/before". A key that was renewed since does not work again. Not in the folder when only databases come back: then those of now lie where they are. */
const KEYS = "api.secrets.json"
function keys(then: string, now: string | null): void {
  if (!existsSync(then)) return
  const read = (file: string | null): Record<string, string> => { try { return file === null ? {} : JSON.parse(readFileSync(file, "utf8")) as Record<string, string> } catch { return {} } }
  const whose = (name: string): string => name.split("/").slice(0, 2).join("/"), known = new Set(Object.keys(read(then)).map(whose))
  writeWhole(then, JSON.stringify(Object.fromEntries(Object.entries(read(now)).filter(([name]) => known.has(whose(name))))))
}
