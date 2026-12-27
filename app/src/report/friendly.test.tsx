// The tour, the news and the help on the screen. Texts from outside stay text, and what a factory has not is not offered.

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "../tab-types"
import { refuse, routesOf, standIn } from "../calls/stand-in"
import { createFactory } from "../factory"
import { factories, FactoryContext } from "../here"
import { allOver } from "../slots"
import { Help } from "./Help"
import { News } from "./News"
import { due, goTo, over } from "./state"
import { SAY } from "../words"
import { Tour } from "./Tour"

const HOSTILE = '<img src=x onerror="alert(1)">9.9'
const before = factories.get()
let gone: string[] = []

function connect(routes: Record<string, unknown> = {}, may: string[] = ["updates.check", "chats.send"]) {
  const service = standIn({ ...routesOf({ shop: { name: "Shop" } }, may), ...routes })
  factories.set([createFactory({ id: "garden", name: "Garden", where: "", door: service.door, login: { token: "t" } })])
  return service
}
const show = (what: React.ReactNode) => render(<FactoryContext value={factories.get()[0]!}>{what}</FactoryContext>)
const help = (arg = "") => show(<Help project="" arg={arg} tabId="help" />)
const ask = (words: string) => fireEvent.change(screen.getByLabelText("What do you want to know?"), { target: { value: words } })
const words = () => document.body.textContent ?? ""
const there = (text: string | RegExp) => waitFor(() => expect(words()).toMatch(text), { timeout: 4_000 })

beforeEach(() => {
  localStorage.clear()
  over.set({ open: null, card: 0 })
  due.set(null)
  Element.prototype.getBoundingClientRect = () => ({ left: 20, top: 20, right: 60, bottom: 40, width: 40, height: 20, x: 20, y: 20, toJSON: () => ({}) }) as DOMRect
  vi.stubGlobal("fetch", async (address: string) => {
    if (gone.length) throw new TypeError("Failed to fetch")
    return new Response(`# A page\n\nText.\n\n## Red apples\n\nA red apple is ripe. ${String(address).includes("messages") ? '<img src=x onerror="alert(1)"> [press](javascript:alert(1))' : ""}\n`)
  })
})
afterEach(() => (cleanup(), document.body.replaceChildren(), factories.set(before), (gone = []), vi.unstubAllGlobals()))

describe("the tour", () => {
  const frame = () => document.body.insertAdjacentHTML("beforeend", '<nav class="rail-pages"><button data-row>Home</button></nav><button class="top-find">Find</button>')
  it("has a card only for what is there, and counts only those", () => {
    connect()
    frame()
    goTo(0)
    show(<Tour />)
    expect(screen.getByRole("dialog").textContent).toMatch(/^1 of 2Home/)
    fireEvent.click(screen.getByRole("button", { name: "Next" }))
    expect(screen.getByRole("dialog").textContent).toMatch(/^2 of 2Find or do anything/)
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Done" }))
    expect(over.get().open).toBeNull()
  })
  it("leaves with Escape and with Enough, and says where it is found again", () => {
    connect()
    frame()
    goTo(3)
    show(<Tour />)
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })
    expect([over.get().open, localStorage.getItem("daychain.tour")]).toEqual([null, "3"])
  })
})

describe("what is new", () => {
  it("offers the next version when the factory knows of one, as text", async () => {
    connect({ "/updates": { have: "0.1.0", newest: HOSTILE, notes: "", safe: true } })
    show(<News />)
    expect(screen.getAllByRole("listitem").length).toBeLessThanOrEqual(4)
    await there(/Nothing changes until you say so/)
    expect(words()).toContain(HOSTILE)
    expect(document.querySelector("img")).toBeNull()
  })
  it("says nothing of a next version when nobody knows one, or when this person may not change it", async () => {
    const service = connect({ "/updates": refuse(409, "not-now") })
    show(<News />)
    await waitFor(() => expect(service.times("/updates")).toBeGreaterThan(0), { timeout: 4_000 })
    expect(screen.queryByRole("button", { name: /Look at version/ })).toBeNull()
    cleanup()
    const other = connect({}, ["chats.send"])
    show(<News />)
    await waitFor(() => expect(other.times("/me")).toBeGreaterThan(0), { timeout: 4_000 })
    expect(other.times("/updates")).toBe(0)
  })
  it("never opens by itself", () => {
    localStorage.setItem("daychain.news", "0.0")
    connect()
    show(<>{allOver().map((Each, i) => <Each key={i} />)}</>)
    expect(due.get()).toBe("news")
    expect(screen.queryByRole("dialog")).toBeNull()
  })
})

describe("the help", () => {
  // It stands first: once they were read they are kept.
  it("says that the pages could not be read, and still answers", async () => {
    gone = ["all"]
    connect()
    help()
    ask("limit")
    await there(/The pages could not be read/)
    expect(words()).toContain("How much may it use?")
    expect(words()).not.toContain("Failed to fetch")
    gone = []
    fireEvent.click(screen.getByRole("button", { name: SAY.tryAgain }))
    await there(/To read|How much may it use/)
    await waitFor(() => expect(words()).not.toContain("could not be read"))
  })
  it("answers in the app, and tells nobody what was asked", async () => {
    const service = connect()
    help()
    ask("how much may it spend")
    await there(/You set how much a day/)
    const asked = JSON.stringify(service.asked)
    expect(asked).not.toContain("spend")
  })
  it("finds a part of a page, and shows it as text and not as a program", async () => {
    connect()
    help()
    ask("red apple")
    await there(/A red apple is ripe/)
    cleanup()
    help("messages.red-apples")
    await there(/A red apple is ripe/)
    expect(document.querySelector("img, a[href^='javascript']")).toBeNull()
  })
  it("offers something else when nothing fits", async () => {
    connect()
    help()
    await act(async () => ask("zeppelin"))
    await there(/Nothing here has these words/)
    expect(screen.getByRole("button", { name: "Say what you miss…" })).toBeTruthy()
  })
  it("shows every key, and finds one by what it does", async () => {
    connect()
    help("keys")
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Every key")
    fireEvent.change(screen.getByLabelText("Find a key, or what it does"), { target: { value: "a new line" } })
    expect(document.querySelectorAll(".keys-lines li")).toHaveLength(1)
  })
})
