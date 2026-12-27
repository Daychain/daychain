// What a person changed in a list, and what goes to whoever writes the next one.

import { describe, expect, it } from "vitest"
import { changesIn, draftNow, isChanged, isDraft, noteOf, pointsOf } from "./points"

const list = [
  { id: "a", title: "People find it" },
  { id: "b", title: "It works the first time" },
  { id: "c", title: "It works on a phone" },
]

describe("a list that is changed", () => {
  it("is as it was until something is different, and spaces are no difference", () => {
    const points = pointsOf(list)
    expect(isChanged(changesIn(list, points))).toBe(false)
    expect(isChanged(changesIn(list, points.map((point) => ({ ...point, text: ` ${point.text}  ` }))))).toBe(false)
  })

  it("says what was changed, taken away and added", () => {
    const [a, b] = pointsOf(list)
    const changes = changesIn(list, [{ ...a!, text: "People find it at the top" }, { ...b!, text: "  " }, { key: "own-1", was: null, text: "My mother can\nread it" }, { key: "own-2", was: null, text: " " }])
    expect(changes).toEqual({ changed: [{ from: "People find it", to: "People find it at the top" }], gone: ["It works the first time", "It works on a phone"], added: ["My mother can read it"] })
    expect(noteOf(changes)).toBe(
      ["Write the list again, with these changes and otherwise as it is:", "- In place of “People find it”: “People find it at the top”", "- Leave out: “It works the first time”", "- Leave out: “It works on a phone”", "- Add: “My mother can read it”"].join("\n"),
    )
  })

  it("keeps the own words of a person when the list was written again meanwhile", () => {
    const draft = { of: "one", points: [...pointsOf(list), { key: "own-1", was: null, text: "My mother can read it" }], more: "And" }
    expect(draftNow(list, "one", draft)).toEqual({ ...draft, carried: false })
    const next = draftNow([{ id: "z", title: "It is new" }], "two", draft)
    expect(next.points.map(({ text }) => text)).toEqual(["It is new", "My mother can read it"])
    expect(next).toMatchObject({ of: "two", more: "And", carried: true })
    expect(draftNow(list, "one", null)).toMatchObject({ points: pointsOf(list), carried: false })
  })

  it("is only taken from this device when it is one", () => {
    expect(isDraft(null)).toBe(true)
    expect(isDraft({ of: "one", points: pointsOf(list), more: "" })).toBe(true)
    for (const other of [undefined, "one", {}, { of: "one", more: "" }, { of: "one", more: "", points: [null] }, { of: "one", more: "", points: [{ key: "a", text: "x" }] }]) expect(isDraft(other)).toBe(false)
  })
})
