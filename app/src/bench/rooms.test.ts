// The rooms: each page and each goal has panes of its own, begins with what its width has room for, and is as you left it
// when you come back.

import { beforeEach, describe, expect, it } from "vitest"
import { shelf } from "../prefs"
import "../tab-types"
import { goalRoom } from "../tabs"
import { createBench, type Bench } from "./bench"
import { firstRoom, roomFor, WIDTHS } from "./layouts"
import { activeTab, panes } from "./tree"

const NARROW = 60
const DESK = 90
const WIDE = 130
const VERY_WIDE = 200
const LEAD = { project: "shop", goal: "G1", agent: "coder-1" }
const kinds = (node: Parameters<typeof panes>[0]) => panes(node).map((pane) => pane.tabs.map(({ id }) => id).join(" "))
const make = () => createBench(shelf("here"), (ws) => ({ ws, working: ["coder-1"], change: null, task: null }))
const shows = (bench: Bench) => kinds(bench.space().root)
const front = (bench: Bench) => activeTab(bench.activePane())?.id

let bench: Bench
beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  bench = make()
  bench.fit(DESK)
})

describe("what a room begins with", () => {
  it("is one pane where there is little room, and never more than fit", () => {
    expect([WIDTHS.icons - 1, WIDTHS.icons, WIDTHS.three + 1, WIDTHS.four + 1].map(roomFor)).toEqual(["one", "two", "three", "four"])
    const parts = (rem: number) => kinds(firstRoom(goalRoom("G1"), "shop", rem, LEAD).make()).length
    expect([NARROW, DESK, WIDE, VERY_WIDE].map(parts)).toEqual([1, 2, 3, 4])
  })

  it("has every part of a goal at every width", () => {
    for (const rem of [NARROW, DESK, WIDE, VERY_WIDE]) {
      const all = kinds(firstRoom(goalRoom("G1"), "shop", rem).make()).join(" ")
      for (const part of ["result", "talk", "plan", "changes", "team"]) expect(all).toContain(`goal-${part}:G1`)
    }
  })

  it("puts the goal of the first question beside a list only when there is one", () => {
    expect(kinds(firstRoom("work", "shop", WIDE).make())).toEqual(["work"])
    expect(kinds(firstRoom("work", "shop", WIDE, LEAD).make())).toEqual(["work", "goal-result:G1 goal-plan:G1"])
    expect(kinds(firstRoom("home", "shop", DESK, LEAD).make())).toEqual(["home"])
    expect(kinds(firstRoom("home", "shop", WIDE, LEAD).make())).toEqual(["home", "work"])
    expect(kinds(firstRoom("home", "shop", VERY_WIDE, LEAD).make())).toHaveLength(4)
  })
})

describe("a room", () => {
  it("is kept for each page and each goal", () => {
    bench.go(goalRoom("G1"), "shop")
    bench.open("goal-plan:G1", { ws: "shop" })
    expect(front(bench)).toBe("goal-plan:G1")
    bench.go("work")
    expect(shows(bench)).toEqual(["work"])
    bench.go(goalRoom("G2"), "shop")
    expect(front(bench)).toBe("goal-result:G2")
    bench.go(goalRoom("G1"), "shop")
    expect(front(bench)).toBe("goal-plan:G1")
  })

  it("opens a page and a goal as rooms of their own, and not as tabs of the one you are in", () => {
    bench.go("home", "shop")
    bench.open("work")
    expect(bench.store.get().room).toBe("work")
    bench.open("goal-result:G1", { ws: "shop" })
    expect(bench.store.get()).toMatchObject({ ws: "shop", room: "goal:G1" })
    bench.go("home")
    bench.open("goal-result:G1", { ws: "shop", beside: true })
    expect(bench.store.get().room).toBe("home")
    expect(shows(bench)).toHaveLength(2)
  })

  it("gets the panes of another width as long as nobody arranged it", () => {
    bench.go(goalRoom("G1"), "shop")
    expect(shows(bench)).toHaveLength(2)
    const talk = panes(bench.space().root)[0]!.tabs[0]!.uid
    bench.fit(NARROW)
    expect(shows(bench)).toHaveLength(1)
    // It is the same tab, so what was typed in it and where it was scrolled to is still there.
    expect(panes(bench.space().root)[0]!.tabs.some(({ uid }) => uid === talk)).toBe(true)
    bench.fit(WIDE)
    expect(shows(bench)).toHaveLength(3)
  })

  it("keeps an arrangement of your own at every width", () => {
    bench.go(goalRoom("G1"), "shop")
    bench.split("down")
    const mine = shows(bench)
    for (const rem of [NARROW, WIDE, VERY_WIDE, DESK]) bench.fit(rem, LEAD)
    expect(shows(bench)).toEqual(mine)
  })

  it("keeps what was opened in it when the width changes, and what is in front", () => {
    bench.go(goalRoom("G1"), "shop")
    bench.open("goal-task:T1", { ws: "shop" })
    expect(front(bench)).toBe("goal-task:T1")
    bench.fit(NARROW)
    expect(front(bench)).toBe("goal-task:T1")
    bench.fit(DESK)
    expect(shows(bench).join(" ")).toContain("goal-task:T1")
  })

  it("is there again after the app was closed", () => {
    bench.go(goalRoom("G1"), "shop")
    bench.open("goal-team:G1", { ws: "shop" })
    bench.flush()
    const again = make()
    again.fit(DESK)
    expect(again.store.get()).toMatchObject({ ws: "shop", room: "goal:G1" })
    expect(front(again)).toBe("goal-team:G1")
  })

  it("goes home when its project is gone", () => {
    bench.go(goalRoom("G1"), "shop")
    bench.know(["other"])
    expect(bench.store.get()).toMatchObject({ ws: "other", room: "home" })
  })
})
