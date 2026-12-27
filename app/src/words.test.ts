import { describe, expect, it } from "vitest"
import { STATES } from "./states"
import { howMany, inWords, provenOf, SAY, WORDS } from "./words"

const texts = [...Object.values(WORDS).flatMap(({ one, many, means }) => [one, many, means]), ...Object.values(SAY), ...Object.values(STATES).flatMap(({ word, means }) => [word, means])]

describe("the words of the app", () => {
  it("never use on a screen what only the code calls a thing", () => {
    const inside = [...new Set(Object.values(WORDS).flatMap(({ not }) => not))]
    for (const word of inside) expect(texts.filter((text) => new RegExp(`\\b${word}\\b`, "i").test(text)), word).toEqual([])
  })

  it("count like a person", () => {
    expect([howMany(0, "goal"), howMany(1, "goal"), howMany(3, "goal")]).toEqual(["no goals", "1 goal", "3 goals"])
    expect([inWords(0), inWords(4), inWords(12)]).toEqual(["Nothing", "Four", "12"])
    expect([provenOf(3, 6), provenOf(0, 0)]).toEqual(["3 of 6 proven", "Nothing agreed yet"])
  })
})
