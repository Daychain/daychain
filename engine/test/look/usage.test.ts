import { afterAll, expect, test } from "bun:test"
import type { Principal } from "../../src/contract"
import { SPLITS } from "../../src/look/usage"
import { PERSON, routeOf, spec, T0 } from "../core/helpers"
import { cleanUp, looking } from "./support"

afterAll(cleanUp)
const DAY = 86_400_000
type Look = ReturnType<typeof looking>

/** One session that ended, on the day of the clock. */
function did(w: Look, goal: string, task: string | null, usd: number, o: { role?: "coder" | "reviewer" | "planner"; outcome?: "accepted" | "refused" | "infra" | "stopped"; model?: string; provider?: string; tokens?: number } = {}): number {
  const route = routeOf(o.model); if (o.provider) route.pick.provider = o.provider
  const id = w.store.addAttempt({ goal, task, stage: "code", role: o.role ?? "coder", seat: `${o.role ?? "coder"}-1`, route })
  w.store.spend(id, { billing: "metered", fresh: o.tokens ?? 100, cached: 10, output: 5, usd })
  w.store.endAttempt(id, o.outcome ?? "accepted", o.outcome === "refused" ? "review" : null, "")
  return id
}
const goalOf = (w: Look, title: string, by: Principal, budgetUsd = 100): string => { const goal = w.store.addGoal({ title, body: "", budgetUsd, by, origin: null }); w.freeze(goal, ["VAL-1"]); return goal }

function year(w: Look) {
  const a = goalOf(w, "A shop", PERSON), b = goalOf(w, "A door", "person:desk.for.ben"), c = goalOf(w, "A bell", "service:clock"), t1 = w.store.addTask(a, spec({ title: "A list" })), t2 = w.store.addTask(b, spec({ title: "A lock" }))
  did(w, a, null, 0.5, { role: "planner" }); did(w, a, t1, 1, { outcome: "refused" }); did(w, a, t1, 2, { model: "big", provider: "p" }); did(w, a, t1, 0.25, { role: "reviewer" })
  w.clock.now += DAY
  did(w, b, t2, 4, { outcome: "infra" }); did(w, b, t2, 0.125); did(w, c, null, 0.0625, { role: "planner", outcome: "stopped" })
  // One that never said what it used. The guess holds the limits and is no price.
  const silent = w.store.addAttempt({ goal: c, task: null, stage: "plan", role: "planner", seat: "planner-1", route: routeOf() }); w.store.assume(silent, "metered", 3)
  return { a, b, c, t1, t2 }
}

test("however it is divided, the parts together are the sum of the single rows", () => {
  const w = looking(), { a, b, c, t1, t2 } = year(w)
  const rows = w.store.usage(0), whole = { cost: rows.reduce((sum, row) => sum + row.cost, 0), tokens: rows.reduce((sum, row) => sum + row.fresh + row.cached + row.output, 0), attempts: rows.length, accepted: 4 }
  expect([whole.cost, whole.attempts]).toEqual([7.9375, 7])
  for (const by of SPLITS) for (const most of [1, 2, 1000]) {
    const found = w.look.split(by, {}, most), all = [...found.parts, ...(found.others ? [found.others] : [])]
    expect(found).toMatchObject({ ...whole, wasted: 5.0625 })
    expect(found.parts.length).toBeLessThanOrEqual(most)
    for (const key of ["cost", "tokens", "attempts", "accepted"] as const) expect([by, most, key, all.reduce((sum, item) => sum + item[key], 0)]).toEqual([by, most, key, whole[key]])
  }
  const names = (by: (typeof SPLITS)[number]) => w.look.split(by, {}, 100).parts.map(item => [item.by, item.title, item.cost])
  expect(names("goal")).toEqual([[b, "A door", 4.125], [a, "A shop", 3.75], [c, "A bell", 0.0625]])
  expect(names("task")).toEqual([[t2, "A lock", 4.125], [t1, "A list", 3.25], [a, "A shop", 0.5], [c, "A bell", 0.0625]])
  // Work that a program asked for in somebody's name counts for that person, and for the program too.
  expect(names("person")).toEqual([["ben", "", 4.125], ["ana", "", 3.75], ["", "", 0.0625]])
  expect(names("program")).toEqual([["desk", "", 4.125], ["", "", 3.75], ["service:clock", "", 0.0625]])
  expect(names("role")).toEqual([["coder", "", 7.125], ["planner", "", 0.5625], ["reviewer", "", 0.25]])
  expect(names("model")).toEqual([["small", "", 5.9375], ["p/big", "", 2]])
  expect(names("day").map(([at, , cost]) => [Number(at) <= T0 + DAY, cost])).toEqual([[true, 4.1875], [true, 3.75]])
  w.close()
})

test("a stretch of time takes whole days, and one without work comes to nothing", () => {
  const w = looking(); year(w)
  const [second, first] = w.look.split("day", {}, 10).parts.map(item => Number(item.by)) as [number, number]
  expect(second - first).toBe(DAY)
  expect(w.look.split("goal", { from: first, to: first }, 10).cost).toBe(3.75)
  expect(w.look.split("goal", { from: second }, 10).cost).toBe(4.1875)
  expect(w.look.split("goal", { to: first - 1 }, 10)).toEqual({ cost: 0, tokens: 0, attempts: 0, accepted: 0, wasted: 0, parts: [], others: null })
  w.close()
})

test("the forecast follows what finished tasks did cost, less what is spent, and stops at the budget", () => {
  const w = looking()
  expect(w.look.forecast()).toEqual({ low: 0, likely: 0, high: 0, from: 0, goals: [], free: false })
  const empty = goalOf(w, "New", PERSON, 7)
  // Without experience only the budget is known.
  expect(w.look.forecast()).toMatchObject({ low: 0, likely: 7, high: 7, from: 0 })
  w.store.setGoal(empty, { state: "canceled" }, "")
  const old = goalOf(w, "Old", PERSON)
  for (const usd of [1, 1, 2, 2, 2, 2, 2, 2, 2, 4]) { const task = w.store.addTask(old, spec()); did(w, old, task, usd); w.store.setTask(task, { status: "done", stage: "merged" }, "") }
  const dear = w.store.addTask(old, spec({ kind: "fix", difficulty: 3 })); did(w, old, dear, 9); w.store.setTask(dear, { status: "done", stage: "merged" }, "")
  did(w, old, null, 1, { role: "planner" })
  w.store.setGoal(old, { state: "done" }, "")
  const open = goalOf(w, "Open", PERSON), task = w.store.addTask(open, spec()); w.store.addTask(open, spec()); did(w, open, task, 0.5); w.store.setGoal(open, { state: "running" }, "")
  // Ten of this kind did cost 2 on average, a quarter of them 2 or less; planning a goal did cost 1. Half a dollar is spent on the first.
  expect(w.look.forecast()).toEqual({ low: 4.5, likely: 4.5, high: 4.5, from: 11, goals: [{ id: open, low: 4.5, likely: 4.5, high: 4.5 }], free: false })
  const tight = goalOf(w, "Tight", PERSON, 3); w.store.addTask(tight, spec({ kind: "fix", difficulty: 3 })); w.store.setGoal(tight, { state: "running" }, "")
  const cap = w.look.forecast().goals.find(item => item.id === tight)!
  expect(cap.likely).toBeCloseTo(3); expect(cap.high).toBe(3); expect(cap.low).toBeLessThanOrEqual(cap.likely)
  // One that is not planned yet is compared with whole goals.
  const fresh = goalOf(w, "Fresh", PERSON)
  expect(w.look.forecast().goals.find(item => item.id === fresh)).toEqual({ id: fresh, low: 30, likely: 30, high: 30 })
  w.close()
})

test("work on a subscription cost no dollars, and the forecast says so instead of promising nothing", () => {
  const w = looking(), old = goalOf(w, "Old", PERSON), task = w.store.addTask(old, spec()), id = w.store.addAttempt({ goal: old, task, stage: "code", role: "coder", seat: "coder-1", route: routeOf() })
  w.store.spend(id, { billing: "subscription", fresh: 5, cached: 0, output: 5, usd: 1 }); w.store.endAttempt(id, "accepted", null, ""); w.store.setTask(task, { status: "done", stage: "merged" }, "")
  w.store.addTask(old, spec())
  expect(w.look.forecast()).toMatchObject({ likely: 0, from: 1, free: true })
  w.close()
})
