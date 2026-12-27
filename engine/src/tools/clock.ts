import type { Millis } from "../contract.ts"

/** Time as a dependency, so tests decide when a limit is reached. */
export type Clock = {
  now(): Millis
  /** Runs `then` after `ms`. The returned function cancels it. */
  after(ms: number, then: () => void): () => void
}

export function systemClock(): Clock {
  return {
    now: () => Date.now(),
    after(ms, then) {
      const timer = setTimeout(then, ms)
      return () => clearTimeout(timer)
    },
  }
}
