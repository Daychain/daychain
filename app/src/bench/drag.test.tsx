// Where a dragged tab lands. The page has no sizes here, so each element gets its box by hand.

import { act, cleanup, fireEvent, render } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { Workstream } from "@protocol"
import { App } from "../App"
import type { Factory } from "../factory"
import { here } from "../here"
import { initialState, setLoad, setWorkstreams } from "../state"
import "../tab-types"
import { dragTab, HOLD_MS, landing, sideAt } from "./drag"

const box = (element: Element, left: number, top: number, width: number, height: number) =>
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) })

/** Two panes of 500 by 600 beside each other; the first has two tabs of 100. */
function page() {
  document.body.innerHTML = `<main class="bench">
    <section data-pane="a"><header class="column-header"><div class="tab"></div><div class="tab"></div></header></section>
    <section data-pane="b"><header class="column-header"></header></section></main>`
  const [a, b] = document.querySelectorAll("section")
  box(document.querySelector(".bench")!, 0, 0, 1000, 600)
  box(a!, 0, 0, 500, 600)
  box(b!, 500, 0, 500, 600)
  box(a!.firstElementChild!, 0, 0, 500, 44)
  box(b!.firstElementChild!, 500, 0, 500, 44)
  document.querySelectorAll(".tab").forEach((tab, i) => box(tab, i * 100, 8, 100, 28))
  document.elementsFromPoint = (x) => [x < 500 ? a! : b!]
}
afterEach(() => (document.body.innerHTML = ""))

describe("where a tab lands", () => {
  it("is the side it is nearest to, and the pane itself in the middle", () => {
    const pane = { left: 0, top: 0, width: 400, height: 400 }
    expect(sideAt(pane, 30, 200)).toBe("left")
    expect(sideAt(pane, 370, 200)).toBe("right")
    expect(sideAt(pane, 200, 20)).toBe("up")
    expect(sideAt(pane, 200, 390)).toBe("down")
    expect(sideAt(pane, 200, 200)).toBeNull()
  })

  it("marks the half of the pane that it would take", () => {
    page()
    expect(landing(480, 300)).toEqual({ drop: { pane: "a", side: "right" }, mark: { left: 250, top: 0, width: 250, height: 600 }, line: false })
    expect(landing(750, 300)).toEqual({ drop: { pane: "b" }, mark: { left: 500, top: 0, width: 500, height: 600 }, line: false })
  })

  it("marks a line between two tabs", () => {
    page()
    expect(landing(30, 20)).toMatchObject({ drop: { pane: "a", at: 0 }, line: true })
    expect(landing(120, 20)).toMatchObject({ drop: { pane: "a", at: 1 }, mark: { left: 98 }, line: true })
    expect(landing(400, 20)).toMatchObject({ drop: { pane: "a", at: 2 }, line: true })
    expect(landing(800, 20)).toMatchObject({ drop: { pane: "b", at: 0 }, line: true })
  })

  it("goes along a whole side at the outer edge", () => {
    page()
    expect(landing(4, 300)).toMatchObject({ drop: { edge: "left" }, mark: { left: 0, width: 300, height: 600 } })
    expect(landing(700, 596)).toMatchObject({ drop: { edge: "down" }, mark: { width: 1000 } })
  })
})

describe("a drag that is given up", () => {
  it("lands nowhere outside of the bench", () => {
    page()
    expect(landing(-300, 300)).toBeNull()
    expect(landing(1400, 300)).toBeNull()
    expect(landing(500, 900)).toBeNull()
  })

  const at = (type: string, x: number, y: number, more: object = {}) => window.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true, ...more }))
  const begin = (pointerType: string) => {
    page()
    const moved = vi.fn()
    const bench = { space: () => ({ root: { type: "pane", id: "a", role: null, tabs: [{ uid: "1", id: "goal-plan", ws: "w" }, { uid: "2", id: "everyone", ws: "w" }], active: "1" } }), move: moved }
    dragTab({ button: 0, clientX: 20, clientY: 20, pointerType } as unknown as Parameters<typeof dragTab>[0], { bench } as unknown as Factory, "1", "Tasks")
    return moved
  }

  it("begins with a finger only when it rests on the tab, so that the row can still be scrolled", () => {
    vi.useFakeTimers()
    let moved = begin("touch")
    at("pointermove", 400, 20)
    at("pointermove", 480, 300)
    at("pointerup", 480, 300)
    expect(moved).not.toHaveBeenCalled()

    moved = begin("touch")
    vi.advanceTimersByTime(HOLD_MS + 10)
    at("pointermove", 400, 20)
    at("pointermove", 480, 300)
    at("pointerup", 480, 300)
    expect(moved).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })
})

describe("the line between two panes", () => {
  it("goes back to where it was with Escape", async () => {
    HTMLElement.prototype.setPointerCapture = () => {}
    HTMLElement.prototype.releasePointerCapture = () => {}
    HTMLElement.prototype.hasPointerCapture = () => true
    vi.stubGlobal("fetch", () => new Promise(() => {}))
    Object.assign(window, { innerWidth: 1900, innerHeight: 900 })
    here.login.set((state) => ({ ...state, token: "held" }))
    here.app.set(() => setLoad(setWorkstreams(initialState, [{ id: "w", name: "W", state: "running", reason: "", counts: { todo: 0, in_progress: 0, in_review: 0, done: 0, canceled: 0 }, waiting: 0, working: 0, spend: { today: 0, cap: null, total: 0 } } as unknown as Workstream]), "workstreams", "ready"))
    here.bench.clear()
    here.bench.enter("w")
    render(<App />)
    const line = document.querySelector<HTMLElement>(".divider")!
    vi.spyOn(line.parentElement!, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 1000, height: 600, right: 1000, bottom: 600, x: 0, y: 0, toJSON: () => ({}) })
    const before = JSON.stringify(here.bench.space().root)
    act(() => void fireEvent.pointerDown(line, { button: 0, clientX: 500, pointerId: 1 }))
    act(() => void fireEvent.pointerMove(line, { clientX: 700, pointerId: 1 }))
    expect(JSON.stringify(here.bench.space().root)).not.toBe(before)
    act(() => void fireEvent.keyDown(window, { key: "Escape" }))
    expect(JSON.stringify(here.bench.space().root)).toBe(before)
    act(() => void fireEvent.pointerUp(line, { clientX: 700, pointerId: 1 }))
    expect(JSON.stringify(here.bench.space().root)).toBe(before)
    expect(document.documentElement.dataset.resizing).toBeUndefined()
    cleanup()
    here.stop()
    here.bench.clear()
    vi.unstubAllGlobals()
  })
})
