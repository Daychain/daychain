import { describe, expect, it } from "vitest"
import { settingOf, type Setting } from "./map"
import { doorOf } from "./doors"
import { modelOf, shows, stepped, typedLines, typedNumber, withLines } from "./shows"
import { fixedBy, whence, type Held } from "./whence"

const dollars = settingOf("budgets.dayUsd")!.holds as Extract<Setting["holds"], { least: number }>
const from = (held: Partial<Held>): Held => ({ value: 1, from: "daychain", where: null, locked: false, ...held })

describe("a value", () => {
  it("is said as a person would", () => {
    expect(shows(dollars, 20)).toBe("$20")
    expect(shows(dollars, 2.5)).toBe("$2.50")
    expect(shows({ is: "minutes", least: 0 }, 1)).toBe("1 minute")
    expect(shows({ is: "switch" }, true)).toBe("On")
    expect(shows({ is: "list", of: "host", none: "Closed" }, { allowedHosts: [] })).toBe("Closed")
    expect(shows({ is: "list", of: "path", none: "None" }, ["a", "b", "c", "d"])).toBe("a, b and 2 more")
    expect(shows({ is: "text" }, "a\nb")).toBeNull()
    expect(modelOf({ type: "claude-code", model: "sonnet" })).toBe("Claude Code, sonnet")
  })

  it("keeps the form that the file gave a list", () => expect(withLines({ allowedHosts: [] }, ["a.example"])).toEqual({ allowedHosts: ["a.example"] }))

  it("goes by steps that fit, and stops at the ends", () => {
    expect(stepped(dollars, 20, 1)).toBe(25)
    expect(stepped(dollars, 0.5, 1)).toBe(0.6)
    expect(stepped({ is: "number", least: 0 }, 0, 1)).toBe(1)
    expect(stepped({ is: "number", least: 1, most: 3 }, 3, 1)).toBeNull()
    expect(stepped({ is: "number", least: 1, most: 3 }, 1, -1)).toBeNull()
  })

  it("is read from what somebody typed, and says what is wrong", () => {
    expect(typedNumber(dollars, "$ 12,5")).toEqual({ value: 12.5 })
    expect(typedNumber(dollars, "many")).toEqual({ wrong: "This is not a number." })
    expect(typedNumber({ is: "number", least: 1, most: 5 }, "9")).toEqual({ wrong: "The most is 5." })
    expect(typedNumber({ is: "number", least: 1, none: "No limit" }, "")).toEqual({ value: null })
    expect(typedLines(" a \n\nb\na")).toEqual(["a", "b"])
  })
})

describe("where it comes from", () => {
  it("is Daychain, unless the factory also builds on parts of others", () => {
    expect(whence(from({ from: "import" }), false, 0)).toBe("As it came with Daychain")
    expect(whence(from({ from: "import" }), true, 0)).toBe("From the shared parts of this factory")
    expect(whence(from({ from: "organization" }), true, 0)).toBe("From your organization")
  })

  it("names who fixed it", () => {
    expect(fixedBy(settingOf("limits.slots")!, from({}))).toBeNull()
    expect(fixedBy(settingOf("limits.slots")!, from({ from: "organization" }))).toBe("Fixed by your organization")
    expect(fixedBy(settingOf("autonomy.publish")!, from({}))).toBe("Fixed in Daychain")
  })

  it("reads what the record says about a change", () => {
    const { said, input } = doorOf("autonomy.merge")!
    expect(said!("garden-shop, step: merge, mode: ask")).toEqual({ value: "ask" })
    expect(said!("garden-shop, step: plan, mode: ask")).toBeNull()
    expect(input("auto", "shop")).toEqual({ project: "shop", step: "merge", mode: "auto" })
    expect(doorOf("limits.slots")).toBeNull()
  })
})
