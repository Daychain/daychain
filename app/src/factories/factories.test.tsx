// The factories and their projects, and the way to one more over ssh with a stand-in for the native layer. No check of the
// way can be left out here, and each thing that fails says what to do.

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { WORDS } from "../../../shell/connect/contract/client-contract"
import { callsOf } from "../calls"
import { refuse, standIn, until } from "../calls/stand-in"
import { createFactory } from "../factory"
import { factories } from "../here"
import { readTyped } from "../start/typed"
import { ui } from "../ui"
import { Add } from "./Add"
import { adding } from "./adding"
import type { AddReply, AddStep, Connect } from "./connect"
import { List } from "./List"
import { count, howIs, isAway, isBegun, type Project } from "./project"
import { Projects } from "./Projects"
import { Steps } from "./Steps"
import { doOf, nextOf, sayWhy, stepOf, titleOf, type Why } from "./why"

const page = (items: object[] = []) => ({ items, next: null, mark: null })
const PROJECT = { id: "shop", name: "Shop", state: "running", reason: "", holds: [], waiting: 0, working: 0, spend: { today: 0, limit: 20, total: 0 }, branch: "main", counts: { todo: 0, in_progress: 0, in_review: 0, done: 0, canceled: 0 }, can: ["goals.create", "projects.archive", "projects.restore", "projects.rename", "projects.remove"], updated: 1 }
const AWAY = { ...PROJECT, id: "old", name: "Old website", state: "stopped", can: ["projects.get", "projects.restore", "projects.remove"] }
const MAY = ["projects.create", "projects.archive", "projects.restore", "projects.rename", "projects.remove", "factory.rename", "goals.create"]

const before = factories.get()
function connect(id: string, name: string, routes: Record<string, unknown> = {}, where = "127.0.0.1:1") {
  const service = standIn({
    "/status": { words: "", mark: "", name, state: "running", projects: [PROJECT], waiting: [], working: 0 },
    "/me": { kind: "person", person: { id: "anna", name: "Anna", role: "owner" }, may: MAY, asks: ["projects.remove"] },
    "/about": { name, key: null, version: "0.1.0", zone: "Europe/Amsterdam", can: [] },
    "/projects": page([PROJECT]),
    ...routes,
  })
  const factory = createFactory({ id, name, where, door: service.door, login: { token: "t" } })
  factories.set((all) => [...all, factory])
  return { factory, service }
}
const Factories = () => <List project="shop" arg="" tabId="factories" />
const All = () => <Projects project="shop" arg="" tabId="projects" />
const seen = (text: string | RegExp) => waitFor(() => expect(screen.queryAllByText(text).length, `"${text}" in: ${words()}`).toBeGreaterThan(0), { timeout: 4_000, interval: 10 })
const button = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement
const isOff = (name: string | RegExp) => button(name).getAttribute("aria-disabled") === "true" || button(name).disabled
const words = () => document.body.textContent ?? ""

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  factories.set([])
  adding.set(false)
  vi.spyOn(Math, "random").mockReturnValue(0)
})
afterEach(() => {
  cleanup()
  for (const factory of factories.get()) callsOf(factory).stop()
  factories.set(before)
  ui.set((state) => ({ ...state, question: null }))
  vi.restoreAllMocks()
})

describe("the list", () => {
  it("says of each where it is and how it is", async () => {
    connect("garden", "Garden", { "/status": { words: "", mark: "", name: "Garden", state: "running", projects: [PROJECT], waiting: [{}, {}], working: 0 } })
    connect("studio", "Studio", {}, "studio.example.com").service.state.down = true
    const out = connect("old", "Old one", {}, "old.example.com").factory
    out.login.set((login) => ({ ...login, token: null }))
    render(<Factories />)
    await seen("2 questions")
    await seen("Does not answer")
    await seen("Not signed in")
    expect(words()).toMatch(/1 project\. On this (Mac|computer)/)
    expect(words()).toContain("studio.example.com. Not heard since you opened this window")
  })

  it("lets a person name and colour one on this device, and the factory hears nothing of it", async () => {
    const { service } = connect("garden", "Garden")
    render(<Factories />)
    fireEvent.click(await waitFor(() => button(/^Garden/)))
    fireEvent.change(await waitFor(() => screen.getByLabelText("What you call it")), { target: { value: "My garden" } })
    fireEvent.click(button("Keep this name"))
    expect(factories.get()[0]!.seat.get().name).toBe("My garden")
    const colours = screen.getByRole("radiogroup", { name: "Its colour" })
    fireEvent.click(within(colours).getByRole("radio", { name: "Teal" }))
    expect(within(colours).getByRole("radio", { name: "Teal" }).getAttribute("aria-checked")).toBe("true")
    expect(localStorage.getItem("daychain.colour/garden")).toBe("170")
    expect(service.asked.every(({ method }) => method === "GET")).toBe(true)
    // For everybody only when it is asked for, and only by somebody who may.
    fireEvent.click(await waitFor(() => button("Call it this for everybody")))
    await until(() => service.times("POST /rename") === 1)
  })

  it("takes one away only after a question, and says what stays", async () => {
    connect("garden", "Garden")
    connect("studio", "Studio", {}, "studio.example.com")
    render(<Factories />)
    fireEvent.click(await waitFor(() => button(/^Studio/)))
    fireEvent.click(await waitFor(() => button("Take it off this device…")))
    const question = ui.get().question!
    expect(question.title).toBe("Take Studio off this device?")
    expect(question.text).toContain("nothing is deleted there")
    expect(factories.get()).toHaveLength(2)
    await act(async () => question.run())
    expect(factories.get().map(({ id }) => id)).toEqual(["garden"])
  })
})

describe("one more", () => {
  const box = () => {
    const { factory } = connect("garden", "Garden")
    const seat = { id: "garden", name: "Garden", where: "On this Mac", factory, view: null, status: null, state: "idle" as const, says: "", heard: 0, projects: 1 }
    return render(<Add seats={[seat]} onClose={() => undefined} onOpen={() => undefined} />)
  }

  it("says in a browser what a page cannot do, and offers no button for it", async () => {
    box()
    await waitFor(() => screen.getByRole("radio", { name: /On this/ }))
    fireEvent.click(screen.getByRole("radio", { name: /On another computer/ }))
    await seen(/A page in a browser cannot log in to another computer/)
    expect(screen.queryByRole("button", { name: "Go on" })).toBeNull()
  })

  it("opens an address in a window of its own, and only one that is safe", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null)
    box()
    fireEvent.click(screen.getByRole("radio", { name: /Somebody gave me/ }))
    const field = screen.getByLabelText("The address or the link")
    fireEvent.change(field, { target: { value: "http://studio.example.com" } })
    expect(words()).toContain("This is not an address that can be used")
    expect(isOff("Go on")).toBe(true)
    fireEvent.change(field, { target: { value: "ABCD-EFGH-JKLM" } })
    expect(words()).toContain("A code counts at the factory that made it")
    fireEvent.change(field, { target: { value: "https://studio.example.com/" } })
    fireEvent.click(button("Open studio.example.com"))
    expect(open).toHaveBeenCalledWith("https://studio.example.com/", "_blank", "noopener,noreferrer")
  })

  it("reads what was pasted, and takes nothing that hides where it leads", () => {
    const here = "https://garden.example.com"
    expect(readTyped("abcd-efgh-jklm", here)).toMatchObject({ is: "code", code: "ABCDEFGHJKLM", old: false })
    expect(readTyped("https://studio.example.com/join#v=1&s=x", here)).toMatchObject({ is: "elsewhere", host: "studio.example.com" })
    expect(readTyped("https://garden.example.com@evil.example/", here)).toBeNull()
    expect(readTyped("http://studio.example.com", here)).toBeNull()
    expect(readTyped("javascript:alert(1)", here)).toBeNull()
  })
})

describe("the steps to another computer", () => {
  type Said = AddStep extends infer S ? (S extends { attempt: string } ? Omit<S, "attempt"> : never) : never
  const TARGET = { step: "target", server: "studio.example.com", login: "anna", port: 22, through: null } as Said
  const KEY = { step: "compare-key", server: "studio.example.com", keyType: "ed25519", fingerprint: "SHA256:abcdef" } as Said
  const CODE = { step: "code", factoryName: "Studio" } as Said
  const DONE = { step: "done", connection: "c_1" } as Said

  function walk(...steps: Said[]) {
    const replies: AddReply[] = []
    const cancelled: string[] = []
    const next = async (): Promise<AddStep> => ({ attempt: "a1", ...steps.shift()! }) as AddStep
    const way = { start: next, again: next, reply: async (_: string, reply: AddReply) => (replies.push(reply), next()), cancel: async (attempt: string) => void cancelled.push(attempt) } as unknown as Connect
    const done = vi.fn()
    const another = vi.fn()
    const view = render(<Steps connect={way} typed="studio" onDone={done} onClose={() => undefined} onAnother={another} />)
    return { replies, cancelled, done, another, view }
  }

  it("go from the address over the key and the code to the end", async () => {
    const { replies, done } = walk(TARGET, KEY, CODE, DONE)
    await seen("Does this lead to the right place?")
    fireEvent.click(button("Go on"))
    await seen("Is this your computer?")
    expect(words()).toContain("SHA256:abcdef")
    fireEvent.click(button("Yes, that is it"))
    await seen("Studio asks who you are")
    expect(isOff("Go in")).toBe(true)
    fireEvent.change(screen.getByLabelText("Your code"), { target: { value: "abcd efgh jklm" } })
    fireEvent.click(button("Go in"))
    await waitFor(() => expect(done).toHaveBeenCalledWith("c_1"))
    expect(replies).toEqual([{ go: true }, { keyIsRight: true }, { code: "abcd efgh jklm" }])
  })

  it("never say that a key is right by themselves, and closing them stops the attempt", async () => {
    const { replies, cancelled, view } = walk(KEY)
    await seen("Is this your computer?")
    view.unmount()
    expect(replies).toEqual([])
    expect(cancelled).toEqual(["a1"])
  })

  it("ask for another code when one is wrong, and keep the rest", async () => {
    const { replies } = walk(CODE, { step: "problem", why: "wrong-code" } as Said, DONE)
    await seen("Studio asks who you are")
    fireEvent.change(screen.getByLabelText("Your code"), { target: { value: "AAAA" } })
    fireEvent.click(button("Go in"))
    await seen("The code is not right")
    fireEvent.change(screen.getByLabelText("Your code"), { target: { value: "ABCDEFGHJKLM" } })
    fireEvent.click(button("Try this code"))
    await waitFor(() => expect(replies).toEqual([{ code: "AAAA" }, { code: "ABCDEFGHJKLM" }]))
  })

  it("go back to the address when it was none", async () => {
    const { another } = walk({ step: "problem", why: "not-an-address" } as Said)
    await seen("That is not an address")
    fireEvent.click(button("Another address"))
    expect(another).toHaveBeenCalled()
  })

  it("leave out what a login may not reach", async () => {
    const { replies } = walk({ step: "choose", factories: [{ short: "a", name: "Garden", can: "not-allowed" }, { short: "b", name: "<b>Studio</b>", can: "open" }] } as Said, DONE)
    await seen("Which one do you want?")
    expect(words()).toContain("<b>Studio</b>")
    fireEvent.click(screen.getByRole("radio", { name: /Garden/ }))
    expect(isOff("Go on")).toBe(true)
    fireEvent.click(screen.getByRole("radio", { name: /Studio/ }))
    fireEvent.click(button("Go on"))
    await waitFor(() => expect(replies).toEqual([{ factory: "b" }]))
  })

  it("have a title, a sentence and a way on for everything that can fail", () => {
    const all = [...Object.keys(WORDS), "not-an-address", "wrong-code", "code-ended", "not-saved"] as Why[]
    for (const why of all) {
      expect(titleOf(why), why).not.toBe("It did not work")
      const says = sayWhy(why, { name: "Studio", server: "studio.example.com", login: null })
      expect(says, why).toMatch(/\w{3,}.*[.a-z]$/)
      expect(says, why).not.toMatch(/[{}]/)
      // What is wrong is not enough. There is something to do about each of it.
      expect(`${says} ${doOf(why)}`, why).toMatch(/\b(ask|try|look|connect|compare|unlock|update|can|make|type|remove|install|looks like)\b/i)
      expect(["code", "address", "again"]).toContain(nextOf(why))
      expect([0, 1, 2, 3]).toContain(stepOf(why))
    }
  })

  it("say when the app itself could not do it", async () => {
    const way = { start: () => Promise.reject(new Error("no")), cancel: async () => undefined } as unknown as Connect
    render(<Steps connect={way} typed="studio" onDone={() => undefined} onClose={() => undefined} onAnother={() => undefined} />)
    await seen("The app could not do this")
    expect(words()).toContain("Nothing was sent and nothing was added")
  })
})

describe("the projects", () => {
  it("of a list that failed are not told as none", async () => {
    const { service } = connect("garden", "Garden", { "/projects": refuse(500, "broken") })
    render(<All />)
    await seen("The projects could not be loaded")
    expect(words()).not.toContain("No project yet")
    service.routes["/projects"] = page()
    fireEvent.click(button(/Try/))
    await seen("No project yet")
    expect(screen.getAllByRole("button", { name: "Add a project" }).length).toBeGreaterThan(0)
  })

  it("can be put away and brought back", async () => {
    const { service } = connect("garden", "Garden", { "/projects": page([PROJECT, AWAY]), "/projects/shop": PROJECT, "/projects/shop/readiness": { level: "good", lines: [] }, "POST /projects/shop/archive": AWAY, "POST /projects/old/restore": PROJECT })
    render(<All />)
    fireEvent.click(await waitFor(() => button(/^Shop/)))
    fireEvent.click(await waitFor(() => button("Put it away")))
    await until(() => service.times("POST /projects/shop/archive") === 1)
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" })
    fireEvent.click(screen.getByText("Put away"))
    fireEvent.click(await waitFor(() => button(/^Old website/)))
    fireEvent.click(await waitFor(() => button("Bring it back")))
    await until(() => service.times("POST /projects/old/restore") === 1)
  })

  it("are deleted only after a question, by their name", async () => {
    const { service } = connect("garden", "Garden", { "/projects": page([AWAY]), "POST /projects/old/remove": refuse(409, "not-now", "Something still runs.") })
    render(<All />)
    await seen("All of them are put away.")
    fireEvent.click(screen.getByText("Put away"))
    fireEvent.click(await waitFor(() => button(/^Old website/)))
    fireEvent.click(await waitFor(() => button("Delete it for good…")))
    expect(service.times("POST /projects/old/remove")).toBe(0)
    await act(async () => ui.get().question!.run())
    await until(() => service.times("POST /projects/old/remove") === 1)
    expect(service.asked.find(({ method }) => method === "POST")!.body).toEqual({ name: "Old website" })
  })

  it("say how they are in words that hold", () => {
    const one = (over: object): Project => ({ ...PROJECT, ...over }) as unknown as Project
    expect(isAway(one({ can: ["projects.restore", "projects.remove"] }))).toBe(true)
    expect(howIs(one({ can: ["projects.get", "projects.archive", "projects.restore"], state: "stopped" }))).toMatchObject({ state: "waiting", word: "Not ready yet" })
    expect(isBegun(one({ id: "demo", can: ["projects.get", "projects.archive"] }))).toBe(false)
    expect(howIs(one({ waiting: 1 }))).toMatchObject({ state: "waiting", word: "One question" })
    expect(howIs(one({ working: 2 }))).toMatchObject({ state: "working", says: "2 colleagues at work." })
    expect(howIs(one({ state: "unreachable" }))).toMatchObject({ state: "away" })
    expect(howIs(one({ state: "paused" }))).toMatchObject({ state: "paused" })
    expect(count(1, "colleague")).toBe("One colleague")
  })
})
