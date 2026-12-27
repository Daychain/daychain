// What stands on Home, in which order and in which words.

import { describe, expect, it } from "vitest"
import type { Factory } from "../factory"
import { factsOf, headOf, markOf, newsOf, onItsWay, provenIn, saysOf, sinceOf, whyOnHold, type Agent, type Goal, type GoalPicture, type Project, type Task, type Work } from "./order"

const factory = { id: "garden" } as Factory
const project = { id: "shop", name: "Garden shop" }
const NOW = new Date(2026, 11, 27, 10, 0).getTime()

const goal = (over: Partial<Goal> = {}): Goal => ({ id: "G1", project: "shop", title: "Search", text: "Search", state: "running", questions: 0, tasks: { all: 4, done: 1 }, created: 1, updated: 1, ...over }) as Goal
const task = (over: Partial<Task> = {}): Task => ({ id: "T1", goal: "G1", title: "The search box", status: "in_progress", stage: "code", waiting: false, blockedBy: [], ...over }) as Task
const agent = (over: Partial<Agent> = {}): Agent => ({ id: "coder-1", name: "Coder 1", state: "working", task: "T1", ...over }) as Agent
const work = (over: Partial<Work> = {}): Work => ({ factory, project, goal: goal(), tasks: [], agents: [], picture: null, ...over })
const checked = (...results: string[]): GoalPicture =>
  ({ contract: { assertions: results.map((_, i) => ({ id: `a${i}` })) }, validation: { ended: NOW - 1000, verdicts: results.map((result, i) => ({ assertion: `a${i}`, result: result === "said" ? "pass" : result, proof: result === "pass" ? ["P1"] : [] })) } }) as unknown as GoalPicture

describe("what waits for you", () => {
  it("is counted, and nobody hears that nothing waits when that is not known", () => {
    expect([headOf(1, 0), headOf(4, 0), headOf(4, 1), headOf(0, 0)]).toEqual(["One thing waits for you", "Four things wait for you", "Four things wait for you", "Nothing waits for you"])
    expect(headOf(0, 1)).toBe("We do not know yet what waits for you")
  })
})

describe("what is new", () => {
  it("counts what was finished and tried since then", () => {
    const goals = [goal({ state: "done", updated: NOW }), goal({ state: "done", updated: 5 }), goal({ updated: NOW })]
    expect(newsOf(goals, [checked("pass", "fail", "fail", "unproven")], NOW - 60_000)).toEqual({ finished: 1, proven: 1, broke: 2 })
    expect(newsOf(goals, [checked("pass", "fail")], NOW)).toEqual({ finished: 1, proven: 0, broke: 0 })
  })
  it("is two facts at most, and what went wrong is one of them", () => {
    expect(factsOf({ finished: 1, proven: 9, broke: 2 })).toEqual(["one goal was finished", "two promises did not hold when they were tried"])
    expect(factsOf({ finished: 0, proven: 6, broke: 2 })).toEqual(["two promises did not hold when they were tried", "six were proven"])
    expect(sinceOf(NOW - 86_400_000, NOW, { finished: 1, proven: 9, broke: 0 })).toMatch(/^Since yesterday, .+: one goal was finished and nine promises were proven\.$/)
  })
  it("is said when it is nothing, but not to who looks for the first time", () => {
    const nothing = { finished: 0, proven: 0, broke: 0 }
    expect(sinceOf(NOW, NOW, nothing)).toMatch(/^Nothing new since /)
    expect(sinceOf(null, NOW, nothing)).toBe("")
    // A list could not be read, so something may be new.
    expect(sinceOf(NOW, NOW, nothing, false)).toBe("")
  })
})

describe("a goal in one sentence", () => {
  it("says who does what", () => {
    expect(saysOf(work({ tasks: [task()], agents: [agent()] }))).toBe("Coder 1 works on “The search box”.")
    expect(saysOf(work({ tasks: [task({ stage: "review" })], agents: [agent({ name: "Reviewer 2" })] }))).toBe("Reviewer 2 reads “The search box”.")
    expect(saysOf(work({ tasks: [task(), task({ id: "T2" })], agents: [agent(), agent({ id: "b", name: "Coder 2", task: "T2" })] }))).toBe("Coder 1 and Coder 2 work on it.")
    expect(saysOf(work())).toBe("1 of 4 pieces is made. The next one starts by itself.")
  })
  it("says what did not hold before anything else", () => {
    const of = work({ tasks: [task()], agents: [agent()], picture: checked("pass", "fail", "pass") })
    expect(saysOf(of)).toBe("One promise did not hold when it was tried. Coder 1 repairs it.")
    expect(provenIn(of)).toEqual({ proven: 2, wrong: 1, all: 3 })
    // Somebody says that it holds, and there is nothing to look at.
    expect(provenIn({ ...of, picture: checked("pass", "said") })).toEqual({ proven: 1, wrong: 0, all: 2 })
    // A list that nobody agreed with yet promises nothing.
    expect(provenIn({ ...of, goal: goal({ state: "contract" }) })).toBeNull()
  })
  it("never repeats the words of the machine", () => {
    for (const state of ["draft", "contract", "planned", "paused", "validating"] as const) expect(saysOf(work({ goal: goal({ state, reason: "The engine says: \"attempt 27\"" }) }))).not.toMatch(/engine|attempt/)
  })
})

describe("what is on its way", () => {
  it("has those that move first, and leaves out what stands somewhere else", () => {
    const all = [
      work({ goal: goal({ id: "old", created: 1 }) }),
      work({ goal: goal({ id: "new", created: 9 }) }),
      work({ goal: goal({ id: "turn", state: "planned" }) }),
      work({ goal: goal({ id: "list", state: "planned", questions: 1 }) }),
      work({ goal: goal({ id: "held" }), tasks: [task({ stage: "blocked" })] }),
      work({ goal: goal({ id: "over", state: "done" }) }),
    ]
    const { moves, turn, stuck } = onItsWay(all)
    expect([moves, turn, stuck].map((some) => some.map((each) => each.goal.id))).toEqual([["new", "old"], ["turn"], ["held"]])
    expect(markOf(all[4]!)).toBe("stuck")
  })

  it("has what somebody else must answer, and never says that it waits for you", () => {
    const list = work({ goal: goal({ id: "list", state: "planned", questions: 1 }), others: true })
    expect(onItsWay([list]).turn).toEqual([list])
    expect(saysOf(list)).toBe("Work starts when a member or an owner agrees.")
    expect(markOf(list)).not.toBe("waiting")
    expect(markOf(work({ goal: goal({ questions: 1 }), others: true }))).not.toBe("waiting")
  })
})

describe("why nothing new starts", () => {
  it("is said for each reason, also for one that this app does not know", () => {
    const of = (...reasons: string[]) => whyOnHold({ holds: reasons.map((reason) => ({ reason })) as Project["holds"] })
    expect(of("person")).toBe("Somebody paused it. It goes on when an owner says so.")
    expect(of("limit")).not.toMatch(/[$€]|token|budget/i)
    expect(of("moonlight")).toBe("Nothing new starts there.")
  })
})
