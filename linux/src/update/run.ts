// An update with a way back.

import { existsSync, statfsSync, statSync } from "node:fs"
import { dirname } from "node:path"
import { mb } from "../backup/run"
import type { Look } from "../backup/work"
import { shortOf } from "../backup/manifest"
import type { UpdateOutcome } from "../contract"
import { newer, thisSystem, VERSION } from "../program/release"
import { comesUp, type Exchange, finish, NO_ANSWER, saysNow, undo } from "./exchange"
import { plainly, remove } from "./files"
import { type Journal, showUpdating, writeJournal } from "./journal"
import { place, programOf, use, versionNow, versionOf } from "./programs"
import { goBackWith, lookWith, wayBack } from "./way-back"

export type Update = Exchange & {
  /** Daychain's public key, or null when this program has none. */
  key: string | null
  system?: string
  say(text: string): void
  /** The person at the terminal does not want to wait any longer. */
  enough: AbortSignal
}

const SPARE = 256 * 1024 * 1024

/** Nothing may be left over from before: the caller has settled it. */
export async function update(o: Update, file: string): Promise<Omit<UpdateOutcome, "shown">> {
  const { where, service, hands, step, limits } = o, from = versionNow(where)
  const not = (why: string, to = from) => ({ result: "not-started" as const, from, to, why })

  // ── What can be found out without touching the running factory ──
  if (!o.key) return not("This Daychain was built without the public key that releases are signed with, so it cannot tell a real update from a false one and takes none. Install a released Daychain first.")
  if (!existsSync(file) || !statSync(file).isFile()) return not(`There is no file ${file}.`)
  const look = await hands.do<Look>("look"), size = statSync(file).size, there = statfsSync(where.program), free = there.bavail * there.bsize
  // The copy, what the new version writes while it changes them, and the same again as reserve.
  const needed = look.databases * 3 + SPARE
  if (look.free < needed) return not(`There is not enough disk space to keep the way back: ${mb(needed)} is needed for the factory's data, and ${mb(look.free)} is free.`)
  if (free < size * 2 + SPARE) return not(`There is not enough disk space for the new program: ${mb(size * 2 + SPARE)} is needed, and ${mb(free)} is free.`)
  let to: string
  try {
    to = place(where, file, o.key, release => {
      if (release.system !== (o.system ?? thisSystem)) throw new Error(`This file is for ${release.system}, and this server is ${o.system ?? thisSystem}. Download the one for this server.`)
      if (release.version !== from && !newer(release.version, from)) throw new Error(`This file is Daychain ${release.version}, which is older than ${from} here. An older version cannot read what a newer one has written.${wayBack(where) ? ` To go back to the version from before the last update, with its data: ${goBackWith(shortOf(where))}` : ""}`)
      if (release.version === from) throw new Same()
    }).version
  } catch (error) { return error instanceof Same ? { result: "nothing-to-do", from, to: from, why: `This factory runs Daychain ${from} already.` } : not(plainly(error)) }
  const program = programOf(where, to)
  try {
    const said = await versionOf(where, program)
    if (said !== to) throw new Error(`The new program says it is ${said}, but it was signed as ${to}.`)
  } catch (error) {
    remove(dirname(program))
    return not(plainly(error), to)
  }

  // ── From here on something may have to be undone ──
  const up = await service.wanted(), before = up ? await saysNow(o) : null
  if (up && !before) o.say(NO_ANSWER)
  let journal: Journal = { v: 1, id: crypto.randomUUID().slice(0, 8), what: "update", from, to, up, answered: before !== null, phase: "before" }
  const exchanged = async (): Promise<string | null> => {
    await hands.do("hold")
    step("on hold")
    if (before) {
      const why = await drained(o)
      if (why) return why
      step("steps finished")
    }
    o.enough.addEventListener("abort", () => o.say(CANNOT_STOP), { once: true })
    // Not earlier: while steps finish, the app still reaches the factory.
    showUpdating(where, true)
    await service.stop()
    step("stopped")
    await hands.do("save", journal.id)
    step("saved")
    journal = writeJournal(where, { ...journal, phase: "between" })
    step("journal: between")
    use(where, to)
    step("new program")
    o.say(`Starting ${to}, still on hold.`)
    await service.start()
    step("started")
    const fault = await comesUp(o, state =>
      state.version !== to ? other(state.version)
      : before && state.key !== before.key ? "it is not the same factory any more"
      : !state.ready ? "it answers, but it cannot read its record"
      : !state.holds.includes("update") ? "it does not keep the hold that protects your work"
      : null)
    if (fault) return `${to} did not come up well: ${fault}.`
    step("came up")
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
    o.say(`Going back to ${from}: ${why}`)
    const { phase } = journal
    await undo(o, journal)
    const late = up && before ? await comesUp({ ...o, limits: { ...limits, steadyMs: 0 } }, state => (state.version === from ? null : other(state.version))) : null
    return { result: phase === "before" ? "not-started" : "went-back", from, to, why: late ? `${why} The old version is back in place, but ${late}. See: ${lookWith(where)}` : why! }
  }
  step("journal: after")
  const but = await finish(o, journal), fell = up ? await falls(o) : false
  return { result: "updated", from, to, why: [but, fell && `It stopped by itself when work went on. To go back to ${from}: ${goBackWith(shortOf(where))}`].filter(Boolean).join(" ") }
}
export const CANNOT_STOP = "This has to be finished now, or the factory would be left halfway. It takes about a minute."

/** On hold a new version does little. Whether it can work shows only afterwards. */
async function falls({ service, limits, say, enough }: Update): Promise<boolean> {
  const before = await service.restarts()
  if (!enough.aborted) say("Work goes on. Watching for a minute whether it keeps running. Ctrl+C ends only the watching.")
  for (const end = Date.now() + limits.watchMs; !enough.aborted && Date.now() < end; await Bun.sleep(100)) if (await service.restarts() > before) return true
  return false
}

class Same extends Error {}
/** The service is not trusted with the administrator's screen. */
const other = (version: string): string => (VERSION.test(version) ? `version ${version} answers` : "another version answers")

/** Waits until the engine says that it is on hold and that nothing runs, both in one answer: then nothing can begin any more. */
async function drained({ service, limits, say, enough }: Update): Promise<string | null> {
  const end = Date.now() + limits.drainMs, known = Date.now() + Math.min(limits.answerMs, 60_000)
  let silent = 0, told = 0
  while (!enough.aborted) {
    const state = await service.state()
    if (!state) {
      // It answered a moment ago. When it stays away, it is broken: the hold is on, and stopping it is the next step anyway.
      silent ||= Date.now()
      if (Date.now() - silent > Math.min(limits.answerMs, 60_000)) return null
    } else {
      silent = 0
      const held = state.holds.includes("update")
      if (held && state.working === 0) return null
      if (!held && Date.now() > known) return "The factory did not go on hold, so its running steps cannot finish in peace. Nothing was changed and work goes on."
      if (held && state.working !== told) say(`Waiting for ${(told = state.working) === 1 ? "one running step" : `${told} running steps`} to finish. Nothing new starts.`)
    }
    if (Date.now() > end) return `A running step took longer than ${Math.round(limits.drainMs / 60_000)} minutes. Nothing was changed and work goes on. Try again later.`
    await Bun.sleep(100)
  }
  return "Stopped by you while steps were finishing. Nothing was changed and work goes on."
}
