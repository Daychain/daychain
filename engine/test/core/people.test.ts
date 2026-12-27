// What the goals of one person may cost in a day, together, also while they are worked on.

import { expect, test } from "bun:test"
import type { ActionResult, EngineAction, Principal } from "../../src/contract"
import { nextWork, programFor, snapshot } from "../../src/core"
import { PERSON, routeOf, T0, world, type World } from "./helpers"

const DESK = programFor("desk", "ana"), BOB: Principal = "person:bob"
const say = (w: World, action: EngineAction, actor: Principal = PERSON, once: string | null = null): Promise<ActionResult> => w.kernel.run(action, actor, { once })
const limit = (w: World, person: Principal, dayUsd: number | null, actor: Principal = PERSON, once: string | null = null) => say(w, { kind: "budget.person", person, dayUsd }, actor, once)
const usd = (amount: number) => ({ fresh: 0, cached: 0, output: 0, usd: amount, billing: "metered" as const })
const look = (w: World) => nextWork({ store: w.store, flow: w.flow, profile: w.profile, now: w.now(), freeMb: 100_000, choose: () => routeOf() })
/** One goal of each person with one task that is ready for its code. */
async function two(w: World) {
  const ids: Record<string, { goal: string; task: string }> = {}
  for (const [by, path] of [[DESK, "src/a.ts"], [BOB, "src/b.ts"]] as const) {
    const goal = (await say(w, { kind: "goal.create", title: `Of ${by}`, body: "", budgetUsd: 100, origin: null }, by)).id!
    w.freeze(goal, ["VAL-1"])
    const task = (await w.add(goal, { paths: [path] })).id!
    await say(w, { kind: "plan.approve", goal, note: "" })
    w.store.setTask(task, { stage: "code" }, "The tests are written.")
    ids[by] = { goal, task }
  }
  return { ana: ids[DESK]!, bob: ids[BOB]! }
}

test("a limit for one person holds only their goals, also those a program began for them, until the day is over", async () => {
  const w = world(), { ana, bob } = await two(w)
  expect((await limit(w, PERSON, 1)).note).toContain("may spend $1 a day")
  expect(look(w).start.map(start => start.task)).toEqual([ana.task, bob.task])
  const lease = w.journal.begin(w.start(ana.task))
  w.store.spend(lease.attempt!, usd(0.99))
  w.journal.settle(lease, { kind: "stopped", detail: "Cut off." })
  const now = look(w)
  expect(now.start.map(start => start.task)).toEqual([bob.task])
  expect(now.waiting.find(item => item.id === ana.task)).toMatchObject({ on: { kind: "limit", id: PERSON }, why: expect.stringContaining("may spend $1 a day") })
  expect(snapshot(w.store, w.flow, w.profile).spend.people).toEqual([{ person: PERSON, usd: 1, used: 0.99 }])
  w.clock.now = T0 + 86_400_000
  expect(look(w).start.map(start => start.task)).toContain(ana.task)
})

test("a program lowers a limit and never raises it; what stops running work is a person's", async () => {
  const w = world(), { ana } = await two(w)
  expect((await limit(w, PERSON, 10, DESK)).ok).toBe(true)
  expect(await limit(w, PERSON, 20, DESK)).toMatchObject({ ok: false, needsPerson: true })
  expect(await limit(w, PERSON, null, DESK)).toMatchObject({ ok: false, needsPerson: true })
  expect((await limit(w, PERSON, 10, DESK)).note).toContain("already")
  for (const [person, dayUsd] of [["ana", 5], [DESK, 5], [PERSON, -1], [PERSON, NaN]] as const) expect((await limit(w, person as Principal, dayUsd)).ok).toBe(false)
  const lease = w.journal.begin(w.start(ana.task))
  w.store.spend(lease.attempt!, usd(1))
  expect(await limit(w, PERSON, 0.9, DESK)).toMatchObject({ ok: false, needsPerson: true })
  const cut = await limit(w, PERSON, 0.9, PERSON, "k1")
  expect(cut.note).toMatch(/\$1\.00 is used today.*goes on then/)
  expect(w.stopped.map(item => item.attempt)).toEqual([lease.attempt!])
  expect(await limit(w, PERSON, 0.9, PERSON, "k1")).toEqual(cut)
  expect(w.stopped).toHaveLength(1)
  // Without one, only the limit of the day holds them, and the work goes on.
  expect((await limit(w, PERSON, null)).ok).toBe(true)
  expect(look(w).start.map(start => start.task)).toContain(ana.task)
  expect(snapshot(w.store, w.flow, w.profile).spend.people).toEqual([])
})

test("two steps of one person do not promise the same money", async () => {
  const w = world(), { goal } = await w.running([{ paths: ["src/a.ts"] }, { paths: ["src/b.ts"] }])
  await limit(w, PERSON, 0.08)
  const first = look(w)
  expect(first.start).toHaveLength(1)
  expect(first.waiting[0]).toMatchObject({ why: expect.stringContaining("give back the money"), on: { kind: "limit", id: PERSON } })
  expect(w.store.goal(goal)!.state).toBe("running")
})
