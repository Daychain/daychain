// What a command writes down before it takes the factory apart, so that the next command, or the next start of the machine,
// can finish or undo it. A newer Daychain has to be able to read what an older one wrote.

import { existsSync, readFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import type { Places, ServerCard } from "../contract"
import { flush, writeWhole } from "./files"
import { onComputer } from "./way-back"

export type Journal = {
  v: 1
  /** Also the name of the copy of the databases. */
  id: string
  /** An update goes from one program to another, a restore from one data folder to another. "back" takes back an update that was accepted. */
  what: "update" | "restore" | "back"
  from: string
  to: string
  /** Whether the service should run afterwards. */
  up: boolean
  /** Whether it answered before. Only then is it a fault when it does not answer afterwards. */
  answered: boolean
  /** "before": nothing was exchanged yet. "between": what was there comes back. "after": what was wanted comes, whoever has to finish it. */
  phase: "before" | "between" | "after"
}

const WHAT: Journal["what"][] = ["update", "restore", "back"], PHASE: Journal["phase"][] = ["before", "between", "after"]
const file = (where: Places): string => join(where.admin, "update.json")

export function readJournal(where: Places): Journal | null {
  if (!existsSync(file(where))) return null
  let journal: Partial<Journal> | null = null
  try { journal = JSON.parse(readFileSync(file(where), "utf8")) as Partial<Journal> } catch { /* It is damaged, as when a part is missing. */ }
  if (typeof journal?.v === "number" && journal.v > 1) throw new Error("A newer Daychain began something here and did not finish it. Use that version of the daychain command.")
  if (!journal?.id || !journal.from || !journal.to || !WHAT.includes(journal.what!) || !PHASE.includes(journal.phase!)) {
    throw new Error(`The note about an update or a restore that is not finished is damaged: ${file(where)}. Without it nobody can tell how to end it, so nothing was changed. ${onComputer(where)
      ? `Copy the folder ${where.data} to another place first. Then move the note out of its folder and start Daychain again. If the factory does not come up well, put one of its copies back.`
      : `See how the factory is doing with: sudo daychain server:status. If it runs, remove the note with: sudo rm ${file(where)}. If it does not run, copy ${where.data} to another place before you try anything.`}`)
  }
  return journal as Journal
}
export function writeJournal(where: Places, journal: Journal): Journal {
  writeWhole(file(where), JSON.stringify(journal))
  return journal
}
export function dropJournal(where: Places): void {
  rmSync(file(where), { force: true })
  flush(where.admin)
}

/** The app reads this through the bridge: "being updated" instead of "not running". */
export function showUpdating(where: Places, updating: boolean): void {
  let card: ServerCard
  // One that is damaged is no reason to leave the factory halfway. The setup writes a new one.
  try { card = JSON.parse(readFileSync(where.card, "utf8")) as ServerCard } catch { return }
  if (card.updating !== updating) writeWhole(where.card, JSON.stringify({ ...card, updating }), 0o644)
}
