// The service's own log: lines with a time and a level, for reading in the app and for whoever helps. No secret gets into it. Every line goes
// through one place, which takes out what looks like a key and every value that somebody named here.

import type { Database } from "bun:sqlite"
import { hideInText, looksSecret, looksSecretSetting } from "../../engine/src/computer/secrets"
import type { Level, Log, LogLine } from "./parts"
import type { Millis } from "./protocol"

const LEVELS: Level[] = ["error", "warning", "info"]
/** So many lines are kept. */
const KEPT = 50_000
const LONGEST = 4_000
/** A shorter value would take ordinary words out of the lines. */
const LEAST = 8

export type ServiceLog = Log & {
  /** Any text without secrets, for answers that are no lines. */
  clean(text: string): string
}
export type LogOptions = {
  db: Database
  now?: () => Millis
  /** Where a line goes besides the record: the standard output of the service. */
  print?: ((line: LogLine) => void) | undefined
  /** Hides more, for example everything that the vault knows. Looked up for each line. */
  hides?: () => ((text: string) => string) | null
  kept?: number
}

export function openLog({ db, now = Date.now, print, hides, kept = KEPT }: LogOptions): ServiceLog {
  const known = new Set<string>(), hearers = new Set<(line: LogLine) => void>()
  let hide = (text: string): string => text, added = 0
  const insert = db.query("INSERT INTO line(at, level, part, line) VALUES (?, ?, ?, ?)")

  const clean = (text: string): string => {
    let left = text.replace(PRIVATE_KEY, "[hidden]")
    try { left = hides?.()?.(left) ?? left } catch { return "[This line could not be cleaned of secrets, so it is not shown.]" }
    return unnamed(hide(left))
  }

  return {
    clean,
    add(level, part, line) {
      const row = { at: now(), level, part: plain(part, 100), line: plain(clean(line), LONGEST) }
      let id = 0
      // A full disk must not stop the work, and the line is still printed.
      try {
        id = Number(insert.run(row.at, LEVELS.indexOf(level), row.part, row.line).lastInsertRowid)
        if (++added % 1_000 === 1) db.query("DELETE FROM line WHERE id <= (SELECT max(id) FROM line) - ?").run(kept)
      } catch {}
      const whole = { id, ...row }
      print?.(whole)
      for (const hear of [...hearers]) try { hear(whole) } catch {}
    },
    hide(value) {
      const parts = [value, value.trim(), ...value.split(/\r?\n/)].filter(part => part.length >= LEAST && !known.has(part) && !part.startsWith("-----"))
      if (!parts.length) return
      for (const part of parts) known.add(part)
      hide = hideInText([...known])
    },
    read({ level = "info", part, find, after, limit }) {
      const where = ["level <= ?"], values: (string | number)[] = [LEVELS.indexOf(level)]
      if (part !== undefined) { where.push("part = ?"); values.push(part) }
      if (find !== undefined) { where.push("instr(lower(line), lower(?)) > 0"); values.push(find) }
      if (after !== undefined) { where.push("id < ?"); values.push(after) }
      const rows = db.query(`SELECT id, at, level, part, line FROM line WHERE ${where.join(" AND ")} ORDER BY id DESC LIMIT ?`).all(...values, limit + 1) as (Omit<LogLine, "level"> & { level: number })[]
      const items = rows.slice(0, limit).map(row => ({ ...row, level: LEVELS[row.level]! }))
      return { items, next: rows.length > limit ? items.at(-1)!.id : null }
    },
    follow(hear) {
      hearers.add(hear)
      return () => void hearers.delete(hear)
    },
  }
}

const PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g
/** A key by its form, a sign-in in an address, or a value behind a name that says what it is: secrets that nobody named here. */
const unnamed = (text: string): string => text
  .replace(/\b([a-z][a-z0-9+.-]*:\/\/)[^/\s@]+@/gi, "$1[hidden]@")
  .replace(/(authorization\s*[:=]\s*(?:bearer|basic)|\bbearer)\s+[^\s"',;]+/gi, "$1 [hidden]")
  .replace(/((?:password|passwd|passphrase|secret|token|credential|api[_-]?key|access[_-]?key|private[_-]?key)["']?\s*[=:]\s*["']?)([^\s"'&;,}[\]]{4,})/gi, "$1[hidden]")
  .replace(/([?&](?:code|state|signature|sig|key)=)[^\s"'&]+/gi, "$1[hidden]")
  // A commit or a digest is no secret, and without it a line helps nobody.
  .replace(/[A-Za-z0-9+/_=-]{32,}/g, run => (/^[0-9a-f]+$/.test(run) || !looksSecretSetting("", run) ? run : "[hidden]"))
  .split(/(\s+)/).map(word => (looksSecret(word) ? "[hidden]" : word)).join("")
/** One line, and no character in it that steers a terminal. */
const plain = (text: string, most: number): string => {
  const line = text.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "").replace(/\s*[\r\n]+\s*/g, " / ").replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, " ").trim()
  return line.length > most ? `${line.slice(0, most - 1)}…` : line
}
