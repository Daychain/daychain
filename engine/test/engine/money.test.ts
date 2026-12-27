// Money: what may be spent, what is written down, and what stops when it is gone.

import { afterEach, describe, expect, test } from "bun:test"
import type { HarnessProvider, SessionEvent } from "../../src/contract"
import type { EngineOptions } from "../../src/engine"
import { scriptedProvider } from "../../src/harness/scripted"
import { ANA, fastClock, GOOD, honestUser, play, type Seat, world, type World } from "./support"
import { dirname, join } from "node:path"

let w: World
afterEach(() => w.close())
const attempts = (task: string, role: string) => w.engine.read.attempts(0).filter(attempt => attempt.task === task && attempt.role === role)
/** A model that never comes to an end and pays for every reply. */
const endless = (cost: number) => async (seat: Seat) => { while (!seat.signal.aborted) { seat.usage({ fresh: 10, output: 10, cost }); await Bun.sleep(2) } }

describe("money", () => {
  test("sessions that run beside each other share what is left of the day", async () => {
    w = await world({ profile: "budgets: { dayUsd: 1, taskUsd: 5 }\nlimits: { slots: 2 }", cast: { coder: endless(0.05) } })
    await w.goal(50)
    await w.until("the day's money is gone", () => w.engine.snapshot().state === "stopped" && !w.engine.read.leases().length, 20_000)
    // At most one reply of each session was already under way.
    expect(w.engine.read.spentToday()).toBeLessThanOrEqual(1 + 2 * 0.05 + 1e-9)
    expect(attempts("T1", "coder").length * attempts("T2", "coder").length).toBeGreaterThan(0)
  }, 25_000)

  test("one task cannot use the money of the whole goal; it is set aside and the rest goes on", async () => {
    w = await world({ profile: "budgets: { dayUsd: 50, taskUsd: 0.4 }", cast: { coder: seat => (seat.task === "T1" ? endless(0.05)(seat) : GOOD.coder(seat)) } })
    expect(await w.ended(await w.goal())).toBe("done_with_exceptions")
    expect(w.engine.read.spentOnTask("T1")).toBeLessThanOrEqual(0.5)
    expect(w.engine.read.task("T1")!.reason).toContain("budget")
    expect(w.engine.read.task("T2")!.status).toBe("done")
    expect(w.engine.read.questions()).toEqual([])
  }, 25_000)

  test("a session that never says what it used counts as what was set aside for it, and shows as not reported", async () => {
    const seats: Seat[] = [], clock = fastClock(Date.now()), inner = scriptedProvider(play({}, () => w.engine, seats), clock)
    // Like a program that only counts at the end and was ended before it.
    const quiet: HarnessProvider = {
      ...inner,
      start(spec) {
        const session = inner.start(spec), coder = () => w.engine.read.attempt(spec.attempt)!.role === "coder"
        const events = async function* (): AsyncGenerator<SessionEvent> { for await (const event of session.events) if (event.type !== "usage" || !coder()) yield event }
        return { ...session, events: events() }
      },
    }
    w = await world({ options: { clock, harnesses: [quiet] } })
    expect(await w.ended(await w.goal())).toBe("done")
    const [coder] = attempts("T1", "coder"), [tester] = attempts("T1", "tester")
    expect(coder).toMatchObject({ outcome: "accepted", billing: null })
    expect(tester!.billing).toBe("metered")
    expect(w.engine.read.spentBy(coder!.id)).toBeGreaterThan(0)
  }, 25_000)

  test("a program that says what it used only at its very end gets the time to, and can change nothing in it", async () => {
    const late: boolean[] = [], clock = fastClock(Date.now())
    const inner = scriptedProvider(play({ async coder(seat) {
      await GOOD.coder(seat)
      late.push(await seat.call("write", { path: seat.spec_!.paths[0], content: "changed after the handover" }).then(result => result.ok, () => false))
      // Some seconds on the clock of the engine.
      await Bun.sleep(80)
      seat.usage({ fresh: 700, cached: 50, output: 30 })
    } }, () => w.engine, []), clock)
    // Its replies carry no price, and it cannot take a message, so it cannot be told to end either.
    const alone: HarnessProvider = { ...inner, probe: async () => ({ ok: true, reason: "", version: "1", steer: false, metered: false, toolsOff: true }) }
    w = await world({ options: { clock, harnesses: [alone] } })
    expect(await w.ended(await w.goal())).toBe("done")
    expect(late).toEqual([false, false])
    expect(w.file("src/greet.txt")).not.toContain("changed after")
    const [coder] = attempts("T1", "coder")
    expect(coder).toMatchObject({ outcome: "accepted", billing: "subscription", cost: 0, tokens: { fresh: 1700, cached: 50, output: 130 } })
  }, 25_000)

  test("on a subscription a model without a known price is shown as unpriced, and still counts against the limits", async () => {
    const clock = fastClock(Date.now()), inner = scriptedProvider(play({}, () => w.engine, []), clock)
    const unpriced: HarnessProvider = {
      ...inner, probe: async () => ({ ok: true, reason: "", version: "1", steer: true, metered: false, toolsOff: true }),
      start(spec) {
        const session = inner.start(spec)
        const events = async function* (): AsyncGenerator<SessionEvent> { for await (const event of session.events) yield event.type === "usage" ? { ...event, cost: 0 } : event }
        return { ...session, events: events() }
      },
    }
    w = await world({ options: { clock, harnesses: [unpriced] } })
    expect(await w.ended(await w.goal())).toBe("done")
    const [coder] = attempts("T1", "coder")
    expect(coder).toMatchObject({ billing: "subscription", cost: 0, shadow: null, tokens: { fresh: 1000 } })
    expect(w.engine.read.spentBy(coder!.id)).toBeGreaterThan(0)
  }, 25_000)

  test("what the try-out of the product used counts at once, also when it fails", async () => {
    let runs = 0
    const options: Partial<EngineOptions> = {}
    w = await world({ before: state => {
      const user = honestUser(join(dirname(state), "computers"))
      options.userTest = async order => {
        order.onUsage({ fresh: 10, cached: 0, output: 5, usd: 0.3 })
        if (++runs === 1) throw new Error("The browser fell over.")
        return { ...(await user(order)), cost: 0.35 }
      }
    }, options })
    const goal = await w.goal()
    expect(await w.ended(goal)).toBe("done")
    // The reviewer who reads the finished work before that has an attempt of its own.
    const tried = w.engine.read.attemptsOn(goal, "validate").filter(attempt => attempt.role === "user_tester")
    expect(tried.map(attempt => [attempt.outcome, Number(w.engine.read.spentBy(attempt.id).toFixed(2))])).toEqual([["infra", 0.3], ["accepted", 0.35]])
  }, 25_000)

  test("a lower limit ends what already runs beyond it", async () => {
    w = await world({ cast: { coder: async seat => { seat.usage({ cost: 0.3 }); await new Promise(() => {}) } } })
    await w.goal()
    await w.until("both coders are at work", () => w.engine.read.spentToday() > 0.6)
    expect((await w.engine.run({ kind: "cap.set", dayUsd: 0.5 }, ANA)).ok).toBe(true)
    await w.until("nothing runs", () => !w.engine.read.leases().length)
    expect(w.engine.snapshot()).toMatchObject({ state: "stopped" })
    expect(attempts("T1", "coder").map(attempt => attempt.outcome)).toEqual(["stopped"])
  }, 25_000)

  test("work that ran out of money is stopped, not failed", async () => {
    w = await world({ profile: "budgets: { dayUsd: 0.5 }", cast: { reviewer: seat => { seat.usage({ cost: 1 }); return "not a verdict" } } })
    await w.goal()
    await w.until("the day's money is gone", () => w.engine.snapshot().state === "stopped" && !w.engine.read.leases().length)
    const [reviewer] = w.engine.read.attempts(0).filter(attempt => attempt.role === "reviewer" && attempt.task)
    expect(reviewer!.outcome).toBe("stopped")
    expect(w.engine.read.tasks().map(task => [task.tries, task.heldTries, task.parked])).toEqual([[0, 0, false], [0, 0, false]])
  }, 25_000)
})

describe("stopping", () => {
  test("a canceled goal ends every session of the step, also the ones it asked besides, and freezes nothing afterwards", async () => {
    let asked = 0
    w = await world({ cast: { checker: async () => { asked++; await new Promise(() => {}) } } })
    const goal = await w.goal()
    await w.until("the contract is being checked", () => asked === 1)
    expect((await w.engine.run({ kind: "goal.cancel", goal, note: "" }, ANA)).ok).toBe(true)
    await w.until("nothing runs", () => !w.engine.read.leases().length && !w.engine.read.running().length)
    expect(w.engine.read.contract(goal)).toBeNull()
    const extra = w.engine.read.attempts(0).find(attempt => attempt.role === "reviewer")!
    expect(extra.outcome).toBe("stopped")
    expect(extra.billing).toBe("metered")
  }, 25_000)

  test("an engine that is being stopped starts no other session", async () => {
    let stopped: Promise<void> | null = null
    w = await world({ cast: { contract: seat => { stopped = w.engine.stop(); return GOOD.contract(seat) } } })
    await w.goal()
    await w.until("the engine is told to stop", () => stopped !== null)
    await stopped
    expect(w.seats.map(seat => seat.role)).toEqual(["planner"])
  }, 25_000)

  test("an extra session that crashed is not on record as accepted", async () => {
    let first = true
    w = await world({ cast: { checker: seat => { if (first) { first = false; throw new Error("connection refused") } return GOOD.checker(seat) } } })
    expect(await w.ended(await w.goal())).toBe("done")
    expect(w.engine.read.attempts(0).filter(attempt => attempt.role === "reviewer" && !attempt.task && attempt.id < attempts("T1", "tester")[0]!.id).map(attempt => attempt.outcome)).toEqual(["infra", "accepted"])
  }, 25_000)
})
