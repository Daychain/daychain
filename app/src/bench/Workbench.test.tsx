// The workbench on the page: by keyboard alone, over window sizes, and what is drawn again when something changes.

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import type { Agent, Me, Message, Task, Workstream } from "@protocol"
import { App } from "../App"
import { routesOf, standIn } from "../calls/stand-in"
import { task as piece } from "../goal/samples"
import { here } from "../here"
import { resetKeys, setKeySet } from "../keys"
import { fetchEarly } from "../soon"
import { applyLive, initialState, setAgents, setLoad, setTasks, setWorkstreams } from "../state"
import { registerTab } from "../tabs"
import "../tab-types"
import { applyLook, lookStore } from "../look"
import { toggleRail, ui } from "../ui"
import { newPane, newSplit, newTab, panes } from "./tree"

const v1 = standIn(routesOf({ w: { name: "Ledger", tasks: [piece("T1", { title: "Refund in full" })] } }))
const drawn = new Map<string, number>()
/** A tab of a project that is no list of it: what opens beside the work and can be closed. */
registerTab({ kind: "notes", where: "pane", title: () => "Notes", Lead: () => null, View: () => null })
registerTab({
  kind: "probe",
  where: "conversation",
  title: ({ arg }) => `Probe ${arg}`,
  View: ({ arg }) => {
    drawn.set(arg, (drawn.get(arg) ?? 0) + 1)
    return <p>Probe {arg}</p>
  },
})

const stream = { id: "w", name: "Ledger", engine: "fixture", repo: "", branch: "main", state: "running", reason: "", counts: { todo: 1, in_progress: 0, in_review: 0, done: 0, canceled: 0 }, waiting: 0, working: 1, spend: { today: 0, cap: 0, total: 0 }, synced: 1 } as unknown as Workstream
const task: Task = { workstream: "w", id: "T1", title: "Refund in full", status: "todo", stage: "", waiting: false, reason: "", blockedBy: [], agents: [], cost: 0, tokens: 0, tries: 0, updated: 1 }

const size = (width: number, height = 900) =>
  act(() => {
    Object.assign(window, { innerWidth: width, innerHeight: height })
    window.dispatchEvent(new Event("resize"))
  })
const key = (name: string, more: object = {}) => act(() => void fireEvent.keyDown(document.activeElement ?? document.body, { key: name, code: /^[a-z]$/i.test(name) ? `Key${name.toUpperCase()}` : /^\d$/.test(name) ? `Digit${name}` : "", ...more }))
const shown = () => [...document.querySelectorAll("[data-pane]")].map((pane) => [...pane.querySelectorAll(".tab-title")].map((title) => title.textContent).join(" "))
const active = () => document.querySelector("[data-pane][data-active] .tab[data-active] .tab-title")?.textContent

// What the app fetches right after its start, and the sheet of the keys: a busy computer can need seconds for the first one.
beforeAll(() => Promise.all([fetchEarly(), import("../shell/Keys")]), 30_000)

beforeEach(() => {
  Element.prototype.scrollIntoView ??= () => {}
  setKeySet("mac")
  vi.stubGlobal("fetch", (path: string, init?: RequestInit) => (path.startsWith("/api/v1") ? v1.door(path, init) : new Promise(() => {})))
  here.login.set((state) => ({ ...state, token: "held" }))
  here.bench.clear()
  here.app.set(() => {
    let state = setAgents(setTasks(setWorkstreams(initialState, [stream]), "w", [task]), "w", [])
    for (const load of ["me", "workstreams", "tasks:w", "agents:w", "attention:w", "sessions:w"]) state = setLoad(state, load, "ready")
    return { ...state, me: { user: { id: "olive", name: "Olive", role: "owner" } } as Me }
  })
  size(1900)
  act(() => here.bench.enter("w"))
  if (!ui.get().railOpen) toggleRail()
  drawn.clear()
})
afterEach(() => {
  cleanup()
  here.stop()
  here.bench.clear()
  resetKeys()
  setKeySet("auto")
  vi.unstubAllGlobals()
})

describe("by keyboard alone", () => {
  it("splits, goes from pane to pane, moves a tab, shows one alone and puts everything back", () => {
    render(<App />)
    expect(shown()).toEqual(["Quin everyone", "Tasks Changes"])
    key("d", { metaKey: true })
    expect(shown()).toEqual(["Quin everyone", "New tab", "Tasks Changes"])
    expect(document.activeElement?.getAttribute("role")).toBe("combobox")

    key("ArrowRight", { metaKey: true, altKey: true })
    expect(active()).toBe("Tasks")
    key("ArrowLeft", { metaKey: true, altKey: true, shiftKey: true })
    expect(shown()[1]).toContain("Tasks")

    key("Enter", { metaKey: true, shiftKey: true })
    expect(shown()).toHaveLength(1)
    key("Enter", { metaKey: true, shiftKey: true })
    expect(shown()).toHaveLength(3)

    key("z", { metaKey: true, altKey: true })
    key("z", { metaKey: true, altKey: true })
    expect(shown()).toEqual(["Quin everyone", "Tasks Changes"])
  })

  it("closes a tab and brings it back, and never closes a pinned one", () => {
    render(<App />)
    key("w", { metaKey: true })
    expect(shown()).toEqual(["Quin everyone", "Tasks Changes"])
    act(() => here.bench.open("goal-task:T1"))
    expect(active()).toBe("Refund in full")
    key("w", { metaKey: true })
    expect(shown()[1]).toBe("Tasks Changes")
    key("t", { metaKey: true, shiftKey: true })
    expect(active()).toBe("Refund in full")
  })

  it("finds the menu of a tab with every action that fits it, each with its key", () => {
    render(<App />)
    act(() => here.bench.open("goal-task:T1"))
    fireEvent.contextMenu(document.querySelector('[data-tab][data-active] [role="tab"][id]')!.closest("[data-pane]")!.parentElement!.parentElement!.querySelector('[data-pane][data-active] [data-tab][data-active] [role="tab"]')!)
    const menu = screen.getByRole("menu", { name: "Tab" })
    const names = within(menu).getAllByRole("menuitem").map((item) => item.textContent)
    expect(names.some((name) => name?.startsWith("Close the tab"))).toBe(true)
    expect(within(menu).getByText("⌘W")).toBeTruthy()
    fireEvent.click(within(menu).getByText("Close the tab"))
    expect(shown()[1]).toBe("Tasks Changes")
  })

  it("answers ? with every key, and leaves the sign alone where somebody types", async () => {
    render(<App />)
    act(() => (document.activeElement as HTMLElement).blur())
    key("?", { shiftKey: true })
    const keys = await screen.findByRole("dialog", undefined, { timeout: 4_000 })
    expect(keys.textContent).toContain("Split to the right")
    // It takes the keys when it has the focus, which on a busy computer is a moment after it is drawn.
    await waitFor(() => expect(keys.contains(document.activeElement)).toBe(true), { timeout: 4_000 })
    key("Escape")
    expect(screen.queryByRole("dialog")).toBeNull()
    await waitFor(() => expect(document.querySelector("textarea")).toBeTruthy(), { timeout: 4_000 })
    act(() => document.querySelector("textarea")!.focus())
    key("?", { shiftKey: true })
    expect(screen.queryByRole("dialog")).toBeNull()
  })
})

describe("over window sizes", () => {
  it("loses no pane, no tab and no place from very wide to a phone and back", () => {
    render(<App />)
    size(3440, 1400)
    act(() => {
      here.bench.open("goal-task:T1", { beside: true })
      here.bench.open("notes", { beside: true })
      here.bench.open("probe:a", { beside: true })
    })
    const all = shown()
    expect(all).toHaveLength(6)
    const kept = here.bench.space()
    for (const width of [1280, 900, 390]) {
      size(width)
      expect(shown().length).toBeLessThan(6)
      // The one you are in is always there.
      expect(document.body.textContent).toContain("Probe a")
      expect(here.bench.space()).toBe(kept)
    }
    size(3440, 1400)
    expect(shown()).toEqual(all)
  })

  it("has one column on a narrow window and on a phone, with a way back to what does not stand in its row", async () => {
    render(<App />)
    size(900)
    act(() => here.bench.open("goal-plan", { beside: true }))
    expect(document.querySelectorAll("[data-pane]")).toHaveLength(1)
    fireEvent.click(screen.getByRole("button", { name: /^Back to Quin/ }))
    await waitFor(() => expect(shown()).toEqual(["Quin everyone"]))
    act(() => here.bench.open("goal-plan"))
    act(() => here.bench.open("goal-task:T1"))
    // The tab of the tasks stands beside it.
    expect(screen.queryByRole("button", { name: /^Back to/ })).toBeNull()

    size(390)
    expect(document.querySelectorAll("[data-pane]")).toHaveLength(1)
    // A phone has one way back, at the top.
    expect(screen.getAllByRole("button", { name: /^Back/ })).toHaveLength(1)
  })

  it("counts larger text as less room", () => {
    render(<App />)
    size(1900)
    expect(shown()).toHaveLength(2)
    act(() => {
      lookStore.set((look) => ({ ...look, text: "double" }))
      applyLook()
    })
    expect(document.querySelectorAll("[data-pane]")).toHaveLength(1)
    act(() => {
      lookStore.set((look) => ({ ...look, text: "normal" }))
      applyLook()
    })
  })
})

describe("what is drawn again", () => {
  const ten = Array.from({ length: 10 }, (_, i) => `${i}`)
  beforeEach(() => {
    size(3440, 1400)
    act(() => {
      const root = newSplit("row", [0, 1, 2, 3, 4].map((i) => newSplit("column", [i * 2, i * 2 + 1].map((n) => newPane("talk", [newTab("w", `probe:${n}`)])))))
      here.bench.store.set((state) => ({ ...state, spaces: { w: { root, active: panes(root)[0]!.id, full: null, trail: [], past: [] } } }))
    })
  })

  it("is only what changed: the pane you leave and the one you enter, and the tab that opens", () => {
    render(<App />)
    expect([...drawn.keys()].sort()).toEqual(ten)
    drawn.clear()
    act(() => here.bench.focus(panes(here.bench.space().root)[4]!.id))
    expect([...drawn.keys()].sort()).toEqual(["0", "4"])
    drawn.clear()
    act(() => here.bench.grow("right"))
    act(() => here.bench.open("probe:new"))
    expect([...drawn.keys()]).toEqual(["new"])
  })

  it("is none of them when the agents of the workstream speak and work", () => {
    render(<App />)
    drawn.clear()
    const message = (id: number) => ({ id: `m${id}`, workstream: "w", thread: "T1", channel: "progress", from: "mara", to: [], body: "", refs: [], at: id }) as unknown as Message
    for (let i = 0; i < 20; i++)
      act(() =>
        here.app.set((state) =>
          applyLive(applyLive(applyLive(state, { type: "tasks", workstream: "w", tasks: [{ ...task, updated: i + 2 }] }), { type: "agents", workstream: "w", agents: [{ workstream: "w", id: "mara", name: "Mara", since: i } as unknown as Agent] }), { type: "messages", workstream: "w", messages: [message(i)] }),
        ),
      )
    expect([...drawn.keys()]).toEqual([])
  })
})
