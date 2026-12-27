// The live event stream: one long GET, parsed as Server-Sent Events, reconnecting
// with backoff and resuming from the last event id.
//
// The service decides whether a stream could resume. It then sends what was missed. When it could
// not (too much was missed, or it started again), it opens with "hello" instead, and everything
// on screen has to be loaded again.

import type { Live } from "@protocol"
import type { Fetcher } from "./api"
import { checkedEvent } from "./check"
import { watchLooks } from "./looks"
import { createSseParser } from "./sse"

export type LiveStatus = "connecting" | "open" | "down"

export type LiveOptions = {
  getToken: () => string | null
  onEvent: (event: Live) => void
  onStatus: (status: LiveStatus) => void
  /** The service does not know the token. The stream stops; the caller asks for a new one. */
  onUnauthorized: () => void
  /** The token is known and may not listen. Nothing is thrown away: it is asked again, and `why` is what the service said. */
  onRefused?: (why: string) => void
  /** Records in an event that could not be read. */
  onLeft?: (count: number) => void
  /** A stream that opened again could not resume: events were missed. */
  onMissed?: () => void
  fetcher?: Fetcher
  /** Wait before try n (from 1). Replaced in tests. */
  delay?: (attempt: number) => number
  /** How long a stream may stay silent before it is taken for dead. Replaced in tests. */
  idleMs?: number
  /** How long a stream has to stand to count as a good one. Replaced in tests. */
  goodMs?: number
  /** How long somebody may look elsewhere before the service hears that they left. Replaced in tests. */
  awayMs?: number
}

type End = "unauthorized" | "refused" | "closed"

/** The service sends a keep-alive line every 20 seconds. Two missed ones and a bit mean the connection stalled. */
const IDLE_MS = 45_000

/** A stream that stood this long was a good one. One that ends sooner is asked again with growing pauses. */
const GOOD_MS = 10_000

/** Parses one event payload. Anything that is not a known Live event is dropped, and so is every record that cannot be read. */
export function parseLive(data: string, onLeft?: (count: number) => void): Live | null {
  try {
    const { data: event, left } = checkedEvent(JSON.parse(data))
    if (left) onLeft?.(left)
    return event
  } catch {
    return null
  }
}

/** Why the service does not let this device listen, in its own words when it gave any. */
async function reasonOf(response: Response): Promise<string> {
  try {
    const { error } = (await response.json()) as { error?: unknown }
    if (typeof error === "string" && error) return error.slice(0, 300)
  } catch {
    // It said nothing that can be shown.
  }
  return "The service does not let this device listen."
}

/** Half a second, doubling to fifteen, with some spread so clients do not return together. */
export function backoff(attempt: number, random: () => number = Math.random): number {
  const base = Math.min(15_000, 500 * 2 ** Math.min(attempt - 1, 5))
  return Math.round(base * (0.75 + random() * 0.5))
}

/** Starts the stream. Returns a function that stops it for good, with one on it that connects at once instead of after the pause. */
export function startLive(options: LiveOptions): (() => void) & { now: () => void } {
  const fetcher = options.fetcher ?? ((input, init) => fetch(input, init))
  const delay = options.delay ?? backoff
  const stopper = new AbortController()
  let lastId: string | null = null
  let attempt = 0
  let opened = 0
  let go = () => {}
  let current: AbortController | null = null
  let turned = false
  // A stream says once, when it opens, whether somebody looks. So it opens anew when that changes, and goes on where it was.
  const looks = watchLooks(() => {
    turned = !!current
    current?.abort()
  }, options.awayMs)

  const wait = (ms: number) =>
    new Promise<void>((resolve) => {
      go = () => {
        clearTimeout(timer)
        stopper.signal.removeEventListener("abort", go)
        go = () => {}
        resolve()
      }
      const timer = setTimeout(go, ms)
      stopper.signal.addEventListener("abort", go, { once: true })
    })

  async function once(): Promise<End> {
    const headers: Record<string, string> = { Accept: "text/event-stream" }
    const token = options.getToken()
    if (token) headers.Authorization = `Bearer ${token}`
    if (lastId !== null) headers["Last-Event-ID"] = lastId
    // One signal per stream, so a stalled stream can be ended without stopping for good.
    const stream = new AbortController()
    const stopStream = () => stream.abort()
    current = stream
    stopper.signal.addEventListener("abort", stopStream, { once: true })
    let idle: ReturnType<typeof setTimeout> | undefined
    let good: ReturnType<typeof setTimeout> | undefined
    const heard = () => {
      clearTimeout(idle)
      idle = setTimeout(stopStream, options.idleMs ?? IDLE_MS)
    }
    try {
      heard()
      const response = await fetcher(looks.now() ? "/api/events" : "/api/events?looks=0", { headers, signal: stream.signal, cache: "no-store" })
      if (response.status === 401) return "unauthorized"
      if (response.status === 403) {
        options.onRefused?.(await reasonOf(response))
        return "refused"
      }
      if (!response.ok || !response.body) return "closed"

      good = setTimeout(() => (attempt = 0), options.goodMs ?? GOOD_MS)
      opened += 1
      const again = opened > 1
      options.onStatus("open")

      const feed = createSseParser((event) => {
        if (event.id !== null) lastId = event.id
        const live = parseLive(event.data, options.onLeft)
        if (!live) return
        if (live.type === "hello" && again) options.onMissed?.()
        options.onEvent(live)
      })
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) return "closed"
        heard()
        try {
          feed(decoder.decode(value, { stream: true }))
        } catch (error) {
          // An event that never ends. Asking to go on from here would bring it again, so everything is asked for afresh.
          lastId = null
          stopStream()
          throw error
        }
      }
    } finally {
      current = null
      clearTimeout(idle)
      clearTimeout(good)
      stopper.signal.removeEventListener("abort", stopStream)
    }
  }

  async function run() {
    options.onStatus("connecting")
    while (!stopper.signal.aborted) {
      let result: End = "closed"
      try {
        result = await once()
      } catch {
        // A network error and an aborted read both end here; the loop decides what is next.
      }
      if (stopper.signal.aborted) return
      if (turned) {
        turned = false
        continue
      }
      if (result === "unauthorized") {
        looks.stop()
        return options.onUnauthorized()
      }
      if (result !== "refused") options.onStatus("down")
      attempt += 1
      await wait(delay(attempt))
    }
  }

  void run()
  const stop = (): void => {
    looks.stop()
    stopper.abort()
  }
  return Object.assign(stop, { now: () => go() })
}
