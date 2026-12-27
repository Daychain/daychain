// A provider that answers, but with nothing in it. That says nothing about the work.

import { afterEach, expect, test } from "bun:test"
import type { HarnessProvider, SessionEvent, SessionSpec } from "../../src/contract"
import { scriptedProvider } from "../../src/harness/scripted"
import { fastClock, play, type Seat, world, type World } from "./support"

let w: World
afterEach(() => w.close())

/** Every session that `when` picks gets an answer without words, steps or tokens. */
async function run(when: (spec: SessionSpec, nth: number) => boolean) {
  const seats: Seat[] = [], clock = fastClock(Date.now())
  let nth = 0
  const inner = scriptedProvider(play({}, () => w.engine, seats), clock), empty: HarnessProvider = {
    ...inner,
    start: spec => (when(spec, ++nth) ? { events: (async function* (): AsyncGenerator<SessionEvent> { yield { type: "started" }; yield { type: "usage", fresh: 0, cached: 0, output: 0, cost: 0 }; yield { type: "ended", why: "final", detail: "" } })(), send: async () => {}, stop: async () => {} } : inner.start(spec)),
  }
  w = await world({ options: { clock, harnesses: [empty] } })
}

test("a coder whose provider answers with nothing is asked again later, and that is no try of its own", async () => {
  let left = 4
  await run(spec => /Teach the program/.test(spec.brief) && spec.pick.model === "small" && w.engine.read.attempt(spec.attempt)!.role === "coder" && left-- > 0)
  const goal = await w.goal()
  expect(await w.ended(goal)).toBe("done")
  const coders = w.engine.read.attempts(0).filter(({ role }) => role === "coder"), empty = coders.filter(({ outcome }) => outcome === "infra")
  expect(empty.length).toBeGreaterThan(1)
  expect(empty[0]!.detail).toContain("small: The model answered with nothing")
  expect(coders.filter(({ outcome }) => outcome === "refused")).toEqual([])
  expect(w.engine.read.attempts(0).some(({ role }) => role === "rescuer")).toBe(false)
}, 40_000)

test("a judge or a planner that answers with nothing is asked again too", async () => {
  const seen = new Set<string>()
  await run(spec => { const { role } = w.engine.read.attempt(spec.attempt)!, first = !seen.has(role); seen.add(role); return first && role !== "coder" })
  expect(await w.ended(await w.goal())).toBe("done")
  expect(new Set(w.engine.read.attempts(0).filter(({ outcome }) => outcome === "infra").map(({ role }) => role))).toEqual(new Set(["planner", "reviewer", "tester"]))
  expect(w.engine.read.attempts(0).filter(({ outcome }) => outcome === "refused")).toEqual([])
}, 40_000)
