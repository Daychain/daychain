// Putting a backup back: the new data is built beside the present data while the factory goes on, and then they change places in one step.

import { existsSync, statSync } from "node:fs"
import type { Look } from "../backup/work"
import { notHere } from "../backup/copies"
import { bytesOf, isOurs, type Manifest, readFiles, readManifest } from "../backup/manifest"
import { mb } from "../backup/run"
import type { Places, RestoreOutcome } from "../contract"
import { comesUp, type Exchange, finish, NO_ANSWER, saysNow, settle, undo } from "../update/exchange"
import { plainly } from "../update/files"
import { type Journal, showUpdating, writeJournal } from "../update/journal"
import { versionNow } from "../update/programs"
import { CANNOT_STOP } from "../update/run"

export type Restore = Exchange & { say(text: string): void; /** The person at the terminal does not want to go on. */ enough: AbortSignal }
export type Restored = Omit<RestoreOutcome, "shown" | "missing"> & { /** What is wrong although the backup is in place. */ but: string | null; /** Projects that lay in a folder of a person that is not here any more. */ brought: string[] }

/** It was begun, and everything is as it was before. */
export class WentBack extends Error {}

const STOPPED = "Stopped by you. Nothing was changed."
const DATA = /^data-\d{1,6}$/
const SPARE = 256 * 1024 * 1024
const line = (value: object): Uint8Array => Buffer.from(`${JSON.stringify(value)}\n`)

export async function restore(o: Restore, folder: string): Promise<Restored> {
  const { where, service, hands, step, limits, enough } = o, list = readManifest(folder), version = versionNow(where), not = notHere(list, where)
  if (not) throw new Error(not)
  const look = await hands.do<Look>("look")
  if (!look.live || !DATA.test(look.live)) throw new Error(`The data folder of this factory is not there any more. Put it in place with sudo daychain server:install, and then the backup.`)
  const needed = bytesOf(list) * 1.5 + SPARE
  if (look.free < needed) throw new Error(`There is not enough disk space to put the backup beside the present data: ${mb(needed)} is needed, and ${mb(look.free)} is free.`)

  // Until the journal names it, it is a leftover that the next command takes away.
  o.say("Checking the backup and building the data. The factory goes on meanwhile.")
  const { name, keysLost, brought } = await hands.build(async send => {
    const go = async (bytes: Uint8Array) => { if (enough.aborted) throw new Error(STOPPED); await send(bytes) }
    await readFiles(folder, list, async (file, bytes) => { await go(line({ name: file, bytes })); return go })
    await go(line({ end: true }))
  })
  if (!DATA.test(name)) throw new Error("The new data folder has no usable name.")
  const up = await service.wanted(), before = up ? await saysNow(o) : null
  if (enough.aborted) { await settle(o); throw new Error(STOPPED) }
  enough.addEventListener("abort", () => o.say(CANNOT_STOP), { once: true })
  if (up && !before) o.say(NO_ANSWER)
  let journal: Journal = { v: 1, id: name, what: "restore", from: look.live, to: name, up, answered: before !== null, phase: "between" }
  let signedOut: RestoreOutcome["signedOut"] = "everyone", but: string | null = null
  const exchanged = async (): Promise<string | null> => {
    await hands.do("name", name)
    step("named")
    showUpdating(where, true)
    await service.stop()
    step("stopped")
    ;({ signedOut } = await o.handsOf(version).do<{ signedOut: RestoreOutcome["signedOut"] }>("sign-out", name))
    step("signed out")
    await hands.do("switch", name)
    step("switched")
    if (up) {
      o.say("Starting the factory, on hold.")
      await service.start()
      step("started")
      but = await comesUp({ ...o, limits: { ...limits, steadyMs: 0 } }, state => (!state.holds.includes("restored") ? "it does not stay on hold after a restore" : !state.ready ? "it answers, but it cannot read its record" : null))
      // One that did not answer before is perhaps the reason to put a backup back. But it may never work on without a person.
      if (but && (before || (await service.state())?.holds.includes("restored") === false)) return `The factory did not come up well with the backup: ${but}.`
      step("came up")
    }
    journal = writeJournal(where, { ...journal, phase: "after" })
    return null
  }
  let why: string | null
  try {
    writeJournal(where, journal)
    await service.guard()
    step("journal")
    why = await exchanged()
  } catch (error) { why = plainly(error) }
  if (journal.phase !== "after") {
    await undo(o, journal)
    throw new WentBack(`${why} The factory is as it was before.`)
  }
  step("journal: after")
  await finish(o, journal)
  return { data: name, keptBefore: look.live, madeAt: list.made, signedOut, keysLost: closed(where, folder, list, keysLost), brought, but }
}

/**
 * Whether the keys in the copy are closed here. The data's side tries the key that lies beside the vault. A key that systemd gives cannot be had there,
 * so then only a copy that this server wrote since it made that key is sure to open.
 */
function closed(where: Places, folder: string, list: Manifest, tried: boolean): boolean {
  if (!existsSync(where.vaultKey)) return tried
  return "vault/vault.sealed" in list.files && !(isOurs(where, folder) && list.made >= statSync(where.vaultKey).mtimeMs)
}
