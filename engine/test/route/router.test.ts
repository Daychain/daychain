import { expect, test } from "bun:test"
import type { Attempt, ModelPick } from "../../src/contract"
import { isTaskFault } from "../../src/core"
import { breakerKey, createBreaker } from "../../src/route/breaker"
import { createRouter, modelKey, samplesFrom, type Choice, type Sample, type Tried } from "../../src/route/router"
import { attempt } from "../plan/helpers"
import { big, breakerStore, features, mid, pick, samples, seeded, setup, small } from "./helpers"

const routed = (choice: Choice) => { if (choice.kind !== "route") throw new Error(`${choice.kind}: ${choice.why}`); return choice.route }
const model = (choice: Choice): string => routed(choice).pick.model
const all = [small, mid, big]
const weak = (p: ModelPick): Tried => ({ pick: p, reason: "check" }), wrong = (p: ModelPick): Tried => ({ pick: p, reason: "blocked" })

test("the cheapest model that is likely enough wins, also over a better one", () => {
  const { choose } = setup([...samples("small", 40, 20, 0.01), ...samples("mid", 40, 32, 0.05), ...samples("big", 40, 39, 0.5)])
  const route = routed(choose(features(), all, []))
  expect(route.pick).toEqual(small)
  // 50% a try gives 1 - 0.5^3 within three tries.
  expect(route).toMatchObject({ n: 40, source: "measured", why: "small is the cheapest model likely enough to finish this (88% within 3 tries, from 40 similar attempts)." })
  // Twenty similar attempts are enough to call it measured.
  expect(routed(setup(samples("small", 20, 20, 1)).choose(features(), [small, mid], [])).source).toBe("measured")
  expect(routed(setup(samples("small", 19, 19, 1)).choose(features(), [small, mid], [])).source).toBe("prior")
  expect(route.p).toBeCloseTo(0.875, 2)
})

test("cheapest is measured, not taken from the order of the list", () => {
  const { choose } = setup([...samples("small", 40, 30, 0.2), ...samples("mid", 40, 30, 0.05)])
  expect(model(choose(features(), [small, mid], []))).toBe("mid")
})

test("when no model is likely enough, the lowest cost per success wins", () => {
  // Per success: small 0.01/0.05 = 0.20, mid 0.04/0.25 = 0.16, big 0.30/0.30 = 1.00.
  const { choose } = setup([...samples("small", 200, 10, 0.01), ...samples("mid", 200, 50, 0.04), ...samples("big", 200, 60, 0.3)])
  const route = routed(choose(features(), all, []))
  expect(route.pick).toEqual(mid)
  expect(route.why).toContain("costs the least per success, though no model reaches 70%")
})

test("without any price the best chance wins when none is likely enough", () => {
  const { choose } = setup([...samples("small", 200, 10, 0), ...samples("mid", 200, 50, 0)])
  expect(model(choose(features(), [small, mid], []))).toBe("mid")
})

test("few similar attempts lean on the model's overall rate with a weight of ten", () => {
  const { choose } = setup([...samples("small", 88, 44, 0.01, { difficulty: 3 }), ...samples("small", 10, 10, 0.01)])
  const route = routed(choose(features(), [small], []))
  // Overall (54 + 1) / (98 + 2) = 0.55; here (10 + 10 * 0.55) / (10 + 10) = 0.775.
  expect(route.p).toBeCloseTo(1 - (1 - 0.775) ** 3, 10)
  expect(route.n).toBe(10)
})

test("kind, difficulty, role and earlier refusals are told apart", () => {
  const base = samples("small", 60, 57, 0.01), poor = (over: Partial<Sample>) => samples("small", 60, 1, 0.01, over)
  const p = (over: Partial<Sample>, f = {}, tried: Tried[] = []) => routed(setup([...base, ...poor(over)]).choose(features(f), [small], tried)).p
  expect(p({ kind: "fix" }, { kind: "fix" })).toBeLessThan(0.4); expect(p({ kind: "fix" })).toBeGreaterThan(0.99)
  expect(p({ difficulty: 3 }, { difficulty: 3 })).toBeLessThan(0.4); expect(p({ difficulty: 3 })).toBeGreaterThan(0.99)
  expect(p({ role: "tester" }, { role: "tester" })).toBeLessThan(0.1); expect(p({ role: "tester" })).toBeGreaterThan(0.99)
  expect(p({ priorRefusals: 1 }, {}, [weak(small)])).toBeLessThan(0.3); expect(p({ priorRefusals: 1 })).toBeGreaterThan(0.99)
  // Three refusals and two count as the same group.
  expect(p({ priorRefusals: 3 }, {}, [weak(small), weak(small)])).toBeLessThan(0.2)
})

test("refusals that show weakness step up; refusals that show a wrong task do not", () => {
  const data = all.flatMap(m => [0, 1, 2].flatMap(priorRefusals => samples(m.model, 40, 20, m === small ? 0.01 : m === mid ? 0.05 : 0.5, { priorRefusals })))
  const { choose } = setup(data)
  // At 50% a try: 88% with three tries left, 75% with two, 50% with one.
  expect(model(choose(features(), all, [weak(small)]))).toBe("small")
  const up = routed(choose(features(), all, [weak(small), weak(small)]))
  expect(up.pick).toEqual(mid)
  expect(up.why).toStartWith("After a weaker model was refused, mid is the cheapest")
  expect(model(choose(features(), all, [weak(small), wrong(small)]))).toBe("small")
  expect(model(choose(features(), all, [wrong(small), weak(small), wrong(small)]))).toBe("small")
})

test("a model that was refused twice for the same thing makes room for the next one", () => {
  const { choose } = setup(), said = (detail: string): Tried => ({ ...weak(small), detail })
  expect(model(choose(features(), [small], [said("Line 12 is wrong."), said("The list is empty.")]))).toBe("small")
  expect(model(choose(features(), all, [said("Line 12 is wrong."), said("Line 14 is wrong.")]))).toBe("mid")
  expect(choose(features(), [small], [said("Line 12 is wrong."), said("Line 14 is wrong.")])).toMatchObject({ kind: "rescue" })
})

test("a model weaker than one that failed is not tried again", () => {
  const { choose } = setup([...samples("small", 40, 38, 0.01), ...samples("mid", 40, 30, 0.05), ...samples("mid", 40, 30, 0.05, { priorRefusals: 1 })])
  expect(model(choose(features(), [small, mid], [weak(mid)]))).toBe("mid")
})

test("two refusals in a row that show a wrong task go to rescue, as do used-up models", () => {
  const { choose } = setup()
  expect(choose(features(), all, [wrong(small), { pick: small, reason: "scope" }])).toMatchObject({ kind: "rescue", why: expect.stringContaining("because of the task itself") })
  expect(choose(features(), [small], [weak(small), weak(small), weak(small)])).toMatchObject({ kind: "rescue", why: expect.stringContaining("used up its tries") })
  expect(choose(features(), [], [])).toMatchObject({ kind: "rescue", why: "No model is configured for this work." })
  expect((["blocked", "scope", "too_large", "tests"] as const).every(isTaskFault)).toBe(true)
  expect((["review", "check", "gate", "no_handoff", "budget", "sign", "user_test"] as const).some(isTaskFault)).toBe(false)
})

test("exploring happens at its rate, on the least sampled model, and says so", () => {
  const data = [...samples("small", 40, 36, 0.01), ...samples("mid", 5, 3, 0.05)]
  expect(model(setup(data, { random: () => 0.11 }).choose(features(), all, []))).toBe("small")
  const route = routed(setup(data, { random: () => 0.09 }).choose(features(), all, []))
  expect(route).toMatchObject({ pick: big, source: "explore", why: expect.stringContaining("tried on purpose") })
  const known = [...data, ...samples("mid", 20, 3, 0.05), ...samples("big", 20, 3, 0.5)]
  expect(model(setup(known, { random: () => 0 }).choose(features(), all, []))).toBe("small")
})

test("every route explains itself in one plain sentence", () => {
  const one = (choice: Choice, source: string) => { const r = routed(choice); expect(r.source as string).toBe(source); expect(r.why).toMatch(/^[^.]*\w+[^.]*\.$/); return r.why }
  expect(one(setup(samples("small", 40, 36, 0.01)).choose(features(), [small, mid], []), "measured")).toBe("small is the cheapest model likely enough to finish this (100% within 3 tries, from 40 similar attempts).")
  expect(one(setup().choose(features(), [small, mid], []), "prior")).toBe("small is the cheapest model likely enough to finish this (88% within 3 tries, estimated, because nothing similar was tried yet).")
  expect(one(setup().choose(features(), [small], [weak(small), weak(small)]), "only")).toBe("small is the only model left for this work (50% within 1 try, estimated, because nothing similar was tried yet).")
})

test("history: only what says something about the model is counted", () => {
  const list: Attempt[] = [
    attempt(1), attempt(2, { outcome: "infra", reason: null }), attempt(3, { reason: "blocked" }), attempt(4, { outcome: "stopped", reason: null }), attempt(5, { outcome: "running", reason: null }),
    attempt(6, { role: "reviewer", outcome: "accepted", reason: null }), attempt(8, { task: "T9" }), attempt(9, { task: null }), attempt(7, { outcome: "accepted", reason: null, cost: 0.03 }),
  ]
  expect(samplesFrom(list, id => (id === "T1" ? { kind: "fix", difficulty: 2 } : null))).toEqual([
    { role: "coder", model: "fake/small/low", kind: "fix", difficulty: 2, priorRefusals: 0, landed: false, cost: 0.01 },
    { role: "reviewer", model: "fake/small/low", kind: "fix", difficulty: 2, priorRefusals: 0, landed: true, cost: 0.01 },
    { role: "coder", model: "fake/small/low", kind: "fix", difficulty: 2, priorRefusals: 1, landed: true, cost: 0.03 },
  ])
})

/** Plays tasks in a world whose true chances are known, learning only from its own attempts. */
function play(truth: Record<string, { p: [number, number, number]; cost: number }>, tasks: number, seed: number) {
  const random = seeded(seed), log: Sample[] = [], picks = Object.keys(truth).map(pick), { choose } = setup(log, { random })
  const last = { spent: 0, landed: 0, first: new Map<string, number>() }
  for (let t = 0; t < tasks; t++) {
    const difficulty = ([1, 2, 3] as const)[t % 3] ?? 1, tried: Tried[] = []
    for (let done = false; !done;) {
      const choice = choose(features({ difficulty }), picks, tried)
      if (choice.kind !== "route") break
      const m = choice.route.pick.model, real = truth[m], landed = random() < (real?.p[difficulty - 1] ?? 0), cost = real?.cost ?? 0
      log.push({ role: "coder", model: `h/${m}/low`, kind: "feature", difficulty, priorRefusals: tried.length, landed, cost })
      if (t >= tasks / 2) {
        last.spent += cost; last.landed += landed ? 1 : 0
        if (!tried.length) last.first.set(`${difficulty} ${m}`, (last.first.get(`${difficulty} ${m}`) ?? 0) + 1)
      }
      if (landed) done = true
      else tried.push({ pick: choice.route.pick, reason: "check" })
    }
  }
  return last
}

test("in a world with known chances it finds the right model for each difficulty", () => {
  // Easy work: small does it. Middling: small rarely, mid mostly. Hard: only big.
  const truth = { small: { p: [0.8, 0.1, 0.02], cost: 0.01 }, mid: { p: [0.9, 0.75, 0.05], cost: 0.06 }, big: { p: [0.95, 0.9, 0.7], cost: 0.5 } } satisfies Record<string, { p: [number, number, number]; cost: number }>
  for (const seed of [1, 2, 3]) {
    const { first, landed } = play(truth, 1800, seed)
    const share = (key: string): number => (first.get(key) ?? 0) / 300
    expect(share("1 small")).toBeGreaterThan(0.85)
    expect(share("2 mid")).toBeGreaterThan(0.85)
    expect(share("3 big")).toBeGreaterThan(0.85)
    expect(landed / 900).toBeGreaterThan(0.95)
  }
}, 60_000)

test("a cheap model listed last is still found, because some tries are spent on learning", () => {
  const { first } = play({ dear: { p: [0.9, 0.9, 0.9], cost: 0.5 }, hidden: { p: [0.9, 0.9, 0.9], cost: 0.02 } }, 1200, 4)
  expect(([1, 2, 3].reduce((sum, d) => sum + (first.get(`${d} hidden`) ?? 0), 0)) / 600).toBeGreaterThan(0.85)
})

test("a run with no known price never makes a model look cheap", () => {
  const paid = samples("mid", 30, 27, 0.4), unpriced = samples("small", 30, 10, 0).map(sample => ({ ...sample, cost: null }))
  const picked = setup([...paid, ...unpriced], { threshold: 0.99, explore: 0 }).choose(features(), [small, mid], [])
  expect(picked).toMatchObject({ kind: "route", route: { pick: { model: "mid" } } })
  // A subscription run counts with what it would have cost, and without a price it has none.
  const run = (over: object) => samplesFrom([attempt(1, { outcome: "accepted", reason: null, cost: 0, billing: "subscription", ...over })], () => ({ kind: "fix", difficulty: 1 }))[0]!.cost
  expect(run({ shadow: 0.2 })).toBe(0.2)
  expect(run({ shadow: null })).toBeNull()
})

test("a model on hardware of the owner is the cheapest there is, and one without a known price never is", () => {
  const breaker = createBreaker({ store: breakerStore(), now: () => 0 }), history = { samples: () => [...samples("small", 30, 30, 0.01), ...samples("mid", 30, 30, 0).map(sample => ({ ...sample, cost: null })), ...samples("big", 30, 30, 5)] }
  const choose = (free?: (pick: ModelPick) => boolean) => createRouter({ history, breaker, random: () => 0.99, attemptsPerModel: 3, routing: { threshold: 0.7, minSamples: 20, explore: 0.1 }, ...(free ? { free } : {}) })(features(), [small, mid, big], [])
  expect(choose()).toMatchObject({ route: { pick: { model: "small" } } })
  expect(choose(pick => pick.model === "big")).toMatchObject({ route: { pick: { model: "big" } } })
})

test("the same model from two providers is counted and switched off apart", () => {
  const at = (provider?: string): ModelPick => ({ ...small, ...(provider ? { provider } : {}) }), breaker = createBreaker({ store: breakerStore(), now: () => 0 })
  expect([breakerKey(at()), breakerKey(at("here")), modelKey(at("here"))]).toEqual(["h/small", "h@here/small", "h@here/small/low"])
  for (let i = 0; i < 3; i++) breaker.failed(at("here"), "down")
  expect(breaker.blocked(at("here"))).not.toBeNull()
  expect([breaker.blocked(at("there")), breaker.blocked(at())]).toEqual([null, null])
})
