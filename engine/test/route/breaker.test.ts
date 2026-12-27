import { expect, test } from "bun:test"
import { breakerKey, createBreaker } from "../../src/route/breaker"
import { big, breakerStore, features, setup, small } from "./helpers"

const at = () => { const clock = { now: 0 }, store = breakerStore(); return { clock, store, breaker: createBreaker({ store, now: () => clock.now }) } }
const fail = (breaker: ReturnType<typeof createBreaker>, times: number): void => { for (let i = 0; i < times; i++) breaker.failed(small, "503") }

test("three failures in a row open one route and no other", () => {
  const { breaker } = at()
  fail(breaker, 2); expect(breaker.blocked(small)).toBeNull()
  fail(breaker, 1); expect(breaker.blocked(small)).toEqual({ until: 30_000, why: "503" })
  expect(breaker.blocked(big)).toBeNull()
  expect(breaker.blocked({ ...small, harness: "other" })).toBeNull()
})

test("a success in between starts the count again", () => {
  const { breaker } = at()
  fail(breaker, 2); breaker.worked(small); fail(breaker, 2)
  expect(breaker.blocked(small)).toBeNull()
})

test("after the wait one trial goes out; its result decides", () => {
  const { breaker, clock } = at()
  fail(breaker, 3); clock.now = 30_000
  expect(breaker.blocked(small)).toBeNull()
  breaker.started(small)
  expect(breaker.blocked(small)?.why).toBe("one trial attempt is running after: 503")
  breaker.worked(small)
  expect(breaker.blocked(small)).toBeNull()
  // Fully closed again: it takes three new failures.
  fail(breaker, 2); expect(breaker.blocked(small)).toBeNull()
})

test("a failed trial waits twice as long, up to half an hour", () => {
  const { breaker, clock } = at(), waits: number[] = []
  fail(breaker, 3)
  for (let i = 0; i < 9; i++) {
    const until = breaker.blocked(small)?.until ?? 0
    waits.push((until - clock.now) / 1000); clock.now = until
    breaker.started(small); fail(breaker, 1)
  }
  expect(waits).toEqual([30, 60, 120, 240, 480, 960, 1800, 1800, 1800])
})

test("late failures of attempts that were already out do not lengthen the wait", () => {
  const { breaker } = at()
  fail(breaker, 8)
  expect(breaker.blocked(small)?.until).toBe(30_000)
})

test("a stopped or lost trial does not hold the switch for ever", () => {
  const { breaker, clock } = at()
  fail(breaker, 3); clock.now = 30_000
  breaker.started(small); breaker.dropped(small)
  expect(breaker.blocked(small)).toBeNull()
  breaker.started(small); clock.now += 45 * 60_000 - 1
  expect(breaker.blocked(small)?.until).toBe(clock.now + 1)
  clock.now += 1
  expect(breaker.blocked(small)).toBeNull()
})

test("the state survives a restart", () => {
  const { breaker, store, clock } = at()
  fail(breaker, 3)
  expect(createBreaker({ store, now: () => clock.now }).blocked(small)?.until).toBe(30_000)
})

test("a failing route is passed over, and a task only waits when none is left", () => {
  const { breaker, choose, clock } = setup()
  fail(breaker, 3)
  expect(choose(features(), [small, big], [])).toMatchObject({ kind: "route", route: { pick: big } })
  expect(choose(features(), [small], [])).toMatchObject({ kind: "wait", until: 30_000, why: "No model for this work can be reached now: 503" })
  clock.now = 30_000
  expect(choose(features(), [small, big], [])).toMatchObject({ kind: "route", route: { pick: small } })
})

test("an attempt that was chosen before the pause and starts during it is not the trial", () => {
  const { breaker, clock } = at()
  fail(breaker, 3)
  breaker.started(small); fail(breaker, 1)
  clock.now = 30_000
  expect(breaker.blocked(small)).toBeNull()
})

test("a pause or a trial that was written while the clock was wrong ends no later than any other", () => {
  const { breaker, clock } = at(), year = 365 * 86_400_000
  clock.now = year; fail(breaker, 3)
  expect(breaker.blocked(small)).not.toBeNull()
  clock.now = 1000
  expect(breaker.blocked(small)).toBeNull()
  clock.now = year + 1_800_000; breaker.started(small)
  clock.now = 2000
  expect(breaker.blocked(small)).toBeNull()
})

test("a trial that was running when the engine ended does not hold the model back afterwards", () => {
  const { breaker, clock, store } = at()
  fail(breaker, 3); clock.now = 30_000
  breaker.started(small)
  expect(breaker.blocked(small)).not.toBeNull()
  expect(createBreaker({ store, now: () => clock.now }).blocked(small)).toBeNull()
})

test("one that is left alone is tried once more when somebody says so, and waits longer when that fails too", () => {
  const { clock, store } = at(), breaker = createBreaker({ store, now: () => clock.now, picks: [small, big] }), name = breakerKey(small)
  expect(breaker.wake("nobody/x")).toMatchObject({ ok: false, woken: null, note: "There is no model called nobody/x here. None is left alone now." })
  expect(breaker.wake(name)).toMatchObject({ ok: true, woken: null, note: expect.stringContaining("not left alone") })
  fail(breaker, 3)
  expect(breaker.wake("nobody/x").note).toContain(`Left alone now: ${name}`)
  const { woken } = breaker.wake(name)
  expect([small, big].map(woken!)).toEqual([true, false])
  // Until it is certain, nothing has changed for the work.
  expect(breaker.blocked(small)).not.toBeNull()
  breaker.reread(name)
  expect(breaker.blocked(small)).toBeNull()
  breaker.started(small)
  expect(breaker.wake(name)).toMatchObject({ ok: true, woken: null, note: expect.stringContaining("tried at this moment") })
  fail(breaker, 1)
  expect(breaker.blocked(small)?.until).toBe(60_000)
})
