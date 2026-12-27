import { cleanup, render } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import type { Task } from "@protocol"
import { STATES, stateOfAttempt, stateOfFactory, stateOfGoal, stateOfTask, stateOfVerdict, stateOfWorkstream, type State } from "../states"
import { StateMark } from "./StateMark"

afterEach(cleanup)
const all = Object.keys(STATES) as State[]
const sources = Object.entries(import.meta.glob<string>("../**/*.tsx", { query: "?raw", import: "default", eager: true })).filter(([file]) => !file.includes(".test."))

describe("the state mark", () => {
  it("has a shape of its own for every state, so colour is never the only difference", () => {
    const shapes = all.map((state) => render(<StateMark of={state} />).container.querySelector("svg")!.innerHTML)
    expect(new Set(shapes).size).toBe(all.length)
  })

  it("is read out by its word, and says nothing where the word stands beside it", () => {
    const { container, getByRole } = render(<StateMark of="stuck" />)
    expect(getByRole("img", { name: "Stuck" })).toBeTruthy()
    expect(container.querySelector("[aria-hidden]")).toBeNull()
    cleanup()
    expect(render(<StateMark of="stuck" quiet />).container.querySelector('svg[aria-hidden="true"]:not([role])')).not.toBeNull()
  })

  it("is the only place where the mark of a state is drawn", () => {
    expect(sources.filter(([file, text]) => /className=.{0,3}mark[ "`-]/.test(text) && !file.endsWith("StateMark.tsx")).map(([file]) => file)).toEqual([])
  })
})

describe("what state a thing is in", () => {
  const task = (more: Partial<Task>) => ({ status: "todo", waiting: false, reason: "", blockedBy: [], ...more }) as Task
  it("tells stuck from waiting its turn", () => {
    expect(stateOfTask(task({ status: "in_progress", stage: "blocked", reason: "The tests fail." }))).toBe("stuck")
    expect(stateOfTask(task({ stage: "blocked", blockedBy: ["T1"], reason: "Blocked by T1" }))).toBe("blocked")
    expect(stateOfTask(task({ status: "in_progress", waiting: true }))).toBe("waiting")
  })

  it("puts what waits on you first, and not reachable before that", () => {
    expect(stateOfWorkstream({ state: "running", waiting: 1, working: 3 })).toBe("waiting")
    expect(stateOfWorkstream({ state: "unreachable", waiting: 1, working: 3 })).toBe("away")
    expect(stateOfWorkstream({ state: "paused", waiting: 0, working: 0 })).toBe("paused")
    expect(stateOfFactory(true, "down", [])).toBe("away")
    expect(stateOfFactory(false, "down", [])).toBe("out")
    expect(stateOfAttempt.infra).toBe("stuck")
  })

  it("says of a goal first that it waits for you, then that it is stuck, then that somebody works", () => {
    const goal = (state: Parameters<typeof stateOfGoal>[0]["state"], questions = 0) => ({ state, questions })
    expect(stateOfGoal(goal("running", 1), { working: true, stuck: true })).toBe("waiting")
    expect(stateOfGoal(goal("paused", 1))).toBe("waiting")
    expect(stateOfGoal(goal("running"), { working: true, stuck: true })).toBe("stuck")
    expect([stateOfGoal(goal("running"), { working: true }), stateOfGoal(goal("running")), stateOfGoal(goal("validating"))]).toEqual(["working", "in_progress", "in_review"])
    // What is over stays over, whatever else is known about it.
    expect([stateOfGoal(goal("done", 1)), stateOfGoal(goal("canceled", 1), { working: true })]).toEqual(["done", "canceled"])
  })

  it("never shows as done what is not proven or not all right", () => {
    // Red only for what was tried and does not hold.
    expect(stateOfGoal({ state: "done_with_exceptions", questions: 0 })).toBe("unproven")
    expect(stateOfGoal({ state: "done_with_exceptions", questions: 0, points: { wrong: 0 } })).toBe("unproven")
    expect(stateOfGoal({ state: "done_with_exceptions", questions: 0, points: { wrong: 2 } })).toBe("wrong")
    expect(stateOfVerdict).toEqual({ pass: "done", fail: "wrong", unproven: "todo" })
  })
})
