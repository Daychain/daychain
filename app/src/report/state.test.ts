import { beforeEach, describe, expect, it } from "vitest"
import "../tab-types"
import { ACTIONS } from "../actions"
import { beginTour, due, endTour, goTo, hide, leftAt, lookDue, NEWEST, over, seen, showNews } from "./state"
import { NEWS } from "./versions"

beforeEach(() => {
  localStorage.clear()
  over.set({ open: null, card: 0 })
  due.set(null)
})

describe("the tour", () => {
  it("can be left, and goes on from the same card", () => {
    beginTour()
    expect(over.get()).toEqual({ open: "tour", card: 0 })
    goTo(3)
    hide()
    expect(over.get().open).toBeNull()
    // Another day: only what was written down is left.
    over.set({ open: null, card: 0 })
    beginTour()
    expect(over.get()).toEqual({ open: "tour", card: 3 })
  })
  it("begins again after its end", () => {
    goTo(5)
    endTour()
    expect([over.get().open, leftAt()]).toEqual([null, 0])
  })
})

describe("what this device was not told yet", () => {
  it("offers the tour to somebody new, and no news, because everything is new", () => {
    lookDue()
    expect(due.get()).toBe("tour")
    seen("tour")
    lookDue()
    expect(due.get()).toBeNull()
  })
  it("says after an update that there is something new, once", () => {
    lookDue()
    seen("tour")
    localStorage.setItem("daychain.news", "0.0")
    lookDue()
    expect(due.get()).toBe("news")
    showNews()
    expect([over.get().open, due.get()]).toEqual(["news", null])
    lookDue()
    expect(due.get()).toBeNull()
  })
})

describe("the news", () => {
  it("are at most four lines for each version, and each leads to something that is there", () => {
    const actions = new Set(ACTIONS.map(({ id }) => id))
    for (const { version, lines } of NEWS) {
      expect(lines.length, version).toBeLessThanOrEqual(4)
      expect(lines.filter(({ go }) => !actions.has(go))).toEqual([])
    }
  })
  it("begin with the version of this app", () => {
    const { version } = JSON.parse(Object.values(import.meta.glob<string>("../../package.json", { query: "?raw", import: "default", eager: true }))[0]!) as { version: string }
    expect(NEWS[0]!.version).toBe(version.split(".").slice(0, 2).join("."))
    expect(NEWEST).toBe(NEWS[0]!.version)
  })
})
