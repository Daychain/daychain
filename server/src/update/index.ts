// Copies of the factory, newer versions of the program, and the way back from both. What is done is done by linux/src, for a server and for a computer
// alike. Here is how it runs as long work, one thing at a time, and how the service leaves its place without leaving anything half done. What an owner
// sees of it is in copies.ts and versions.ts.

import { basename } from "node:path"
import type { Handlers } from "../../../api/contract"
import type { Stayed } from "../../../api/src/jobs"
import { dropAsk, readAsks, type Said } from "../../../linux/src/asked/ask"
import { nameOf } from "../../../linux/src/backup/home"
import { No, no } from "../no"
import type { Millis } from "../protocol"
import { copiesOf, withKeys } from "./copies"
import type { Frame, KeepingOptions, Made, Work } from "./frame"
import { clearHalf, computerHere, heard, type Machine, serverHere } from "./machine"
import { type OwnPart, ownOf } from "./own"
import { DRAIN_MS, ROUND_MS } from "./pace"
import { computer, prepare } from "./places"
import { versionsOf } from "./versions"

export type { KeepingOptions } from "./frame"
export type Keeping = {
  handlers: Handlers
  /** Long work of before the start, for the list that api/ keeps. */
  stayed: Stayed[]
  machine: Machine
  begin(): void
  /** The keys of the vault may open now, or not any more. */
  keysChanged(): Promise<void>
  close(): Promise<void>
}

const AWAY = "The factory changes over at this moment. It answers again in a minute or two."
const QUIET = "Waiting until no agent is in the middle of a step. Nothing new starts meanwhile."

export function openKeeping(o: KeepingOptions): Keeping {
  const { home, version, settings, log, now } = o
  const machine = basename(home) === "live" && settings.now().admin !== null ? serverHere(home, version) : computerHere({ home, version, key: o.key, copies: () => settings.now().copiesIn })
  const { data } = machine, ending = new AbortController()
  /** One at a time: two of them would wait for each other, or for the same disk. */
  let at: string | null = null, leaving = false, timer: ReturnType<typeof setInterval> | null = null, last: Promise<unknown> = Promise.resolve()
  const when = (time: Millis): string => new Intl.DateTimeFormat("en-GB", { timeZone: settings.now().zone, weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(time)

  const possible: Frame["possible"] = word => (at ? `${at} Wait until that is done.` : machine.cannot(word))
  const ask: Frame["ask"] = (word, more, own = {}) => ({ v: 1, id: `${word}-${crypto.randomUUID().slice(0, 8)}`, word, at: now(), ...more, own: { job: null, who: "service", copies: settings.now().copiesIn && machine.kind === "computer" ? machine.into() : null, before: null, ...own } satisfies OwnPart })
  const outcome = (said: Said): Said => (said.error === null ? said : no("refused", said.error))

  /** Runs `work` as a job of the one who asked. Nothing else of this kind begins until it has ended. */
  const job: Frame["job"] = (name, by, what, work) => {
    at = what
    const done = Promise.withResolvers<void>()
    last = done.promise
    const made: Made = o.jobs.start(name, { project: null, by, says: what }, async doing => {
      await null
      try { const { says, result } = await work(doing, () => made); doing.say(says, 1); return result } catch (error) {
        if (ending.signal.aborted && !doing.signal.aborted) throw new No("not-now", "The service was stopped while this ran, so it did not come to an end. Nothing is half: do it again.")
        throw error
      } finally { at = null; done.resolve() }
    })
    return { data: made, job: made.id }
  }
  const aside: Frame["aside"] = async (work, given, from = 0, to = 1) => outcome(await machine.aside(given, AbortSignal.any([work.signal, ending.signal]), ({ says, part }) => work.say(says, part === null ? null : from + part * (to - from))))

  // ── Leaving the place to somebody who exchanges the program or the data ──

  /** Does not come back when it works: the end is told after the next start. */
  const exchange: Frame["exchange"] = async (work, given, made, who) => {
    const calls = o.calls(), signal = AbortSignal.any([work.signal, ending.signal]), end = now() + DRAIN_MS
    const stopped = new Promise<never>((_, fail) => { signal.addEventListener("abort", () => fail(signal.reason as Error), { once: true }); if (signal.aborted) fail(signal.reason as Error) })
    stopped.catch(() => {})
    const late = Promise.withResolvers<never>(), clock = setTimeout(() => late.reject(new No("not-now", "Agents were still at work after an hour, so nothing was changed. Try it again when less goes on, or pause the work first.")), DRAIN_MS)
    late.promise.catch(() => {})
    try {
      work.say(QUIET, 0.7)
      await Promise.race([o.engines.quiet(), stopped, late.promise])
      // A yes that is being carried out, a project that is being made: they end first, and from here on nothing new begins.
      for (;;) {
        calls?.pause(AWAY)
        const busy = calls?.busy(made.id) ?? { calls: 0, jobs: 0 }
        if (!busy.jobs && !busy.calls) break
        // Long work may take calls of its own to end, so only short ones are kept out while it runs.
        if (busy.jobs) { calls?.pause(null); work.say("Waiting until other long work is done.", 0.7) }
        if (now() > end) throw new No("not-now", "Other work did not end within an hour, so nothing was changed. The list of jobs shows what runs.")
        await Promise.race([Bun.sleep(200), stopped])
      }
      signal.throwIfAborted()
      const own: OwnPart = { ...ownOf(given), job: { ...made, says: "The factory changes over." }, who, before: { ...o.state(), ready: true, working: 0 } }
      if (machine.kind === "computer") prepare(home, computer(home, own.copies), version)
      work.stays()
      work.say(machine.kind === "computer" ? "The service hands over its place. It answers again in a minute or two." : "The server exchanges it. The factory answers again in a minute or two.", 0.8)
      machine.hand({ ...given, own, was: { version, data: nameOf(data) } })
      if (machine.kind === "computer") { leaving = true; o.leave!(); return await new Promise<never>(() => {}) }
      return outcome(await follow(given.id, work))
    } catch (error) {
      calls?.pause(null)
      o.engines.release()
      throw error
    } finally { clearTimeout(clock) }
  }
  /** To the end of what somebody else does. The service may be stopped meanwhile, and the next one goes on here. */
  async function follow(id: string, work: Pick<Work, "say">): Promise<Said> {
    // When this service is stopped meanwhile, that is no end of it. The next one tells how it went.
    const said = await heard(data, id, ending.signal, ({ says, part }) => work.say(says, part)).catch((error: Error) => { if (ending.signal.aborted) return new Promise<never>(() => {}); throw error })
    dropAsk(data, id)
    log.add(said.error === null ? "info" : "warning", "service", said.says)
    return said
  }
  const cannotLeave = (): string | null => (machine.kind === "computer" && !o.leave ? "This service was not started in a way that lets it be exchanged." : null)

  const frame: Frame = {
    o, machine, ending: ending.signal, when, possible, cannotLeave, ask, job, aside, exchange, doing: () => at,
    async during(what, work) { at = what; try { return await work() } finally { at = null } },
    trial: (would, why) => ({ would, possible: why === null, costs: null, files: [], ...(why === null ? {} : { why }) }),
  }
  const copies = copiesOf(frame), versions = versionsOf(frame, copies.copy)

  // What lies there from before this start: its end is told to whoever asked.
  machine.clear()
  clearHalf(data)
  machine.look()
  const stayed = readAsks(data).flatMap((ask): Stayed[] => {
    const { job, who } = ownOf(ask)
    if (!job) return []
    return [{ job, who, work: async job => {
      job.stays()
      at = "The factory still changes over."
      try {
        let says = ""
        let said = outcome(await follow(ask.id, { say(text, part) { says = text; job.says(text, part ?? undefined) } }))
        if (ask.word === "restore") said = withKeys(said, await o.keys.now())
        return { says: said.says || says, result: said.result }
      } finally { at = null }
    } }]
  })
  return {
    handlers: { ...copies.handlers, ...versions.handlers }, stayed, machine, keysChanged: () => copies.watch(),
    begin() {
      const look = async (): Promise<void> => { try { copies.round(); if (!at) await copies.watch() } catch (error) { log.add("error", "copies", (error as Error).message) } }
      void look()
      timer = setInterval(() => void look(), ROUND_MS)
      timer.unref()
    },
    async close() { if (timer) clearInterval(timer); ending.abort(); if (!leaving) await Promise.race([last, Bun.sleep(5_000)]) },
  }
}
