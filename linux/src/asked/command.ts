// `daychain server:asked --factory <short>`: what the service of a server cannot do itself, because it has no rights for it. systemd starts it as the
// administrator when a request lies in the factory's folder. Only the six words of ask.ts are done, and each no further than here. Whoever takes over
// a factory from outside can so still not delete its copies, bring a program that is not signed, or have anything else done as administrator.

import { closeSync, existsSync, openSync, writeSync } from "node:fs"
import { join } from "node:path"
import { type Copy, copiesIn, isAhead, tooMany } from "../backup/copies"
import { aloneAfter } from "../commands/lock"
import type { Machine } from "../commands/machine"
import { renewCard } from "../commands/settings"
import type { Places } from "../contract"
import { MOST_BYTES } from "../program/release"
import { settle } from "../update/exchange"
import { remove } from "../update/files"
import { asFactory } from "../update/hands"
import { readJournal } from "../update/journal"
import type { Update } from "../update/run"
import { wayBack } from "../update/way-back"
import { after } from "./after"
import { type Ask, programFile, type Said } from "./ask"
import { carryOut, type Outcome } from "./carry-out"
import { type Side, sideOf } from "./side"

/** From so many days one copy stays, however few the service asks for. */
const LEAST = 3
/** More are never needed, and each takes room that the others then do not have. */
const A_DAY = 12

export type AskedOptions = Omit<Update, "enough"> & { server: Machine; side?: Side; now?: () => number }

/** Gives the exit code. After a 1 systemd starts it once more. */
export async function askedCommand(o: AskedOptions): Promise<0 | 1> {
  const { where, server } = o, side = o.side ?? sideOf(where), now = o.now ?? Date.now
  let code: 0 | 1 = 0
  try {
    for (const done = new Set<string>(); ;) {
      const open = (await side.open()).find(({ ask }) => !done.has(ask.id))
      if (!open) break
      done.add(open.ask.id)
      const said = await answer(open.ask, open.begun)
      await side.say(open.ask.id, said)
      o.say(`${open.ask.word}: ${said.says}`)
    }
  } catch (error) { console.error((error as Error).message); code = 1 }
  // What the service cannot see: the copies and the way back are the administrator's.
  try { const back = wayBack(where); await side.known({ v: 1, backups: where.backups, copies: copiesIn(where), wayBack: back && { version: back.from, at: back.at } }) } catch (error) { console.error((error as Error).message); code = 1 }
  return code

  async function answer(ask: Ask, begun: boolean): Promise<Said> {
    // The process before this one was killed in the middle. It is not done a second time: what was begun is settled, and told.
    if (begun) return await aloneAfter(where, async () => { const journal = readJournal(where), how = await settle({ ...o, step: o.step }); return after(where, ask, journal, how, now()) })
    let last: Promise<unknown> = Promise.resolve()
    const tell = (says: string, part?: number): void => { last = last.then(() => side.say(ask.id, { v: 1, says, part: part ?? null, ended: null, result: null, error: null })).catch(() => {}) }
    tell("The server has begun.")
    await last
    let end: Outcome
    try {
      const refused = tooFar(ask, where, now())
      if (refused) throw new Error(refused)
      end = await aloneAfter(where, async () => {
        const file = ask.word === "update" ? await bring(where, ask.id) : null
        try {
          return await carryOut({ ...o, file, now, tell, enough: new AbortController().signal }, ask.word === "backup" ? { ...ask, keep: Math.max(LEAST, ask.keep ?? LEAST) } : ask)
        } finally { if (file) remove(file) }
      })
      if (!("error" in end) && (ask.word === "update" || ask.word === "back" || ask.word === "restore")) await renewCard(server, where).catch((error: Error) => console.error(error.message))
    } catch (error) { end = { error: (error as Error).message } }
    await last
    return "error" in end ? { v: 1, says: end.error, part: null, ended: now(), result: null, error: end.error, ...(end.went ? { went: end.went } : {}) } : { v: 1, says: end.says, part: 1, ended: now(), result: end.result, error: null }
  }
}

/**
 * Copies are what is left when the factory itself is in wrong hands. So the last ones go only by somebody who signs in to the server, and those of the
 * last days too: otherwise a few new ones, of whatever is there then, would be enough to be rid of all from before. What a mark says of a copy counts for
 * nothing here, because the factory has a hand in it. Only their number and their age do.
 */
function tooFar(ask: Ask, where: Places, now: number): string | null {
  const all = copiesIn(where).map((copy): Copy => ({ ...copy, wrong: null }))
  if (ask.word === "backup") return all.filter(copy => !isAhead(copy, now) && copy.made > now - 24 * 3_600_000).length < A_DAY ? null : `This server has made ${A_DAY} copies within a day, and makes no more until tomorrow.`
  if (ask.word !== "remove" || !all.some(({ id }) => id === ask.backup) || tooMany(all, LEAST, now).includes(ask.backup!)) return null
  return `This server keeps at least ${LEAST} good copies, each of another day, and every one of the last 3 days, whatever the app says. Its administrator can delete this one: sudo rm -r ${join(where.backups, ask.backup!)}`
}

/** Copies the new program out of the factory's folder, as the factory's user reads it. What it is worth is seen afterwards, by its signature. */
async function bring(where: Places, id: string): Promise<string> {
  const file = join(where.admin, "asked.program"), child = Bun.spawn([...asFactory(where), "cat", "--", programFile(where.data, id)], { stdin: "ignore", stdout: "pipe", stderr: "ignore", timeout: 10 * 60_000 })
  if (existsSync(file)) remove(file)
  const out = openSync(file, "wx", 0o600)
  let bytes = 0
  try {
    for await (const part of child.stdout) {
      if ((bytes += part.length) > MOST_BYTES) { child.kill("SIGKILL"); throw new Error("What was fetched is larger than any Daychain.") }
      for (let at = 0; at < part.length;) at += writeSync(out, part, at)
    }
    if (await child.exited) throw new Error("The program that was fetched is not there any more. Try it again.")
    return file
  } catch (error) { remove(file); throw error } finally { closeSync(out) }
}
