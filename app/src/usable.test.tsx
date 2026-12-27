// What a person meets when something is odd: a service that is not there, lists that did not come, a key that is held, a text
// that cannot be sent, a group of tabs, a page that is not used.

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { Me, Role, Task, Workstream } from "@protocol"
import { App } from "./App"
import { callsOf } from "./calls"
import { refuse, routesOf, standIn } from "./calls/stand-in"
import { actionOf, ask, contextOf, perform } from "./actions"
import { panes } from "./bench/tree"
import { agent as worker, task as piece } from "./goal/samples"
import { here } from "./here"
import { hidden, showAll } from "./hidden"
import { actionFor, refused, resetKeys, setKeys, setKeySet } from "./keys"
import { initialState, setAgents, setConnection, setLoad, setTasks, setWorkstreams, type AppState } from "./state"
import "./tab-types"
import { follow, setArranging, setPalette, setQuestion, ui, viewport } from "./ui"

const stream = (id: string, name: string, more: Partial<Workstream> = {}): Workstream => ({ id, name, engine: "fixture", repo: "", branch: "main", state: "running", reason: "", counts: { todo: 1, in_progress: 0, in_review: 0, done: 0, canceled: 0 }, waiting: 0, working: 1, spend: { today: 0, cap: null, total: 0 }, synced: 1, ...more })
const task = (id: string, title = `Task ${id}`): Task => ({ workstream: "w", id, title, status: "todo", stage: "", waiting: false, reason: "", blockedBy: [], agents: [], cost: 4.2, tokens: 0, tries: 0, updated: 1 })
const LOADS = ["workstreams", ...["w", "v"].flatMap((ws) => [`tasks:${ws}`, `agents:${ws}`, `attention:${ws}`, `sessions:${ws}`, `decisions:${ws}`])]

/** The service as the page sees it. A path that has no answer never answers. */
let answers: Record<string, () => Response>
let v1: ReturnType<typeof standIn>
const door = (path: string, init?: RequestInit) => (answers[path] ? Promise.resolve(answers[path]!()) : path.startsWith("/api/v1") ? v1.door(path, init) : new Promise(() => {}))
const fill = ({ streams = [stream("w", "Ledger"), stream("v", "Garden")], role = "owner" as Role | null, change = (state: AppState) => state } = {}) =>
  act(() =>
    here.app.set(() => {
      let state = setAgents(setTasks(setWorkstreams(initialState, streams), "w", [task("T1")]), "w", [])
      for (const load of LOADS) state = setLoad(state, load, "ready")
      state = setConnection(state, "open", 0)
      if (role) state = { ...setLoad(state, "me", "ready"), me: { user: { id: "olive", name: "Olive", role }, token: { id: "t", label: "l" }, protocol: 1, version: "1" } as Me }
      return change(state)
    }),
  )
const run = (id: string) => act(async () => void perform(actionOf(id), contextOf()))
const still = (ms = 60) => act(async () => void (await new Promise((resolve) => setTimeout(resolve, ms))))
const key = (name: string, more: object = {}) => act(() => void fireEvent.keyDown(document.activeElement ?? document.body, { key: name, code: /^[a-z]$/i.test(name) ? `Key${name.toUpperCase()}` : "", ...more }))
const tabs = () => [...document.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent)

beforeEach(() => {
  Element.prototype.scrollIntoView ??= () => {}
  Object.assign(window, { innerWidth: 1900, innerHeight: 900 })
  answers = {}
  v1 = standIn(routesOf({ w: { name: "Ledger", tasks: [piece("T1", { title: "Task T1" })] }, v: { name: "Garden" } }))
  vi.stubGlobal("fetch", door)
  vi.spyOn(console, "error").mockImplementation(() => {})
  setKeySet("mac")
  here.login.set((state) => ({ ...state, token: "held" }))
  here.bench.clear()
  fill()
  act(() => here.bench.enter("w"))
})
afterEach(() => {
  cleanup()
  here.stop()
  // What one test was told is not what the next one knows.
  callsOf(here).reads.forget()
  here.memory.clear()
  here.bench.clear()
  act(() => (setPalette(false), setArranging(false), setQuestion(null)))
  act(showAll)
  resetKeys()
  setKeySet("auto")
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("what waits for you", () => {
  it("says that nothing does only when every project said so", async () => {
    // A service from before the calls of the new app. The number then comes from the projects.
    answers["/api/v1/questions?state=open&limit=200"] = () => new Response("", { status: 404 })
    fill({ streams: [stream("w", "Ledger"), stream("v", "Garden", { waiting: 2 })] })
    render(<App />)
    await run("go.home")
    await still()
    expect(screen.queryByText(/Nothing waits for you/)).toBeNull()
    expect(document.querySelector(".rail .count > [aria-hidden]")?.textContent).toBe("2")
  })
})

describe("a factory with nothing in it", () => {
  it("says what to do next, and offers nothing that cannot work there", () => {
    fill({ streams: [] })
    act(() => here.bench.clear())
    render(<App />)
    expect(screen.getByText("This factory has no project yet")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Add a project" })).toBeTruthy()
    expect(screen.queryByText("Tasks")).toBeNull()
  })
})

describe("a lost connection", () => {
  it("lets the person try again, and says why when the service gave a reason", async () => {
    render(<App />)
    await still()
    fill({ change: (state) => setConnection(state, "down", Date.now() - 60_000, "Only from the office.") })
    await still()
    expect(document.querySelector(".window-line")?.textContent).toContain("Only from the office.")
    expect(screen.getByRole("button", { name: "Try again now" })).toBeTruthy()
  })
})

describe("keys", () => {
  it("do a thing once however long they are held, and go on where that is what holding means", () => {
    render(<App />)
    key("d", { metaKey: true })
    for (let i = 0; i < 10; i++) key("d", { metaKey: true, repeat: true })
    expect(panes(here.bench.space().root)).toHaveLength(3)
    expect(actionOf("tab.next").repeats).toBe(true)
    expect(actionOf("tab.close").repeats).toBeUndefined()
  })

  it("that everybody needs for text cannot be given away", async () => {
    for (const taken of ["Mod+C", "Mod+V", "Mod+X", "Mod+A", "Mod+Z", "Tab", "Enter", "Escape", "Left", "Mod+Q"]) expect(refused(taken), taken).toBeTruthy()
    for (const fine of ["Mod+Shift+K", "F5", "Alt+1", "K"]) expect(refused(fine), fine).toBeNull()
    act(() => setKeys("tab.close", ["Mod+V"]))
    expect(actionFor({ key: "v", code: "KeyV", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false })).toBeNull()

    // And the paste itself arrives.
    render(<App />)
    act(() => here.bench.open("foreman:new"))
    await waitFor(() => expect(document.querySelector(".writing textarea")).toBeTruthy(), { timeout: 4_000 })
    const field = document.querySelector<HTMLTextAreaElement>(".writing textarea")!
    field.focus()
    expect(fireEvent.keyDown(field, { key: "v", code: "KeyV", metaKey: true })).toBe(true)
    expect(fireEvent.paste(field, { clipboardData: { getData: () => "pasted" } })).toBe(true)
  })
})

describe("the way out", () => {
  it("asks first, and names what goes with it", async () => {
    render(<App />)
    act(() => here.memory.setDraft("w/foreman/new", "Half a thought"))
    await act(async () => void perform(actionOf("app.leave"), contextOf()))
    expect(here.login.get().token).toBe("held")
    const box = screen.getByRole("dialog")
    expect(box.textContent).toContain("One text that you did not send")
    // Enter that was meant for something else changes nothing.
    await still()
    expect(document.activeElement?.textContent).toBe("Stay")
    act(() => screen.getByRole("button", { name: "Stay" }).click())
    expect(here.login.get().token).toBe("held")
    expect(here.memory.drafts.get()["w/foreman/new"]).toBe("Half a thought")
  })
})

describe("a sign-in link for somebody else", () => {
  it("is asked about, and staying costs nothing", async () => {
    render(<App />)
    act(() => here.memory.setDraft("w/foreman/new", "Half a thought"))
    act(() => here.login.set((state) => ({ ...state, asking: { token: "other", me: { user: { id: "sam", name: "Sam", role: "owner" }, token: { id: "x", label: "x" }, protocol: 1, version: "1" } } })))
    expect(screen.getByText("Sign in as Sam instead of Olive?")).toBeTruthy()
    act(() => screen.getByRole("button", { name: "Stay as Olive" }).click())
    expect(here.login.get()).toMatchObject({ token: "held", asking: null })
    expect(here.memory.drafts.get()["w/foreman/new"]).toBe("Half a thought")
  })
})

describe("what somebody writes", () => {
  it("stays in the field when it did not arrive", async () => {
    v1.routes["POST /chats"] = refuse(503, "unavailable", "Not now.")
    render(<App />)
    act(() => here.bench.open("foreman:new"))
    await waitFor(() => expect(document.querySelector(".writing textarea")).toBeTruthy(), { timeout: 4_000 })
    const field = () => document.querySelector<HTMLTextAreaElement>(".writing textarea")!
    act(() => void fireEvent.change(field(), { target: { value: "First" } }))
    act(() => field().focus())
    key("Enter")
    await waitFor(() => expect(v1.times("POST /chats")).toBeGreaterThan(0), { timeout: 4_000 })
    await still()
    expect(field().value).toBe("First")
  })

  it("stays when something is asked from the box", () => {
    act(() => here.memory.setDraft("w/foreman/new", "Half a thought"))
    act(() => ask(here, "w", "“Task T1”: "))
    expect(here.memory.drafts.get()["w/foreman/new"]).toBe("Half a thought\n\n“Task T1”: ")
  })

  it("begins with a slash to find or do something, and Escape makes a letter of it", async () => {
    render(<App />)
    act(() => here.bench.open("foreman:new"))
    await waitFor(() => expect(document.querySelector(".writing textarea")).toBeTruthy(), { timeout: 4_000 })
    const field = document.querySelector<HTMLTextAreaElement>(".writing textarea")!
    act(() => field.focus())
    act(() => void fireEvent.change(field, { target: { value: "/all key" } }))
    const list = document.querySelector('.writing [role="listbox"]')!
    expect(list.textContent).toContain("All keys")
    expect(field.getAttribute("aria-activedescendant")).toBeTruthy()
    key("Escape")
    expect(document.querySelector('.writing [role="listbox"]')).toBeNull()
    expect(field.value).toBe("/all key")
    act(() => void fireEvent.change(field, { target: { value: "" } }))
    act(() => void fireEvent.change(field, { target: { value: "/all keys" } }))
    key("Enter")
    expect(ui.get().keys).toBe(true)
    expect(here.memory.drafts.get()["w/foreman/new"] ?? "").toBe("")
  })
})

describe("a link", () => {
  it("to a workstream that is not here says so, and leaves the panes as they are", () => {
    act(() => follow({ ws: "nowhere", conv: "goal-plan", pane: "" }))
    expect(here.bench.store.get().ws).toBe("w")
    expect(ui.get().said.text).toContain("not in this factory")
    expect(Object.keys(here.bench.store.get().spaces)).not.toContain("nowhere")
  })
})

describe("a phone that is turned", () => {
  it("is still a phone, and a low window under a pointer is not one", () => {
    expect(viewport(844, 1, 390, true)).toBe("phone")
    expect(viewport(932, 1, 430, true)).toBe("phone")
    expect(viewport(1180, 1, 820, true)).toBe("wide")
    expect(viewport(1280, 1, 400, false)).toBe("wide")
  })
})

describe("the tabs", () => {
  it("hold only tabs, and the box holds only entries and their groups", () => {
    render(<App />)
    for (const list of document.querySelectorAll('[role="tablist"]'))
      for (const inside of list.querySelectorAll("button:not([aria-hidden]), [role]:not([role=tab])")) expect(inside.closest('[role="tab"], [aria-hidden]') ?? inside.getAttribute("role"), inside.outerHTML.slice(0, 160)).toBeTruthy()
    act(() => setPalette(true))
    const box = document.querySelector('[role="listbox"]')!
    for (const child of box.children) expect(["group", "option"]).toContain(child.getAttribute("role"))
    for (const group of box.querySelectorAll('[role="group"]')) expect(group.getAttribute("aria-label") || group.getAttribute("aria-labelledby")).toBeTruthy()
  })

  it("stand under one name in a group, fold to it, and keep the one in front", () => {
    render(<App />)
    act(() => here.bench.open("goal-task:T1"))
    act(() => void perform(actionOf("tab.group"), contextOf()))
    const field = document.querySelector<HTMLInputElement>('[aria-label="Name of the group"]')!
    act(() => void fireEvent.change(field, { target: { value: "Refunds" } }))
    act(() => void fireEvent.keyDown(field, { key: "Enter" }))
    expect(document.querySelector(".tab-group")?.textContent).toContain("Refunds")
    act(() => here.bench.open("goal-plan"))
    act(() => here.bench.open("goal-changes"))
    const before = tabs().length
    act(() => (document.querySelector(".tab-group") as HTMLElement).click())
    expect(tabs()).toHaveLength(before - 1)
    // What is in front always shows.
    act(() => here.bench.open("goal-task:T1"))
    expect(tabs()).toHaveLength(before)
  })

  it("leave out a page that is hidden, which the box still finds and one press brings back", () => {
    render(<App />)
    act(() => here.bench.open("goal-changes"))
    expect(tabs().some((tab) => tab?.startsWith("Changes"))).toBe(true)
    act(() => void perform(actionOf("tab.hide"), contextOf()))
    expect(hidden.get().has("page.goal-changes")).toBe(true)
    expect(tabs().some((tab) => tab?.startsWith("Changes"))).toBe(false)
    act(() => here.bench.open("goal-changes"))
    expect(tabs().some((tab) => tab?.startsWith("Changes"))).toBe(true)
    act(showAll)
    act(() => here.bench.open("goal-plan"))
    expect(tabs().some((tab) => tab?.startsWith("Changes"))).toBe(true)
  })
})

describe("the card that says more", () => {
  const rest = async (element: Element) => {
    act(() => void fireEvent(element, Object.assign(new Event("pointerover", { bubbles: true }), { pointerType: "mouse" })))
    await still(700)
    return document.getElementById("hover-card")
  }

  it("tells the state of a task and never what it cost", async () => {
    render(<App />)
    act(() => here.bench.open("goal-plan"))
    await screen.findByText("Task T1", undefined, { timeout: 4_000 })
    const card = await rest(document.querySelector('[data-thing][data-row], .row[data-thing], [data-thing*="task"]')!)
    expect(card?.textContent).toContain("Task T1")
    expect(card?.textContent).not.toMatch(/\$|4\.2|cost/i)
  })

  it("does not lie over what was found, nor over the tab in front", async () => {
    render(<App />)
    act(() => here.bench.open("goal-task:T1"))
    expect(await rest(document.querySelector(".tab[data-active] [data-thing], .tab[data-active][data-thing]") ?? document.querySelector(".tab[data-active]")!)).toBeNull()
    act(() => setPalette(true))
    const field = document.activeElement as HTMLInputElement
    act(() => void fireEvent.change(field, { target: { value: "Task T1" } }))
    await still()
    const hit = document.querySelector(".found[data-thing]")
    expect(hit).toBeTruthy()
    expect(await rest(hit!)).toBeNull()
  })
})

describe("the layout that follows who works", () => {
  it("draws no field to write in for a colleague that cannot be written to", async () => {
    const four = ["a", "b", "c", "d"].map((id) => worker(id, { name: `Coder ${id}`, state: "working", task: "T1", attempt: 1 }))
    Object.assign(v1.routes, routesOf({ w: { name: "Ledger", agents: four, can: [] } }))
    fill({ change: (state) => setAgents(state, "w", four.map(({ id, name }) => ({ id, workstream: "w", name, role: "worker", model: "m", harness: "h", state: "working", task: "T1", activity: "", since: 1, done: 0, refused: 0 }))) })
    render(<App />)
    await run("layout.follow")
    await waitFor(() => expect(document.querySelectorAll(".colleague-head")).toHaveLength(4), { timeout: 4_000 })
    expect(document.querySelectorAll("textarea")).toHaveLength(0)
  })
})

describe("one record that cannot be drawn", () => {
  it("costs its own part and not the window", async () => {
    // Nothing the service says is like this. If it ever happens, the workbench is still there.
    v1.routes["/projects/w/tasks"] = { items: [piece("T1", { title: { odd: true } as unknown as string })], next: null, mark: null }
    render(<App />)
    act(() => here.bench.open("goal-plan"))
    await waitFor(() => expect(document.body.textContent).toContain("could not be shown"), { timeout: 4_000 })
    expect(document.querySelector(".bench, .shell")).toBeTruthy()
    expect(screen.getAllByRole("tab").length).toBeGreaterThan(0)
  })
})
