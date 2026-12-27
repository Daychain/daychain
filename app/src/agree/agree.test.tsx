// Agreeing with a list: every line is a field, the person's own words arrive as they were written, and nobody agrees to a
// list that is not on screen.

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { callsOf } from "../calls"
import { refuse } from "../calls/stand-in"
import { factoryWith, list as listed } from "../change/samples"
import { createFactory, type Factory } from "../factory"
import { FactoryContext } from "../here"
import { Agree } from "./Agree"
import type { Written } from "./read"

const SOON = vi.hoisted(() => ({ "contracts.propose": "once ~/goals/{goal}/contract/propose", "contracts.agree": "once ~/goals/{goal}/contract/agree" }))
vi.mock("../calls/table", async (real) => {
  const { TABLE, ...rest } = await real<typeof import("../calls/table")>()
  return { ...rest, TABLE: { ...TABLE, ...SOON } }
})

const line = (id: string, title: string) => ({ id, title, behaviour: `${title}, tried.`, surface: "web" as const, requires: ["screenshot"] as "screenshot"[] })
const LIST: Written = { digest: "d1", assertions: [line("P1", "The page is there within a second"), line("P2", "No picture jumps"), line("P3", "The basket works at once")] }
const TEXT = `Agree if these 3 points are what you want.
You left this open, and it was read like this:
- An ordinary phone
This will not be there:
· Old browsers
What it will do:
Your customers:
- The page is there within a second
- No picture jumps
You:
- The basket works at once`
const PROPOSE = "/projects/shop/goals/G2/contract/propose"
const AGREE = "/projects/shop/goals/G2/contract/agree"

const made: Factory[] = []
function open({ more = {}, can = Object.keys(SOON), list = LIST, text = TEXT as string | null, hold = undefined as string | undefined, may = true, versions = [] as object[] } = {}) {
  const service = factoryWith({ "/projects/shop/goals/G2/contracts": listed(...versions), [PROPOSE]: { ...LIST, digest: "d2" }, [AGREE]: { ...LIST, digest: "d2", frozen: 1 }, ...more }, ["goals.get", "contracts.list", ...can])
  const factory = createFactory({ id: "agree", name: "Garden", where: "127.0.0.1:4180", door: service.door, login: { token: "t" } })
  made.push(factory)
  const onYes = vi.fn(async () => true)
  const onBack = vi.fn(async (_note: string) => true)
  const talk = vi.fn()
  const show = (of: Written, asked = text) => (
    <FactoryContext value={factory}>
      <Agree project="shop" goal={{ id: "G2", title: "Faster" }} list={of} asked={asked} busy={false} hold={hold} may={may} news={null} ways={{ talk }} onYes={onYes} onBack={onBack} />
    </FactoryContext>
  )
  const { rerender } = render(show(list))
  return { service, onYes, onBack, talk, next: (of: Written, asked = text) => rerender(show(of, asked)) }
}
const field = (name: string) => screen.getByRole<HTMLTextAreaElement>("textbox", { name })
const button = (name: string | RegExp) => screen.findByRole("button", { name }, { timeout: 4_000 })
const type = (name: string, value: string) => fireEvent.change(field(name), { target: { value } })
const sent = (service: ReturnType<typeof factoryWith>, path: string) => service.asked.filter((each) => each.path === path)

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  for (const factory of made.splice(0)) callsOf(factory).stop()
})

describe("the list", () => {
  it("stands in groups by who does it, with one row of numbers, what was assumed and what will not be there", () => {
    open()
    expect(screen.getAllByRole("heading", { level: 4 }).map(({ textContent }) => textContent)).toEqual(["Your customers", "You", "You left this open, and it was read like this", "This will not be there"])
    expect(within(screen.getByRole("region", { name: "You" })).getByRole<HTMLTextAreaElement>("textbox", { name: "Point 3" }).value).toBe("The basket works at once")
    expect(field("Read like this, 1").value).toBe("An ordinary phone")
    expect(field("Not there, 1").value).toBe("Old browsers")
  })

  it("has no groups when nobody said who does what", () => {
    open({ text: null })
    expect(screen.queryAllByRole("heading", { level: 4 })).toEqual([])
    expect(field("Point 3").value).toBe("The basket works at once")
  })

  it("never shows what an agent wrote as anything but text", () => {
    open({ list: { ...LIST, assertions: [line("P1", "<img src=x onerror=alert(1)>")] }, text: null })
    expect(field("Point 1").value).toBe("<img src=x onerror=alert(1)>")
    expect(document.querySelector("img")).toBeNull()
  })

  it("can be talked about line by line", async () => {
    const { talk } = open()
    fireEvent.click(screen.getAllByRole("button", { name: /Talk|Ask/ })[0]!)
    expect(talk.mock.calls[0]![1]).toBe("About point 1, “The page is there within a second”: ")
  })
})

describe("agreeing", () => {
  it("with the list as it is only says yes", async () => {
    const { service, onYes, onBack } = open()
    fireEvent.click(await button("Agree and start"))
    await waitFor(() => expect(onYes).toHaveBeenCalledOnce())
    expect(onBack).not.toHaveBeenCalled()
    expect(sent(service, PROPOSE)).toEqual([])
  })

  it("with changes sends every word as it was written, for the list that was read, and then says yes to exactly that", async () => {
    const { service, onYes } = open()
    type("Point 1", "The page is there within half a second")
    fireEvent.click(await button("Take point 2 away"))
    type("Add a point in your own words", "The hours are on it")
    fireEvent.click(await button("Agree with my changes and start"))
    await screen.findByText("You agreed with this list.", undefined, { timeout: 4_000 })
    const [proposed] = sent(service, PROPOSE)
    expect(proposed!.headers["If-Match"]).toContain("d1")
    expect((proposed!.body.assertions as { id: string; title: string; behaviour: string }[]).map(({ id, title, behaviour }) => [id, title, behaviour])).toEqual([
      ["P1", "The page is there within half a second", "The page is there within half a second"],
      ["P3", "The basket works at once", "The basket works at once, tried."],
      ["OWN-1", "The hours are on it", "The hours are on it"],
    ])
    expect(sent(service, AGREE).map(({ body }) => body)).toEqual([{ seen: "d2" }])
    expect(onYes).not.toHaveBeenCalled()
    // Until the news of it is here, the list that was agreed with stands there, and no button to agree with the old one.
    expect(field("Point 1").value).toBe("The page is there within half a second")
    expect(screen.queryByRole("button", { name: /Agree/ })).toBeNull()
  })

  it("writes nothing over a list that somebody else changed first", async () => {
    const { service } = open({ more: { [PROPOSE]: refuse(412, "changed") } })
    type("Point 1", "Mine")
    fireEvent.click(await button("Agree with my changes and start"))
    expect((await screen.findByRole("alert", undefined, { timeout: 4_000 })).textContent).toContain("This changed while you read it.")
    expect(sent(service, AGREE)).toEqual([])
    expect(field("Point 1").value).toBe("Mine")
  })

  it("sends the yes alone again when only that did not arrive", async () => {
    let n = 0
    const { service } = open({ more: { [AGREE]: () => (n++ ? { ...LIST, digest: "d2", frozen: 1 } : refuse(503, "not-now", "The factory is busy.")) } })
    type("Point 1", "Mine")
    fireEvent.click(await button("Agree with my changes and start"))
    await screen.findByText(/Only your yes did not arrive yet/, undefined, { timeout: 4_000 })
    fireEvent.click(await button("Agree and start"))
    await screen.findByText("You agreed with this list.", undefined, { timeout: 4_000 })
    expect([sent(service, PROPOSE).length, sent(service, AGREE).length]).toEqual([1, 2])
  })

  it("goes back with a note where the factory takes no changed list, and what was assumed always does", async () => {
    const { onBack } = open({ can: [] })
    type("Point 2", "No picture ever jumps")
    fireEvent.click(await button("Send it back with my changes"))
    await waitFor(() => expect(onBack).toHaveBeenCalledOnce())
    expect(onBack.mock.calls[0]![0]).toContain("- In place of “No picture jumps”: “No picture ever jumps”")
    cleanup()
    open()
    await button("Agree and start")
    type("Read like this, 1", "An old phone")
    await button("Send it back with my changes")
  })

  it("is not possible with nothing left, with a key in it, or while it is not known which list it is", async () => {
    open({ list: { ...LIST, assertions: LIST.assertions.slice(0, 1) }, text: null })
    fireEvent.click(await button("Take point 1 away"))
    expect((await screen.findAllByText("Every point was taken away. Leave at least one.")).length).toBeGreaterThan(0)
    expect((await button("Agree with my changes and start")).getAttribute("aria-disabled")).toBe("true")
    type("Add a point in your own words", "The key is ghp_0123456789abcdefghijABCDEFGHIJ012345")
    expect((await button("Agree with my changes and start")).getAttribute("aria-disabled")).toBe("true")
    cleanup()
    localStorage.clear()
    open({ hold: "One moment." })
    expect((await button("Agree and start")).getAttribute("aria-disabled")).toBe("true")
  })

  it("is not drawn for somebody who may not", () => {
    open({ may: false })
    expect(screen.queryByRole("button", { name: /Agree|Add|Take/ })).toBeNull()
    expect(field("Point 1").readOnly || field("Point 1").disabled).toBe(true)
  })
})

describe("a list that was written again", () => {
  const before = { ...LIST, goal: "G2", version: 1, frozen: null }
  const now: Written = { digest: "d2", assertions: [line("P1", "The page is there within half a second"), line("P2", "No picture jumps"), line("P4", "Orders can be cancelled")] }
  it("says what is new, what reads differently, and gives back what is gone", async () => {
    open({ list: now, text: null, versions: [{ ...now, goal: "G2", version: 2, frozen: null }, before] })
    await screen.findByText(/One point is new, one reads differently and one is gone\./, undefined, { timeout: 4_000 })
    expect(screen.getByText("New")).toBeTruthy()
    expect(screen.getByText(/Before: “The page is there within a second”/)).toBeTruthy()
    fireEvent.click(await button("The point that is gone"))
    fireEvent.click(await button("Put it back"))
    expect(field("Point 4").value).toBe("The basket works at once")
  })

  it("says which of your own words do not stand in it", async () => {
    const { onBack, next } = open({ can: [], text: null })
    type("Point 2", "No picture ever jumps")
    fireEvent.click(await button("Send it back with my changes"))
    await waitFor(() => expect(onBack).toHaveBeenCalledOnce())
    next(now, null)
    await screen.findByText("“No picture ever jumps”")
    fireEvent.click(await button("Put it in"))
    expect(field("Point 4").value).toBe("No picture ever jumps")
  })
})

