// Talks on screen: a long one keeps its place while somebody goes back through it, and a phone finds everybody to talk with.

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "../tab-types"
import { callsOf } from "../calls"
import { refuse, standIn } from "../calls/stand-in"
import { createFactory, type Factory } from "../factory"
import { FactoryContext } from "../here"
import { PhoneMore } from "../shell/PhonePages"
import { cut } from "./near"
import { TalkPane } from "./TalkPane"
import { Whom } from "./Whom"

const made: Factory[] = []
const list = (...items: unknown[]) => ({ items, next: null, mark: null })
function factoryWith(routes: Record<string, unknown> = {}) {
  const service = standIn({ "/me": { kind: "person", person: { id: "anna", name: "Anna", role: "owner" }, may: [], asks: [] }, "/status": { name: "Garden", projects: [], waiting: [], trouble: [] }, ...routes })
  const factory = createFactory({ id: `m${made.length}`, name: "Garden", where: "127.0.0.1:4180", door: service.door, login: { token: "t" } })
  factory.app.set((state) => ({ ...state, workstreams: [{ id: "shop", name: "Garden shop" }] as unknown as typeof state.workstreams }))
  made.push(factory)
  return factory
}
const inside = (factory: Factory, view: React.ReactNode) => render(<FactoryContext value={factory}>{view}</FactoryContext>)

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  for (const factory of made.splice(0)) callsOf(factory).stop()
})

const items = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => ({ key: `m${from + i}`, at: 1_000_000 + (from + i) * 1000 }))

describe("a long talk", () => {
  const ROW = 40, VIEW = 500
  const rowsOf = (of: Element) => [...of.querySelectorAll<HTMLElement>(".talk > li")]
  const height = (row: HTMLElement) => (row.ariaHidden || row.getAttribute("aria-hidden") ? parseFloat(row.style.height) : ROW)
  const drawn = () => document.querySelectorAll(".talk > li[data-at]").length

  /** A page with sizes: every message is one row, and room that is left empty is as high as it says. */
  function sizes() {
    let top = 0
    const all = (of: Element) => rowsOf(of).reduce((sum, row) => sum + height(row), 0)
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(VIEW)
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function (this: HTMLElement) { return all(this) })
    vi.spyOn(HTMLElement.prototype, "scrollTop", "get").mockImplementation(() => top)
    vi.spyOn(HTMLElement.prototype, "scrollTop", "set").mockImplementation(function (this: HTMLElement, value: number) { top = Math.max(0, Math.min(value, all(this) - VIEW)) })
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const rows = rowsOf(document.body)
      const own = rows.indexOf(this)
      const y = own < 0 ? 0 : rows.slice(0, own).reduce((sum, row) => sum + height(row), 0) - top
      const high = own < 0 ? VIEW : height(this)
      return { top: y, bottom: y + high, height: high, left: 0, right: 500, width: 500, x: 0, y, toJSON: () => ({}) }
    })
    return () => top
  }
  const scrollTo = (scroller: HTMLElement, to: number) => act(async () => {
    scroller.scrollTop = to
    scroller.dispatchEvent(new Event("scroll"))
    await new Promise((resolve) => requestAnimationFrame(resolve))
  })

  it("never has more than what is near on the page, and what is seen does not move", async () => {
    const top = sizes()
    const total = 1_200
    inside(factoryWith(), <TalkPane place="shop/everyone" said={items(0, total)} row={({ key }) => <p>Message {key}</p>} />)
    const scroller = document.querySelector<HTMLElement>(".goal-body")!
    const seen = () => rowsOf(document.body).find((row) => row.getBoundingClientRect().bottom > 0)?.textContent
    let most = 0
    for (let step = 0; step < 400 && !(top() === 0 && step && scroller.scrollHeight === total * ROW); step++) {
      await scrollTo(scroller, top() - 400)
      most = Math.max(most, drawn())
    }
    expect(seen()).toContain("Message m0")
    expect(scroller.scrollHeight).toBe(total * ROW)
    expect(most).toBeLessThanOrEqual(300)
    // Back at the latest, the parts come back as high as they were.
    await scrollTo(scroller, 1e9)
    expect(scroller.scrollHeight).toBe(total * ROW)
    expect(rowsOf(document.body).at(-1)!.textContent).toContain(`Message m${total - 1}`)
  }, 20_000)

  it("has one way to what was said before: first what is here, then what the factory still has", () => {
    const older = vi.fn()
    const factory = factoryWith()
    inside(factory, <TalkPane place="shop/everyone" said={items(0, 150)} row={({ key }) => <p>{key}</p>} older={older} />)
    const before = () => screen.getByRole("button", { name: "Show what was said before" })
    expect(drawn()).toBe(100)
    fireEvent.click(before())
    expect(drawn()).toBe(150)
    expect(older).not.toHaveBeenCalled()
    fireEvent.click(before())
    expect(older).toHaveBeenCalledOnce()
  })
  it("offers none where nothing was said before", () => {
    inside(factoryWith(), <TalkPane place="shop/everyone" said={items(0, 20)} row={({ key }) => <p>{key}</p>} />)
    expect(screen.queryByRole("button")).toBeNull()
  })
  it("keeps its parts while it grows at both ends", () => {
    const keys = (parts: { key: string }[]) => parts.map(({ key }) => key)
    const first = cut(items(0, 10), [], 4)
    expect(keys(first)).toEqual(["m0", "m4", "m8"])
    expect(keys(cut(items(-5, 10), keys(first), 4))).toEqual(["m-5", "m-4", "m0", "m4", "m8"])
    expect(keys(cut(items(0, 15), keys(first), 4))).toEqual(["m0", "m4", "m8", "m12"])
    expect(cut([], [], 4)).toEqual([])
  })
})

describe("whom a phone can talk with", () => {
  const agent = (id: string, name: string, state: string) => ({ id, name, state, role: "coder", project: "shop", model: "", program: "", activity: "", task: null, attempt: null, since: 1, done: 0, refused: 0 })

  it("names everyone, Quin and who is at work, and leads to the rest of the team", async () => {
    inside(factoryWith({ "/projects/shop/agents": list(agent("coder-1", "Coder 1", "working"), agent("coder-2", "Coder 2", "idle")) }), <Whom />)
    expect(await screen.findByText("Coder 1")).toBeTruthy()
    for (const name of ["everyone", "Quin", "All of the team"]) expect(screen.getByText(name)).toBeTruthy()
    expect(screen.queryByText("Coder 2")).toBeNull()
  })
  it("says it when nobody knows who works, and still leads to Quin", async () => {
    inside(factoryWith({ "/projects/shop/agents": refuse(500, "broken") }), <Whom />)
    expect(await screen.findByText("Who works in Garden shop could not be read")).toBeTruthy()
    expect(screen.getByText("Quin")).toBeTruthy()
  })
})

describe("More on a phone", () => {
  it("begins with what people come for, and ends with the list of everything", async () => {
    inside(factoryWith(), <PhoneMore />)
    await waitFor(() => expect(screen.getByText("All work")).toBeTruthy())
    const rows = [...document.querySelectorAll(".row-title")].map((row) => row.textContent)
    expect(rows[0]).toBe("All work")
    expect(rows.indexOf("What I said and answered")).toBeLessThan(rows.indexOf("Projects"))
    expect(new Set(rows).size).toBe(rows.length)
    // It has a place of its own at the bottom already, or needs a keyboard.
    for (const name of ["Home", "Live", "New window", "All keys"]) expect(rows).not.toContain(name)
  })
})
