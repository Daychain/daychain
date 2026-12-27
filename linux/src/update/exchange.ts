// The part that an update, its way back and a restore share: whatever was begun is finished or undone, by this command, by the server
// itself when this command dies, or by the next one. One rule covers every interruption: until the new is accepted, the old comes back whole.

import type { AdminState, Places } from "../contract"
import { VERSION } from "../program/release"
import { plainly } from "./files"
import type { Hands } from "./hands"
import { dropJournal, type Journal, readJournal, showUpdating } from "./journal"
import { keepOnly, renewCommand, use, useNone, versionNow } from "./programs"
import type { Service } from "./service"
import { goOn } from "./hold"
import { dropWayBack, isOld, keepWayBack, onComputer, wayBack } from "./way-back"

export type Limits = {
  /** For running steps to finish. */
  drainMs: number
  /** For the service to answer as it should. */
  answerMs: number
  /** It has to stay up this long. */
  steadyMs: number
  /** How long an update is watched after work goes on. */
  watchMs: number
}
export const LIMITS: Limits = { drainMs: 60 * 60_000, answerMs: 5 * 60_000, steadyMs: 10_000, watchMs: 60_000 }

export type Exchange = {
  where: Places
  service: Service
  hands: Hands
  /** The same work done by a program that is here. Only the version that a record belongs to may change it. */
  handsOf(version: string): Hands
  limits: Limits
  /** Told after every step that is done. What stops the command here has to leave something that can be finished or undone. */
  step(name: string): void
}

/** Null when nothing was left. Otherwise a sentence that says how it ended. */
export async function settle(o: Exchange): Promise<string | null> {
  const { where, hands } = o, journal = readJournal(where)
  if (!journal) {
    if (!VERSION.test(versionNow(where))) throw new Error(`There is no program in place for this factory, and no note says why. Nothing was cleaned up. Copy ${where.data} to another place first, and then ${onComputer(where) ? "install Daychain again" : "type: sudo daychain server:install"}`)
    // A command may have been stopped after it crossed out the journal and before it had cleaned up, or somebody removed a damaged one.
    await hands.do("release")
    showUpdating(where, false)
    await tidy(o)
    return null
  }
  if (journal.phase === "after") await finish(o, journal)
  else await undo(o, journal)
  return said(journal, where)
}
function said({ what, phase, from, to }: Journal, where: Places): string {
  const done = phase === "after"
  switch (what) {
    case "update": return done ? `The update to ${to} is finished.` : `The update to ${to} was interrupted. The factory is as it was, in version ${from}.`
    case "back": return done ? `The factory is back in version ${to}. ${goOn(where)}` : `Going back to ${to} was interrupted. The factory is as it was, in version ${from}.`
    case "restore": return done ? "The backup is back in place." : "Putting the backup back was interrupted. The factory is as it was."
  }
}

/** The new stays. Gives a sentence when something smaller did not work: that is no reason to keep the factory on hold. */
export async function finish(o: Exchange, journal: Journal): Promise<string | null> {
  const { where, hands, step } = o, { id, what, from, to } = journal
  let but: string | null = null
  if (what === "update") {
    await renewCommand(where, to).catch(error => { but = `The factory is updated, but the daychain command of this server could not be replaced: ${plainly(error)} The next update does it.` })
    step("command renewed")
    keepWayBack(where, { v: 1, id, from, to, at: Date.now() })
    step("way back kept")
  } else {
    if (what === "back") await swapBack(o, id, to, () => hands.do("hold", "restored"))
    dropWayBack(where)
  }
  await close(o, journal)
  return but
}

/** What was there comes back. It can begin again at any point of itself. */
export async function undo(o: Exchange, journal: Journal): Promise<void> {
  const { service, hands, step } = o, { id, what, phase, from, to } = journal
  if (phase === "between") {
    if (what === "restore") {
      await service.stop()
      step("undo: stopped")
      await hands.do("switch", from)
      step("undo: old one back")
    } else await swapBack(o, id, from)
  }
  if (what === "restore") await hands.do("drop", to)
  await close(o, journal)
}

/** An older program and its databases, together. */
async function swapBack({ where, service, hands, step }: Exchange, id: string, version: string, before?: () => Promise<unknown>): Promise<void> {
  await service.stop()
  step("undo: stopped")
  useNone(where)
  step("undo: no program")
  await before?.()
  await hands.do("put-back", id)
  step("undo: data back")
  use(where, version)
  step("undo: old one back")
}

/** The hold goes, the service is as it was wanted, and the journal is crossed out. */
async function close(o: Exchange, { up }: Journal): Promise<void> {
  const { where, service, hands, step } = o
  await hands.do("release")
  step("released")
  if (up) await service.start()
  else await service.stop()
  step("service as before")
  showUpdating(where, false)
  dropJournal(where)
  step("journal gone")
  // From here on only what nobody needs is taken away. What is left over goes the next time.
  await tidy(o).catch(() => {})
  step("tidied")
}

async function tidy({ where, service, hands }: Exchange): Promise<void> {
  let back = wayBack(where)
  if (!back || (isOld(back) && await service.state())) { back = null; dropWayBack(where) }
  keepOnly(where, [versionNow(where), ...(back ? [back.from] : [])])
  await hands.do("tidy", ...(back ? [back.id] : []))
}

/** What the service says now. One that was only just started gets a moment: taken for a broken one, it would lose the steps that run. */
export async function saysNow({ service, limits }: Exchange): Promise<AdminState | null> {
  for (const end = Date.now() + Math.min(limits.answerMs, 60_000); ; await Bun.sleep(100)) {
    const state = await service.state()
    if (state || Date.now() > end) return state
  }
}
export const NO_ANSWER = "The factory runs, but it does not answer. Steps that run now are ended."

/** With the waits of the service file in between, that is a minute. Nothing gets better by waiting longer. */
const FALLS = 5

/** Null once it answers, does what `fault` asks for, and stays up. Otherwise what is wrong. */
export async function comesUp({ service, limits }: Exchange, fault: (state: AdminState) => string | null): Promise<string | null> {
  const end = Date.now() + limits.answerMs
  let since = 0, falls = 0, restarts = await service.restarts(), last = "it did not answer"
  while (Date.now() < end) {
    const now = await service.restarts(), state = await service.state(), wrong = state ? fault(state) : "it did not answer"
    if (now !== restarts) {
      restarts = now
      since = 0
      last = "it stopped and was started again"
      if (++falls === FALLS) return "it stops again and again"
    }
    else if (wrong) { since = 0; if (state) last = wrong }
    else { since ||= Date.now(); if (Date.now() - since >= limits.steadyMs) return null }
    await Bun.sleep(100)
  }
  return last
}
