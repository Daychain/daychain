import { describe, expect, it } from "vitest"
import { settings } from "./map"
import { PLACES, pageOfSetting, placeOf } from "./places"
import { EXTRAS, find } from "./search"

const titles = (text: string): string[] => find(text).hits.map((hit) => (hit.kind === "setting" ? hit.entry.key : hit.extra.id))

describe("the search", () => {
  it.each([
    ["payment", "paths.sensitive"],
    ["how much", "budgets.dayUsd"],
    ["quiet", "alerts.quiet"],
    ["bigger letters", "look.text"],
    ["who may", "people/<person>/role"],
  ])("finds the right row first for %s", (words, first) => expect(titles(words)[0]).toBe(first))

  it.each([["quite", "alerts.quiet"], ["dark", "look.theme"], ["time zone", "service.zone"], ["How much money?", "budgets.dayUsd"]])("understands %s", (words, first) => expect(titles(words)[0]).toBe(first))

  it("shows a page whose name was typed above everything else, and others below", () => {
    expect(find("models").pages.map(({ id }) => id)).toContain("models")
    expect(find("shortcut").more.map(({ id }) => id)).toContain("keyboard")
  })

  it("finds nothing for what does not exist, and nothing for nothing", () => {
    for (const words of ["qqqq", "", "  ?! "]) expect(find(words)).toEqual({ pages: [], hits: [], more: [] })
  })

  it("shows the same thing once", () => {
    for (const words of ["limit", "model", "keys", "tell me", "how much", "who may", "quiet"]) expect(new Set(titles(words)).size).toBe(titles(words).length)
  })
})

describe("the pages", () => {
  it("have a place for every setting of the map, and a name each", () => {
    for (const entry of settings) expect(placeOf(pageOfSetting(entry)), entry.key).toBeTruthy()
    expect(new Set(PLACES.map(({ title }) => title)).size).toBe(PLACES.length)
    for (const { place } of EXTRAS) expect(placeOf(place)).toBeTruthy()
  })
})
