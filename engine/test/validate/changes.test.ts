import { describe, expect, test } from "bun:test"
import { changesBetween } from "../../src/validate/surfaces/changes.ts"

const list = (...items: string[]) => ["- heading \"List\" [level=1] [ref=e2]", "- list [ref=e9]:", ...items.flatMap((item, index) => [`  - listitem [ref=e${index * 3 + 10}]:`, `    - generic [ref=e${index * 3 + 11}]: ${item}`, `    - button "Delete: ${item}" [ref=e${index * 3 + 12}] [cursor=pointer]`])].join("\n")

describe("what changed on a page", () => {
  test("names all that went with the thing that was deleted, whatever its refs are now", () => {
    expect(changesBetween(list("Milk", "Bread", "Eggs", "Tea"), list("Milk", "Tea"))).toEqual(["Gone: generic: Bread", 'Gone: button "Delete: Bread"', "Gone: generic: Eggs", 'Gone: button "Delete: Eggs"'])
  })
  test("counts what is there more than once", () => {
    expect(changesBetween(list("Tea", "Tea", "Tea"), list("Tea"))).toHaveLength(4)
    expect(changesBetween(list("Tea"), list("Tea", "Tea"))).toEqual(["New: generic: Tea", 'New: button "Delete: Tea"'])
  })
  test("says so when only the order changed, or nothing", () => {
    expect(changesBetween(list("Tea", "Milk"), list("Milk", "Tea"))).toEqual(["The same lines are there, in another order."])
    expect(changesBetween(list("Tea"), list("Tea").replace("[ref=e2]", "[active] [ref=f3e2]"))).toEqual(["Nothing in its text is different."])
  })
  test("stays short when everything is different", () => {
    const many = (word: string) => Array.from({ length: 500 }, (_, index) => `- text: ${word} ${index} ${"x".repeat(1000)}`).join("\n")
    const told = changesBetween(many("old"), many("new"))
    expect(told).toHaveLength(22)
    expect(told[10]).toBe("Gone: 490 more lines")
    expect(Math.max(...told.map((line) => line.length))).toBeLessThan(220)
  })
})
