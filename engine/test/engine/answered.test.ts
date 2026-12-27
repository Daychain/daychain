// Who really answered. A provider may give a question to another model than the
// one it was asked for, and then that one did the work or judged it.

import { afterEach, describe, expect, test } from "bun:test"
import type { HarnessProvider } from "../../src/contract"
import { createSources } from "../../src/route/sources"
import type { EngineOptions } from "../../src/engine"
import { scriptedProvider } from "../../src/harness/scripted"
import { parseProfile } from "../../src/core"
import { fastClock, GOOD, play, recipe, type Cast, type Seat, world, type World} from "./support"

let w: World
afterEach(() => w?.close())
const attempts = (role: string, task: string | null = "T1") => w.engine.read.attempts(0).filter(attempt => attempt.role === role && attempt.task === task)
const judges = "roles:\n  default: [{ harness: scripted, model: small }]\n  reviewer: [{ harness: scripted, model: judge }, { harness: scripted, model: second }]\n"

/** An engine in which some models are really others. */
async function run(profile: string, really: Record<string, string | ((system: string) => string | null)>, o: { cast?: Partial<Cast>; harness?(inner: HarnessProvider): HarnessProvider } = {}) {
  const clock = fastClock(Date.now()), seats: Seat[] = [], options: Partial<EngineOptions> = { clock }
  w = await world({ options, before: (_state, at) => {
    const read = parseProfile(`name: Greeter\ngate: all\nautonomy: { plan: auto, change: auto, merge: auto }\n${profile}`, at.repo, recipe), script = play(o.cast ?? {}, () => w.engine, seats)
    options.profile = read
    options.sources = createSources({ providers: read.providers, models: read.models, key: () => null, clock })
    options.harnesses = [(o.harness ?? (it => it))({ ...scriptedProvider(async actor => { const as = really[actor.spec.pick.model], other = typeof as === "function" ? as(actor.spec.system) : as; if (other) actor.answersAs(other); await script(actor) }, clock), refuses: () => null })]
  } })
  return seats
}

describe("a judge that is really another model", () => {
  test("does not count when that one did the work, and the next judge is asked", async () => {
    // Only for changes: before the first one nobody could know.
    await run(judges, { judge: system => (/review one change/.test(system) ? "vendor/small-20260101" : null) })
    expect(await w.ended(await w.goal())).toBe("done")
    // Two tasks are read side by side. Whichever comes first finds out, and the other one may already know.
    const task = [...attempts("reviewer", "T1"), ...attempts("reviewer", "T2")].toSorted((a, b) => a.id - b.id).find(attempt => attempt.answered)!.task, read = attempts("reviewer", task)
    expect(read.map(attempt => [attempt.pick.model, attempt.answered ?? null, attempt.outcome])).toEqual([["judge", "vendor/small-20260101", "infra"], ["second", null, "accepted"]])
    expect(attempts("reviewer", task === "T1" ? "T2" : "T1").filter(attempt => attempt.outcome === "accepted").map(attempt => attempt.pick.model)).toEqual(["second"])
    expect(read[0]!.detail).toBe("judge was asked, but vendor/small-20260101 answered, and that model also did the work. Its verdict does not count.")
  }, 25_000)

  test("is found out when it checks the contract, and not asked about the same model's work again", async () => {
    await run(judges, { judge: "small" })
    const goal = await w.goal()
    expect(await w.ended(goal)).toBe("done")
    expect(w.engine.read.attemptsOn(goal, "plan").filter(attempt => attempt.role === "reviewer").map(attempt => attempt.pick.model)).toEqual(["judge", "second"])
    expect([...attempts("reviewer", "T1"), ...attempts("reviewer", "T2")].map(attempt => attempt.pick.model)).toEqual(["second", "second"])
  }, 25_000)

  test("lets nothing through when nobody else is left", async () => {
    await run("roles:\n  default: [{ harness: scripted, model: small }]\n  planner: [{ harness: scripted, model: thinker }]\n  reviewer: [{ harness: scripted, model: judge }]\n", { judge: "small" })
    expect(await w.ended(await w.goal())).not.toBe("done")
    expect(w.landed()).toEqual([])
    expect(w.engine.read.task("T1")!.reason).toContain("small")
  }, 25_000)

  test("is named when the factory lets a model judge itself", async () => {
    await run(`${judges.replace(", { harness: scripted, model: second }", "")}judges: same-model\n`, { judge: "small" })
    expect(await w.ended(await w.goal())).toBe("done")
    expect(w.engine.read.task("T1")!.reason).toContain("Judged by small, which also did the work")
  }, 25_000)

  test("never signs what it made, and another signer is asked", async () => {
    await run("roles:\n  default: [{ harness: scripted, model: small }]\n  reviewer: [{ harness: scripted, model: judge }]\n  signer: [{ harness: scripted, model: hand }, { harness: scripted, model: other }]\npaths: { sensitive: ['src/greet.txt'] }\n", { hand: "small" })
    expect(await w.ended(await w.goal())).toBe("done")
    expect(attempts("signer").map(attempt => [attempt.pick.model, attempt.outcome])).toEqual([["hand", "infra"], ["other", "accepted"]])
  }, 25_000)

  test("reads the finished work as a whole only when nobody else can", async () => {
    await run(judges, { judge: "small" }, { cast: { whole: seat => GOOD.whole(seat) } })
    const goal = await w.goal()
    expect(await w.ended(goal)).toBe("done")
    const whole = w.engine.read.attemptsOn(goal, "validate").filter(attempt => attempt.role === "reviewer")
    expect(whole.at(-1)!.pick.model).toBe("second")
  }, 25_000)
})

test("a maker that was really the judge leaves the judging to somebody else", async () => {
  await run(judges, { small: "judge" })
  expect(await w.ended(await w.goal())).toBe("done")
  expect(attempts("reviewer").map(attempt => attempt.pick.model)).toEqual(["second"])
  expect(attempts("coder")[0]).toMatchObject({ pick: { model: "small" }, answered: "judge" })
}, 25_000)

test("another name for the model that was asked changes nothing", async () => {
  await run(judges, { judge: "vendor/judge-2026-11-01" })
  expect(await w.ended(await w.goal())).toBe("done")
  expect(attempts("reviewer").map(attempt => attempt.pick.model)).toEqual(["judge"])
}, 25_000)
