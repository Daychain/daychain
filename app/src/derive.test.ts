import { describe, expect, it } from "vitest"
import { holdLayout, matches } from "./derive"

describe("matches", () => {
  it("needs every word, in any order and case", () => {
    expect(matches("refund t1", "T1-05.1", "Refund a payment")).toBe(true)
    expect(matches("refund card", "T1-05.1", "Refund a payment")).toBe(false)
    expect(matches("", "anything")).toBe(true)
  })
})

describe("holdLayout", () => {
  const held = [
    { group: "in_review", ids: ["a", "b"] },
    { group: "todo", ids: ["c", "d"] },
  ]

  it("keeps every row where it was, even when its group changed", () => {
    const fresh = [
      { group: "in_review", ids: ["b"] },
      { group: "todo", ids: ["d", "c"] },
      { group: "done", ids: ["a"] },
    ]
    expect(holdLayout(held, fresh)).toEqual(held)
  })

  it("drops rows that are gone and adds new rows at the end of their group", () => {
    const fresh = [
      { group: "waiting", ids: ["x"] },
      { group: "in_review", ids: ["y", "a"] },
      { group: "todo", ids: ["c"] },
    ]
    expect(holdLayout(held, fresh)).toEqual([
      { group: "waiting", ids: ["x"] },
      { group: "in_review", ids: ["a", "y"] },
      { group: "todo", ids: ["c"] },
    ])
  })

  it("removes a group that became empty", () => {
    expect(holdLayout(held, [{ group: "todo", ids: ["c"] }])).toEqual([{ group: "todo", ids: ["c"] }])
  })
})
