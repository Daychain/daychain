// A clock that begins some hours ago and is moved on to the present, so that what the made-up factory did "this morning" has
// taken a morning, and no time on a screen lies ahead.

import type { Clock } from "../../../engine/src/tools/clock"

export function pastClock(hours: number): Clock & { /** Lets time go by, but never beyond the present. */ pass(minutes: number): void } {
  let behind = hours * 3_600_000
  type Timer = { at: number; then: () => void; handle: ReturnType<typeof setTimeout> | undefined }
  const timers = new Set<Timer>()
  const now = (): number => Date.now() - behind
  const set = (timer: Timer): void => {
    clearTimeout(timer.handle)
    timer.handle = setTimeout(() => {
      timers.delete(timer)
      timer.then()
    }, Math.max(0, timer.at - now()))
  }
  return {
    now,
    after(ms, then) {
      const timer: Timer = { at: now() + ms, then, handle: undefined }
      timers.add(timer)
      set(timer)
      return () => {
        clearTimeout(timer.handle)
        timers.delete(timer)
      }
    },
    pass(minutes) {
      behind = Math.max(0, behind - minutes * 60_000)
      for (const timer of timers) set(timer)
    },
  }
}
