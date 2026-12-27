// One engine, kept alive. The process is made up, the clock and the waits are short.

import { expect, test } from "bun:test"
import type { EngineSnapshot } from "../../engine/src/contract"
import { createRun, MOST_FAILURES, NotYet, type Pace, type RunView, type Started, Strange } from "../src/engines/run"

const snapshot = { name: "shop", state: "running", reason: "", holds: [], working: 0, spend: { today: 0, cap: 10, total: 0, unpriced: { sessions: 0, minutes: 0, cap: null } }, goals: [], tasks: [], questions: [], cursor: 0 } as Partial<EngineSnapshot> as EngineSnapshot
const FAST = { look: 5, pauses: [10, 20, 40], healthy: 5_000, silent: 40, first: 60, dead: 60, stop: 60 }

function made(o: { ask?: (ms: number) => Promise<any>; clock?: () => number; now?: () => number; changed?: (view: RunView) => void; broke?: (error: Error) => void; code?: (start: number) => number | null | Promise<number | null>; answers?: () => boolean; stubborn?: boolean; begin?: (start: number) => void; pace?: Partial<Pace> } = {}) {
  const views: RunView[] = [], signals: string[] = []
  let starts = 0, alive = 0, most = 0
  const run = createRun({
    async begin(): Promise<Started> {
      o.begin?.(++starts)
      if (!o.begin) starts = starts || 1
      const end = Promise.withResolvers<number | null>()
      most = Math.max(most, ++alive)
      const over = (code: number | null) => { if (alive) { alive--; end.resolve(code) } }
      if (o.code) void Promise.resolve(o.code(starts)).then(over)
      return { pid: 1_000 + starts, exited: end.promise, complaint: () => "It says why.", signal: name => { signals.push(name); if (!o.stubborn || name === "SIGKILL") over(name === "SIGKILL" ? null : 0) } }
    },
    ask: o.ask ?? (async () => (alive && (o.answers?.() ?? true) ? snapshot : null)), changed: view => { views.push(view); o.changed?.(view) }, pace: { ...FAST, ...o.pace },
    ...(o.now ? { now: o.now } : {}), ...(o.clock ? { clock: o.clock } : {}), ...(o.broke ? { broke: o.broke } : {}),
  })
  return { run, views, signals, get starts() { return starts }, get most() { return most }, states: () => views.map(({ is }) => is).filter((is, at, all) => is !== all[at - 1]) }
}
async function until(check: () => boolean): Promise<void> { for (let n = 0; n < 1_000 && !check(); n++) await Bun.sleep(2); expect(check()).toBe(true) }

test("it runs, and ends in good order when nobody wants it any more", async () => {
  const it = made()
  it.run.start()
  it.run.start()
  await until(() => it.run.view().is === "up")
  await it.run.stop()
  expect(it.signals).toEqual(["SIGTERM"])
  expect(it.states()).toEqual(["starting", "up", "stopping", "off"])
  expect([it.run.view().pid, it.most]).toEqual([null, 1])
})

test("one that keeps failing is started again with growing pauses, and then left alone until something changes", async () => {
  let starts = 0, works = false
  const it = made({ begin: () => void starts++, code: () => (works ? new Promise(() => {}) : 1), answers: () => works })
  it.run.start()
  await until(() => it.run.view().is === "stuck")
  expect(starts).toBe(MOST_FAILURES)
  expect(it.run.view()).toMatchObject({ failures: MOST_FAILURES, why: "It says why.", until: null })
  const pauses = it.views.filter(({ is }) => is === "waiting").map(view => view.until! - view.since)
  expect(pauses.slice(0, 3)).toEqual([10, 20, 40])
  await Bun.sleep(100)
  expect(starts).toBe(MOST_FAILURES)
  works = true
  await it.run.wake()
  await until(() => it.run.view().is === "up")
  expect(it.run.view().failures).toBe(0)
  expect(starts).toBe(MOST_FAILURES + 1)
  await it.run.stop()
})

test("what trying again cannot help is not tried again, and what passes is tried for ever", async () => {
  const wrong = made({ code: () => 78, answers: () => false })
  wrong.run.start()
  await until(() => wrong.run.view().is === "stuck")
  expect(wrong.run.view().failures).toBe(1)
  await wrong.run.stop()

  let starts = 0
  const passes = made({ begin: () => void starts++, code: () => 75, answers: () => false, pace: { pauses: [1] } })
  passes.run.start()
  await until(() => starts > MOST_FAILURES + 5)
  expect(passes.views.some(({ is }) => is === "stuck")).toBe(false)
  await passes.run.stop()

  // The same when it cannot even be started, as with an image that nobody may fetch.
  const never = made({ begin: () => { throw new NotYet("Somebody has to give a key.") } })
  never.run.start()
  await until(() => never.run.view().is === "stuck")
  expect(never.run.view().why).toBe("Somebody has to give a key.")
  await never.run.stop()
})

test("a silent one is shown as silent, comes back by itself, or is ended and started again", async () => {
  let answers = true, starts = 0
  const it = made({ begin: () => void starts++, answers: () => answers, stubborn: true })
  it.run.start()
  await until(() => it.run.view().is === "up")
  answers = false
  await until(() => it.run.view().is === "silent")
  expect(it.run.view().snapshot).toBe(snapshot)
  answers = true
  await until(() => it.run.view().is === "up")
  expect(starts).toBe(1)
  answers = false
  await until(() => starts === 2)
  // It did not even hear that it should stop.
  expect(it.signals).toEqual(["SIGTERM", "SIGKILL"])
  expect(it.most).toBe(1)
  answers = true
  await until(() => it.run.view().is === "up")
  const over = it.run.stop()
  await over
  expect(it.run.view().is).toBe("off")
})

test("it can be started again on purpose, and stopped while it waits", async () => {
  let starts = 0
  const it = made({ begin: () => void starts++ })
  it.run.start()
  await until(() => it.run.view().is === "up")
  await it.run.wake()
  await Bun.sleep(30)
  expect(starts).toBe(1)
  await it.run.wake({ anew: true })
  await until(() => starts === 2 && it.run.view().is === "up")
  expect(it.run.view().failures).toBe(0)
  await it.run.stop()

  const slow = made({ code: () => 1, answers: () => false, pace: { pauses: [60_000] } })
  slow.run.start()
  await until(() => slow.run.view().is === "waiting")
  await slow.run.stop()
  expect(slow.run.view().is).toBe("off")
})

test("one that always needs long for an answer gets the time, is said to be slow, and is not ended", async () => {
  let starts = 0
  // It takes 30 ms, and an answer is expected within 10.
  const it = made({ begin: () => void starts++, ask: async ms => { await Bun.sleep(Math.min(ms ?? 10, 30)); return (ms ?? 10) > 30 ? snapshot : null }, pace: { answer: 10, silent: 200, first: 400, dead: 200 } })
  it.run.start()
  await until(() => it.run.view().is === "up")
  await Bun.sleep(600)
  expect([starts, it.signals, it.run.view().is, it.run.view().slow]).toEqual([1, [], "up", true])
  await it.run.stop()
})

test("a clock that jumps, or a computer that slept, is no silence of the engine", async () => {
  let starts = 0, jump = 0, leap = 0, misses = 0
  const it = made({ begin: () => void starts++, answers: () => misses-- <= 0, now: () => Date.now() + jump, clock: () => performance.now() + leap })
  it.run.start()
  await until(() => it.run.view().is === "up")
  // Somebody sets the clock, and the next answer happens to be missed.
  jump = 5 * 3_600_000
  misses = 1
  await Bun.sleep(60)
  // The computer sleeps for hours. The first answers after it are late.
  for (let nap = 0; nap < 3; nap++) { leap += 3_600_000; misses = 1; await Bun.sleep(60) }
  await until(() => it.run.view().is === "up")
  expect([starts, it.signals]).toEqual([1, []])
  await it.run.stop()
})

test("a fault in whoever hears of an engine does not end the watch over it", async () => {
  let breaks = true, starts = 0
  const told: string[] = [], it = made({ begin: () => void starts++, changed: view => { if (breaks && view.is === "up") throw new Error("holds is not iterable") }, broke: error => void told.push(error.message) })
  it.run.start()
  await until(() => told.length > 2)
  breaks = false
  const seen = it.views.length
  await until(() => it.views.length > seen + 3)
  expect([starts, it.run.view().is, told[0]]).toEqual([1, "up", "holds is not iterable"])
  await it.run.stop()
  expect(it.run.view().is).toBe("off")
})

test("one that answers in a form nobody here knows is said to be so, and is left running", async () => {
  let starts = 0
  const it = made({ begin: () => void starts++, ask: async () => new Strange("It answers in a way this service does not know: the list of holds is missing.") })
  it.run.start()
  await until(() => it.run.view().strange)
  await Bun.sleep(200)
  expect(it.run.view()).toMatchObject({ is: "silent", snapshot: null, why: "It answers in a way this service does not know: the list of holds is missing." })
  expect([starts, it.signals]).toEqual([1, []])
  await it.run.stop()
})
