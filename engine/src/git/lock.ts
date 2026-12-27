// One engine per repository. The record lives in the shared git directory, so
// it also covers linked working trees. SQLite's own file lock makes looking and
// taking over one step: two engines that find the same dead owner cannot both win.

import { Database } from "bun:sqlite"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { Millis } from "../contract"

export type LockHolder = { owner: string; pid: number; since: Millis }

export class LockedError extends Error {
  constructor(readonly holder: LockHolder) {
    super(`Another engine (${holder.owner}, process ${holder.pid}) already works on this repository, since ${new Date(holder.since).toISOString()}.`)
  }
}

export type LockOptions = {
  /** The repository's shared git directory. */
  common: string
  owner: string
  now: () => Millis
  /** Answers which process has this number: its start mark, "gone", or "unknown". */
  inspect?: (pid: number) => string
}

/** The start mark tells a process apart from a later one that got the same number. One that ended and was never collected by its parent is gone. */
export function processStart(pid: number): string {
  try {
    process.kill(pid, 0)
  } catch (error) {
    // "Not permitted" means that it exists and belongs to someone else.
    if ((error as NodeJS.ErrnoException).code === "ESRCH") return "gone"
  }
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8")
    // The program name is in brackets and may contain spaces. The state is field 3 and the start time field 22.
    const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ")
    return fields[0] === "Z" ? "gone" : `${readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim()}/${fields[19]}`
  } catch {}
  const asked = Bun.spawnSync(["/bin/ps", "-o", "stat=,lstart=", "-p", String(pid)], { env: { LC_ALL: "C", TZ: "UTC0" } })
  const [status = "", ...start] = asked.stdout.toString().trim().split(/\s+/)
  return status.startsWith("Z") ? "gone" : start.join(" ") || "unknown"
}

/** Whether the process that wrote down this start mark still runs. Gone only when that is certain: not knowing counts as alive. */
export function stillRuns(pid: number, started: string, inspect: (pid: number) => string = processStart): boolean {
  const now = inspect(pid)
  return now !== "gone" && (now === "unknown" || ["", "unknown", now].includes(started))
}

/** Takes the repository or throws a LockedError that names the holder. */
export function lockRepository(o: LockOptions): { release(): void } {
  const inspect = o.inspect ?? processStart
  const file = join(o.common, "daychain.lock")
  const started = inspect(process.pid)
  const token = crypto.randomUUID()
  const use = <T>(work: (db: Database) => T): T => {
    const db = new Database(file, { create: true })
    try {
      db.run("PRAGMA busy_timeout = 5000")
      return db.transaction(() => {
        db.run("CREATE TABLE IF NOT EXISTS holder (one INTEGER PRIMARY KEY CHECK (one = 1), owner TEXT NOT NULL, pid INTEGER NOT NULL, started TEXT NOT NULL, since INTEGER NOT NULL, token TEXT NOT NULL)")
        return work(db)
      }).immediate()
    } finally {
      db.close()
    }
  }
  use((db) => {
    const held = db.query("SELECT owner, pid, started, since FROM holder").get() as (LockHolder & { started: string }) | null
    if (held && stillRuns(held.pid, held.started, inspect)) throw new LockedError({ owner: held.owner, pid: held.pid, since: held.since })
    db.run("INSERT OR REPLACE INTO holder VALUES (1, ?, ?, ?, ?, ?)", [o.owner, process.pid, started, o.now(), token])
  })
  return {
    release() {
      use((db) => db.run("DELETE FROM holder WHERE token = ?", [token]))
    },
  }
}
