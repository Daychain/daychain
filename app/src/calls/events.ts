// What happens in a factory, as it happens. One long answer that goes on from the last place after every break, so nothing
// that happened meanwhile is missed. While it stands the factory is there; when it cannot be opened, it is away.
//
// It is only open while somebody needs it. A browser gives one address six lines for all its windows, so a window that
// nobody looks at gives its line back, and goes on from the same place when it is looked at again.

import { backoff } from "../live"
import { createSseParser } from "../sse"
import type { Happening } from "./fresh"
import { problemOf, type Line } from "./line"

export type EventsOptions = {
  line: Line
  /** Whether a view shows something that these events keep up to date. */
  shown: () => boolean
  /** The place in the record of the first answer, to begin from there. Null when none came yet. */
  from: () => string | null
  onEvent: (event: Happening) => void
  /** It could not go on from where it was, or did not begin where the first answer was: anything may have changed. */
  onGap: () => void
  onSignedOut: () => void
  /** Replaced in tests. */
  delay?: (attempt: number) => number
  idleMs?: number
}
export type Events = ReturnType<typeof createEvents>

/** It says something every 15 seconds. After three times that long the line has stalled. */
const IDLE_MS = 45_000
/** One that stood this long was a good one. When it ends sooner, the pauses before the next try grow. */
const GOOD_MS = 10_000
/** While the factory is away, it is asked at least this often. */
export const AGAIN_MS = 8_000
/** How long it stays open after the last view closed, and after the window went out of sight. */
const LINGER_MS = 10_000
/** How long the first one waits for an answer to begin from. */
const FIRST_MS = 1_000
/** A factory that has no such events yet is asked again after this long. */
const OLDER_MS = 60_000

const isHappening = (value: unknown): value is Happening => !!value && typeof value === "object" && typeof (value as Happening).type === "string" && typeof (value as Happening).mark === "string"
const hidden = (): boolean => typeof document !== "undefined" && document.visibilityState === "hidden"

export function createEvents({ line, shown, from, onEvent, onGap, onSignedOut, delay = backoff, idleMs = IDLE_MS }: EventsOptions) {
  const listeners = new Set<(event: Happening) => void>()
  let after: string | null = null
  let going: AbortController | null = null
  let opened: AbortController | null = null
  let doubt = false
  let attempt = 0
  let wake = (): void => {}
  let lingers: ReturnType<typeof setTimeout> | undefined

  const needed = (): boolean => doubt || line.status.get().is === "away" || listeners.size > 0 || (shown() && !hidden())

  /** Waits, or until somebody wants it now. */
  const rest = (ms: number | null, stop: AbortSignal): Promise<void> =>
    new Promise((resolve) => {
      const end = (): void => {
        clearTimeout(timer)
        stop.removeEventListener("abort", end)
        wake = () => {}
        resolve()
      }
      const timer = ms === null ? undefined : setTimeout(end, ms)
      wake = end
      stop.addEventListener("abort", end)
      if (stop.aborted) end()
    })

  /** One stream from its beginning to its end. */
  async function once(stop: AbortSignal): Promise<"ended" | "silence" | "signed-out" | "older"> {
    const mine = new AbortController()
    const end = (): void => mine.abort()
    stop.addEventListener("abort", end)
    let idle: ReturnType<typeof setTimeout> | undefined
    let good: ReturnType<typeof setTimeout> | undefined
    let stood = false
    const heard = (): void => {
      clearTimeout(idle)
      idle = setTimeout(end, idleMs)
    }
    try {
      heard()
      const began = after
      const response = await line.events(after, mine.signal)
      if (!response.ok || !response.body) {
        const why = problemOf(response.status, await response.json().catch(() => null))
        if (!why) return "silence"
        line.here()
        if (why.code === "signed-out") return "signed-out"
        return "older"
      }
      line.here()
      stood = true
      doubt = false
      opened = mine
      good = setTimeout(() => (attempt = 0), GOOD_MS)
      // It began now, and an answer from before may be older than that.
      if (began === null) onGap()
      const feed = createSseParser(({ id, event, data }) => {
        if (id) after = id
        if (event === "gap") return onGap()
        const value: unknown = JSON.parse(data)
        if (!isHappening(value)) return
        onEvent(value)
        for (const listener of [...listeners]) listener(value)
      })
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) return "ended"
        heard()
        line.here()
        feed(decoder.decode(value, { stream: true }))
      }
    } catch {
      // Broken off after it stood says nothing yet: the next try shows whether the factory is there.
      return stood ? "ended" : "silence"
    } finally {
      clearTimeout(idle)
      clearTimeout(good)
      stop.removeEventListener("abort", end)
      mine.abort()
      opened = null
    }
  }

  async function run(stop: AbortSignal): Promise<void> {
    while (!stop.aborted) {
      if (!needed()) {
        await rest(null, stop)
        continue
      }
      if (after === null) {
        for (const end = Date.now() + FIRST_MS; from() === null && Date.now() < end && !stop.aborted; ) await rest(50, stop)
        after = from()
      }
      if (stop.aborted) return
      const result = await once(stop)
      if (stop.aborted) return
      if (result === "signed-out") return onSignedOut()
      if (!needed()) continue
      if (result === "silence") {
        line.away()
        line.lost()
      }
      attempt += 1
      await rest(result === "older" ? OLDER_MS : Math.min(AGAIN_MS, delay(attempt)), stop)
    }
  }

  /** Something changed about who needs it. */
  function look(): void {
    clearTimeout(lingers)
    if (needed()) return wake()
    lingers = setTimeout(() => !needed() && opened?.abort(), LINGER_MS)
  }

  /** A call got no answer, or somebody wants to know now. Whether the factory is there is found out at once. */
  function check(): void {
    doubt = true
    opened?.abort()
    wake()
  }

  return {
    look,
    /** Begins, for the sign-in of this moment. */
    start(): void {
      if (going) return
      going = new AbortController()
      after = null
      attempt = 0
      if (typeof document !== "undefined") {
        document.addEventListener("visibilitychange", look, { signal: going.signal })
        window.addEventListener("online", check, { signal: going.signal })
      }
      void run(going.signal)
    },
    stop(): void {
      going?.abort()
      going = null
      doubt = false
      clearTimeout(lingers)
    },
    check,
    /** Hears everything that happens until it is ended, also while the window is out of sight. */
    hear(listener: (event: Happening) => void): () => void {
      listeners.add(listener)
      look()
      return () => {
        listeners.delete(listener)
        look()
      }
    },
  }
}
