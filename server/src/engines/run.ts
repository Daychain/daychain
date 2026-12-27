// One engine, kept alive. It is started, watched, and started again with growing pauses. Three things end that: a fault that trying again cannot
// help (exit 78), too many failures one after the other, and somebody who wants it to stop. In the first two cases it waits until something has
// changed, because an engine that begins and fails again and again could spend money each time.

import type { EngineSnapshot } from "../../../engine/src/contract"
import type { Millis } from "../protocol"

/** What the engine's exit codes mean: engine/bin/engine.ts. */
const PASSES = 75, NEEDS_SOMEBODY = 78

export type Pace = {
  /** Between two looks at the socket. */
  look: Millis
  /** An answer comes within this. One that needs longer gets longer, and is said to be slow. */
  answer: Millis
  /** The pause before each new start. The last one stays. */
  pauses: Millis[]
  /** After so long without a fault, an earlier one is forgotten. */
  healthy: Millis
  /** Without an answer for so long it counts as silent, and after `dead` it is ended and started again. The first answer may take `first`. */
  silent: Millis
  first: Millis
  dead: Millis
  /** To put running steps away after it was asked to stop. */
  stop: Millis
}
export const PACE: Pace = { look: 2_000, answer: 5_000, pauses: [1_000, 3_000, 10_000, 30_000, 60_000, 120_000, 300_000], healthy: 600_000, silent: 45_000, first: 180_000, dead: 300_000, stop: 240_000 }
/** So many failures in a row, and it is left alone. */
export const MOST_FAILURES = 8

export type Started = { pid: number; exited: Promise<number | null>; signal(name: "SIGTERM" | "SIGKILL"): void; /** The last lines on standard error. */ complaint(): string }
export type RunView = {
  /** off: not wanted. waiting: it is started again by itself at `until`. stuck: not before something changes. */
  is: "off" | "starting" | "up" | "silent" | "waiting" | "stuck" | "stopping"
  since: Millis
  /** Why it does not run, in the engine's own sentence. */
  why: string
  until: Millis | null
  failures: number
  /** What the engine said last. Kept while it is silent. */
  snapshot: EngineSnapshot | null
  pid: number | null
  /** It runs and answers, and takes long for it. */
  slow: boolean
  /** It answers, and this service does not understand it. `why` says what is wrong. */
  strange: boolean
}
/** Something answers, and not in the form that this service knows. It is alive, so ending it would help nobody. */
export class Strange { constructor(readonly why: string) {} }
export type Run = {
  view(): RunView
  start(): void
  /** Ends it in good order. Steps that run are ended, and taken up again at the next start. Resolves when the process is gone. */
  stop(): Promise<void>
  /** Something is different now: a yes, a key, a setting, or a person who asks. An engine that runs is only started again with `anew`. */
  wake(o?: { anew?: boolean }): Promise<void>
  /** Asks the engine now. */
  look(): Promise<EngineSnapshot | Strange | null>
}

export type RunOptions = {
  /** Starts the process. Throws a sentence for a person when that is not possible now, as with a key that is missing. */
  begin(): Promise<Started>
  /** Null: no answer within so many milliseconds, or nobody there. */
  ask(ms: Millis): Promise<EngineSnapshot | Strange | null>
  /** Called whenever something about it is different. */
  changed(view: RunView): void
  /** Told of a fault in here or in whoever hears of the changes. It stays with this one engine. */
  broke?(error: Error): void
  pace?: Partial<Pace>
  now?: () => Millis
  /** How long something takes is measured with this one. The clock on the wall can be put on or back, and jumps when a computer wakes up. */
  clock?: () => Millis
}
/** Thrown by begin(): nobody has to try this again before somebody has done something. */
export class NotYet extends Error {}

export function createRun(o: RunOptions): Run {
  const pace = { ...PACE, ...o.pace }, now = o.now ?? Date.now, clock = o.clock ?? (() => performance.now()), broke = (error: unknown): void => { try { o.broke?.(error instanceof Error ? error : new Error(String(error))) } catch {} }
  let view: RunView = { is: "off", since: now(), why: "", until: null, failures: 0, snapshot: null, pid: null, slow: false, strange: false }
  let wanted = false, loop: Promise<void> | null = null, child: Started | null = null, anew = false, woken = Promise.withResolvers<void>()

  const show = (next: Partial<RunView>): void => {
    const is = next.is ?? view.is
    view = { ...view, ...next, since: is === view.is ? view.since : now() }
    // What an engine says can be wrong in ways that nobody thought of. That must not end the watch over it.
    try { o.changed(view) } catch (error) { broke(error) }
  }
  const wake = (): void => { woken.resolve(); woken = Promise.withResolvers() }
  /** True when it was woken before the time was over. */
  const rest = async (ms: Millis | null): Promise<boolean> => {
    if (!wanted) return true
    let timer: ReturnType<typeof setTimeout> | undefined
    const early = woken.promise.then(() => true), over = ms === null ? new Promise<boolean>(() => {}) : new Promise<boolean>(done => { timer = setTimeout(() => done(false), ms) })
    try { return await Promise.race([early, over]) } finally { clearTimeout(timer) }
  }
  async function end(process: Started): Promise<void> {
    show({ is: "stopping", until: null })
    process.signal("SIGTERM")
    const timer = setTimeout(() => process.signal("SIGKILL"), pace.stop)
    try { await process.exited } finally { clearTimeout(timer) }
  }

  /** One process from its start to its end. */
  async function once(): Promise<{ code: number | null; why: string; ran: Millis }> {
    show({ is: "starting", why: "", until: null })
    let process: Started
    try { process = await o.begin() } catch (error) { return { code: error instanceof NotYet ? NEEDS_SOMEBODY : 1, why: (error as Error).message, ran: 0 } }
    child = process
    show({ pid: process.pid })
    // `since`: the last sign of life. `limit`: how long it may take for the next answer.
    let gone = false, heard = false, since = clock(), silent = false, up: Millis | null = null, limit = pace.answer
    const patience = (): Millis => (heard ? pace.silent : pace.first), quiet = (): Millis => clock() - since
    const mute = (): void => { silent = true; show({ is: "silent", why: heard ? "It runs and does not answer." : "It was started and does not answer yet.", slow: false, strange: false }) }
    const exited = process.exited.then(code => { gone = true; wake(); return code })
    try {
      while (!gone && wanted && !anew) {
        const asked = clock(), late = setTimeout(() => { if (!gone && wanted && !anew) mute() }, Math.max(0, patience() - quiet()))
        const found = await o.ask(limit).finally(() => clearTimeout(late))
        if (gone || !wanted || anew) break
        const took = clock() - asked
        if (found) {
          since = clock()
          up ??= since
          heard = true
          silent = false
          limit = Math.max(pace.answer, took * 2)
          if (found instanceof Strange) show({ is: "silent", why: found.why, slow: false, strange: true })
          else show({ is: "up", why: "", snapshot: found, failures: clock() - up >= pace.healthy ? 0 : view.failures, slow: took > pace.answer, strange: false })
        } else {
          if (quiet() >= patience()) mute()
          if (quiet() >= patience() + pace.dead) break
          // It took all the time it had, so perhaps it only needs more.
          if (took >= limit) limit = Math.min(limit * 2, Math.max(pace.answer, pace.dead / 2))
        }
        const planned = clock() + pace.look
        await rest(pace.look)
        // This service itself stood still, as on a computer that slept. That says nothing about the engine, so the count begins anew.
        if (clock() - planned >= Math.max(pace.silent, pace.look)) since = clock()
      }
      if (!gone) await end(process)
      const code = await exited
      return { code: silent ? 1 : code, why: process.complaint() || (silent ? "It did not answer any more, so it was ended." : ""), ran: up === null ? 0 : clock() - up }
    } finally { child = null; show({ pid: null, slow: false, strange: false }) }
  }

  async function live(): Promise<void> {
    while (wanted) {
      anew = false
      const { code, why, ran } = await once()
      if (!wanted) break
      if (anew) { show({ failures: 0 }); continue }
      const failures = ran >= pace.healthy ? 1 : view.failures + 1
      if (code === NEEDS_SOMEBODY || (code !== PASSES && failures >= MOST_FAILURES)) {
        show({ is: "stuck", why, failures, until: null })
        await rest(null)
        show({ failures: 0 })
        continue
      }
      const pause = pace.pauses[Math.min(failures, pace.pauses.length) - 1]!
      show({ is: "waiting", why: why || (code === 0 ? "It was ended by somebody." : `It ended without a word${code === null ? "" : ` (${code})`}.`), failures, until: now() + pause })
      if (await rest(pause)) show({ failures: 0 })
    }
    show({ is: "off", why: "", until: null, failures: 0 })
  }

  return {
    view: () => view,
    start() {
      if (wanted) return
      wanted = true
      // One loop at a time: a start that comes while the last process still ends waits for that.
      // What breaks in here is told, and the engine is wanted no more until somebody starts it: nothing else would watch it.
      loop = (loop ?? Promise.resolve()).then(live).catch(error => { broke(error); wanted = false; show({ is: "off", why: "", until: null }) })
    },
    async stop() {
      wanted = false
      wake()
      await loop
    },
    async wake(p = {}) {
      if (p.anew) anew = true
      else if (child) return
      // Said at once, so that whoever asked does not take the reason from before for an answer.
      if (!child && wanted && (view.is === "stuck" || view.is === "waiting")) show({ is: "starting", until: null })
      wake()
    },
    look: () => o.ask(pace.answer),
  }
}
