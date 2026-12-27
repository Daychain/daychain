import { describe, expect, it } from "vitest"
import { atEnd, nearStart, settleScroll, tailStart, type Ends, type Metrics } from "./stick"

const metrics = (scrollTop: number, scrollHeight: number, clientHeight = 500): Metrics => ({ scrollTop, scrollHeight, clientHeight })
const ends = (first: string | null, last: string | null): Ends => ({ first, last })

describe("atEnd", () => {
  it("is true at the bottom and a little above it", () => {
    expect(atEnd(metrics(1500, 2000))).toBe(true)
    expect(atEnd(metrics(1460, 2000))).toBe(true)
    expect(atEnd(metrics(1452, 2000))).toBe(false)
  })

  it("is true for a list that does not fill its box", () => {
    expect(atEnd(metrics(0, 300))).toBe(true)
  })
})

describe("nearStart", () => {
  it("is true close to the top only", () => {
    expect(nearStart(metrics(0, 2000))).toBe(true)
    expect(nearStart(metrics(239, 2000))).toBe(true)
    expect(nearStart(metrics(240, 2000))).toBe(false)
  })
})

describe("settleScroll", () => {
  it("follows new content to the bottom while the reader is there", () => {
    const top = settleScroll({ stuck: true, before: metrics(1500, 2000), after: metrics(1500, 2300), was: ends("a", "m"), now: ends("a", "n") })
    expect(top).toBe(1800)
  })

  it("leaves a reader who scrolled up where they are when a message arrives", () => {
    const top = settleScroll({ stuck: false, before: metrics(700, 2000), after: metrics(700, 2300), was: ends("a", "m"), now: ends("a", "n") })
    expect(top).toBe(700)
  })

  it("keeps the same message under the eye when an older page goes in above", () => {
    const top = settleScroll({ stuck: false, before: metrics(40, 2000), after: metrics(40, 3200), was: ends("k", "z"), now: ends("a", "z") })
    expect(top).toBe(1240)
  })

  it("does not shift when the list grew at both ends at once", () => {
    const top = settleScroll({ stuck: false, before: metrics(300, 2000), after: metrics(300, 3000), was: ends("k", "y"), now: ends("a", "z") })
    expect(top).toBe(300)
  })

  it("does not shift for the first content of an empty list", () => {
    const top = settleScroll({ stuck: false, before: metrics(0, 500), after: metrics(0, 2000), was: ends(null, null), now: ends("a", "z") })
    expect(top).toBe(0)
  })

  it("never answers a negative position for a short list", () => {
    const top = settleScroll({ stuck: true, before: metrics(0, 200), after: metrics(0, 300), was: ends("a", "b"), now: ends("a", "c") })
    expect(top).toBe(0)
  })
})

describe("tailStart", () => {
  const items = (count: number, from = 0) => Array.from({ length: count }, (_, i) => ({ at: 1000 + (from + i) * 10 }))

  it("is the latest part of a list seen for the first time", () => {
    expect(tailStart(items(450), undefined, 200)).toBe(250)
    expect(tailStart(items(200), undefined, 200)).toBe(0)
    expect(tailStart(items(3), undefined, 200)).toBe(0)
    expect(tailStart([], undefined, 200)).toBe(0)
  })

  it("stays at the remembered time while the list grows at either end", () => {
    const since = items(450)[250]!.at
    expect(tailStart(items(450), since, 200)).toBe(250)
    // 50 more at the end: the same first item, a longer part.
    expect(tailStart(items(500), since, 200)).toBe(250)
    // An older page went in above: the same first item again, further down the list.
    expect(tailStart(items(530, -80), since, 200)).toBe(330)
  })

  it("does not follow one message that moved to a later time", () => {
    const list = items(450)
    const since = list[250]!.at
    const moved = [...list.slice(0, 250), ...list.slice(251), { at: 99_000 }]
    expect(tailStart(moved, since, 200)).toBe(250)
  })

  it("is the whole list once nothing is hidden, and the latest part again when the remembered time is past the end", () => {
    expect(tailStart(items(5000), -Infinity, 200)).toBe(0)
    expect(tailStart(items(450), 1e12, 200)).toBe(250)
  })

  it("is not thrown by a time that is no number", () => {
    const list = [{ at: Number.NaN }, ...items(300)]
    expect(tailStart(list, undefined, 200)).toBe(101)
    expect(tailStart(list, items(300)[100]!.at, 200)).toBe(101)
  })
})
