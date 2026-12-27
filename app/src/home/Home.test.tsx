// Home over several factories, with the answers of each in the hand of the test. The rule above all others: nobody hears
// that nothing waits when that is not known.

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { asked } from "../ask/samples"
import { callsOf } from "../calls"
import { refuse, standIn, wait } from "../calls/stand-in"
import { createFactory, type Factory } from "../factory"
import { factories } from "../here"
import { goGoal, goPage } from "../rooms"
import "../tab-types"
import { goalRoom } from "../tabs"
import { showFactory } from "../ui"
import { Home } from "./Home"

const page = (items: object[] = []) => ({ items, next: null, mark: null })
const goal = (over: object = {}) => ({ id: "G1", project: "shop", title: "Customers can search", text: "Customers can search", state: "running", questions: 0, tasks: { all: 2, done: 1 }, by: { kind: "person", id: "anna", name: "Anna" }, created: 1, updated: 1, ...over })
const project = (id: string, name: string) => ({ id, name, state: "running", holds: [], can: ["goals.list", "goals.create", "chats.create"] })
const before = factories.get()

function connect(id: string, name: string, routes: Record<string, unknown> = {}) {
  const service = standIn({
    "/status": { words: "", mark: "", name, projects: [project("shop", `${name} shop`)] },
    "/me": { kind: "person", person: { id: "anna", name: "Anna", role: "owner" }, may: ["goals.create", "chats.create", "questions.answer"], asks: [] },
    "/me/looked": { at: Date.now() - 36_000_000 },
    "/questions": page(),
    "/trouble": page(),
    "/projects/shop": project("shop", `${name} shop`),
    "/projects/shop/goals": page([goal()]),
    "/projects/shop/tasks": page(),
    "/projects/shop/agents": page(),
    ...routes,
  })
  const factory = createFactory({ id, name, where: "", door: service.door, login: { token: "t" } })
  factories.set((all) => [...all, factory])
  return { factory, service }
}
const show = () => render(<Home project="shop" arg="" tabId="home" />)
const seen = (text: string | RegExp) => waitFor(() => expect(screen.getAllByText(text).length).toBeGreaterThan(0), { timeout: 4_000, interval: 10 })
const words = () => document.body.textContent ?? ""

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  factories.set([])
  vi.spyOn(Math, "random").mockReturnValue(0)
})
afterEach(() => {
  cleanup()
  for (const factory of factories.get()) callsOf(factory as Factory).stop()
  factories.set(before)
  vi.restoreAllMocks()
})

describe("what cannot be loaded", () => {
  it("is said for the goals too, beside what waits", async () => {
    connect("garden", "Garden", { "/questions": page([asked({ opened: 2 })]), "/projects/shop/questions/Q4": asked({ opened: 2 }), "/projects/shop/goals": refuse(500, "broken") })
    show()
    await seen("One thing waits for you")
    await seen("The goals of Garden shop could not be loaded")
    expect(words()).not.toContain("Nothing here yet")
  })
})

// The first pages of a new person: no project, or only the example. A list that cannot be there yet is no trouble.
describe("a factory without a project of its own", () => {
  const NOT_NOW = refuse(409, "not-now", "There is no project yet. Make one with projects.create.")

  it("has nothing that waits, and nothing that went wrong", async () => {
    connect("garden", "Garden", { "/approvals": NOT_NOW, "/projects/shop/goals": page() })
    show()
    await seen("Nothing waits for you")
    expect(words()).not.toMatch(/could not be loaded|projects\.create/)
  })

  it("says nothing of goals where the project cannot have any", async () => {
    // For a moment after the example came it is not read yet, and so it is not known what it can.
    connect("garden", "Garden", { "/status": { words: "", mark: "", name: "Garden", projects: [{ ...project("shop", "Example"), state: "unreachable", can: [] }] }, "/projects/shop/goals": refuse(501, "not-built", "The engine of this project cannot do goals.list.") })
    show()
    await seen("Nothing waits for you")
    await act(() => wait(200))
    expect(words()).not.toContain("could not be loaded")
  })
})

describe("what waits", () => {
  it("is a question in full and the others in a line, over all factories", async () => {
    connect("garden", "Garden", { "/questions": page([asked({ opened: 2 })]), "/projects/shop/questions/Q4": asked({ opened: 2 }) })
    connect("studio", "Studio", { "/questions": page([asked({ id: "Q9", title: "May we leave out the old prices?", opened: 5 })]) })
    show()
    await seen("Two things wait for you")
    expect(screen.getByRole("button", { name: "Answer: show them with a note" })).toBeTruthy()
    expect(screen.getByRole("button", { name: /May we leave out the old prices/ })).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: /May we leave out the old prices/ }))
    await waitFor(() => expect(screen.getByRole("heading", { name: "May we leave out the old prices?" })).toBeTruthy())
    expect(screen.getByRole("button", { name: /May search show plants/ })).toBeTruthy()
  })

  it("is nothing only when every factory said so", async () => {
    connect("garden", "Garden")
    show()
    await seen("Nothing waits for you")
    expect(words()).toContain("Everything goes on without you.")
  })

  it("is not known when the list fails, and Home never says that nothing waits", async () => {
    const { service } = connect("garden", "Garden", { "/questions": refuse(500, "broken") })
    show()
    await seen("The list of what waits could not be loaded")
    await act(() => wait(400))
    expect(words()).not.toMatch(/nothing (waits|new)/i)
    expect(words()).toContain("Customers can search")
    service.routes["/questions"] = page()
    fireEvent.click(screen.getByRole("button", { name: /Try/ }))
    await seen("Nothing waits for you")
  })

  it("does not wait for the one of three factories that says nothing", async () => {
    connect("garden", "Garden", { "/questions": page([asked()]) })
    connect("studio", "Studio")
    connect("harbour", "Harbour").service.state.slow = 60_000
    const start = Date.now()
    show()
    await seen("One thing waits for you")
    expect(Date.now() - start).toBeLessThan(900)
  })

  it("names a factory that does not answer, in one line", async () => {
    connect("garden", "Garden")
    connect("harbour", "Harbour").service.state.down = true
    show()
    await seen("Harbour does not answer")
    expect(words()).toContain("We do not know yet what waits for you")
    expect(words()).toContain("Nothing new since")
    expect(words()).toContain("Harbour does not answer, so what waits there is not known.")
    expect(words()).not.toMatch(/nothing waits/i)
  })
})

describe("the field", () => {
  const field = () => screen.getByRole("textbox", { name: "What do you want to make better?" })

  it("makes a goal of the words, and keeps them until the factory has them", async () => {
    let done = (_: unknown): void => {}
    const { service, factory } = connect("garden", "Garden", { "POST /projects/shop/goals": () => new Promise((resolve) => (done = resolve)) })
    show()
    await seen(/Quin reads this/)
    fireEvent.change(field(), { target: { value: "please make the letters larger. My mother can not read them" } })
    fireEvent.keyDown(field(), { key: "Enter" })
    await waitFor(() => expect(service.times("POST /projects/shop/goals")).toBe(1))
    expect((field() as HTMLTextAreaElement).value).toMatch(/^please make/)
    expect(service.asked.find(({ method }) => method === "POST")!.body).toMatchObject({ title: "Make the letters larger", text: "please make the letters larger. My mother can not read them" })
    await act(async () => done(goal({ id: "G7", state: "draft" })))
    await waitFor(() => expect((field() as HTMLTextAreaElement).value).toBe(""))
    expect(factory.memory.drafts.get()).toEqual({})
  })

  // Home stays drawn while the next page loads, so what is on screen does not say where somebody is. A page that came under
  // the hand once got the "Agree and start" that was meant for another goal.
  it.each(["stays", "has gone on", "went and came back"])("leads to the new goal only when the person did not go anywhere: he %s", async (how) => {
    let done = (_: unknown): void => {}
    const { service, factory } = connect("garden", "Garden", { "POST /projects/shop/goals": () => new Promise((resolve) => (done = resolve)) })
    showFactory("garden")
    goPage(factory, "home")
    show()
    await seen(/Quin reads this/)
    fireEvent.change(field(), { target: { value: "Larger letters" } })
    fireEvent.keyDown(field(), { key: "Enter" })
    await waitFor(() => expect(service.times("POST /projects/shop/goals")).toBe(1))
    if (how !== "stays") act(() => goGoal(factory, "shop", "G1"))
    if (how === "went and came back") act(() => goPage(factory, "home"))
    await act(async () => done(goal({ id: "G7", title: "Larger letters", state: "draft" })))
    if (how === "stays") return waitFor(() => expect(factory.bench.store.get().room).toBe(goalRoom("G7")))
    await seen(/Your wish arrived/)
    expect(factory.bench.store.get().room).toBe(how === "has gone on" ? goalRoom("G1") : "home")
  })

  it("keeps the words and says why when the factory does not take them", async () => {
    connect("garden", "Garden", { "POST /projects/shop/goals": refuse(409, "conflict", "Not now.") })
    show()
    await seen(/Quin reads this/)
    fireEvent.change(field(), { target: { value: "Larger letters" } })
    fireEvent.keyDown(field(), { key: "Enter" })
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy())
    expect((field() as HTMLTextAreaElement).value).toBe("Larger letters")
  })

  it("does not ask twice for words that arrived just as the window closed", async () => {
    const { factory, service } = connect("garden", "Garden", { "/projects/shop/goals": page([goal({ id: "G7", title: "Larger letters", text: "Larger letters", state: "draft", created: Date.now() })]) })
    factory.memory.setDraft("wish/home", "Larger letters")
    factory.memory.setPick("wish/home/sent", { at: Date.now() - 2_000, project: "shop" })
    show()
    await seen(/Your wish arrived/)
    expect((field() as HTMLTextAreaElement).value).toBe("")
    expect(service.asked.filter(({ method }) => method === "POST")).toEqual([])
  })
})
