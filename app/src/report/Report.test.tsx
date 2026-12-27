// What is sent is letter for letter what was shown, and nothing of the owner's is in it that he did not write there himself.

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "../tab-types"
import { refuse, routesOf, standIn } from "../calls/stand-in"
import { createFactory } from "../factory"
import { factories, FactoryContext } from "../here"
import { Report } from "./Report"
import { over, show } from "./state"

const EVERY = ["improvements.settings", "signals.report", "improvements.list"]
const KEY = ["sk", "ant", "api03", "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6"].join("-")
const SECRET_NAMES = ["Garden shop", "Vera Brandt", "/Users/anna/garden", "build.garden.example", KEY]
const before = factories.get()
let copied = ""

function connect(name: string, routes: Record<string, unknown> = {}, daychain = false) {
  const service = standIn({
    ...routesOf({ shop: { name: "Garden shop", can: EVERY } }, EVERY),
    "/about": { version: "0.1.0", name: "Vera Brandt", path: "/Users/anna/garden", address: "build.garden.example", note: KEY },
    "/projects/shop/improvements/settings": { way: "off", daychain },
    "POST /projects/shop/signals": { signal: { id: "s_1" }, improvement: null },
    ...routes,
  })
  const factory = createFactory({ id: name.toLowerCase(), name, where: "", door: service.door, login: { token: "t" } })
  factories.set([...factories.get(), factory])
  return service
}

beforeEach(() => {
  factories.set([])
  over.set({ open: "report", card: 0 })
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text: string) => void (copied = text) } })
  vi.spyOn(console, "error").mockImplementation(() => {})
})
afterEach(() => (cleanup(), factories.set(before), (copied = "")))

const open = () => render(<FactoryContext value={factories.get()[0]!}><Report /></FactoryContext>)
const field = () => screen.getByLabelText("What happened, and what did you expect?")
const write = (words: string) => fireEvent.change(field(), { target: { value: words } })
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }))
const there = (text: string | RegExp) => waitFor(() => expect(document.body.textContent).toMatch(text), { timeout: 4_000 })
async function shown(): Promise<string> {
  if (!document.querySelector(".report-letter")) press(/letter for letter/)
  return waitFor(() => document.querySelector(".report-letter")!.textContent!)
}

describe("a report about Daychain", () => {
  it("goes to the project that works on Daychain, letter for letter as it was shown", async () => {
    connect("Garden")
    const home = connect("Workshop", {}, true)
    open()
    await there(/It goes to .*Workshop/)
    write("The list jumped when I answered.\nI expected it to stay.")
    const text = await shown()
    await there(/Daychain 0\.1\.0/)
    const last = await shown()
    expect(last).toContain("The list jumped when I answered.\nI expected it to stay.")
    press("Send it")
    await waitFor(() => expect(home.times("POST /projects/shop/signals")).toBe(1), { timeout: 4_000 })
    const { body } = home.asked.find(({ method }) => method === "POST")!
    expect(body.text).toBe(last)
    expect(last.startsWith(text.split("\n")[0]!)).toBe(true)
    // Everything else that goes is what the window says too, or a part of the text.
    expect(last).toContain(body.title)
    expect(Object.keys(body).sort()).toEqual(["about", "kind", "text", "title"])
    expect(body).toMatchObject({ about: "daychain", kind: "fault" })
    await waitFor(() => expect(over.get().open).toBeNull())
  })

  it("has nothing of the owner in it, whatever stands in the factory", async () => {
    connect("Vera Brandt", {}, true)
    open()
    await there(/It goes to/)
    await there(/Daychain 0\.1\.0/)
    write("It does not work.")
    const text = await shown()
    for (const name of SECRET_NAMES) expect(text).not.toContain(name)
    expect(text.split("\n")).toHaveLength(5)
  })

  it("stops at a key in the words, and says why", async () => {
    const home = connect("Workshop", {}, true)
    open()
    await there(/It goes to/)
    write(`It said ${KEY}`)
    expect(screen.getByRole("alert").textContent).toMatch(/looks like a key/)
    press("Send it")
    expect(home.asked.filter(({ method }) => method === "POST")).toEqual([])
  })

  it("is a text to send yourself where no factory works on Daychain, and sends nothing", async () => {
    const garden = connect("Garden")
    open()
    await there(/No factory of yours works on Daychain/)
    write("I miss a dark clock.")
    await there(/Daychain 0\.1\.0/)
    const text = await shown()
    press("Copy the text")
    await waitFor(() => expect(copied).toBe(text))
    expect(garden.asked.filter(({ method }) => method === "POST")).toEqual([])
    expect(screen.queryByRole("button", { name: "Send it" })).toBeNull()
  })

  it("says which factory did not answer, and does not call it none", async () => {
    connect("Garden", { "/projects/shop/improvements/settings": refuse(500, "broken") })
    open()
    await there(/did not answer. It may be the one/)
    expect(document.body.textContent).not.toMatch(/No factory of yours/)
  })

  it("keeps the words when it could not be sent, and says so", async () => {
    connect("Workshop", { "POST /projects/shop/signals": refuse(422, "not-valid", "The factory did not take it.") }, true)
    open()
    await there(/It goes to/)
    write("The list jumped.")
    press("Send it")
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy(), { timeout: 4_000 })
    expect((field() as HTMLTextAreaElement).value).toBe("The list jumped.")
    expect(over.get().open).toBe("report")
  })

  it("keeps the words when the window is closed and opened again", async () => {
    connect("Garden")
    const first = open()
    write("Half a senten")
    first.unmount()
    show("report")
    open()
    expect((field() as HTMLTextAreaElement).value).toBe("Half a senten")
  })
})
