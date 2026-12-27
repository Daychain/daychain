import { describe, expect, test } from "bun:test"
import { isTheirs, plainly, sentence } from "../../src/core/said"
import { engineState, type Result } from "../../src/core"
import { profileOf, routeOf, world } from "./helpers"

// As providers and machines really said it.
const CREDIT = 'judge from stage: 402: {"message":"Insufficient credits. Add credit to go on.","type":"insufficient_quota","code":402}'

describe("a fault from outside", () => {
  test("is told as what it is and what somebody can do", () => {
    expect([
      CREDIT, 'judge from stage: 401: {"message":"Invalid API key.","type":"authentication_error"}', "maker from stage: connect ECONNREFUSED 127.0.0.1:58616", "maker from far: getaddrinfo ENOTFOUND api.example.com",
      "The finished work could not be read as a whole: a/b:free from stage: 429 Too Many Requests", "gpt-9: You've hit your usage limit. It resets at 14:00.", "maker from stage: 503: Service Unavailable", "database or disk is full", "ENOSPC: no space left on device, write",
    ].map(plainly)).toEqual([
      "The credit for judge from stage is used up. Add credit at the provider.", "The provider refuses the key or the sign-in for judge from stage. Renew it.", "The program on this machine that answers for maker from stage does not run. Start it again.",
      "The provider of maker from far cannot be reached. If that lasts, look whether this machine is online.", "The provider lets a/b:free from stage do no more for now, because its limit is reached.", "The provider lets gpt-9 do no more for now, because its limit is reached.",
      "The provider of maker from stage has trouble of its own.", "The disk of this machine is full. Make room on it.", "The disk of this machine is full. Make room on it.",
    ])
  })

  test("that nobody knows is told as it came, and a number in it means nothing", () => {
    for (const text of ["The model did not answer.", "It took 402 seconds.", "Attempt 401 is not running.", "Nothing came back for 5 minutes, so it was given up."]) expect([plainly(text), isTheirs(text)]).toEqual([text, false])
    expect([sentence("It is full"), sentence("Is it?"), sentence('It said "no."')]).toEqual(["It is full.", "Is it?", 'It said "no."'])
  })

  test("reaches people in those words, and whoever looks why finds what the provider said", async () => {
    const w = world(), { goal, tasks: [task] } = await w.running(), broke: Result = { kind: "infra", cause: "model", detail: CREDIT }
    w.until(task!, "review")
    w.step(task!, broke)
    expect(w.store.task(task!)!.reason).toBe("The credit for judge from stage is used up. Add credit at the provider. Trying again in 30 seconds.")
    expect(w.store.attempts(0).at(-1)!.detail).toBe(CREDIT)
    w.until(task!, "merged")
    w.goalStep(goal, "validate", broke)
    expect(w.store.goal(goal)!.reason).toBe("The credit for judge from stage is used up. Add credit at the provider.")
  })

  test("that only its provider can end is waited for, however long that takes", async () => {
    const w = world(), { goal, tasks: [task] } = await w.running(), broke: Result = { kind: "infra", cause: "model", detail: CREDIT }, wait = (row: { held: { retryAt: number } | null }): void => { w.clock.now = row.held!.retryAt }
    w.until(task!, "review")
    for (let n = 0; n < 20; n++) { w.step(task!, broke); wait(w.store.task(task!)!) }
    expect(w.store.task(task!)).toMatchObject({ stage: "review", parked: false, tries: 0 })
    w.until(task!, "merged")
    for (let n = 0; n < 20; n++) { w.goalStep(goal, "validate", broke); wait(w.store.goal(goal)!) }
    expect(w.store.goal(goal)!.state).toBe("validating")
  })
})

test("a daily limit that has room left, only not for another step, is not said to be used up", async () => {
  const w = world({ profile: profileOf("budgets: { dayUsd: 0.1 }") }), { goal, tasks: [task] } = await w.running(), lease = w.journal.begin({ goal, task: task!, stage: "code", role: "coder", route: routeOf(), reserveUsd: 0.05, writes: [] })
  w.store.spend(lease.attempt!, { fresh: 0, cached: 0, output: 0, usd: 0.06, billing: "metered" })
  expect(engineState(w.store, w.flow).reason).toBe("$0.06 of today's limit of $0.1 is spent, and what is left is too little for another step. Work goes on after midnight, or when a person raises the limit.")
  w.store.spend(lease.attempt!, { fresh: 0, cached: 0, output: 0, usd: 0.06, billing: "metered" })
  expect(engineState(w.store, w.flow).reason).toStartWith("Today's limit of $0.1 is used up ($0.12 spent).")
})
