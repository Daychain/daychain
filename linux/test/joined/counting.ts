// A made-up model for the service's chat. What it writes goes out over the live stream, so a test can count what arrives and see how late it is.
//   "count 800 every 5 as one"   writes "one 0 <the time>", "one 1 <the time>" and so on, one piece each 5 ms
//   "write 3000000 as one"       writes that many letters at once

import type { HarnessProvider, SessionEvent } from "../../../engine/src/contract"

export const counting: HarnessProvider = {
  id: "counting",
  probe: async () => ({ ok: true, reason: "", version: "1", steer: false, metered: true, toolsOff: true }),
  start({ brief }) {
    const [, word, many = "0", ms = "0", name = ""] = [...brief.matchAll(/^(count|write) (\d+)(?: every (\d+))? as (\w+)$/gm)].at(-1) ?? []
    let stopped = false
    async function* events(): AsyncGenerator<SessionEvent> {
      const began = performance.now()
      yield { type: "started" }
      if (word === "write") yield { type: "text", delta: `${name} ${"x".repeat(Number(many))}` }
      else for (let n = 0; n < Number(many) && !stopped; n++) {
        // By the clock, so that a late timer does not slow all that follow.
        await Bun.sleep(Math.max(0, began + (n + 1) * Number(ms) - performance.now()))
        yield { type: "text", delta: `${name} ${n} ${performance.timeOrigin + performance.now()}\n` }
      }
      yield { type: "ended", why: stopped ? "stopped" : "final", detail: "" }
    }
    return { events: events(), send: async () => {}, stop: async () => { stopped = true } }
  },
}
