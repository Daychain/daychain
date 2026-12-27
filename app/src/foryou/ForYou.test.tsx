// For you over several factories, with the answers of each in the hand of the test. What could not be read is said here
// too, and never looks as if there was nothing.

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { asked } from "../ask/samples"
import { panes } from "../bench/tree"
import { callsOf } from "../calls"
import { refuse, standIn } from "../calls/stand-in"
import { createFactory, type Factory } from "../factory"
import { agent, anna, colleague } from "../goal/samples"
import { FactoryContext, factories } from "../here"
import type { ScreenProps } from "../tabs"
import { ForYou } from "./ForYou"
import { goForYou, PART_KEY, type Part } from "./part"
import "../tab-types"

/** Not every factory can do this yet. The page has it once the table of the calls knows the name. */
const SOON = vi.hoisted(() => ({ "questions.correct": "once ~/questions/{question}/correct", "signals.list": "get ~/signals", "improvements.list": "get ~/improvements" }))
vi.mock("../calls/table", async (real) => {
  const { TABLE, ...rest } = await real<typeof import("../calls/table")>()
  return { ...rest, TABLE: { ...TABLE, ...SOON } }
})

const page = (...items: object[]) => ({ items, next: null, mark: null })
const goal = (more: object = {}) => ({ id: "G1", project: "shop", title: "Customers can search", text: "Customers can search", state: "running", reason: "", questions: 0, tasks: { all: 2, done: 1 }, by: anna, created: 100, updated: 100, ...more })
const decision = (id: string, more: object = {}) => ({ id, project: "shop", by: colleague("planner-1", "planner-1"), summary: `Decided ${id}`, why: "It can be changed in one place.", task: null, at: 200, ...more })
const answered = (id: string, title: string, more: object = {}, over: object = {}) => asked({ id, title, about: { kind: "goal", id: "G1" }, answered: { by: anna, option: "a", words: "Show them with a note", at: 300, state: "received", ...more } as never, ...over })
const notice = (id: string, says: string, about: object, more: object = {}) => ({ id, project: "shop", about, says, at: 400, read: false, ...more })
const project = (name: string) => ({ id: "shop", name, state: "running", holds: [], can: ["goals.create", "chats.create", "messages.send", "questions.correct"] })
const MAY = ["goals.create", "chats.create", "chats.send", "messages.send", "questions.answer", "questions.correct", "notices.read"]
const before = factories.get()
/** Both the open and the answered questions come from one address. */
const questions = (...done: object[]) => ({ path }: { path: string }) => page(...(path.includes("state=answered") ? done : []))

function connect(id: string, name: string, routes: Record<string, unknown> = {}, may = MAY, role = "owner") {
  const service = standIn({
    "/status": { words: "", mark: "", name, projects: [project(`${name} shop`)] },
    "/me": { kind: "person", person: { id: "anna", name: "Anna", role }, may, asks: [] },
    "/me/looked": { at: 0 },
    "/questions": page(),
    "/notices": page(),
    "/projects/shop": project(`${name} shop`),
    "/projects/shop/goals": page(goal()),
    "/projects/shop/tasks": page(),
    "/projects/shop/agents": page(agent("planner-1", { name: "Mira", role: "planner" })),
    "/projects/shop/decisions": page(),
    "/projects/shop/messages": page(),
    ...routes,
  })
  // The stand-in keeps the addresses under /calls/ for what became of a change. Several reads in one go have theirs there too.
  const door: typeof service.door = async (path, init) => (path.endsWith("/calls/read") ? Response.json(routes["/calls/read"] ?? { results: [] }) : service.door(path, init))
  const factory = createFactory({ id, name, where: "", door, login: { token: "t" } })
  factories.set((all) => [...all, factory])
  return { factory, service }
}
function show(part: Part = "waits") {
  const factory = factories.get()[0] as Factory
  factory.memory.setPick(PART_KEY, part)
  render(<FactoryContext value={factory}><ForYou {...({ project: "shop", arg: "", tabId: "foryou" } as ScreenProps)} /></FactoryContext>)
}
const see = (words: string | RegExp) => screen.findByText(words, undefined, { timeout: 4_000 })
const words = () => document.body.textContent ?? ""
const titles = () => [...document.querySelectorAll(".row-title")].map((each) => each.textContent)

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  factories.set([])
  Element.prototype.scrollTo = () => {}
  vi.spyOn(Math, "random").mockReturnValue(0)
})
afterEach(() => {
  cleanup()
  for (const factory of factories.get()) callsOf(factory as Factory).stop()
  factories.set(before)
  vi.restoreAllMocks()
})

describe("what waits for you", () => {
  it("is a list with the question beside it, and another one opens at a press", async () => {
    connect("garden", "Garden", { "/questions": page(asked({ opened: 2 }), asked({ id: "Q9", title: "May we leave out the old prices?", opened: 5 })) })
    show()
    expect(await screen.findByRole("heading", { name: "May search show plants that are sold out?" }, { timeout: 4_000 })).toBeTruthy()
    expect(titles()).toEqual(["May search show plants that are sold out?", "May we leave out the old prices?"])
    fireEvent.click(within(screen.getByRole("list", { name: "Waits for you" })).getByText("May we leave out the old prices?"))
    expect(await screen.findByRole("heading", { name: "May we leave out the old prices?" })).toBeTruthy()
    expect(titles()).toHaveLength(2)
    expect(screen.getByRole("radio", { name: /Waits for you/ }).textContent).toContain("2")
  })

  it("keeps an answered one in its place with what became of it, and goes on when you want", async () => {
    let done = false
    const first = asked({ opened: 2 }), second = asked({ id: "Q9", title: "May we leave out the old prices?", opened: 5 })
    const { service } = connect("garden", "Garden", {
      "/questions": () => page(...(done ? [second] : [first, second])),
      "POST /projects/shop/questions/Q4/answer": () => ((done = true), answered("Q4", first.title, { at: Date.now() })),
    })
    show()
    fireEvent.click(await screen.findByRole("button", { name: "Answer: show them with a note" }, { timeout: 4_000 }))
    await screen.findByRole("button", { name: "Next question, 1 left" }, { timeout: 4_000 })
    expect(service.asked.find(({ method, path }) => method === "POST" && path.endsWith("/answer"))?.body).toMatchObject({ seen: "seen-1", option: "a" })
    expect(titles()).toHaveLength(2)
    fireEvent.click(screen.getByRole("button", { name: "Next question, 1 left" }))
    expect(await screen.findByRole("heading", { name: "May we leave out the old prices?" })).toBeTruthy()
    await waitFor(() => expect(titles()).toEqual(["May we leave out the old prices?"]))
  })

  it("leads to what was decided alone when nothing waits", async () => {
    connect("garden", "Garden", { "/projects/shop/decisions": page(decision("d_1")) })
    show()
    await see("Nothing waits for you")
    fireEvent.click(screen.getByRole("button", { name: "See what was decided without you" }))
    await see("Decided d_1")
  })

  it("never says that nothing waits while one factory does not answer", async () => {
    connect("garden", "Garden")
    connect("harbour", "Harbour").service.state.down = true
    show()
    await see(/Harbour does not answer/)
    expect(words()).toContain("Something may wait there.")
    expect(words()).not.toContain("Nothing waits for you")
  })
})

describe("what was answered", () => {
  it("shows the words, who it was and how far it got, the newest first", async () => {
    connect("garden", "Garden", { "/questions": questions(
      answered("Q1", "May search show plants that are sold out?"),
      answered("Q2", "Who may see the list?", { by: { ...anna, id: "ben", name: "Ben" }, option: null, words: "Only the front desk", at: 500, state: "saved" }),
    ) })
    show("answered")
    await see("Who may see the list?")
    expect(titles()).toEqual(["Who may see the list?", "May search show plants that are sold out?"])
    expect(words()).toContain("Only the front desk · Ben · On its way to the team · “Customers can search”")
    expect(words()).toContain("Show them with a note · You · The team has it · “Customers can search”")
  })

  it("comes out of the decisions where a factory does not list its answered questions", async () => {
    connect("garden", "Garden", {
      "/questions": ({ path }: { path: string }) => (path.includes("state=answered") ? refuse(501, "not-built") : page()),
      "/projects/shop/decisions": page(decision("d_1", { by: anna, summary: "Agreed to what G1 does: 4 behaviours", why: "No remarks." }), decision("d_2")),
    })
    show("answered")
    await see("Agreed to what “Customers can search” does: 4 behaviours")
    expect(titles()).toHaveLength(1)
    expect(words()).not.toContain("No remarks.")
    expect(screen.queryByRole("button", { name: "Change it" })).toBeNull()
  })

  it("can still be changed, with what the person had seen, and not once the goal is over", async () => {
    const { service } = connect("garden", "Garden", {
      "/projects/shop/goals": page(goal(), goal({ id: "G2", title: "Old things", state: "done" })),
      "/questions": questions(answered("Q1", "May search show plants that are sold out?"), answered("Q2", "And the old ones?", {}, { about: { kind: "goal", id: "G2" } })),
      "POST /projects/shop/questions/Q1/correct": answered("Q1", "May search show plants that are sold out?"),
    })
    show("answered")
    fireEvent.click(await screen.findByRole("button", { name: "Change it" }, { timeout: 4_000 }))
    const window = await screen.findByRole("dialog", { name: "Change the answer" })
    expect(window.textContent).toContain("Until now: Show them with a note")
    expect(within(window).queryByRole("radio", { name: /Show them with a note/ })).toBeNull()
    fireEvent.click(within(window).getByRole("radio", { name: /Leave them out/ }))
    fireEvent.click(within(window).getByRole("button", { name: /^Answer: leave them out/i }))
    await waitFor(() => expect(service.asked.find(({ method }) => method === "POST")?.body).toEqual({ seen: "seen-1", option: "b" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  })

  it("says that it is too late, and keeps the window", async () => {
    connect("garden", "Garden", { "/questions": questions(answered("Q1", "May search show plants that are sold out?")), "POST /projects/shop/questions/Q1/correct": refuse(409, "settled") })
    show("answered")
    fireEvent.click(await screen.findByRole("button", { name: "Change it" }, { timeout: 4_000 }))
    fireEvent.click(await screen.findByRole("radio", { name: /Leave them out/ }))
    fireEvent.click(screen.getByRole("button", { name: /^Answer: leave them out/i }))
    expect((await screen.findByRole("alert")).textContent).toContain("It is too late to change it.")
    expect(screen.getByRole("dialog")).toBeTruthy()
  })
})

describe("what you said", () => {
  const remarks = { results: [
    { as: "changes", data: page({ id: "T4", title: "People can move an appointment" }) },
    { as: "remarks", data: [page({ id: "c_1", change: "T4", by: anna, at: 900, body: "Could the old time stay?\nPeople look for it.", settled: true, told: null })] },
  ] }

  it("is every wish, message and note, and nothing of other people", async () => {
    connect("garden", "Garden", {
      "/projects/shop/goals": page(goal(), goal({ id: "G2", title: "Of somebody else", by: { ...anna, id: "ben", name: "Ben" } })),
      "/projects/shop/messages": page({ id: "m_1", project: "shop", from: anna, to: ["planner-1"], body: "Keep the old list", thread: null, at: 500 }),
      "/calls/read": remarks,
    })
    show("said")
    await see("Keep the old list")
    await see("Could the old time stay?")
    expect(titles()).toEqual(["Could the old time stay?", "Keep the old list", "Customers can search"])
    expect(words()).toContain("Note on “People can move an appointment” · It is dealt with")
    expect(words()).toContain("Message to Mira")
    expect(words()).not.toContain("Of somebody else")
  })
})

describe("what you reported", () => {
  const report = (id: string, improvement: string, title: string, at: number) => ({ id, project: "shop", improvement, source: "person", kind: "fault", severity: 2, title, text: "", by: "Anna", version: null, times: 1, first: at, last: at })

  it("stands there with what became of it, and without a word where nobody knows", async () => {
    connect("garden", "Garden", {
      "/projects/shop/goals": page(),
      "/projects/shop/signals": page(report("s_2", "im_2", "The address is gone", 800), report("s_1", "im_9", "The letters are small", 700)),
      "/projects/shop/improvements": page({ id: "im_2", state: "declined", reason: "The old basket goes away." }),
    })
    show("said")
    await see("The address is gone")
    await waitFor(() => expect(words()).toContain("Something that is not right · It was put aside: The old basket goes away."))
    expect(titles()).toEqual(["The address is gone", "The letters are small"])
    expect(words()).not.toContain("undefined")
  })
})

describe("what was said to you", () => {
  it("is marked as read after a moment in front of you, and still shows what is new", async () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(true)
    const { service } = connect("garden", "Garden", { "/notices": page(notice("n_1", "A goal is done.", { kind: "goal", id: "G1" }), notice("n_2", "Read before.", { kind: "goal", id: "G1" }, { read: true })), "POST /notices/read": { read: 1 } })
    show("toyou")
    await see("A goal is done.")
    expect(screen.getByRole("radio", { name: /Said to you/ }).textContent).toContain("1")
    expect(screen.getAllByText("New")).toHaveLength(1)
    await waitFor(() => expect(service.asked.filter(({ method }) => method === "POST").map(({ body }) => body)).toEqual([{ notices: ["n_1"] }]), { timeout: 4_000 })
    expect(screen.getAllByText("New")).toHaveLength(1)
  })

  it("does not say that a question waits which was answered", async () => {
    connect("garden", "Garden", {
      "/questions": page(asked({ opened: 2 })),
      "/notices": page(notice("n_1", "One that waits.", { kind: "question", id: "Q4" }), notice("n_2", "One of before.", { kind: "question", id: "shop:q:Q3:abc:17" }, { at: 300 })),
    })
    show("toyou")
    await see("One of before.")
    const marks = () => [...document.querySelectorAll(".row-lead svg")].map((each) => each.getAttribute("aria-label"))
    await waitFor(() => expect(marks()).toEqual(["Waits for you", "Done"]))
    expect(words()).toContain("It does not wait any more")
    fireEvent.click(screen.getByText("One of before."))
    await waitFor(() => expect(screen.getByRole("radio", { name: "Answered" }).getAttribute("aria-checked")).toBe("true"))
  })
})

describe("what was decided without you", () => {
  it("leaves out what people decided, names colleagues and goals, and takes text as text", async () => {
    connect("garden", "Garden", { "/projects/shop/decisions": page(
      decision("d_1", { summary: "Took the smaller list for G1", why: "<b>Fewer</b> words." }),
      decision("d_2", { by: anna, summary: "Something of a person" }),
    ) })
    show("alone")
    await see("Took the smaller list for “Customers can search”")
    expect(titles()).toHaveLength(1)
    expect(words()).toContain("<b>Fewer</b> words. · Mira")
    expect(document.querySelector(".row-line b")).toBeNull()
  })

  it("leads to the talk of the goal with the first words written, and sends nothing", async () => {
    const { factory, service } = connect("garden", "Garden", { "/projects/shop/decisions": page(decision("d_1", { summary: "Took the smaller list for G1" })) })
    show("alone")
    fireEvent.click(await screen.findByRole("button", { name: "Make it different" }, { timeout: 4_000 }))
    expect(Object.values(factory.memory.drafts.get()).join()).toContain("About “Took the smaller list for “Customers can search””: ")
    expect(service.asked.filter(({ method, path }) => method === "POST" && !path.includes("read"))).toEqual([])
  })

  it("has no button for somebody who may only look", async () => {
    connect("garden", "Garden", { "/projects/shop": { ...project("Garden shop"), can: [] }, "/projects/shop/decisions": page(decision("d_1", { summary: "Took the smaller list for G1" })) }, [], "viewer")
    show("alone")
    await see("Took the smaller list for “Customers can search”")
    expect(screen.queryByRole("button", { name: "Make it different" })).toBeNull()
  })

  it("says what could not be read, and a list that failed is never an empty one", async () => {
    connect("garden", "Garden", { "/projects/shop/decisions": refuse(500, "broken") })
    connect("studio", "Studio", { "/projects/shop/decisions": page(decision("d_9")) })
    show("alone")
    await see("Decided d_9")
    await see("We could not read this at Garden.")
    expect(words()).not.toContain("decided nothing by itself")
  })

  it("puts all factories in one row of time, fifty at a time, and finds words", async () => {
    const many = (name: string, odd: number) => page(...Array.from({ length: 40 }, (_, i) => decision(`${name}-${i}`, { summary: `${name} number ${i}`, at: 10_000 - i * 2 - odd })))
    connect("garden", "Garden", { "/projects/shop/decisions": many("Garden", 0) })
    connect("studio", "Studio", { "/projects/shop/decisions": many("Studio", 1) })
    show("alone")
    await see("Studio number 0")
    expect(titles().slice(0, 4)).toEqual(["Garden number 0", "Studio number 0", "Garden number 1", "Studio number 1"])
    expect(titles()).toHaveLength(50)
    fireEvent.click(screen.getByRole("button", { name: "Show older ones" }))
    expect(titles()).toHaveLength(80)
    fireEvent.change(screen.getByRole("searchbox", { name: "Find in this list" }), { target: { value: "studio number 39" } })
    await waitFor(() => expect(titles()).toEqual(["Studio number 39"]))
    fireEvent.change(screen.getByRole("searchbox", { name: "Find in this list" }), { target: { value: "zebra" } })
    await see("Nothing here has these words.")
  })
})

describe("the way there", () => {
  it("opens the part that was asked for, and one factory where you are not signed in is said", async () => {
    const { factory } = connect("garden", "Garden", { "/questions": questions(answered("Q1", "May search show plants that are sold out?")) })
    const { factory: studio } = connect("studio", "Studio")
    act(() => studio.signOut())
    act(() => goForYou(factory, "answered"))
    expect(panes(factory.bench.space().root).flatMap(({ tabs }) => tabs.map(({ id }) => id))).toContain("foryou")
    render(<FactoryContext value={factory}><ForYou {...({ project: "shop", arg: "", tabId: "foryou" } as ScreenProps)} /></FactoryContext>)
    await see("May search show plants that are sold out?")
    await see("You are not signed in at Studio.")
  })
})
