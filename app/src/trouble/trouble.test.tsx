// What is wrong, on screen: every trouble the service knows, one it does not, and a factory that does not answer.

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { callsOf } from "../calls"
import { Said, standIn } from "../calls/stand-in"
import { createFactory, type Factory } from "../factory"
import { FactoryContext } from "../here"
import { Away } from "./Away"
import { BarLine } from "./BarLine"
import { Trouble, Troubles } from "./Trouble"
import { broken, detailsOf, projectOf, tell, worstFirst, type Trouble as Wrong } from "./words"

const wrong = (id: string, what: string, over: Partial<Wrong> = {}): Wrong => ({ id, what, next: "It is tried again.", since: 1_700_000_000_000, fixes: "factory", ...over }) as Wrong
const NAMES = new Map([["shop", "Garden shop"]])
const list = (...items: unknown[]) => ({ items, next: null, mark: null })
const made: Factory[] = []

function factoryWith(troubles: Wrong[], { role = "owner", may = ["factory.restart"], ...more }: { role?: string; may?: string[] } & Record<string, unknown> = {}) {
  const now = [...troubles]
  const service = standIn({
    "/me": { kind: "person", person: { id: "anna", name: "Anna", role }, may, asks: [] },
    "/status": { name: "Garden", projects: [{ id: "shop", name: "Garden shop", state: "running", holds: [], can: may }], waiting: [], trouble: [] },
    "/trouble": () => list(...now),
    ...more,
  })
  const factory = createFactory({ id: `t${made.length}`, name: "Garden", where: "127.0.0.1:4180", door: service.door, login: { token: "t" } })
  made.push(factory)
  return { factory, service, now }
}
const inside = (factory: Factory, view: React.ReactNode) => render(<FactoryContext value={factory}>{view}</FactoryContext>)
const see = (words: string | RegExp) => screen.findByText(words, undefined, { timeout: 4_000 })
const names = () => screen.queryAllByRole("button").map((each) => each.textContent || each.getAttribute("aria-label"))

const STOPPED = wrong("engine:shop", "The engine of Garden shop cannot work. It ended with 1.", { fixes: "person" })
const OUT = wrong("credentials:shop", "Garden shop: Claude Code is not signed in.", { fixes: "person" })
const FULL = wrong("record", "The record of this factory cannot be written: the disk is full.", { fixes: "person" })

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  vi.spyOn(Math, "random").mockReturnValue(0)
})
afterEach(() => {
  cleanup()
  for (const factory of made.splice(0)) callsOf(factory).stop()
})

describe("the words", () => {
  const KINDS = ["engine:shop", "credentials:shop", "model:shop", "key:shop", "vault", "environment:shop", "image:shop", "integrity:shop", "record", "sync:shop", "folder:shop", "files:shop", "answer:a1", "api", "door"]
  it.each(KINDS)("says of %s what works, what we do and what you can do, without a word of the machine", (id) => {
    for (const fixes of ["factory", "person"] as const) {
      const said = tell(wrong(id, "ENOENT /x/y: Error: exit 137 in container 8f2c", { fixes }), NAMES)
      for (const text of [said.title, said.line, said.works, said.we, said.you]) {
        expect(text).not.toBe("")
        expect(text).not.toMatch(/ENOENT|Error|137|container|8f2c|!|\bplease\b|\boops\b/i)
      }
      expect(said.title).not.toMatch(/\.$/)
    }
  })
  it("gives the four that a person meets most four different buttons", () => {
    const line = broken("away", "Garden", "")
    const all = [line, ...[STOPPED, OUT, FULL].map((each) => tell(each, NAMES))]
    expect(new Set(all.map(({ title }) => title)).size).toBe(4)
    expect(all.map(({ fix }) => ("name" in fix ? fix.name : "ask"))).toEqual(["ask", "Start it again", "Sign in again", "What uses the room"])
  })
  it("knows a full disk and little memory in whatever words they come", () => {
    expect(tell(wrong("environment:shop", "no space left on device"), NAMES).title).toMatch(/no room left/)
    expect(tell(wrong("environment:shop", "Only 0.3 GB of memory is left."), NAMES).title).toMatch(/too little memory/)
    expect(tell(wrong("environment:shop", "Docker does not run."), NAMES).title).toBe("Nothing can be built or tried in Garden shop")
  })
  it("does not say of a silent engine that it stopped, nor of one model that all work waits", () => {
    const silent = tell(wrong("engine:shop", "The engine of Garden shop: It runs and does not answer.", { next: "It is ended and started again if it stays silent." }), NAMES)
    expect([silent.title, silent.line].join()).not.toMatch(/stopped|stands still/)
    expect(silent.we).toMatch(/start it again if it stays silent/)
    expect(tell(wrong("engine:shop", "The engine of Garden shop: x does not answer.", { next: "It is left running, and asked again every few seconds." }), NAMES).we).not.toMatch(/start/)
    for (const fixes of ["person", "factory"] as const) expect(tell(wrong("model:shop", "x", { fixes }), NAMES)).toMatchObject({ works: "Work that other models do goes on.", reach: "project" })
  })
  it("lets one that nobody knows speak for itself, also when it is called like a part of the language", () => {
    for (const id of ["moonlight", "constructor", "__proto__"]) {
      const said = tell(wrong(id, "The moon does not shine.", { next: "It is asked again at night.", fix: "Wait for the night." }), NAMES)
      expect([said.title, said.we, said.you, said.fix.is]).toEqual(["The moon does not shine", "It is asked again at night.", "Wait for the night.", "again"])
    }
  })
  it("never shows the id of a project whose name it does not know", () => expect(tell(wrong("engine:p_8f2", "x"), NAMES).title).toBe("Work on one project stands still for a moment"))
  it("puts the worst first, and knows which project each is about", () => {
    expect(worstFirst([STOPPED, wrong("moonlight", "x"), OUT, FULL]).map(({ id }) => id)).toEqual(["record", "credentials:shop", "moonlight", "engine:shop"])
    expect([STOPPED, FULL, wrong("answer:a1", "x")].map(projectOf)).toEqual(["shop", null, null])
  })
})

describe("the page of a trouble", () => {
  it("starts the part again, once, and says so", async () => {
    const { factory, service } = factoryWith([STOPPED], { "POST /restart": { ok: true } })
    inside(factory, <Trouble of={STOPPED} />)
    const button = await screen.findByRole("button", { name: "Start it again" })
    expect(screen.queryByText(/ended with 1/)).toBeNull()
    fireEvent.click(button)
    fireEvent.click(button)
    await waitFor(() => expect(service.asked.filter(({ method }) => method === "POST").map(({ body }) => body)).toEqual([{ part: "engine shop" }]))
  })
  it("offers no page that is not there, and no start to who may not", async () => {
    const { factory } = factoryWith([STOPPED, OUT], { role: "viewer", may: [] })
    inside(factory, <Troubles />)
    await see("The model that works on Garden shop is signed out")
    expect(names().filter((name) => name === "Sign in again" || name === "Start it again")).toEqual([])
    expect(names().filter((name) => name === "Try again now")).toHaveLength(2)
  })
  it("calls a project by its name also while its engine is silent and the overview has only the id", async () => {
    const silent = wrong("engine:shop", "The engine of Garden shop: It runs and does not answer.")
    const { factory } = factoryWith([silent], { "/status": { name: "Garden", projects: [{ id: "shop", name: "shop", state: "unreachable", holds: [], can: [] }], waiting: [], trouble: [] }, "/projects": list({ id: "shop", name: "Garden shop" }) })
    inside(factory, <Trouble of={silent} />)
    expect(screen.queryByText(/ shop /)).toBeNull()
    await see("The work on Garden shop cannot be seen")
  })
  it("leads to the page that puts it right", async () => {
    const models = vi.fn()
    const { factory } = factoryWith([OUT])
    inside(factory, <Troubles ways={{ models }} />)
    fireEvent.click(await screen.findByRole("button", { name: "Sign in again" }))
    expect(models).toHaveBeenCalledOnce()
  })
  it("keeps the words of the machine for who copies them", async () => {
    const copied: string[] = []
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText: (text: string) => Promise.resolve(void copied.push(text)) } }))
    const { factory } = factoryWith([STOPPED])
    inside(factory, <Trouble of={STOPPED} />)
    fireEvent.click(await screen.findByRole("button", { name: "Copy the details" }))
    await waitFor(() => expect(copied).toEqual([detailsOf(STOPPED)]))
    expect(copied[0]).toContain("It ended with 1.")
    vi.unstubAllGlobals()
  })
  it("says that nothing is wrong only when the list says so", async () => {
    const good = factoryWith([])
    inside(good.factory, <Troubles />)
    await see("Nothing is wrong")
    cleanup()
    const bad = factoryWith([], { "/trouble": new Said(500, { code: "broken", title: "broken", detail: "No.", next: "", retry: null, request: "r" }) })
    inside(bad.factory, <Troubles />)
    await see("We could not find out what is wrong")
    expect(screen.queryByText("Nothing is wrong")).toBeNull()
    cleanup()
    const away = factoryWith([])
    away.service.state.down = true
    inside(away.factory, <Troubles />)
    await see("Garden does not answer")
    expect(screen.queryByText("Nothing is wrong")).toBeNull()
  })
  it("shows what an agent or a part wrote only as text", async () => {
    const nasty = wrong("moonlight", '<img src=x onerror="alert(1)"> <button>Press</button>')
    const { factory } = factoryWith([nasty])
    const { container } = inside(factory, <Trouble of={nasty} />)
    await see(/<button>Press<\/button>/)
    expect(container.querySelector("img")).toBeNull()
    expect(names()).not.toContain("Press")
  })
})

describe("a factory that is away", () => {
  it("has a page with one button, which asks again and sends nothing", async () => {
    const { factory, service } = factoryWith([])
    service.state.down = true
    inside(factory, <Away />)
    await see("Garden does not answer")
    service.state.down = false
    fireEvent.click(screen.getByRole("button", { name: "Try again now" }))
    await waitFor(() => expect(callsOf(factory).status.get().is).toBe("here"), { timeout: 4_000 })
    expect(service.asked.filter(({ method }) => method !== "GET")).toEqual([])
  })
})

describe("the line under the top bar", () => {
  it("is one, the worst, and can be closed. The one behind it comes then", async () => {
    const { factory } = factoryWith([OUT, FULL, STOPPED])
    inside(factory, <BarLine />)
    await see(/^The computer of the factory has no room left on its disk/)
    expect(screen.queryByText(/signed out/)).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: /^Close/ }))
    await see(/is signed out/)
    fireEvent.click(screen.getByRole("button", { name: /^Close/ }))
    // The engine of one project does not touch the whole window.
    expect(screen.queryAllByRole("button")).toEqual([])
  })
  it("does not stand on the page that it leads to", async () => {
    const other = wrong("credentials:shop", "x", { since: 5 })
    const { factory } = factoryWith([other])
    const { rerender } = inside(factory, <BarLine ways={{ models: () => {} }} />)
    await see(/is signed out/)
    rerender(<FactoryContext value={factory}><BarLine ways={{ models: () => {} }} on="models" /></FactoryContext>)
    expect(screen.queryByText(/is signed out/)).toBeNull()
  })
  it("says that the factory does not answer instead of what was wrong before, and that cannot be closed", async () => {
    const { factory, service } = factoryWith([wrong("vault", "x", { since: 7 })])
    inside(factory, <BarLine />)
    await see(/^The vault with the keys does not open/)
    service.state.down = true
    act(() => {
      service.drop()
      callsOf(factory).tryNow()
    })
    // Not at once: a blip is told to nobody.
    await waitFor(() => expect(screen.queryByText(/The vault/)).toBeNull(), { timeout: 4_000 })
    expect(screen.queryByText(/^Garden does not answer/)).toBeNull()
    await screen.findByText(/^Garden does not answer/, undefined, { timeout: 7_000 })
    expect(screen.queryByRole("button", { name: /^Close/ })).toBeNull()
  }, 15_000)
})
