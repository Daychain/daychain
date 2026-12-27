import { describe, expect, it } from "vitest"
import { actionOf } from "../actions"
import { clashes, firstKeys } from "../keys"
import "./tabs"

describe("the action to say a wish", () => {
  it("has a key that no other action has", () => {
    const action = actionOf("goal.new")
    for (const apple of [true, false]) {
      const keys = firstKeys(action, apple)
      expect(keys.length).toBeGreaterThan(0)
      for (const key of keys) expect(clashes(action.id, key).map(({ id }) => id)).toEqual([])
    }
  })
})
