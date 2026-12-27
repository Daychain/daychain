// What a person agrees with, read from both forms of the question, and what is different from the list before.

import { describe, expect, it } from "vitest"
import { toAgree } from "../ask/samples"
import { listOf } from "./direct"
import { saidSince } from "./News"
import { agreementOf, isListOf, listIn, textsIn, type Written } from "./read"
import { notIn, sinceThen } from "./since"

const line = (id: string, title: string, more: object = {}) => ({ id, title, behaviour: `${title}, tried.`, surface: "web" as const, requires: ["screenshot"] as ("screenshot" | "video")[], ...more })
const OLD = toAgree().body
const NEW = `Agree if these 4 points are what you want. Nothing is made before you agree.
You left this open, and it was read like this:
- It is measured on a phone with an ordinary line
This will not be there:
· Old browsers get the page without pictures
This is not promised:
· The page is as fast abroad. Nobody can measure a line in another country from here.

What it will do:
You:
- The basket can be used at once
Your customers:
- The start page is there within a second
- The big picture comes without a jump
- and 1 more`
const LIST: Written = { digest: "d1", assertions: [line("P1", "The start page is there within a second"), line("P2", "The big picture comes without a jump"), line("P3", "The page works while pictures are missing"), line("P4", "The basket can be used at once")] }

describe("the question about a list", () => {
  it("has the points and what was left open in its older form", () => {
    const { parts, assumed, absent, left, more } = agreementOf(LIST, OLD)
    expect(parts).toHaveLength(1)
    expect(parts[0]!.who).toBeNull()
    expect(parts[0]!.lines.map(({ id }) => id)).toEqual(["P1", "P2", "P3", "P4"])
    expect([assumed.length, absent, left, more]).toEqual([2, [], [], 0])
  })

  it("says who does each thing in its newer form, and the owner comes last", () => {
    const { parts, assumed, absent, left } = agreementOf(LIST, NEW)
    expect(parts.map(({ who, lines }) => [who, lines.map(({ id }) => id)])).toEqual([[null, ["P3"]], ["Your customers", ["P1", "P2"]], ["You", ["P4"]]])
    expect(assumed).toEqual(["It is measured on a phone with an ordinary line"])
    expect(absent).toEqual(["Old browsers get the page without pictures"])
    expect(left).toEqual([{ title: "The page is as fast abroad", why: "Nobody can measure a line in another country from here." }])
  })

  it("is believed less than the list itself, once that says these things", () => {
    const list: Written = { digest: "d", assertions: [line("P1", "One", { who: "Your drivers" })], assumed: ["From the list"], absent: [], left: [{ title: "No app", why: "It is a page." }] }
    const { parts, assumed, absent, left } = agreementOf(list, NEW)
    expect(parts.map(({ who }) => who)).toEqual(["Your drivers"])
    expect([assumed, absent, left]).toEqual([["From the list"], [], [{ title: "No app", why: "It is a page." }]])
  })

  it("never takes a heading that it does not know for a point", () => {
    const { parts, assumed } = textsIn("Agree if\nYou left this open, and it was read like this:\n- One\nIt costs:\n- 20 dollars\nWhat it will do:\n- Two")
    expect(parts.flatMap(({ titles }) => titles)).toEqual(["Two"])
    expect(assumed).toEqual(["One", "20 dollars"])
  })

  it("is about this list in any order, and not about another one", () => {
    expect(isListOf(LIST, OLD)).toBe(true)
    expect(isListOf(LIST, NEW)).toBe(true)
    expect(isListOf({ ...LIST, assertions: LIST.assertions.slice(1) }, OLD)).toBe(false)
    expect(isListOf({ ...LIST, assertions: [line("P1", "Something else"), ...LIST.assertions.slice(1)] }, OLD)).toBe(false)
  })

  it("knows a long title whose end was cut off in it", () => {
    const list: Written = { digest: "d", assertions: [line("P1", "A very long title that nobody could fit into the question")] }
    expect(isListOf(list, "Agree\nWhat it will do:\n- A very long title that nobody…")).toBe(true)
    expect(isListOf(list, "Agree\nWhat it will do:\n- Another long title that nobody…")).toBe(false)
  })

  it("names the points until the full list is here", () => {
    expect(listIn(NEW, "s").assertions.map(({ title, who }) => [title, who])).toEqual([
      ["The basket can be used at once", "You"],
      ["The start page is there within a second", "Your customers"],
      ["The big picture comes without a jump", "Your customers"],
    ])
  })
})

describe("since the list before", () => {
  const before = [line("P1", "The page is there within a second"), line("P2", "The picture comes without a jump"), line("P3", "The opening hours are on it")]
  it("says what is new, what reads differently and what is gone, also when the numbers moved", () => {
    const since = sinceThen(before, [line("P1", "The picture comes without a jump"), line("P2", "The page is there within half a second"), line("P3", "Orders can be cancelled")])
    expect([...since.fresh]).toEqual(["P3"])
    expect([...since.was]).toEqual([["P2", "The page is there within a second"]])
    expect(since.gone).toEqual(["The opening hours are on it"])
    expect(saidSince(since)).toBe("One point is new, one reads differently and one is gone.")
  })
  it("says nothing when only the end of a sentence changed", () => expect(saidSince(sinceThen(before, before.map((each) => ({ ...each, title: `${each.title}.` }))))).toBe(""))
  it("finds own words word for word or not at all", () => {
    expect(notIn(["The hours are on it.", "A map"], ["the hours  are on it", "A picture of a map"])).toEqual(["A map"])
  })
})

describe("the list as a person left it", () => {
  it("keeps every word of the person, and how the untouched points are tried", () => {
    const made = listOf(LIST.assertions, [
      { key: "P1", was: "The start page is there within a second", text: "The start page is there within a second" },
      { key: "P2", was: "The big picture comes without a jump", text: "No picture jumps,  ever " },
      { key: "P3", was: "x", text: "   " },
      { key: "own-1", was: null, text: "The hours are on it" },
    ])
    expect(made).toEqual([
      { id: "P1", title: "The start page is there within a second", behaviour: "The start page is there within a second, tried.", surface: "web", requires: ["screenshot"] },
      { id: "P2", title: "No picture jumps, ever", behaviour: "No picture jumps, ever", surface: "web", requires: ["screenshot"] },
      { id: "OWN-1", title: "The hours are on it", behaviour: "The hours are on it", surface: "web", requires: [] },
    ])
  })
})
