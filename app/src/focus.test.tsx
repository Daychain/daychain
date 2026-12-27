// The keyboard is always somewhere: after each action that takes away what had it, one test.

import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import type { Me, Task, Workstream } from "@protocol"
import { App } from "./App"
import { routesOf, standIn } from "./calls/stand-in"
import { actionOf, contextOf, perform } from "./actions"
import { panes } from "./bench/tree"
import type { Factory } from "./factory"
import { createFactory } from "./factory"
import { factories, here } from "./here"
import { resetKeys, setKeySet } from "./keys"
import { task as piece } from "./goal/samples"
import { initialState, setAgents, setLoad, setTasks, setWorkstreams } from "./state"
import "./tab-types"
import { current, setPalette, showFactory } from "./ui"

const stream = (id: string, name: string): Workstream => ({ id, name, engine: "fixture", repo: "", branch: "main", state: "running", reason: "", counts: { todo: 1, in_progress: 0, in_review: 0, done: 0, canceled: 0 }, waiting: 0, working: 1, spend: { today: 0, cap: null, total: 0 }, synced: 1 })
const task = (id: string): Task => ({ workstream: "w", id, title: `Task ${id}`, status: "todo", stage: "", waiting: false, reason: "", blockedBy: [], agents: [], cost: 0, tokens: 0, tries: 0, updated: 1 })

function fill(factory: Factory) {
  factory.login.set((state) => ({ ...state, token: "held" }))
  factory.bench.clear()
  factory.app.set(() => {
    let state = setAgents(setTasks(setWorkstreams(initialState, [stream("w", "Ledger"), stream("v", "Garden")]), "w", [task("T1"), task("T2")]), "w", [])
    for (const load of ["me", "workstreams", ...["w", "v"].flatMap((ws) => [`tasks:${ws}`, `agents:${ws}`, `attention:${ws}`, `sessions:${ws}`, `decisions:${ws}`])]) state = setLoad(state, load, "ready")
    return { ...state, me: { user: { id: "olive", name: "Olive", role: "owner" } } as Me }
  })
}
const size = (width: number, height = 900) => {
  Object.assign(window, { innerWidth: width, innerHeight: height })
  window.dispatchEvent(new Event("resize"))
}
/** Two frames and a task: whatever draws and looks after the focus has done so. */
const still = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 60))))
const key = async (name: string, more: object = {}) => {
  act(() => void fireEvent.keyDown(document.activeElement ?? document.body, { key: name, code: /^[a-z]$/i.test(name) ? `Key${name.toUpperCase()}` : /^\d$/.test(name) ? `Digit${name}` : "", ...more }))
  await still()
}
const run = async (id: string) => {
  act(() => void perform(actionOf(id), contextOf()))
  await still()
}
const active = () => document.querySelector<HTMLElement>(`[data-pane="${current().bench.space().active}"]`)!
/** Somewhere, and in the pane that the bench says you are in. */
const inPane = () => {
  expect(document.activeElement, "the focus is nowhere").not.toBe(document.body)
  expect(active().contains(document.activeElement), document.activeElement?.outerHTML.slice(0, 200)).toBe(true)
}
const focusIn = async (selector: string) => {
  act(() => active().querySelector<HTMLElement>(selector)!.focus())
  await still()
}

let more: Factory | null = null
// The screens are fetched when they are opened. Here they are there already, so that a step has the time it has.
beforeAll(() => Promise.all([import("./goal/Plan"), import("./goal/Task"), import("./goal/Team"), import("./messages/Foreman"), import("./messages/Everyone"), import("./home/Home")]))

beforeEach(async () => {
  Element.prototype.scrollIntoView ??= () => {}
  const v1 = standIn(routesOf({ w: { name: "Ledger", tasks: [piece("T1", { title: "Task T1" }), piece("T2", { title: "Task T2" })] }, v: { name: "Garden" } }))
  vi.stubGlobal("fetch", (path: string, init?: RequestInit) => (path.startsWith("/api/v1") ? v1.door(path, init) : new Promise(() => {})))
  setKeySet("mac")
  fill(here)
  size(1600)
  act(() => here.bench.enter("w"))
})
afterEach(() => {
  cleanup()
  here.stop()
  here.bench.clear()
  if (more) factories.set((all) => all.filter((each) => each !== more))
  more = null
  act(() => (showFactory("here"), setPalette(false)))
  resetKeys()
  setKeySet("auto")
  vi.unstubAllGlobals()
})

describe("the focus goes on in the pane you are in", () => {
  it("when Escape closes the box", async () => {
    render(<App />)
    await key("k", { metaKey: true })
    expect(document.activeElement?.getAttribute("role")).toBe("combobox")
    await key("Escape")
    inPane()
  })

  it("and goes along with what is opened from the box, also when it was in the column before", async () => {
    render(<App />)
    act(() => document.querySelector<HTMLElement>('[data-part="column"] button')!.focus())
    act(() => setPalette("Task T2"))
    await still()
    await key("Enter")
    expect(document.querySelector(".palette")).toBeNull()
    inPane()
  })

  it("when a task is opened with Enter", async () => {
    render(<App />)
    act(() => here.bench.open("goal-plan"))
    await still()
    await focusIn(".rows .row-open, .rows [data-row]")
    // Enter on a button is a click.
    act(() => (document.activeElement as HTMLElement).click())
    await still()
    expect(active().querySelector('.tab[data-active] .tab-title')?.textContent).toMatch(/^Task T/)
    inPane()
  })

  it("when a task is opened beside", async () => {
    render(<App />)
    act(() => here.bench.open("goal-plan"))
    await still()
    await focusIn(".rows .row-open, .rows [data-row]")
    act(() => here.bench.open("goal-task:T1", { ws: "w", beside: true }))
    await still()
    inPane()
  })

  it("when something opens over the tab that had the focus, and the arrow keys stay in the strip", async () => {
    render(<App />)
    act(() => here.bench.open("goal-task:T1"))
    await still()
    await focusIn('[role="tab"][aria-selected="true"]')
    act(() => here.bench.open("goal-task:T2"))
    await still()
    inPane()
    expect(document.activeElement?.getAttribute("aria-selected")).not.toBe("false")
    await focusIn('[role="tab"][aria-selected="true"]')
    const first = document.activeElement
    await key("ArrowLeft")
    expect(document.activeElement).not.toBe(first)
    expect(document.activeElement?.getAttribute("aria-selected")).toBe("true")
  })

  it("when a tab is closed", async () => {
    render(<App />)
    act(() => here.bench.open("goal-task:T1"))
    await still()
    await focusIn('[role="tab"][aria-selected="true"]')
    await key("w", { metaKey: true })
    inPane()
  })

  it("when a pane is closed", async () => {
    render(<App />)
    await key("d", { metaKey: true })
    inPane()
    await run("pane.close")
    inPane()
  })

  it("when a tab is brought back", async () => {
    render(<App />)
    act(() => here.bench.open("goal-task:T1"))
    await key("w", { metaKey: true })
    await key("t", { metaKey: true, shiftKey: true })
    inPane()
  })

  it("when a layout is chosen, and when it is put back", async () => {
    render(<App />)
    await focusIn('[role="tab"][aria-selected="true"]')
    await key("3", { metaKey: true, altKey: true })
    inPane()
    await key("z", { metaKey: true, altKey: true })
    inPane()
  })

  it("when a pane is shown alone, and when it is not any more", async () => {
    render(<App />)
    await focusIn('[role="tab"][aria-selected="true"]')
    await key("Enter", { metaKey: true, shiftKey: true })
    inPane()
    await key("Enter", { metaKey: true, shiftKey: true })
    inPane()
  })

  it("when another factory is shown", async () => {
    more = createFactory({ id: "garden", name: "Garden", where: "", door: () => new Promise(() => {}) })
    fill(more)
    more.bench.enter("w")
    act(() => factories.set((all) => [...all, more!]))
    render(<App />)
    await focusIn('[role="tab"][aria-selected="true"]')
    await key("2", { metaKey: true })
    inPane()
    await key("1", { metaKey: true })
    inPane()
  })

  it("when a tab is dropped in another pane", async () => {
    render(<App />)
    act(() => here.bench.open("goal-task:T1"))
    await still()
    await focusIn('[role="tab"][aria-selected="true"]')
    await run("tab.to-left")
    expect(panes(here.bench.space().root).find((pane) => pane.id === here.bench.space().active)?.tabs.some((tab) => tab.id === "goal-task:T1")).toBe(true)
    inPane()
  })

  it("goes from part to part of the window with F6, and back with Shift", async () => {
    render(<App />)
    await run("go.work")
    const parts = async (more: object = {}) => {
      await key("F6", more)
      const at = document.activeElement?.closest<HTMLElement>("[data-part], [data-pane]")
      return at?.dataset.part ?? "pane"
    }
    act(() => (document.activeElement as HTMLElement).blur())
    expect([await parts(), await parts(), await parts(), await parts()]).toEqual(["column", "top", "pane", "column"])
    expect(document.activeElement?.getAttribute("aria-current")).toBe("page")
    expect([await parts({ shiftKey: true }), await parts({ shiftKey: true })]).toEqual(["pane", "top"])
  })

  it("when a phone is turned, with what was being written", async () => {
    size(390, 844)
    render(<App />)
    act(() => here.bench.open("foreman:new"))
    await waitFor(() => expect(active().querySelector(".writing textarea")).toBeTruthy(), { timeout: 4_000 })
    const field = active().querySelector<HTMLTextAreaElement>(".writing textarea")!
    act(() => field.focus())
    act(() => void fireEvent.change(field, { target: { value: "Half a sent" } }))
    act(() => size(1600, 900))
    await still()
    expect((document.activeElement as HTMLTextAreaElement).value).toBe("Half a sent")
    inPane()
  })
})
