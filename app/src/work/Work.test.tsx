// The page Work over two factories, with the answers of each in the hand of the test.

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "../tab-types"
import { callsOf } from "../calls"
import { refuse, standIn } from "../calls/stand-in"
import { createFactory } from "../factory"
import { factories, FactoryContext } from "../here"
import { Work } from "./Work"

const page = (items: object[] = []) => ({ items, next: null, mark: null })
const goal = (id: string, title: string, over: object = {}) => ({ id, project: "shop", title, text: title, state: "running", questions: 0, tasks: { all: 2, done: 1 }, by: { kind: "person", id: "anna", name: "Anna" }, created: 1, updated: 1, ...over })
const project = (id: string, name: string) => ({ id, name, state: "running", holds: [], can: ["goals.list", "goals.create", "goals.cancel", "tasks.list"] })
const before = factories.get()

function connect(id: string, goals: unknown, can?: string[]) {
  const service = standIn({
    "/status": { words: "", mark: "", name: id, projects: [{ ...project("shop", `${id} shop`), ...(can ? { can } : {}) }] },
    "/me": { kind: "person", person: { id: "anna", name: "Anna", role: "owner" }, may: ["goals.create", "goals.cancel", "tasks.move"], asks: [] },
    "/projects/shop": project("shop", `${id} shop`),
    "/projects/shop/goals": goals,
    "/projects/shop/tasks": page(),
    "/projects/shop/agents": page(),
  })
  const factory = createFactory({ id, name: id, where: "", door: service.door, login: { token: "t" } })
  factories.set((all) => [...all, factory])
  return { factory, service }
}
const show = () => render(<FactoryContext value={factories.get()[0]!}><Work project="shop" arg="" tabId="work" /></FactoryContext>)
const seen = (text: string | RegExp) => waitFor(() => expect(screen.getAllByText(text).length).toBeGreaterThan(0), { timeout: 4_000, interval: 10 })
const words = () => document.body.textContent ?? ""
const titles = () => [...document.querySelectorAll(".work-words > b")].map((each) => each.textContent)

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  factories.set([])
  vi.spyOn(Math, "random").mockReturnValue(0)
})
afterEach(() => {
  cleanup()
  for (const factory of factories.get()) callsOf(factory).stop()
  factories.set(before)
  vi.restoreAllMocks()
})

describe("Work", () => {
  it("has the goals of every factory in one list, by how they are", async () => {
    connect("Garden", page([goal("G1", "Customers can search"), goal("G2", "A bill by mail", { state: "planned", questions: 1 })]))
    connect("Studio", page([goal("G1", "New pictures", { state: "paused" })]))
    show()
    await seen("New pictures")
    await seen("Customers can search")
    expect(titles()[0]).toBe("A bill by mail")
    expect(document.querySelector(".group-header")?.textContent).toMatch(/^Waits for you/)
    expect(words()).not.toMatch(/\bG1\b|\bG2\b/)
  })

  it("finds by a word, and says so when nothing has it", async () => {
    connect("Garden", page([goal("G1", "Customers can search"), goal("G2", "A bill by mail")]))
    show()
    await seen("Customers can search")
    const field = screen.getByRole("searchbox", { name: "Filter by any word" })
    fireEvent.change(field, { target: { value: "bill" } })
    await waitFor(() => expect(titles()).toEqual(["A bill by mail"]))
    fireEvent.change(field, { target: { value: "nowhere" } })
    await seen("No goal has this")
    fireEvent.click(screen.getAllByRole("button", { name: "Clear the filter" })[0]!)
    await waitFor(() => expect(titles()).toHaveLength(2))
  })

  it("chooses several, also everything between two, and says how many", async () => {
    connect("Garden", page(["One", "Two", "Three", "Four"].map((title, i) => goal(`G${i}`, title, { created: 10 - i }))))
    show()
    await seen("Four")
    const boxes = () => screen.getAllByRole("checkbox")
    fireEvent.click(boxes()[0]!)
    await seen("1 goal")
    // One is "it" and several are "them".
    expect(screen.getByRole("button", { name: "Stop it…" })).toBeTruthy()
    fireEvent.click(boxes()[2]!, { shiftKey: true })
    await seen("3 goals")
    expect(screen.getByRole("button", { name: "Stop them…" })).toBeTruthy()
    expect(boxes().map((box) => box.getAttribute("aria-checked"))).toEqual(["true", "true", "true", "false"])
    fireEvent.click(screen.getByRole("button", { name: "Select none" }))
    await waitFor(() => expect(boxes().every((box) => box.getAttribute("aria-checked") === "false")).toBe(true))
  })

  it("is never empty when a list could not be read", async () => {
    connect("Garden", refuse(500, "broken", "Something in Daychain broke."))
    show()
    await seen("The list of goals could not be loaded")
    expect(words()).not.toContain("There are no goals")
  })

  it("shows the goals it has when another factory cannot tell its own, and says that some are missing", async () => {
    connect("Garden", page([goal("G1", "Customers can search")]))
    connect("Studio", refuse(500, "broken", "Something in Daychain broke."))
    show()
    await seen("Customers can search")
    await waitFor(() => expect(words()).toMatch(/Studio/), { timeout: 4_000 })
  })

  it("does not ask a project for goals that has none, and does not call that a failure", async () => {
    const { service } = connect("Garden", refuse(501, "not-built", "The factory cannot do this yet."), ["tasks.list"])
    show()
    await seen("No goals yet")
    expect(words()).not.toMatch(/could not be loaded|Try again/)
    expect(service.asked.some(({ path }) => path.includes("/goals"))).toBe(false)
  })

  it("draws no button for what the factory cannot do", async () => {
    connect("Garden", page([goal("G1", "Customers can search")]))
    show()
    await seen("Customers can search")
    fireEvent.click(screen.getAllByRole("checkbox")[0]!)
    await seen("1 goal")
    const bar = screen.getByRole("toolbar", { name: "With the selected goals" })
    expect(within(bar).queryByRole("button", { name: /To the front|Pause/ })).toBeNull()
  })
})
