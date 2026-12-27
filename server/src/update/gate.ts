// What comes before the service opens anything: an exchange that was cut off is finished or undone, and when an update brought a newer program than the one
// that was started, that one takes over. Whoever starts the service knows nothing of either.

import { existsSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { LockedError, lockRepository } from "../../../engine/src/git/lock"
import { after } from "../../../linux/src/asked/after"
import { readAsks, said, writeSaid } from "../../../linux/src/asked/ask"
import { carryOut } from "../../../linux/src/asked/carry-out"
import { finishMove, isHalfMoved } from "../../../linux/src/backup/home"
import { alone, Busy } from "../../../linux/src/commands/lock"
import type { Places } from "../../../linux/src/contract"
import { newer, VERSION } from "../../../linux/src/program/release"
import { settle } from "../../../linux/src/update/exchange"
import { pointsAt } from "../../../linux/src/update/files"
import { handsBy } from "../../../linux/src/update/hands"
import { readJournal } from "../../../linux/src/update/journal"
import { programOf, use, versionNow } from "../../../linux/src/update/programs"
import type { Service } from "../../../linux/src/update/service"
import { still } from "../backup/copy"
import { expandHome, readRaw } from "../config"
import { factoryKey, keyFile } from "../doors/identity"
import { nextChange } from "./change"
import { limits, step } from "./pace"
import { computer, folderOn } from "./places"
import { isWhole, withoutPages } from "./program"

/** Longer than a service needs to put its steps away. */
const GONE_MS = 6 * 60_000

/** Throws a sentence when the service must not start. Does not come back when another program takes over. `words`: what this program was started with. */
export async function gate(home: string, version: string, words: string[], tell: (line: string) => void): Promise<void> {
  const where = computer(home)
  // The link itself is asked for and not where it leads: with the plug pulled in the middle of the move it leads nowhere, and that is when this is needed.
  if (pointsAt(join(where.data, "live")) === null) return
  const half = isHalfMoved(where.data)
  if (!half) finishMove(where.data)
  if (half || readJournal(where) || nextChange(where.data) || leftOnHold(home)) {
    try { await alone(where, async () => { finishMove(where.data); await putRight(home, where, tell) }) } catch (error) {
      if (error instanceof Busy) throw new Error("This factory is being changed over at this moment. It comes back by itself in a minute or two.")
      throw error
    }
  }
  const now = versionNow(where)
  if (!isWhole() || !VERSION.test(now) || !VERSION.test(version) || now === version) return
  if (newer(now, version)) {
    const program = programOf(where, now)
    if (!existsSync(program)) throw new Error(`This factory was changed over to Daychain ${now}, and that program is not in ${where.program} any more. This one is ${version} and must not work with its data. Install Daychain ${now} or a newer one.`)
    process.execve!(program, [program, ...withoutPages(words)], process.env as Record<string, string>)
  }
  // Another way of updating brought this one, for example the app's own. From here on it is the one that counts, and it rewrites the databases for itself
  // as soon as it opens them. So first there is a copy of what the other one left.
  await copyFirst(where, computer(home, chosen(home)), now, version, tell)
  use(where, version)
}

/** A factory that does not start is worse for its owner than an update without a copy, so a disk that is full only gets a line in the log. No older copy goes for it: how many stay is a setting, and only the service reads those. */
async function copyFirst(where: Places, to: Places, from: string, version: string, tell: (line: string) => void): Promise<void> {
  tell(`This is the first start with Daychain ${version}. Before it touches anything, a copy is made of what ${from} left.`)
  try {
    const hands = handsBy(where), end = await alone(where, () => carryOut({ where: to, service: still, hands, handsOf: () => hands, limits, step, key: null, enough: new AbortController().signal, now: Date.now, file: null, say: tell, tell: () => {} }, { v: 1, id: "first-start", word: "backup", at: Date.now() }))
    tell("error" in end ? `There is no copy of before: ${end.error}` : end.says)
  } catch (error) { tell(`There is no copy of before: ${(error as Error).message}`) }
}
/** Where an owner wants the copies. Null: nobody chose a disk, or it is not there now. Then this one lies beside the rest. */
function chosen(home: string): string | null {
  try {
    const { copiesIn } = readRaw(home) as { copiesIn?: unknown }, disk = typeof copiesIn === "string" ? expandHome(copiesIn) : null
    return disk && existsSync(disk) && existsSync(keyFile(home)) ? folderOn(disk, factoryKey(home).key) : null
  } catch { return null }
}
const leftOnHold = (home: string): boolean => { try { return readdirSync(join(home, "holds")).includes("update") } catch { return false } }

async function putRight(home: string, where: Places, tell: (line: string) => void): Promise<void> {
  // A service that was watched by a killed process puts its steps away and ends by itself. Until then the data is not touched.
  await gone(home, tell)
  const journal = readJournal(where), nothing = async (): Promise<void> => {}
  // It is started after this, by itself and only then.
  const service: Service = { start: nothing, stop: nothing, wanted: async () => true, restarts: async () => 0, state: async () => null, guard: nothing }
  const how = await settle({ where, service, hands: handsBy(where), handsOf: version => handsBy(where, [programOf(where, version)]), limits, step })
  if (how) tell(how)
  for (const ask of readAsks(where.data)) if (!said(where.data, ask.id)?.ended) writeSaid(where.data, ask.id, after(where, ask, journal, how, Date.now()))
}

async function gone(home: string, tell: (line: string) => void): Promise<void> {
  if (!existsSync(join(home, "run"))) return
  let told = false
  for (const end = Date.now() + GONE_MS; ; await Bun.sleep(250)) try { return lockRepository({ common: join(home, "run"), owner: "gate", now: Date.now }).release() } catch (error) {
    if (!(error instanceof LockedError)) throw error
    if (Date.now() > end) throw new Error(`The service from before still runs (process ${error.holder.pid}) and does not end. Stop it, and start Daychain again.`)
    if (!told) tell(`Waiting for the service from before to put its steps away (process ${error.holder.pid}).`)
    told = true
  }
}
