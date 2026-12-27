// Does what was asked, on a server and on a computer. All of it is there already for the commands of a server. This puts it together for somebody who
// presses a button: after a copy is made it is opened, and the ones that are too many go.

import { basename, join } from "node:path"
import { COPY, copiesIn, folderOf, neverWhole, NoRoom, openCopy, removeCopy, tooMany } from "../backup/copies"
import { leftOut } from "../backup/manifest"
import { backup, mb } from "../backup/run"
import { restore, WentBack } from "../restore/run"
import { goBack } from "../update/back"
import { settle } from "../update/exchange"
import { goOn } from "../update/hold"
import { versionNow } from "../update/programs"
import { type Update, update } from "../update/run"
import { NO_WAY_BACK, wayBack } from "../update/way-back"
import type { Ask } from "./ask"

export type CarryOut = Update & {
  now(): number
  /** The program of an update, as a file that nobody else can change any more. */
  file: string | null
  tell(says: string, part?: number): void
}
export type Outcome = { says: string; result: Record<string, unknown> } | { error: string; went?: "back" }

export async function carryOut(o: CarryOut, ask: Ask): Promise<Outcome> {
  const { where, tell, now } = o, before = await settle(o)
  if (before) o.say(before)
  // The version that would work with the copy opens it. A server's own command may be newer than one of its factories.
  const open = (id: string) => openCopy({ where, now, hands: o.handsOf(versionNow(where)) }, id)
  switch (ask.word) {
    case "backup": {
      // Without a number nothing goes, not even what is damaged.
      const { keep } = ask, clear = (ids: string[]): string[] => { for (const id of ids) removeCopy(where.backups, id); return ids }
      if (keep !== undefined) clear(neverWhole(copiesIn(where)))
      tell("The copy is being made. Work goes on.", 0.1)
      const { folder, bytes, made, version, left } = await backup(o), id = basename(folder)
      tell("The copy is there. Now it is opened, to see that it is whole.", 0.6)
      let keys = "none", opened = true
      try { ({ keys } = await open(id)) } catch (error) {
        if (!(error instanceof NoRoom)) { if (keep !== undefined) clear(tooMany(copiesIn(where), keep, now())); throw error }
        opened = false
      }
      const removed = keep === undefined ? [] : clear(tooMany(copiesIn(where), keep, now()))
      return { says: [`The copy is made${opened ? ` and was opened${left.length ? "" : ": it is whole"}` : ". There was no room on the disk to open it, so nobody knows yet whether it is whole"}. ${mb(bytes)}.`, leftOut(left)].filter(Boolean).join(" "), result: { backup: id, folder, bytes, made, version, opened, keys, left, removed } }
    }
    case "open": {
      const id = named(ask)
      tell("The copy is put together beside the factory and opened. Work goes on.", 0.2)
      const { keys, ours } = await open(id), { left = [] } = copiesIn(where).find(copy => copy.id === id) ?? {}
      return { says: [ours ? "The copy is whole: every file is as it was written, and everything in it opens." : "Everything in the copy opens, and every file is as its list says. Nobody can tell who wrote that list: this machine did not, or it was made before lists were closed.", leftOut(left)].filter(Boolean).join(" "), result: { backup: id, opened: true, keys, ours, left } }
    }
    case "remove": {
      const id = named(ask)
      removeCopy(where.backups, id)
      return { says: "The copy is gone.", result: { removed: true } }
    }
    case "restore": {
      const id = named(ask)
      tell("The copy takes the place of the data. The factory does not answer meanwhile.", 0.3)
      try {
        const { data, keptBefore, madeAt, signedOut, keysLost, brought, but } = await restore(o, folderOf(where.backups, id))
        return { says: [`The factory is back at the copy. ${goOn(where)}`, keptBefore && `The data of before is in ${join(where.data, keptBefore)}, and stays there until somebody deletes it.`, but && `But ${but}.`].filter(Boolean).join(" "), result: { backup: id, made: madeAt, data, keptBefore, signedOut, keysLost, brought } }
      } catch (error) { return { error: (error as Error).message, ...(error instanceof WentBack ? { went: "back" as const } : {}) } }
    }
    case "update": {
      tell(`Daychain ${ask.version} takes the place of this version. The factory does not answer meanwhile.`, 0.5)
      const { result, from, to, why } = await update(o, o.file!)
      if (result === "updated" || result === "nothing-to-do") return { says: [`The factory runs Daychain ${to}.`, why].filter(Boolean).join(" "), result: { from, to } }
      return { error: why, ...(result === "went-back" ? { went: "back" as const } : {}) }
    }
    case "back": {
      const back = wayBack(where)
      if (!back) return { error: NO_WAY_BACK }
      tell(`The factory goes back to Daychain ${back.from}. It does not answer meanwhile.`, 0.3)
      const { result, from, to, why, signedOut } = await goBack(o, back)
      return result === "back" ? { says: [`The factory is back in Daychain ${to}, with its data from before the update. ${goOn(where)}`, why].filter(Boolean).join(" "), result: { from, to, signedOut } } : { error: why }
    }
  }
}
const named = ({ backup }: Ask): string => (backup !== undefined && COPY.test(backup) ? backup : fail("Nobody said which copy."))
const fail = (why: string): never => { throw new Error(why) }
