// What the factory reports by itself, read from an engine that follows a script.

import { expect, test } from "bun:test"
import type { Contract, ValidationRun } from "../../../engine/src/contract"
import type { Lesson } from "../../../engine/src/loop/lessons"
import type { Refusal } from "../../../engine/src/loop/refusals"
import { EngineSaidNo } from "../../src/engines/socket"
import { openSources } from "../../src/loop/sources"
import { rows, setup } from "./helpers"
import { DAY, START } from "./stand-in"

const HOUR = DAY / 24
const assertion = (id: string, title: string) => ({ id, title, behaviour: `${title}, and nothing else.`, surface: "terminal", requires: [], promise: null }) as unknown as Contract["assertions"][number]
const goalFile = (id: string, over: { state?: string; origin?: unknown; result?: string; findings?: unknown[]; ended?: number } = {}) => ({
  goal: { id, title: "Say hello", state: over.state ?? "done_with_exceptions", origin: over.origin ?? null, created: START - DAY, reason: "" },
  contracts: [{ goal: id, version: 1, assertions: [assertion("VAL-A-001", "A stranger is greeted"), assertion("VAL-A-002", "Ana is greeted")] }],
  validations: [{ id: "V1", goal: id, contract: 1, revision: "c0ffee", endedAt: over.ended ?? START, verdicts: [{ assertion: "VAL-A-001", result: over.result ?? "fail", observed: "It says \"I asked for nobody\".", evidence: [] }, { assertion: "VAL-A-002", result: "pass", observed: "", evidence: [] }], evidence: [] } as unknown as ValidationRun],
  findings: over.findings ?? [],
})
const finding = (over: Record<string, unknown> = {}) => ({ id: "F1", task: null, assertion: null, by: 9, severity: "major", where: "the help page", what: "The help names a command that is not there", example: "greet --help", state: "open", ...over })
const pattern: Refusal = { signature: "review:error swallow write", reason: "review", times: 4, tasks: ["T1", "T2"], example: "write errors swallowed", role: "coder", last: "attempt:9" }
const lesson: Lesson = { id: "lesson-1", title: "Reviewers keep refusing this: write errors swallowed", body: "Look for it.", status: "current", signature: pattern.signature, example: null, times: 4, costUsd: 1, adopted: { by: "person:anna", at: START }, person: null, measured: null }

function made(answers: Record<string, unknown>) {
  const s = setup(), asked: string[] = [], trouble: string[] = []
  const engine = { async get<T>(path: string): Promise<T> {
    const name = path.split("?")[0]!
    asked.push(name)
    if (!Object.hasOwn(answers, name)) throw new EngineSaidNo(404, "There is nothing at this address.")
    const gives = answers[name]
    if (gives instanceof Error) throw gives
    return gives as T
  } }
  const open = () => openSources({ loop: s.loop, engine: project => (project === "shop" ? engine : null), now: () => s.clock.now, trouble: (_project, line) => void trouble.push(line) })
  const picture = (...ids: string[]) => ({ goals: ids.map(id => (answers[`/goals/${id}`] as ReturnType<typeof goalFile>).goal), tasks: [] }) as never
  return { ...s, asked, trouble, open, picture, answers }
}

test("what the tester met is reported once, whoever asks again and whenever the service starts", async () => {
  const s = made({ "/goals/G1": goalFile("G1", { findings: [finding(), finding({ id: "F2", task: "T1", what: "A task's own" }), finding({ id: "F3", state: "fixed", what: "Repaired by then" }), finding({ id: "F4", assertion: "VAL-A-001", what: "Known as a point" })] }) })
  for (let start = 0; start < 3; start++) { const sources = s.open(); for (let look = 0; look < 3; look++) { sources.see("shop", s.picture("G1")); await sources.quiet() } }
  expect(rows(s.loop).map(({ title, times, about }) => [title, times, about]).sort()).toEqual([["A stranger is greeted", 1, "product"], ["The help names a command that is not there", 1, "product"]])
  expect(s.asked.filter(path => path === "/goals/G1")).toHaveLength(1)
  expect(s.trouble).toEqual([])
})

test("a canceled goal, one of long ago and a repair that did not hold report nothing of what they were meant to reach", async () => {
  const s = made({ "/goals/G1": goalFile("G1", { state: "canceled" }), "/goals/G2": { ...goalFile("G2"), goal: { ...goalFile("G2").goal, created: START - 60 * DAY } }, "/goals/G3": goalFile("G3", { origin: { kind: "signal", ref: "im:1:1" } }), "/goals/G4": goalFile("G4", { result: "unproven" }) })
  const sources = s.open()
  sources.see("shop", s.picture("G1", "G2", "G3", "G4"))
  await sources.quiet()
  expect(rows(s.loop)).toEqual([])
  expect(s.asked.filter(path => path.startsWith("/goals"))).toEqual(["/goals/G3", "/goals/G4"])
})

test("an engine that does not answer is asked again, and nothing is lost", async () => {
  const s = made({ "/goals/G1": goalFile("G1") }), whole = s.answers["/goals/G1"], seen = s.picture("G1"), sources = s.open()
  s.answers["/goals/G1"] = new Error("The line broke.")
  sources.see("shop", seen)
  await sources.quiet()
  expect([rows(s.loop).length, s.trouble.length]).toEqual([0, 1])
  s.answers["/goals/G1"] = whole
  sources.see("shop", seen)
  await sources.quiet()
  expect(rows(s.loop)).toHaveLength(1)
})

test("the same refusal is one improvement about the team, counted again only when it happened again", async () => {
  const s = made({ "/refusals": [pattern] }), sources = s.open(), look = async () => { sources.see("shop", { goals: [], tasks: [] }); await sources.quiet() }
  for (let i = 0; i < 4; i++) { await look(); s.clock.now += 7 * HOUR }
  expect(rows(s.loop)).toMatchObject([{ about: "team", kind: "upkeep", times: 1 }])
  s.answers["/refusals"] = [{ ...pattern, last: "attempt:12" }]
  await look()
  expect(rows(s.loop)).toMatchObject([{ times: 2 }])
  // Not at every picture: an engine gives one every few seconds.
  const before = s.asked.length
  await look()
  expect(s.asked.length).toBe(before)
  expect(s.trouble).toEqual([])
})

test("a lesson that somebody took over is the repair of that refusal, and it is watched from then on", async () => {
  const s = made({ "/refusals": [pattern], "/lessons": [{ ...lesson, status: "draft", adopted: null }] }), sources = s.open(), look = async () => { sources.see("shop", { goals: [], tasks: [] }); await sources.quiet(); s.clock.now += 7 * HOUR }
  await look()
  expect(rows(s.loop)[0]!.state).not.toBe("watching")
  s.answers["/lessons"] = [{ ...lesson, adopted: { by: "person:anna", at: s.clock.now } }, { ...lesson, id: "lesson-2", signature: "check:something else" }, { ...lesson, id: "lesson-3", signature: null }]
  await look()
  expect(rows(s.loop)).toMatchObject([{ state: "watching", reason: expect.stringContaining("The team was told to do it differently") }])
  // Somebody says that it is back. The same lesson does not repair it a second time.
  const { number } = rows(s.loop)[0]!
  s.loop.back(number, "It is there again.", { kind: "person", id: "anna", name: "Anna" })
  await look()
  expect(rows(s.loop)[0]!.state).toBe("ready")
})
