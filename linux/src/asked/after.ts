// How a request ended whose process was killed. The note of an exchange has been settled by then, so what is in place tells it.

import { nameOf } from "../backup/home"
import type { Places } from "../contract"
import type { Journal } from "../update/journal"
import { goOn } from "../update/hold"
import { versionNow } from "../update/programs"
import { type Ask, changes, type Said } from "./ask"

/** `journal` is the note as it was before `settle`, and `how` what that said. */
export function after(where: Places, ask: Ask, journal: Pick<Journal, "phase"> | null, how: string | null, now: number): Said {
  const version = versionNow(where), { was } = ask, moved = was !== undefined && (version !== was.version || nameOf(where.data) !== was.data)
  const done = changes(ask.word) && (journal ? journal.phase === "after" : moved)
  const says = how ?? (!changes(ask.word) ? "It was ended in the middle. Nothing is half: what was not finished counts for nothing." : !done ? "It was cut off before anything was changed. The factory is as it was."
    : ask.word === "restore" ? `The factory is back at the copy. ${goOn(where)}`
    : ask.word === "back" ? `The factory is back in Daychain ${version}, with its data from before the update. ${goOn(where)}` : `The factory runs Daychain ${version}.`)
  return { v: 1, says, part: null, ended: now, result: done ? (ask.word === "restore" ? { backup: ask.backup } : { from: was?.version ?? null, to: version }) : null, error: done ? null : says }
}
