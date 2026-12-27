// The sentences of "For you", one by one.

import { describe, expect, it } from "vitest"
import { asked } from "../ask/samples"
import { anna, colleague } from "../goal/samples"
import { answersIn, answersOf, byPerson, endOf, farOf, goalNamedIn, isMine, lineOf, remarkIs, type Decision } from "./words"

const me = { id: "anna", name: "Anna" }
const program = (who: string | null) => ({ kind: "program", id: "helper", name: "helper", for: who, through: "app" })
const decision = (more: object): Decision => ({ id: "d_1", project: "shop", by: anna, summary: "Approved it", why: "", task: null, at: 1, ...more }) as unknown as Decision

describe("whose it is", () => {
  it("is yours when you did it or a program did it for you, and nobody else's", () => {
    expect(isMine(anna, me)).toBe(true)
    expect(isMine(program("Anna"), me)).toBe(true)
    expect(isMine(program("Ben"), me)).toBe(false)
    expect(isMine({ ...anna, id: "ben", name: "Anna" }, me)).toBe(false)
    expect(isMine(colleague("anna", "Anna"), me)).toBe(false)
  })

  it("was decided by a person also when a program said it for them, and never when the team did", () => {
    expect(byPerson(decision({}))).toBe(true)
    expect(byPerson(decision({ by: program("Ben") }))).toBe(true)
    expect(byPerson(decision({ by: program(null) }))).toBe(false)
    expect(byPerson(decision({ by: colleague("planner-1", "Mira") }))).toBe(false)
  })
})

describe("what was answered", () => {
  it("has the words, who it was and how far it got", () => {
    const [answer, ...rest] = answersOf([asked(), asked({ id: "Q1", answered: { by: anna, option: null, words: "Both, please", at: 5, state: "received" } as never })], me)
    expect(rest).toEqual([])
    expect(answer).toMatchObject({ id: "Q1", words: "Both, please", mine: true, at: 5 })
    expect(farOf(answer!, undefined)).toBe("The team has it")
    expect(farOf(answer!, { state: "done" })).toBe("Its goal is done")
    expect(farOf(answer!, { state: "canceled" })).toBe("Its goal was stopped")
  })

  it("comes out of the decisions of people, without words that nobody said", () => {
    const all = answersIn([decision({ summary: "Agreed to what G2 does", why: "No remarks." }), decision({ id: "d_2", by: colleague("planner-1", "Mira") }), decision({ id: "d_3", why: "Only who asked for it", task: "T4" })], me)
    expect(all.map(({ id, words, state, about }) => ({ id, words, state, about }))).toEqual([
      { id: "d_1", words: "", state: null, about: { kind: "goal", id: "G2" } },
      { id: "d_3", words: "Only who asked for it", state: null, about: { kind: "task", id: "T4" } },
    ])
    // Nobody knows how far it is, so nothing is said of it.
    expect(farOf(all[0]!, { state: "running" })).toBe("")
  })

  it("finds a goal only where one is named", () => {
    expect(goalNamedIn("Agreed to what G12 does")).toEqual({ kind: "goal", id: "G12" })
    expect(goalNamedIn("Asked a stronger colleague for BG12")).toBeNull()
  })
})

describe("one line", () => {
  it("is the first one, and not longer than a list can bear", () => {
    expect(lineOf("  First\tone \nsecond")).toBe("First one")
    expect(lineOf("a".repeat(300), 10)).toBe(`${"a".repeat(9)}…`)
    expect(lineOf("")).toBe("")
  })

  it("says what became of a wish and of a remark without saying more than is known", () => {
    expect(endOf({ state: "done_with_exceptions" })).toContain("not every point")
    expect(remarkIs({ settled: true, told: null }).says).toBe("It is dealt with")
    expect(remarkIs({ settled: false, told: null }).says).toContain("next reads it first")
  })
})
