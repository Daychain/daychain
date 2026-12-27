import { expect, test } from "bun:test"
import type { Question } from "../../src/contract"
import { mergesFrom, outcomes, type OutcomeSource } from "../../src/loop/outcomes"
import { attempt } from "../plan/helpers"

const question = (id: string, over: Partial<Question>): Question => ({ id, class: "legal", task: null, goal: null, question: "", advice: "", options: [], state: "answered", answer: "a", at: 150, ...over })
const source = (over: Partial<Record<keyof OutcomeSource, unknown[]>> = {}): OutcomeSource => {
  const data = { merges: [], attempts: [], questions: [], goals: [], signals: [], ...over } as Record<string, unknown[]>
  return Object.fromEntries(Object.entries(data).map(([name, rows]) => [name, () => rows])) as unknown as OutcomeSource
}

test("nothing merged gives unknown, never zero", () => {
  expect(outcomes(source(), 0, 1000)).toMatchObject({ merges: 0, signalToMerge: null, goalToMerge: null, triesPerMerge: null, costPerMerge: null, refusedShare: { cost: null, time: null }, questions: { asked: 0, perMerge: null, avoidable: 0 } })
})

test("time runs from the first report of the goal to each merge", () => {
  const merges = [{ task: "T1", goal: "G1", at: 200 }, { task: "T2", goal: "G1", at: 400 }, { task: "T3", goal: "G2", at: 300 }, { task: "T4", goal: "G1", at: 5000 }]
  const result = outcomes(source({ merges, goals: [{ id: "G1", created: 100 }, { id: "G2", created: 290 }], signals: [{ goal: "G1", firstSeen: 60 }, { goal: "G1", firstSeen: 50 }, { goal: null, firstSeen: 1 }] }), 100, 1000)
  expect(result.merges).toBe(3)
  expect(result.signalToMerge).toEqual({ n: 2, median: 150, p90: 350, longest: 350 })
  expect(result.goalToMerge).toEqual({ n: 3, median: 100, p90: 300, longest: 300 })
})

test("tries, cost and the share spent on refused work", () => {
  const attempts = [
    attempt(1, { role: "tester", outcome: "accepted", reason: null, started: 0, ended: 50, cost: 1 }),
    attempt(2, { started: 100, ended: 200, cost: 2, reason: "review" }), attempt(3, { started: 200, ended: 500, cost: 3, outcome: "accepted", reason: null }),
    attempt(4, { role: "reviewer", started: 500, ended: 600, cost: 1, outcome: "accepted", reason: null }), attempt(5, { task: "T9", started: 600, ended: 700, cost: 2, reason: "check" }),
    attempt(6, { started: 700, ended: 800, cost: 0, outcome: "infra", reason: null }), attempt(7, { started: 900, ended: null, cost: 9, outcome: "running", reason: null }),
    attempt(9, { task: "T7", role: "planner", started: 0, ended: 1000, cost: 5 }), attempt(8, { task: "T8", started: 800, ended: 900, cost: 0, outcome: "accepted", reason: null }),
  ]
  const result = outcomes(source({ attempts, merges: [{ task: "T1", goal: "G1", at: 600 }, { task: "T8", goal: "G1", at: 900 }] }), 100, 1000)
  // T1: one accepted test and two code tries, the first of them before the period. T8: one.
  expect(result.triesPerMerge).toBe(2)
  expect(result.spent).toBe(8)
  expect(result.costPerMerge).toBe(4)
  expect(result.refusedShare).toEqual({ cost: 0.5, time: 0.25 })
  expect(result).toMatchObject({ lostToInfrastructure: 1, unpriced: 1 })
})

test("refusals by cause and role, most frequent first", () => {
  const attempts = [attempt(1, { reason: "check" }), attempt(2, { reason: "review", cost: 1 }), attempt(3, { reason: "review" }), attempt(4, { reason: "review", role: "tester", cost: 0.5 }), attempt(5, { reason: null })]
  expect(outcomes(source({ attempts }), 0, 2000).refusals.map(r => [r.reason, r.role, r.count, r.ms])).toEqual([["review", "coder", 2, 2000], ["review", "tester", 1, 1000], ["check", "coder", 1, 1000], ["unknown", "coder", 1, 1000]])
})

test("questions about engineering, and ones withdrawn again, were avoidable", () => {
  const questions = [question("1", {}), question("2", { class: "engineering" }), question("3", { class: "release", state: "withdrawn" }), question("4", { class: "engineering" }), question("5", { at: 9999 }), question("6", { class: "direction" }), question("7", { at: 100 })]
  expect(outcomes(source({ questions, merges: [{ task: "T1", goal: "G1", at: 200 }, { task: "T2", goal: "G1", at: 200 }] }), 100, 1000).questions).toEqual({ asked: 6, perMerge: 3, avoidable: 3, bySubject: { legal: 2, engineering: 2, release: 1, direction: 1 } })
})

test("merges are read from merged tasks only", () => {
  expect(mergesFrom([{ id: "T1", goal: "G1", stage: "merged", updated: 7 }, { id: "T2", goal: "G1", stage: "review", updated: 8 }])).toEqual([{ task: "T1", goal: "G1", at: 7 }])
})
