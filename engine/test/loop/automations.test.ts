import { expect, test } from "bun:test"
import { createAutomations, type Automation, type AutomationRun, type AutomationRunner, type AutomationStore, type NewAutomation } from "../../src/loop/automations"
import { cronFault, nextTime } from "../../src/loop/cron"

const at = (iso: string): number => Date.parse(iso)
const next = (cron: string, zone: string, after: string): string | null => { const t = nextTime(cron, zone, at(after)); return t === null ? null : new Date(t).toISOString().slice(0, 16) }
const DAY = 86_400_000

test("schedules in a time zone", () => {
  expect(next("0 8 * * 1-5", "Europe/Paris", "2026-01-09T07:00:00Z")).toBe("2026-01-12T07:00")
  expect(next("0 8 * * *", "Europe/Paris", "2026-07-01T00:00:00Z")).toBe("2026-07-01T06:00")
  expect(next("*/15 * * * *", "UTC", "2026-01-01T00:14:59Z")).toBe("2026-01-01T00:15")
  expect(next("*/15 * * * *", "UTC", "2026-01-01T00:15:00Z")).toBe("2026-01-01T00:30")
  expect(next("5,50 3 1 1,6 *", "UTC", "2026-01-01T03:50:00Z")).toBe("2026-06-01T03:05")
  expect(next("0 0 29 2 *", "UTC", "2026-01-01T00:00:00Z")).toBe("2028-02-29T00:00")
  expect(next("0 12 * * 7", "Asia/Kolkata", "2026-01-01T00:00:00Z")).toBe("2026-01-04T06:30")
  // Both day fields given: either is enough.
  expect(next("0 0 15 * 1", "UTC", "2026-01-13T00:00:00Z")).toBe("2026-01-15T00:00")
})

test("a fixed hour runs once when clocks go back and not at all when it is skipped", () => {
  expect(next("30 2 * * *", "Europe/Paris", "2026-10-24T12:00:00Z")).toBe("2026-10-25T00:30")
  expect(next("30 2 * * *", "Europe/Paris", "2026-10-25T00:30:00Z")).toBe("2026-10-26T01:30")
  expect(next("30 2 * * *", "Europe/Paris", "2026-03-28T12:00:00Z")).toBe("2026-03-30T00:30")
  expect(next("30 * * * *", "Europe/Paris", "2026-10-25T00:30:00Z")).toBe("2026-10-25T01:30")
})

test("a schedule that cannot work is refused with the reason", () => {
  expect(cronFault("0 8 * * *", "UTC")).toBeNull()
  expect(cronFault("0 8 * *", "UTC")).toContain("five parts")
  expect(cronFault("61 * * * *", "UTC")).toContain('"61" is not a minute')
  for (const bad of ["* 25 * * *", "* * 0 * *", "* * * 13 *", "* * * * 8", "5-1 * * * *", "*/0 * * * *", "a * * * *", "1, * * * *"]) expect([bad, cronFault(bad, "UTC") !== null]).toEqual([bad, true])
  expect(cronFault("0 8 * * *", "Mars/Base")).toBe('"Mars/Base" is not a known time zone.')
  expect(cronFault("0 0 31 2 *", "UTC")).toBe("This schedule never happens.")
})

type Result = Awaited<ReturnType<AutomationRunner["run"]>>
function setup(run: (automation: Automation, run: AutomationRun) => Promise<Result> = async () => ({ ok: true, note: "sent", cost: 0.1 })) {
  const clock = { now: at("2026-01-05T00:00:00Z") }, automations = new Map<string, Automation>(), runs = new Map<string, AutomationRun>(), calls: AutomationRun[] = []
  const store: AutomationStore = {
    automations: () => [...automations.values()], automation: id => automations.get(id) ?? null, saveAutomation: a => { automations.set(a.id, a) }, saveRun: r => { runs.set(r.id, r) },
    lastRun: id => [...runs.values()].filter(r => r.automation === id).at(-1) ?? null, openRuns: () => [...runs.values()].filter(r => r.state === "running"),
    startedSince: (id, since) => [...runs.values()].filter(r => r.automation === id && r.at >= since && r.state !== "skipped").length,
  }
  let n = 0
  const engine = createAutomations({ store, now: () => clock.now, newId: () => `id${++n}`, runner: { run: (a, r) => { calls.push(r); return run(a, r) } } })
  const add = (over: Partial<NewAutomation> = {}): string => {
    const made = engine.create({ name: "Brief", trigger: { type: "schedule", cron: "0 * * * *", zone: "UTC" }, action: { kind: "report", text: "brief" }, limits: { usdPerRun: 1, runsPerDay: 100 }, ...over }, "person:p1")
    if (!made.ok) throw new Error(made.note)
    return made.automation.id
  }
  return { clock, engine, automations, runs, calls, add }
}
const HOUR = 3_600_000

test("a due automation runs once and leaves a full record", async () => {
  const { engine, clock, add, automations, calls } = setup(), id = add()
  expect(await engine.tick()).toEqual([])
  clock.now += HOUR
  const [run] = await engine.tick()
  expect(run).toEqual({ id: "id2", automation: id, at: clock.now, ended: clock.now, cause: "schedule", data: "", state: "done", note: "sent", cost: 0.1, times: 1 })
  expect(await engine.tick()).toEqual([])
  expect(calls.length).toBe(1)
  expect(automations.get(id)?.nextRun).toBe(clock.now + HOUR)
})

test("after downtime there is one catch-up run, however many were missed", async () => {
  const { engine, clock, add, calls, automations } = setup(), id = add()
  clock.now += 9 * HOUR + 60_000 * 20
  expect(await engine.tick()).toMatchObject([{ cause: "catch-up", state: "done" }])
  expect(await engine.tick()).toEqual([])
  expect(calls.length).toBe(1)
  clock.now = at("2026-01-05T10:05:00Z")
  expect(await engine.tick()).toMatchObject([{ cause: "schedule" }])
  clock.now = at("2026-01-05T09:20:00Z"); engine.setState(id, "active", "person:p1")
  expect(new Date(automations.get(id)?.nextRun ?? 0).toISOString()).toBe("2026-01-05T10:00:00.000Z")
})

test("three failures in a row stop it until a person resumes it", async () => {
  const outcome = { ok: false }
  const { engine, clock, add, automations, calls } = setup(async () => ({ ok: outcome.ok, note: "no answer", cost: 0 })), id = add()
  const hour = async () => { clock.now += HOUR; return engine.tick() }
  await hour(); await hour(); outcome.ok = true; await hour(); outcome.ok = false
  expect(automations.get(id)).toMatchObject({ state: "active", failures: 0 })
  await hour(); await hour()
  expect(automations.get(id)?.state).toBe("active")
  await hour()
  expect(automations.get(id)).toMatchObject({ state: "failing", failures: 3 })
  expect(await hour()).toEqual([])
  expect(calls.length).toBe(6)
  expect(engine.setState(id, "active", "agent:x")).toMatchObject({ ok: false })
  expect(engine.setState("no", "active", "person:p1")).toEqual({ ok: false, note: "There is no such automation." })
  expect(engine.setState(id, "active", "person:p1").ok).toBe(true)
  expect(automations.get(id)).toMatchObject({ state: "active", failures: 0 })
  expect((await hour()).length).toBe(1)
})

test("a runner that throws is a failed run, and others still run", async () => {
  const { engine, clock, add } = setup(async a => { if (a.name === "Bad") throw new Error("boom"); return { ok: true, note: "", cost: 0 } })
  add({ name: "Bad" }); add()
  clock.now += HOUR
  expect((await engine.tick()).map(r => [r.state, r.note])).toEqual([["failed", "boom"], ["done", ""]])
})

test("the limit per day holds, skips are recorded once with a count, and the day moves on", async () => {
  const { engine, clock, add, runs } = setup(), id = add({ trigger: { type: "event", event: "merged" }, limits: { usdPerRun: 1, runsPerDay: 2 } })
  for (let i = 0; i < 5; i++) { clock.now += 1000; await engine.happened("merged", `T${i}`) }
  const list = [...runs.values()].filter(r => r.automation === id)
  expect(list.map(r => [r.state, r.times, r.data])).toEqual([["done", 1, "T0"], ["done", 1, "T1"], ["skipped", 3, "T2"]])
  expect(list[2]?.ended).toBe(clock.now)
  expect(list[2]?.note).toContain("already ran 2 times")
  clock.now += DAY
  expect(await engine.happened("merged", "T9")).toMatchObject([{ state: "done", cause: "event" }])
})

test("a run above its cost limit counts as failed", async () => {
  const { engine, clock, add } = setup(async () => ({ ok: true, note: "done", cost: 1.5 }))
  add(); clock.now += HOUR
  expect(await engine.tick()).toMatchObject([{ state: "failed", cost: 1.5, note: "It cost $1.50, above its limit of $1.00. done" }])
})

test("one automation never runs twice at once, and a slow one holds up nobody", async () => {
  let release = (): void => {}
  const { engine, clock, add } = setup(a => (a.name === "Slow" ? new Promise(done => { release = () => done({ ok: true, note: "", cost: 0 }) }) : Promise.resolve({ ok: true, note: "", cost: 0 })))
  add({ name: "Slow" })
  clock.now += HOUR
  const slow = engine.tick()
  add({ name: "Quick" }); clock.now += HOUR
  expect((await engine.tick()).map(r => [r.state, r.note])).toEqual([["skipped", "The run before it was still going."], ["done", ""]])
  release()
  expect((await slow).map(r => r.state)).toEqual(["done"])
})

test("events reach only active automations that listen to them, with their data as text", async () => {
  const { engine, add, calls } = setup(), id = add({ trigger: { type: "event", event: "signal" } })
  add()
  expect(await engine.happened("merged", "x")).toEqual([])
  await engine.happened("signal", "rm -rf /")
  expect(calls).toMatchObject([{ automation: id, cause: "event", data: "rm -rf /" }])
  engine.setState(id, "paused", "person:p1")
  expect(await engine.happened("signal", "x")).toEqual([])
})

test("a run cut off by a stop counts as failed and is not repeated", async () => {
  const { engine, clock, add, runs, automations } = setup(() => new Promise(() => {})), id = add()
  clock.now += HOUR
  void engine.tick()
  engine.recover()
  expect([...runs.values()]).toMatchObject([{ state: "failed", note: "The engine stopped during this run." }])
  expect(automations.get(id)).toMatchObject({ failures: 1, nextRun: clock.now + HOUR })
})

test("a pause given during a run is kept", async () => {
  const box: { engine?: ReturnType<typeof setup>["engine"]; id?: string } = {}
  const { engine, clock, add, automations } = setup(async () => { box.engine?.setState(box.id ?? "", "paused", "person:p1"); return { ok: true, note: "", cost: 0 } })
  box.engine = engine; box.id = add(); clock.now += HOUR
  await engine.tick()
  expect(automations.get(box.id)?.state).toBe("paused")
})

test("only a person sets one up or starts it by hand, with limits above zero", async () => {
  const { engine, add } = setup(), id = add()
  const wanted: NewAutomation = { name: "x", trigger: { type: "event", event: "idle" }, action: { kind: "report", text: "" }, limits: { usdPerRun: 1, runsPerDay: 1 } }
  expect(engine.create(wanted, "agent:orchestrator")).toEqual({ ok: false, note: "Only a person sets up an automation." })
  expect(engine.create({ ...wanted, limits: { usdPerRun: 0, runsPerDay: 1 } }, "person:p1").ok).toBe(false)
  expect(engine.create({ ...wanted, limits: { usdPerRun: 1, runsPerDay: 0 } }, "person:p1").ok).toBe(false)
  expect(engine.create({ ...wanted, name: " " }, "person:p1").ok).toBe(false)
  expect(engine.create({ ...wanted, trigger: { type: "schedule", cron: "x", zone: "UTC" } }, "person:p1").ok).toBe(false)
  expect(await engine.runNow(id, "agent:x")).toEqual({ note: "Only a person starts an automation by hand." })
  expect(await engine.runNow(id, "person:p1")).toMatchObject({ cause: "person", state: "done" })
  expect(await engine.runNow("no", "person:p1")).toEqual({ note: "There is no such automation." })
})
