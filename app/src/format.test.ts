import { describe, expect, it } from "vitest"
import { age, clock, dayKey, dayLabel, exactTime, isoTime, money, plural, tokens, validTime } from "./format"

const now = new Date(2026, 4, 20, 15, 0, 0).getTime()
const ago = (ms: number) => now - ms
const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

describe("age", () => {
  it("uses the largest unit that fits", () => {
    expect(age(ago(0), now)).toBe("now")
    expect(age(ago(59_000), now)).toBe("now")
    expect(age(ago(MIN), now)).toBe("1m")
    expect(age(ago(4 * MIN + 30_000), now)).toBe("4m")
    expect(age(ago(59 * MIN), now)).toBe("59m")
    expect(age(ago(3 * HOUR), now)).toBe("3h")
    expect(age(ago(2 * DAY), now)).toBe("2d")
    expect(age(ago(6 * DAY + 23 * HOUR), now)).toBe("6d")
    expect(age(ago(7 * DAY), now)).toBe("1w")
    expect(age(ago(20 * DAY), now)).toBe("2w")
  })

  it("reads a time ahead of the clock as now", () => {
    expect(age(now + 5000, now)).toBe("now")
  })
})

describe("dayLabel", () => {
  it("names today and yesterday by the local calendar day", () => {
    expect(dayLabel(ago(14 * HOUR), now)).toBe("Today")
    expect(dayLabel(ago(16 * HOUR), now)).toBe("Yesterday")
    expect(dayLabel(ago(3 * DAY), now)).not.toMatch(/Today|Yesterday/)
  })
})

describe("money and plural", () => {
  it("formats small and large amounts", () => {
    expect(money(1.239)).toBe("$1.24")
    expect(money(0)).toBe("$0.00")
    expect(money(248.6)).toBe("$249")
  })

  it("picks the word by count", () => {
    expect(plural(1, "agent", "agents")).toBe("1 agent")
    expect(plural(12, "agent", "agents")).toBe("12 agents")
  })
})

describe("age at its edges", () => {
  it("changes unit exactly at the boundary", () => {
    expect(age(ago(59 * 1000), now)).toBe("now")
    expect(age(ago(MIN), now)).toBe("1m")
    expect(age(ago(HOUR - 1), now)).toBe("59m")
    expect(age(ago(HOUR), now)).toBe("1h")
    expect(age(ago(DAY - 1), now)).toBe("23h")
    expect(age(ago(DAY), now)).toBe("1d")
    expect(age(ago(7 * DAY), now)).toBe("1w")
  })
})

describe("dayKey", () => {
  it("is the same for two times on one local day and differs across midnight", () => {
    const morning = new Date(2026, 4, 20, 0, 0, 1).getTime()
    const night = new Date(2026, 4, 20, 23, 59, 59).getTime()
    expect(dayKey(morning)).toBe(dayKey(night))
    expect(dayKey(night + 2000)).not.toBe(dayKey(night))
  })
})

describe("tokens", () => {
  it("shortens a token count", () => {
    expect(tokens(950)).toBe("950")
    expect(tokens(61_200)).toBe("61.2K")
    expect(tokens(4_100_000)).toBe("4.1M")
  })
})

// Times come from engine records, which are not trusted. One in nanoseconds must not stop a view from drawing.
describe("a time no date can hold", () => {
  const bad = [1.7e18, -1.7e18, 8.64e15 + 1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]

  it("is told apart from a real one", () => {
    expect(bad.map(validTime)).toEqual(bad.map(() => false))
    expect([0, now, 8.64e15, -8.64e15].map(validTime)).toEqual([true, true, true, true])
  })

  it("is never formatted, and never throws", () => {
    for (const at of bad) {
      expect(isoTime(at)).toBeUndefined()
      expect(age(at, now)).toBe("unknown time")
      expect(exactTime(at)).toBe("unknown time")
      expect(clock(at)).toBe("unknown time")
      expect(dayKey(at)).toBe(dayKey(Number.NaN))
      // Not the key of a real day either: in UTC the first day of 1970 starts at 0.
      expect(dayKey(at)).not.toBe(new Date(0).setHours(0, 0, 0, 0))
      expect(dayLabel(at, now)).toBe("Unknown day")
    }
  })

  it("leaves a real time as it was", () => {
    expect(isoTime(0)).toBe("1970-01-01T00:00:00.000Z")
    expect(isoTime(now)).toBe(new Date(now).toISOString())
  })
})
