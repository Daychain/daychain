// Newer versions of the program, and the way back from one, as an owner sees them.

import type { Handlers } from "../../../api/contract"
import { whoOf } from "../../../api/src/jobs"
import { dropAsk, programFile } from "../../../linux/src/asked/ask"
import { mb } from "../../../linux/src/backup/run"
import { type Newest, olderThan } from "../../../linux/src/program/newest"
import { newer, thisSystem } from "../../../linux/src/program/release"
import { RELEASE_KEY } from "../../../linux/src/program/release-key"
import { NO_WAY_BACK } from "../../../linux/src/update/way-back"
import { since } from "../backup/since"
import { no } from "../no"
import type { Copies } from "./copies"
import type { Frame, Part } from "./frame"
import { fetchProgram, newestAt } from "./newest"
import { ownOf } from "./own"
import { computer, prepare } from "./places"

const NO_ADDRESS = "Nobody gave this factory an address for newer versions, so it looks for none. An owner gives it one with: daychain factory:change-settings --updates-from <address>"
const NO_KEY = "This Daychain was built without the public key that releases are signed with. It cannot tell a real update from a false one, so it takes none."
const WEEK = 7 * 24 * 3_600_000
/** The list is signed again with every release, and in between as well. After so long somebody may be keeping an old one in its place. */
const STALE = 6 * WEEK

export function versionsOf(f: Frame, copy: Copies["copy"]): Part {
  const { o, machine, when, possible, cannotLeave, ask, job, trial } = f, { home, version, settings } = o, { data } = machine

  async function look(): Promise<Newest> {
    const address = settings.now().updatesFrom ?? no("not-now", NO_ADDRESS), key = RELEASE_KEY ?? no("not-now", NO_KEY)
    const newest = await newestAt(address, key, thisSystem, left("The list of versions")).catch((error: Error) => no("outside-silent", error.message))
    // An old list is signed as well as a new one. Whoever can write at that address could keep one in place, and nobody would hear of what was repaired since.
    const seen = olderThan(data, newest)
    return seen ? no("refused", `The list at that address names Daychain ${newest.version} as the newest, and it has named ${seen} before. So it is an old list, and it is not used. Ask whoever looks after that address.`) : newest
  }
  const left = (why: string) => ({ host, bytes }: { host: string; bytes: number }): void => o.outside.add({ project: null, host, why, allowedBy: "updatesFrom", bytes })
  const stale = ({ made }: Newest): string | null => { const old = o.now() - made; return old < STALE ? null : `The list of versions was signed on ${when(made)}, which is ${Math.floor(old / WEEK)} weeks ago. There may be a newer version that it does not name.` }
  /** The one that was asked for, when it can be had and is newer. */
  async function wanted(asked: string): Promise<Newest> {
    const newest = await look()
    if (!newer(asked, version)) return no("settled", asked === version ? `This factory runs Daychain ${version} already.` : `Daychain ${asked} is older than ${version}, which runs here. An older version is not put over a newer one. To go back after an update, use updates.go_back.`, { now: { version } })
    if (newest.version !== asked) return no("changed", `The list of versions names ${newest.version} as the newest, and not ${asked}.`, { at: "version", now: { version: newest.version } })
    return newest
  }

  const handlers: Handlers = {
    "updates.check": {
      async run() {
        const newest = await look(), there = newer(newest.version, version)
        return { have: version, newest: there ? newest.version : version, notes: [there ? newest.notes : "This is the newest version.", stale(newest)].filter(Boolean).join(" "), safe: true, listed: newest.made }
      },
    },
    "updates.install": {
      async run({ version: asked }, { caller }) {
        const why = possible("update") ?? cannotLeave()
        if (why) no("not-now", why)
        const newest = await wanted(asked), other = f.doing()
        // Somebody else may have begun while the list was read.
        if (other) no("not-now", `${other} Wait until that is done.`)
        return job("updates.install", caller, `The change to Daychain ${asked} is being prepared.`, async (work, made) => {
          const given = ask("update", { version: asked }), file = programFile(data, given.id)
          try {
            if (machine.kind === "computer") prepare(home, computer(home, ownOf(given).copies), version)
            work.say(`Daychain ${asked} is being fetched.`, 0)
            let shown = 0
            await fetchProgram(settings.now().updatesFrom!, newest, { key: RELEASE_KEY!, file, signal: AbortSignal.any([work.signal, f.ending]), left: left("A newer version"), far(part) { if (part - shown < 0.02) return; shown = part; work.say(`Daychain ${asked} is being fetched.`, part * 0.3) } }).catch((error: Error) => { if (work.signal.aborted || f.ending.aborted) throw error; return no("refused", error.message) })
            work.say("The program is there and was signed by Daychain. Before anything changes, the factory makes a copy of itself.", 0.3)
            await copy(work, 0.3, 0.7)
            return await f.exchange(work, given, made(), whoOf(caller))
          } catch (error) { dropAsk(data, given.id); throw error }
        })
      },
      async would({ version: asked }) {
        const why = possible("update") ?? cannotLeave()
        if (why) return trial([], why)
        const newest = await wanted(asked), { bytes, notes } = newest, { host } = new URL(settings.now().updatesFrom!), old = stale(newest)
        return trial([
          `Fetches Daychain ${asked} from ${host} (${mb(bytes)}), and uses it only when it was signed by Daychain.`, ...(notes ? [`What changes, in the words of the release: ${notes}`] : []), ...(old ? [old] : []),
          "Makes a copy of the whole factory first.", "Waits until no agent is in the middle of a step, at most for an hour. After that the factory does not answer for a minute or two.",
          "When the new version does not start or cannot read everything, this one comes back by itself, with everything as it was. For a week you can also go back by hand.",
        ], null)
      },
    },
    "updates.go_back": {
      async run(_, { caller }) {
        const why = possible("back") ?? cannotLeave()
        if (why) no("not-now", why)
        return job("updates.go_back", caller, "Going back to the version before is being prepared.", async (work, made) => {
          const given = ask("back", {})
          try { await copy(work, 0, 0.6); return await f.exchange(work, given, made(), whoOf(caller)) } catch (error) { dropAsk(data, given.id); throw error }
        })
      },
      async would() {
        const why = possible("back") ?? cannotLeave(), back = machine.wayBack()
        if (why || !back) return trial([], why ?? NO_WAY_BACK)
        const lost = since(back.at, o.records)
        // Only the databases of before come back. The repositories stay where they are.
        return trial([`The factory runs Daychain ${back.version} again, with its data from just before the update.`, `Everything since ${when(back.at)} is set aside${lost ? `: ${lost}` : "."} What agents have pushed or merged stays in the repositories.`, "A copy of the present state is made first, so nothing of it is gone for good.", machine.goOn], null)
      },
    },
  }
  return { handlers }
}
