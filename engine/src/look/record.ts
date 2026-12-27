// The record, opened a second time and only for reading. The database itself
// refuses every change that comes this way, and a reader never waits for the
// one that writes, so looking can neither disturb the work nor be held up by it.

import { Database } from "bun:sqlite"

export type Row = Record<string, any>
export type Book = { all(sql: string, ...values: unknown[]): Row[]; one(sql: string, ...values: unknown[]): Row | null; close(): void }

export function openBook(file: string): Book {
  const db = new Database(file, { readonly: true, strict: true })
  db.exec("PRAGMA busy_timeout = 5000; PRAGMA query_only = ON;")
  return {
    all: (sql, ...values) => db.query(sql).all(...values as never[]) as Row[],
    one: (sql, ...values) => db.query(sql).get(...values as never[]) as Row | null,
    close: () => db.close(),
  }
}

/** Where in a long list. With `after`: what came later than that number, the oldest first, for whoever follows it. Otherwise the newest first, or what came before `before`. */
export type Place = { after?: number | undefined; before?: number | undefined; limit: number }

/** Only the rows of this part are read, however long the list is. `key` is the number by which it is sorted. */
export const part = (key: string, { after, before }: Place): { where: string; order: string; value: number } =>
  after === undefined ? { where: `${key} < ?`, order: `${key} DESC`, value: before ?? Number.MAX_SAFE_INTEGER } : { where: `${key} > ?`, order: key, value: after }

/** The number in "T12". Null when it is not the id of such a thing. */
export const numberOf = (letter: "G" | "T" | "Q", id: string): number | null => { const found = new RegExp(`^${letter}([1-9]\\d{0,14})$`).exec(id); return found ? Number(found[1]) : null }

/** Something can be named and still not be shown, for example because it is gone. The message says why, for a person. */
export class CannotLook extends Error {}
/** There is no such thing. */
export class NotThere extends CannotLook {}
