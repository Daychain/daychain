import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { shelf } from "../prefs"
import { registerTab } from "../tabs"
import "../tab-types"
import { createBench, readBench, type Bench } from "./bench"
import { dropLayout, firstLayout, keepLayout, keptLayouts, READY, readKept, type Around } from "./layouts"
import { activeTab, allTabs, DEEP, depth, panes, putBeside, newPane, readNode } from "./tree"

/** A tab of a project that is no list of it: what opens beside the work and can be closed. */
registerTab({ kind: "notes", where: "pane", title: () => "Notes", Lead: () => null, View: () => null })

const around = (ws: string | null): Around => ({ ws, working: ["mara", "ines", "timo", "iris", "noor"], change: "T2", task: "T1" })
const make = (id = "here") => createBench(shelf(id), around)
const shows = (bench: Bench) => panes(bench.space().root).map((pane) => pane.tabs.map((tab) => `${tab.id}${tab.uid === pane.active ? "*" : ""}`).join(" "))
const tab = (bench: Bench, id: string) => allTabs(bench.space().root).find((each) => each.id === id)!
const front = (bench: Bench) => activeTab(bench.activePane())?.id

let bench: Bench
beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  // Wide enough that a project begins with the talks and the work beside each other.
  Object.assign(window, { innerWidth: 1900 })
  bench = make()
  bench.enter("w")
})
afterEach(() => keptLayouts.set([]))

describe("opening", () => {
  it("puts a thing in the pane for its kind, and brings it to the front when it is open", () => {
    expect(shows(bench)).toEqual(["foreman* everyone", "goal-plan* goal-changes"])
    bench.open("goal-task:T1")
    expect(shows(bench)).toEqual(["foreman* everyone", "goal-plan goal-changes goal-task:T1*"])
    bench.open("foryou")
    bench.open("goal-task:T1")
    expect(allTabs(bench.space().root).filter((each) => each.id === "goal-task:T1")).toHaveLength(1)
    expect(front(bench)).toBe("goal-task:T1")
  })

  it("opens beside, in a pane of its own", () => {
    bench.open("goal-task:T1", { beside: true })
    expect(shows(bench)).toEqual(["foreman* everyone", "goal-task:T1*", "goal-plan* goal-changes"])
    // Again beside: out of the pane that it shares, and never twice.
    bench.open("goal-task:T2")
    bench.open("goal-plan")
    bench.open("goal-changes", { beside: true })
    expect(shows(bench).filter((each) => each.includes("goal-changes"))).toEqual(["goal-changes*"])
  })

  it("opens what a view leads to as a tab where a pane is there for it, and beside where none is", () => {
    bench.open("goal-task:T1", { near: true })
    expect(shows(bench)).toEqual(["foreman* everyone", "goal-plan goal-changes goal-task:T1*"])
    bench.go("foryou")
    bench.open("goal-task:T2", { ws: "w", near: true })
    expect(shows(bench)).toEqual(["foryou*", "goal-task:T2*"])
  })

  it("lets a chat go on in its tab, and gives the page of a new tab its place", () => {
    bench.open("foreman:s2")
    expect(shows(bench)[0]).toBe("foreman:s2* everyone")
    const pane = bench.activePane().id
    bench.newTab(pane)
    expect(front(bench)).toBe("new")
    bench.open("notes")
    expect(shows(bench)[0]).toBe("foreman:s2 notes* everyone".replace("notes* everyone", "everyone notes*"))
  })

  it("keeps the panes of each workstream", () => {
    bench.open("goal-task:T1")
    bench.enter("other")
    expect(shows(bench)).toEqual(["foreman* everyone", "goal-plan* goal-changes"])
    bench.enter("w")
    expect(front(bench)).toBe("goal-task:T1")
  })
})

describe("the way back", () => {
  it("goes through the tabs that were in front, the latest first", () => {
    bench.open("goal-plan")
    bench.open("goal-task:T1")
    bench.open("goal-change:T1")
    expect(bench.before()?.id).toBe("goal-task:T1")
    bench.back()
    expect(front(bench)).toBe("goal-task:T1")
    bench.back()
    expect(front(bench)).toBe("goal-plan")
    bench.back()
    expect(front(bench)).toBe("foreman")
    expect(bench.back()).toBe(false)
  })

  it("leaves out what was closed, and can mean the last other pane", () => {
    bench.open("goal-plan")
    bench.open("goal-task:T1")
    bench.open("goal-task:T2")
    bench.close(tab(bench, "goal-task:T1").uid)
    expect(bench.before()?.id).toBe("goal-plan")
    expect(bench.before(true)?.id).toBe("foreman")
  })
})

describe("closing", () => {
  it("brings a tab back where it was, with its name and its pin", () => {
    bench.open("goal-task:T1")
    bench.open("goal-task:T2")
    const { uid } = tab(bench, "goal-task:T1")
    bench.rename(uid, "My task")
    bench.pin(uid, true)
    const before = shows(bench)
    bench.close(uid)
    expect(shows(bench)).not.toEqual(before)
    bench.reopen()
    expect(tab(bench, "goal-task:T1")).toMatchObject({ name: "My task", pinned: true })
    expect(shows(bench).map((each) => each.replaceAll("*", ""))).toEqual(before.map((each) => each.replaceAll("*", "")))
  })

  it("brings back tabs whose pane went with them, the latest first", () => {
    bench.open("goal-task:T1", { beside: true })
    bench.closePane(bench.activePane().id)
    expect(panes(bench.space().root)).toHaveLength(2)
    bench.closePane(panes(bench.space().root)[1]!.id)
    for (let i = 0; i < 4; i++) bench.reopen()
    expect(allTabs(bench.space().root).map((each) => each.id).sort()).toEqual(["everyone", "foreman", "goal-changes", "goal-plan", "goal-task:T1"])
    expect(bench.reopen()).toBe(false)
  })

  it("keeps the last pane when all of it is closed", () => {
    for (const pane of panes(bench.space().root)) bench.closePane(pane.id)
    expect(shows(bench)).toEqual([""])
    bench.open("goal-plan")
    expect(shows(bench)).toEqual(["goal-plan*"])
  })
})

describe("after a restart", () => {
  it("brings back panes, tabs, names, sizes, the active pane and what was closed", () => {
    bench.open("goal-task:T1", { beside: true })
    bench.rename(tab(bench, "goal-task:T1").uid, "Mine")
    bench.namePane(bench.activePane().id, "Look")
    bench.grow("right", 0.1)
    bench.open("notes")
    bench.close(tab(bench, "notes").uid)
    const before = bench.store.get()
    // The window goes away in the middle of it: what waits is written then.
    window.dispatchEvent(new Event("pagehide"))
    expect(make().store.get()).toEqual(before)
    // The app fell over: nothing of this window is left, only what the device kept.
    sessionStorage.clear()
    expect(make().store.get()).toEqual(before)
  })

  it("begins afresh over a damaged file, and leaves out tabs this version does not know", () => {
    bench.open("goal-task:T1")
    bench.flush()
    const kept = shelf("here").read<{ spaces: Record<string, { root: { parts: { tabs: { id: string }[] }[] } }> }>("bench", null as never, (value): value is never => !!value)
    kept.spaces.w!.root.parts[1]!.tabs[0]!.id = "hologram:7"
    shelf("here").write("bench", kept)
    const next = make()
    next.settle()
    expect(shows(next)).toEqual(["foreman* everyone", "goal-changes goal-task:T1*"])
    shelf("here").write("bench", { spaces: 3 })
    expect(make().store.get()).toEqual({ ws: null, room: "", spaces: {}, closed: [], recent: [] })
  })
})

describe("layouts", () => {
  it("has four ready ones, and each keeps what you had open", () => {
    expect(READY.map((each) => each.name)).toEqual(["Talk", "Follow", "Review", "Wide"])
    bench.open("goal-task:T7")
    for (const layout of READY) {
      bench.apply(layout)
      expect(allTabs(bench.space().root).map((each) => each.id)).toContain("goal-task:T7")
      const ids = allTabs(bench.space().root).map((each) => each.id)
      expect(new Set(ids).size, layout.name).toBe(ids.length)
    }
  })

  it("shows four agents at work in Follow", () => {
    bench.apply(READY[1]!)
    expect(shows(bench).map((each) => each.split("*")[0])).toEqual(["colleague:mara", "colleague:ines", "colleague:timo", "colleague:iris"])
    expect(depth(bench.space().root)).toBe(2)
    // Where there is room for it they stand in one row.
    Object.assign(window, { innerWidth: 3440 })
    bench.apply(READY[1]!)
    expect(bench.space().root).toMatchObject({ way: "row", parts: [{ type: "pane" }, { type: "pane" }, { type: "pane" }, { type: "pane" }] })
  })

  it("puts back what it was, step by step, and what was opened since stays open", () => {
    const first = shows(bench)
    bench.apply(READY[2]!)
    bench.split("down")
    bench.open("goal-task:T9")
    bench.putBack()
    bench.putBack()
    expect(shows(bench)[0]).toBe(first[0])
    expect(shows(bench)[1]).toContain("goal-plan")
    expect(allTabs(bench.space().root).map((each) => each.id)).toContain("goal-task:T9")
    expect(bench.putBack()).toBe(false)
  })

  it("keeps an arrangement under a name and gives it to another workstream", () => {
    bench.open("notes", { beside: true })
    keepLayout("Money", bench.space().root, "w")
    keepLayout("Money", bench.space().root, "w")
    expect(keptLayouts.get()).toHaveLength(1)
    bench.enter("other")
    bench.applyKept(keptLayouts.get()[0]!)
    expect(shows(bench)).toHaveLength(3)
    expect(allTabs(bench.space().root).every((each) => each.ws === "other")).toBe(true)
    dropLayout(keptLayouts.get()[0]!.id)
    expect(keptLayouts.get()).toEqual([])
  })

  it("begins with three columns only where they have room", () => {
    expect(firstLayout(90).id).toBe("alone")
    expect(firstLayout(120).id).toBe("talk")
    expect(firstLayout(215).id).toBe("wide")
  })
})

describe("one pane alone", () => {
  it("comes to full size and goes back, and another one you go to takes its place", () => {
    const [talk, list] = panes(bench.space().root)
    bench.full(talk!.id)
    expect(bench.space().full).toBe(talk!.id)
    bench.focus(list!.id)
    expect(bench.space()).toMatchObject({ full: list!.id, active: list!.id })
    bench.full(null)
    expect(panes(bench.space().root)).toHaveLength(2)
  })
})

describe("a workstream with an odd name", () => {
  it.each(["constructor", "__proto__", "toString", "hasOwnProperty", "valueOf"])("%s is one like any other, also after a restart", (name) => {
    bench.enter(name)
    expect(shows(bench)).toEqual(["foreman* everyone", "goal-plan* goal-changes"])
    bench.open("goal-task:T1")
    expect(shows(bench)[1]).toContain("goal-task:T1*")
    bench.flush()
    for (let again = make(); again.store.get().ws === name; again = make()) {
      again.settle()
      expect(shows(again)[1]).toContain("goal-task:T1*")
      again.enter("w")
      again.flush()
    }
    const last = make()
    last.enter(name)
    expect(shows(last)[1]).toContain("goal-task:T1*")
  })
})

describe("a place from a link", () => {
  it("is not kept before the factory said that it is there, and goes when it is not", () => {
    bench.open("goal-task:T1")
    for (let i = 0; i < 30; i++) {
      bench.enter(`nothing-${i}`, true)
      bench.open(`task:${i}`)
    }
    bench.enter("new-one", true)
    bench.open("notes")
    bench.flush()
    expect(Object.keys(make().store.get().spaces)).toEqual(["w"])
    expect(make().store.get().ws).toBe("w")
    bench.know(["w", "new-one"])
    expect(Object.keys(bench.store.get().spaces)).toEqual(["w", "new-one"])
    bench.flush()
    expect(make().store.get().ws).toBe("new-one")
    expect(shows(make()).join(" ")).toContain("notes*")
  })

  it("cannot open tabs without end", () => {
    for (let i = 0; i < 300; i++) bench.open(`task:${i}`)
    expect(allTabs(bench.space().root).length).toBeLessThanOrEqual(80)
    expect(front(bench)).toBe("goal-task:299")
    expect(allTabs(bench.space().root).filter((each) => each.pinned)).toHaveLength(4)
  })
})

describe("panes inside panes", () => {
  it("go no further than a restart can read", () => {
    let last = true
    for (let i = 0; i < 40 && last; i++) last = bench.split(i % 2 ? "right" : "down")
    expect(last).toBe(false)
    expect(depth(bench.space().root)).toBe(DEEP)
    const before = shows(bench)
    bench.open("goal-task:beside", { beside: true })
    expect(depth(bench.space().root)).toBe(DEEP)
    expect(allTabs(bench.space().root).some((each) => each.id === "goal-task:beside")).toBe(true)
    bench.flush()
    expect(shows(make()).length).toBe(before.length)
    // The limit is the same on both sides of a restart.
    let deep = panes(bench.space().root)[0]! as Parameters<typeof depth>[0]
    for (let i = 0; i < DEEP + 1; i++) deep = putBeside(deep, panes(deep).at(-1)!.id, i % 2 ? "right" : "down", newPane("talk"))
    expect(panes(readNode(deep)!).length).toBeLessThan(panes(deep).length)
  })
})

describe("bringing back", () => {
  it("brings the pane back that went with its tabs, in its place and with all of them at once", () => {
    bench.open("goal-task:T1", { beside: true })
    bench.open("goal-task:T2")
    bench.namePane(bench.activePane().id, "Look")
    const before = shows(bench)
    bench.closePane(bench.activePane().id)
    expect(panes(bench.space().root)).toHaveLength(2)
    expect(bench.reopen()).toBe(true)
    expect(shows(bench).map((each) => each.replaceAll("*", ""))).toEqual(before.map((each) => each.replaceAll("*", "")))
    expect(panes(bench.space().root).some((pane) => pane.name === "Look")).toBe(true)
    expect(bench.reopen()).toBe(false)
    // A last tab that took its pane with it.
    bench.open("goal-task:T3", { beside: true })
    const three = shows(bench)
    bench.close(tab(bench, "goal-task:T3").uid)
    bench.reopen()
    expect(shows(bench)).toEqual(three)
  })
})

describe("one bad entry of what was kept", () => {
  it("costs no other layout, and nothing half read is ever opened", () => {
    keepLayout("Good", bench.space().root, "w")
    const [good] = keptLayouts.get()
    const read = readKept([null, { id: "x" }, { ...good, id: "a" }, { id: "b", name: "Bad", root: { type: "split", id: "s", way: "row", parts: 3 } }, { id: "c", name: "Half", root: { ...good!.root, parts: [null, ...(good!.root as { parts: unknown[] }).parts] } }])
    expect(read.map((each) => each.name)).toEqual(["Good", "Half"])
    for (const each of read) {
      bench.applyKept(each)
      expect(panes(bench.space().root).length).toBeGreaterThan(1)
    }
  })

  it("costs no other workstream", () => {
    bench.flush()
    const raw = JSON.parse(localStorage.getItem("daychain.f/here/bench")!) as { spaces: Record<string, unknown>; closed: unknown }
    raw.spaces.bad = { root: 7 }
    raw.closed = [null, { ws: null, id: "foreman", at: 1, pane: "p", index: 0, space: 4 }]
    expect(readBench(raw)).toMatchObject({ ws: "w", closed: [] })
    expect(Object.keys(readBench(raw)!.spaces)).toEqual(["w"])
  })
})
