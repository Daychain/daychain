import { describe, expect, it } from "vitest"
import { cleanLines, factLines, letterOf, type Facts } from "./letter"

const facts: Facts = { version: "0.1.0", through: "in Chrome 148", page: "The page “Home”", window: "A window of 1440 by 900, dark", lines: [] }
// Put together here, so that no file of the repository has the form of a key in it.
const KEY = ["sk", "ant", "api03", "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6"].join("-")

describe("the letter of a report", () => {
  it("is the words of the person and the lines that the window lists, and nothing else", () => {
    const { text, title, kind } = letterOf("  The list jumped.\nTwice.  ", "fault", facts)
    expect(text).toBe(["The list jumped.\nTwice.", "", ...factLines(facts)].join("\n"))
    expect({ title, kind }).toEqual({ title: "The list jumped.", kind: "fault" })
  })
  it("has a title that stands in the text letter for letter, however long the words are", () => {
    for (const words of ["word ".repeat(200), "x".repeat(900), "short"]) {
      const { title, text } = letterOf(words, "wish", facts)
      expect(title.length).toBeLessThanOrEqual(200)
      expect(text.startsWith(title)).toBe(true)
    }
  })
  it("says so when the version is not known", () => expect(factLines({ ...facts, version: null })[0]).toBe("Daychain of a version that is not known, in Chrome 148"))
})

describe("the lines of the app itself", () => {
  it("leaves out every line that could name something of the owner", () => {
    const foreign = [`The key ${KEY} was refused`, "Opened /Users/anna/shop/plan.txt", "Asked https://shop.example/orders", "The computer build.garden.example did not answer", "Mail to anna@garden.example", "The project Garden shop was opened", "Opened C:\\work\\shop", "Read ~/shop/a"]
    const own = ["10:02 The window was opened.", "10:03 The service was started again."]
    expect(cleanLines([...own, ...foreign], ["Garden shop"])).toEqual(own)
  })
})
