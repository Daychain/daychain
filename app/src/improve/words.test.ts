import { describe, expect, it } from "vitest"
import { cameFrom, daysLeft, isJudged, stands, sumOf, type Improvement } from "./words"

const DAY = 86_400_000
const NOW = 100 * DAY
const proof = (over: Partial<NonNullable<Improvement["proof"]>> = {}) => ({ how: "goal", says: "Proven.", at: NOW - 5 * DAY, until: NOW + 9 * DAY, version: "a", onMain: true, points: [], ...over }) as NonNullable<Improvement["proof"]>
const one = (over: Partial<Improvement>) => ({ id: "im_1", state: "ready", kind: "fault", proof: null, ...over }) as Improvement

describe("how an improvement is", () => {
  it("counts the days that it is still watched, and not one more", () => {
    expect(daysLeft(NOW + 9 * DAY, NOW)).toBe("9 days to go")
    expect(daysLeft(NOW + 8.5 * DAY, NOW)).toBe("9 days to go")
    expect(daysLeft(NOW + DAY / 3, NOW)).toBe("1 day to go")
    // The page is a minute behind the factory.
    expect(daysLeft(NOW + 14 * DAY + 60_000, NOW)).toBe("14 days to go")
  })

  it("says proven only of what the factory has proven", () => {
    expect(stands(one({ state: "watching", proof: proof() }), NOW)).toBe("Proven. The factory looks whether it comes back, 9 days to go")
    expect(stands(one({ state: "watching", proof: proof({ how: "said" }) }), NOW)).toMatch(/^Somebody says that it is repaired/)
    // Nobody saw it arrive, so the days have not begun.
    expect(stands(one({ state: "watching", proof: proof({ onMain: false }) }), NOW)).toBe("Proven. The factory looks whether it comes back")
  })

  it("makes a wish and repairs a fault", () => {
    expect(stands(one({ state: "working" }), NOW)).toBe("Being repaired")
    expect(stands(one({ state: "working", kind: "wish" }), NOW)).toBe("Being made")
  })

  it("does not take the number of one that nobody judged for a judgement", () => {
    expect(isJudged(one({ why: "Seen once. Nobody has said yet how bad it is." }))).toBe(false)
    expect(isJudged(one({ why: "Seen once. It is bad." }))).toBe(true)
  })
})

describe("the line above the list", () => {
  it("says what is known and nothing else", () => {
    const better = one({ state: "better", proof: proof({ until: NOW - DAY }) })
    expect(sumOf([better, one({ state: "working" })], false, NOW)).toBe("One got better in the last 30 days. One is being repaired. Nothing here waits for you.")
    expect(sumOf([better, better], true, NOW)).toBe("Two got better in the last 30 days. One waits for your yes.")
    // Whether something waits is not known yet.
    expect(sumOf([one({ state: "ready" })], null, NOW)).toBe("")
    // Nobody looked at some of them, so it is not true that nothing waits.
    expect(sumOf([one({ state: "new" })], false, NOW)).toBe("")
    // It stayed better, but that was in spring.
    expect(sumOf([one({ state: "better", proof: proof({ until: NOW - 60 * DAY }) })], false, NOW)).toBe("Nothing here waits for you.")
  })
})

describe("where a report came from", () => {
  const by = (over: object) => ({ kind: "person", id: "anna", name: "Anna", through: null, ...over }) as never
  it("says of outside words that they are from outside", () => {
    expect(cameFrom({ source: "github", by: by({ kind: "outside" }) })).toBe("From outside, on GitHub")
    expect(cameFrom({ source: "inlet", by: by({ kind: "outside" }) })).toBe("From outside, sent by another service")
    expect(cameFrom({ source: "person", by: by({ through: "Claude Code" }) })).toBe("Written by Claude Code, for Anna")
    expect(cameFrom({ source: "person", by: by({}) })).toBe("Said here")
  })
})
