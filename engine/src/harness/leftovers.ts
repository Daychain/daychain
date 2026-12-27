// Model programs outlive an engine that is killed, and would go on spending.
// Every session therefore notes in its private folder who started it and which
// process it is, so that the next engine can end exactly those.

import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { processStart } from "../git/lock.ts"

type Process = { pid: number; started: string }
type Note = { engine: Process; program: Process | null }

const file = "session.json"
const processOf = (pid: number): Process => ({ pid, started: processStart(pid) })
/** Only a process that is certainly the same one. A number alone may belong to somebody else by now. */
const same = ({ pid, started }: Process) => started !== "gone" && started !== "unknown" && processStart(pid) === started
/** Not knowing counts as alive. */
const gone = ({ pid, started }: Process) => { const now = processStart(pid); return now === "gone" || (now !== "unknown" && started !== "unknown" && now !== started) }

export function noteSession(dir: string, program: number | null): void {
  writeFileSync(join(dir, file), JSON.stringify({ engine: processOf(process.pid), program: program === null ? null : processOf(program) } satisfies Note))
}

/** Ends what engines that no longer exist left running, and removes its private folders. */
export function endLeftovers(scratch: string, prefix: string): void {
  mkdirSync(scratch, { recursive: true })
  for (const name of readdirSync(scratch).filter((name) => name.startsWith(prefix))) {
    const dir = join(scratch, name)
    let note: Note
    try {
      note = JSON.parse(readFileSync(join(dir, file), "utf8"))
    } catch {
      // Another engine may be making it right now.
      continue
    }
    if (!gone(note.engine)) continue
    if (note.program !== null && same(note.program)) {
      try {
        process.kill(-note.program.pid, "SIGKILL")
      } catch {
        // It ended in the meantime.
      }
    }
    rmSync(dir, { recursive: true, force: true })
  }
}
