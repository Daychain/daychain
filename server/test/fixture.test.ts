import { expect, test } from "bun:test"
import type { EngineAdapter } from "../src/adapters/adapter"
import { createFixture } from "../src/adapters/fixture"
import { assignSeats } from "../src/team"
import { testClock } from "./helpers"

const MINUTE = 60_000
const everything = async (f: EngineAdapter) => ({
  snapshot: await f.snapshot(),
  attempts: await f.attempts(0, [], 100_000),
  events: await f.events(0, 100_000),
  spend: await f.spend(),
})

test("the same clock always shows the same engine", async () => {
  const a = testClock()
  const b = testClock()
  const one = createFixture({ now: a.now })
  const two = createFixture({ now: b.now })
  expect(await everything(one)).toEqual(await everything(two))
  // Reading in small steps or in one jump ends in the same place.
  for (let i = 0; i < 30; i++) {
    a.advance(MINUTE)
    await one.events(0, 1)
  }
  b.advance(30 * MINUTE)
  expect(await everything(one)).toEqual(await everything(two))
  // A restart inside the same ten minutes shows the same history.
  const late = testClock(a.start + 7 * MINUTE)
  const early = testClock(a.start)
  const restarted = createFixture({ now: late.now })
  const reference = createFixture({ now: early.now })
  early.advance(7 * MINUTE)
  expect(await everything(restarted)).toEqual(await everything(reference))
})

test("it holds about forty tasks in every state, with the three things that need a look", async () => {
  const clock = testClock()
  const f = createFixture({ now: clock.now })
  const s = await f.snapshot()
  expect(s.tasks.length).toBe(40)
  expect(new Set(s.tasks.map(t => t.id)).size).toBe(40)
  const count = (state: string) => s.tasks.filter(t => t.state === state).length
  expect({ done: count("done"), running: count("running"), approval: count("approval"), stuck: count("stuck"), cancelled: count("cancelled") }).toEqual({
    done: 18, running: 6, approval: 1, stuck: 1, cancelled: 2,
  })
  expect(count("ready")).toBeGreaterThanOrEqual(3)
  expect(count("waiting")).toBeGreaterThanOrEqual(5)
  for (const t of s.tasks) {
    expect(t.state === "waiting").toBe(t.blocked.length > 0 && !["running", "approval", "stuck", "done", "cancelled"].includes(t.state))
    expect(t.title && t.goal && t.accept.length && t.paths.length).toBeTruthy()
    expect(Number.isInteger(t.changed) && Number.isInteger(t.tokens)).toBe(true)
    if (t.state === "done") expect(t.commit).toMatch(/^[0-9a-f]{40}$/)
  }

  // One owner question about a promise to customers, holding up a task.
  expect(s.questions.length).toBe(1)
  expect(s.questions[0]!.question).toContain("promise")
  expect(s.questions[0]!.options.length).toBe(2)
  expect(s.tasks.some(t => t.state === "waiting" && t.blocked.includes(s.questions[0]!.id))).toBe(true)
  // One sensitive task waiting for sign-off, one stuck engineering task with its real reason.
  const approval = s.tasks.find(t => t.state === "approval")!
  expect(approval.approve).toBe(true)
  expect(approval.paths[0]).toContain("crypto")
  expect(s.tasks.find(t => t.state === "stuck")!.lastFail).toContain("picked slot")

  expect(s.state).toBe("running")
  expect(s.reason).toBe("Working on 6 tasks.")
  expect(s.direction.text).toContain("reminders")
  expect(s.spend.total).toBeGreaterThan(s.spend.today)
  expect(s.spend.cap).toBe(25)
})

test("three days of attempts by about twelve agents, with events in the engine's own phrases", async () => {
  const clock = testClock()
  const f = createFixture({ now: clock.now })
  const { attempts, events, spend } = await everything(f)
  expect(attempts.map(a => a.id)).toEqual(attempts.map((_, i) => i + 1))
  expect(events.map(e => e.id)).toEqual(events.map((_, i) => i + 1))
  expect(clock.start - attempts[0]!.started).toBeGreaterThan(2.5 * 24 * 60 * MINUTE)
  for (let i = 1; i < attempts.length; i++) expect(attempts[i]!.started).toBeGreaterThanOrEqual(attempts[i - 1]!.started)
  for (let i = 1; i < events.length; i++) expect(events[i]!.at).toBeGreaterThanOrEqual(events[i - 1]!.at)
  for (const a of attempts) {
    expect(a.outcome === "running").toBe(a.ended === null)
    if (a.ended !== null) expect(a.ended).toBeGreaterThan(a.started)
  }
  expect(new Set(attempts.map(a => a.kind))).toEqual(new Set(["tests", "code", "review", "sign", "rescue", "spec", "solve", "direct"]))
  expect(new Set(attempts.map(a => a.outcome))).toEqual(new Set(["running", "accepted", "rejected", "infra"]))

  const seats = new Set([...assignSeats(attempts).values()].map(s => s.agent))
  expect(seats.size).toBeGreaterThanOrEqual(10)
  expect(seats.size).toBeLessThanOrEqual(15)

  const starts = [
    "tests, try 1/3: ", "code, try 2/3: ", "tests approved, coding can start", "refused (review): - ", "refused (check): ", "refused (gate): ",
    "refused (scope): ", "Handed up to senior", "Handed up to architect", "passed everything, waits for the director's sign-off",
    "signed off by the director: ", "sent back by the director: ", "split into smaller tasks by the director: ", "dropped by the director: ",
    "decided by the director: ", "the task itself has to change (blocked): ", "every model failed; the architect found a cause and starts again: ",
    "every model on the ladder failed: goes to the director", "the tests themselves fail the full check: back to the test writer",
    "Architect started planning", "specified as 2 task(s)", "the architect asks the director", "needs you: ", "merged into main as ",
    "new direction: 2 changes. ", "the director looks at the whole plan", "Daychain wave 1 · ",
  ]
  for (const start of starts) expect(events.some(e => e.text.startsWith(start))).toBe(true)

  expect(spend.days.length).toBe(7)
  expect(spend.days.reduce((n, d) => n + d.merged, 0)).toBe(18)
  expect(spend.roles.reduce((n, r) => n + r.attempts, 0)).toBe(attempts.length)
  expect(spend.wasted).toBeGreaterThan(0)
  expect(spend.wasted).toBeLessThan(spend.total)

  // Nothing that looks like markup or a path on somebody's machine.
  expect(JSON.stringify(await everything(f))).not.toMatch(/<script|<\/|\/Users\/|\/home\//i)
})

test("time moves: attempts start and finish, the gateway fails once, tasks get merged", async () => {
  const clock = testClock()
  const f = createFixture({ now: clock.now })
  const before = await everything(f)
  const running = before.attempts.filter(a => a.outcome === "running").map(a => a.id)
  expect(running.length).toBeGreaterThanOrEqual(6)

  clock.advance(5 * MINUTE)
  const again = await f.attempts(before.attempts.length, running, 100)
  const reread = again.filter(a => running.includes(a.id))
  expect(reread.length).toBe(running.length)
  expect(reread.some(a => a.outcome !== "running")).toBe(true)
  expect(again.some(a => a.id > before.attempts.length)).toBe(true)
  expect(again.some(a => a.outcome === "infra")).toBe(true)
  const fresh = await f.events(before.events.length, 1000)
  expect(fresh.length).toBeGreaterThan(5)
  expect(fresh.some(e => e.text.startsWith("Gateway answered 503 for "))).toBe(true)
  expect(fresh.some(e => e.text.startsWith("no fault of the task: "))).toBe(true)

  clock.advance(55 * MINUTE)
  const after = await f.snapshot()
  const done = (s: typeof after) => s.tasks.filter(t => t.state === "done").length
  expect(done(after)).toBeGreaterThan(done(before.snapshot) + 8)
  expect(after.reason).toBe("Waiting for a task.")
  // The three open items stay open so the demo always has them.
  expect(after.questions.length).toBe(1)
  expect(after.tasks.filter(t => t.state === "approval").length).toBe(1)
  expect(after.tasks.filter(t => t.state === "stuck").length).toBe(1)
})

test("attempts and events are read in chunks from a cursor", async () => {
  const f = createFixture({ now: testClock().now })
  const first = await f.attempts(0, [], 10)
  expect(first.map(a => a.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
  const next = await f.attempts(10, [3, 4, 99999], 5)
  expect(next.map(a => a.id)).toEqual([3, 4, 11, 12, 13, 14, 15])
  expect((await f.events(5, 3)).map(e => e.id)).toEqual([6, 7, 8])
  expect(await f.events(1_000_000, 3)).toEqual([])
})

test("patches exist only for work that was written", async () => {
  const f = createFixture({ now: testClock().now })
  const s = await f.snapshot()
  const done = s.tasks.find(t => t.state === "done")!
  const p = await f.patch(done.id)
  expect(p.patch).toContain("diff --git")
  expect(p.tests).toContain(".test.ts")
  expect(await f.patch(s.tasks.find(t => t.state === "waiting")!.id)).toEqual({ patch: "", tests: "" })
  expect(await f.patch("../../etc/passwd")).toEqual({ patch: "", tests: "" })
})

test("pause stops the story and resume continues it where it was", async () => {
  const clock = testClock()
  const f = createFixture({ now: clock.now })
  const count = async () => (await f.events(0, 100_000)).length
  const start = await count()
  expect(await f.act({ kind: "pause" }, "Sam")).toEqual({ ok: true, note: "Paused. No new work starts." })
  expect((await f.snapshot()).state).toBe("paused")
  expect(await count()).toBe(start + 1)
  clock.advance(20 * MINUTE)
  expect(await count()).toBe(start + 1)
  expect((await f.act({ kind: "pause" }, "Sam")).ok).toBe(true)
  expect(await count()).toBe(start + 1)

  expect((await f.act({ kind: "resume" }, "Sam")).ok).toBe(true)
  expect((await f.snapshot()).state).toBe("running")
  const events = await f.events(start, 100)
  expect(events.map(e => e.text)).toEqual(["Paused Daychain admissions", "Resumed Daychain admissions"])
  clock.advance(5 * MINUTE)
  const later = await f.events(start + 2, 1000)
  expect(later.length).toBeGreaterThan(5)
  // What was due during the pause happens after it, not in the past.
  for (const e of later) expect(e.at).toBeGreaterThan(clock.start + 20 * MINUTE)
})

test("an idea is queued and a note makes the director look at the plan", async () => {
  const clock = testClock()
  const f = createFixture({ now: clock.now })
  const start = (await f.events(0, 100_000)).length
  expect((await f.act({ kind: "idea", text: "  " }, "Sam")).ok).toBe(false)
  expect((await f.act({ kind: "idea", text: "x".repeat(601) }, "Sam")).ok).toBe(false)
  expect(await f.act({ kind: "idea", text: "Gift cards" }, "Sam")).toEqual({ ok: true, note: "The idea is queued for the architect." })
  const idea = (await f.events(start, 10))[0]!
  expect(idea.text).toBe("Queued for the architect")
  expect(idea.task).toMatch(/^I-\d+$/)

  expect((await f.act({ kind: "direct", text: "Reminders first, please." }, "Sam")).ok).toBe(true)
  expect((await f.snapshot()).direction.asked).toBe(true)
  expect((await f.act({ kind: "direct", text: "Again" }, "Sam")).ok).toBe(false)
  const attemptsBefore = (await f.attempts(0, [], 100_000)).length
  clock.advance(10_000)
  expect((await f.snapshot()).direction.running).toBe(true)
  const review = (await f.attempts(attemptsBefore, [], 100)).find(a => a.kind === "direct")!
  expect(review).toMatchObject({ task: "DIRECTION", role: "director", outcome: "running" })
  clock.advance(60_000)
  const s = await f.snapshot()
  expect(s.direction).toMatchObject({ asked: false, running: false })
  expect(s.direction.text).toContain("owner's note")
  expect((await f.attempts(review.id, [review.id], 0))[0]!.outcome).toBe("accepted")
  const texts = (await f.events(start, 1000)).map(e => e.text)
  expect(texts).toContain("Review of the whole plan requested")
  expect(texts).toContain("the director looks at the whole plan")
  expect(texts.some(t => t.startsWith("new direction: 0 changes. "))).toBe(true)
})
