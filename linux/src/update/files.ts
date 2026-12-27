// Small steps that are either done or not done, also when the power goes.

import { Database } from "bun:sqlite"
import { chmodSync, closeSync, fsyncSync, openSync, readdirSync, readlinkSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"

export function flush(path: string): void {
  const file = openSync(path, "r")
  try { fsyncSync(file) } finally { closeSync(file) }
}

export function flushTree(folder: string): void {
  for (const item of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, item.name)
    if (item.isDirectory()) flushTree(path)
    else if (item.isFile()) flush(path)
  }
  flush(folder)
}

export function writeWhole(path: string, text: string, mode = 0o600): void {
  const next = `${path}.next`
  // With its mode from the first byte on, because some of these are keys. The umask may take away from it, so it is said again.
  writeFileSync(next, text, { mode })
  chmodSync(next, mode)
  flush(next)
  renameSync(next, path)
  flush(dirname(path))
}

/** Points a link somewhere else in one step. There is no moment without a link. */
export function point(link: string, target: string): void {
  const next = `${link}.next`
  rmSync(next, { force: true })
  symlinkSync(target, next)
  renameSync(next, link)
  flush(dirname(link))
}

export function pointsAt(link: string): string | null {
  try { return readlinkSync(link) } catch { return null }
}

export function remove(path: string): void {
  rmSync(path, { recursive: true, force: true })
}

/** What went wrong, for somebody who does not program. */
export function plainly(error: unknown): string {
  const { code, message } = error as { code?: string; message?: string }
  if (code === "ENOSPC" || code === "EDQUOT" || code === "SQLITE_FULL") return "The disk is full."
  if (code === "EROFS") return "The disk takes no changes any more. That mostly means that it is damaged."
  return message ?? String(error)
}

/** Held by the system for as long as this process lives, so a killed command never leaves it behind. */
export function onlyOne(file: string, busy: Error, waitMs = 0): { release(): void } {
  const db = new Database(file, { create: true })
  // It writes nothing, not even a journal: whoever goes back because the disk is full needs this lock too. And it does not ask for the locking mode
  // that keeps every lock: two that wait would each hold a part of it for ever.
  try { db.exec(`PRAGMA busy_timeout = ${waitMs}; PRAGMA journal_mode = MEMORY; BEGIN EXCLUSIVE`) } catch (error) {
    db.close()
    if ((error as { code?: string }).code?.startsWith("SQLITE_BUSY")) throw busy
    throw error
  }
  return { release: () => db.close() }
}
