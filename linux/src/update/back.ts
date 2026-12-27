// Going back from an update that was accepted, because the new version does not do its work well. The program and the databases of that moment come
// back together. What the factory did since is then not in its record any more, so it waits for an owner, as after a restore.

import type { Look } from "../backup/work"
import type { RestoreOutcome, UpdateOutcome } from "../contract"
import { comesUp, type Exchange, finish, undo } from "./exchange"
import { plainly } from "./files"
import { type Journal, showUpdating, writeJournal } from "./journal"
import { lookWith, type WayBack } from "./way-back"

export type TakenBack = Omit<UpdateOutcome, "shown"> & { signedOut: RestoreOutcome["signedOut"] | null }

/** Nothing may be left over from before, and `back` is what is there now. */
export async function goBack(o: Exchange, back: WayBack): Promise<TakenBack> {
  const { where, service, hands, step } = o, { id, from: to, to: from } = back
  const not = (why: string): TakenBack => ({ result: "not-started", from, to, why, signedOut: null })
  if (!(await hands.do<Look>("look")).saved.includes(id)) return not(`The copy of the data from before the update is not in ${where.data} any more, so there is no way back to ${to}.`)

  const up = await service.wanted()
  let journal: Journal = { v: 1, id, what: "back", from, to, up, answered: false, phase: "before" }, signedOut: TakenBack["signedOut"] = null
  try {
    writeJournal(where, journal)
    await service.guard()
    step("journal")
    showUpdating(where, true)
    await service.stop()
    step("stopped")
    // On the copy, and by the version that it belongs to. It ends codes, and signs out whoever was signed out since.
    ;({ signedOut } = await o.handsOf(to).do<{ signedOut: RestoreOutcome["signedOut"] }>("sign-out", `before-${id}`))
    step("signed out")
    journal = writeJournal(where, { ...journal, phase: "after" })
  } catch (error) {
    await undo(o, journal)
    return not(`${plainly(error)} The factory is as it was, in version ${from}.`)
  }
  step("journal: after")
  await finish(o, journal)
  const but = up ? await comesUp({ ...o, limits: { ...o.limits, steadyMs: 0 } }, state => (state.version !== to ? "another version answers" : !state.holds.includes("restored") ? "it does not stay on hold" : !state.ready ? "it answers, but it cannot read its record" : null)) : null
  return { result: "back", from, to, why: but ? `Version ${to} is in place with its data, but ${but}. See: ${lookWith(where)}` : "", signedOut }
}
