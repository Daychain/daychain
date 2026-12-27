// The product inside the app: how it opens, what it may do, pointing at a place, and where a note goes.

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { callsOf } from "../calls"
import { refuse } from "../calls/stand-in"
import { factoryWith, list, READS, WRITES } from "../change/samples"
import { createFactory, type Factory } from "../factory"
import { check, picture, seen } from "../goal/samples"
import { FactoryContext } from "../here"
import type { ScreenProps } from "../tabs"
import { TryIt } from "./TryIt"

const SOON = vi.hoisted(() => ({ "products.open": "once ~/products/open", "products.close": "safe ~/products/close", "products.remark": "once ~/products/remark", "messages.post": "once ~/messages" }))
vi.mock("../calls/table", async (real) => {
  const { TABLE, ...rest } = await real<typeof import("../calls/table")>()
  return { ...rest, TABLE: { ...TABLE, ...SOON } }
})
// Nothing is drawn in a test, so a picture is one as soon as it is asked for.
vi.mock("../goal/shots", () => ({ useShot: (_: string, { id }: { id: string }) => ({ shot: { url: `blob:${id}`, shape: "window" }, bad: false }) }))

const OPEN = "/projects/shop/products/open"
const REMARK = "/projects/shop/products/remark"
const COPY = { url: "http://127.0.0.1:5072/", at: 1_000, ends: Date.now() + 3_600_000 }
const REPORT = ["signals.report"]
const ALL = [...READS, ...WRITES, ...REPORT, "validations.list", "attempts.list", "chats.list", "chats.send", ...Object.keys(SOON)]

const made: Factory[] = []
function open(more: Record<string, unknown> = {}, can: readonly string[] = ALL) {
  const service = factoryWith(
    { "/projects/shop/proof": list(seen("e-1", { assertion: "VAL-1" }), seen("e-3", { assertion: "VAL-3" })), "/projects/shop/validations": list(check), "/projects/shop/attempts": list(), "/chats": list(), [OPEN]: COPY, "/projects/shop/products/close": { closed: true }, [REMARK]: { task: "T9" }, "/projects/shop/tasks/T9": refuse(404, "not-found"), ...more },
    can,
  )
  const factory = createFactory({ id: `try-${made.length}-${Math.random()}`, name: "Garden", where: "127.0.0.1:4180", door: service.door, login: { token: "t" } })
  made.push(factory)
  render(<FactoryContext value={factory}><TryIt {...({ project: "shop", arg: "G2" } as ScreenProps)} /></FactoryContext>)
  return service
}
const find = { timeout: 4_000 }
const button = (name: string | RegExp) => screen.findByRole("button", { name }, find)
const press = async (name: string | RegExp) => fireEvent.click(await button(name))
const view = async (name: string) => fireEvent.click(await screen.findByRole("radio", { name }, find))
const frame = () => screen.findByTitle<HTMLIFrameElement>(/, the test copy$/, undefined, find)
const bodies = (service: ReturnType<typeof factoryWith>, path: string) => service.asked.filter((each) => each.path === path && each.method !== "GET").map(({ body }) => body)

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  Element.prototype.scrollTo = () => {}
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  for (const factory of made.splice(0)) callsOf(factory).stop()
})

describe("the running product", () => {
  it("does not start by itself, and stands in a frame that has no right on the app", async () => {
    const service = open()
    await button("Open the test copy")
    expect(bodies(service, OPEN)).toEqual([])
    await press("Open the test copy")
    const shown = await frame()
    expect(bodies(service, OPEN)).toEqual([{ goal: "G2", minutes: 60 }])
    expect(shown.getAttribute("src")).toBe("http://127.0.0.1:5072/")
    expect(shown.getAttribute("sandbox")).toBe("allow-scripts allow-forms allow-same-origin")
    expect(shown.getAttribute("referrerpolicy")).toBe("no-referrer")
    expect(shown.getAttribute("allow")).toBe("")
    expect(Object.values(localStorage).join()).not.toContain("5072")
  })

  it("is not shown at the address of the factory, and the page says why", async () => {
    open({ [OPEN]: { url: "http://localhost:4180/" } })
    await press("Open the test copy")
    expect((await screen.findByRole("alert", undefined, find)).textContent).toContain("could read your sign-in")
    expect(document.querySelector("iframe")).toBeNull()
  })

  it("leads to the browser when the pages of the factory do not let it stand in them", async () => {
    open()
    await press("Open the test copy")
    await frame()
    fireEvent(document, Object.assign(new Event("securitypolicyviolation"), { effectiveDirective: "frame-src", blockedURI: "http://127.0.0.1:5072" }))
    expect((await screen.findByRole("alert", undefined, find)).textContent).toContain("The copy runs, but not in here")
    expect(document.querySelector("iframe")).toBeNull()
    expect(screen.queryByRole("button", { name: "Something is not right" })).toBeNull()
  })

  it("says why it did not start, and can be started again", async () => {
    let n = 0
    open({ [OPEN]: () => (n++ ? COPY : refuse(503, "not-now", "The computer has not enough memory free for a copy.")) })
    await press("Open the test copy")
    expect((await screen.findByRole("alert", undefined, find)).textContent).toContain("not enough memory")
    await press("Try to start it again")
    await frame()
  })

  it("closes when it is told to, and when its time is over", async () => {
    const service = open({ [OPEN]: () => ({ ...COPY, ends: Date.now() + 1_200 }) })
    await press("Open the test copy")
    await frame()
    await screen.findByText("The test copy closed by itself", undefined, find)
    expect(document.querySelector("iframe")).toBeNull()
    service.routes[OPEN] = COPY
    await press("Open it again")
    await frame()
    await press("Close the test copy")
    await button("Open the test copy")
    expect(bodies(service, "/projects/shop/products/close")).toEqual([{ goal: "G2" }])
  })

  it("begins empty, with samples or on another day where the factory can do that, and nothing of it is drawn elsewhere", async () => {
    const service = open({ [OPEN]: { ...COPY, starts: [{ id: "empty", name: "Empty" }, { id: "samples", name: "With samples" }], start: "samples", days: true } })
    await press("Open the test copy")
    await frame()
    fireEvent.click(await screen.findByRole("radio", { name: "Empty" }))
    await press("Start it again like this")
    await waitFor(() => expect(bodies(service, OPEN)).toHaveLength(2))
    expect(bodies(service, OPEN)[1]).toMatchObject({ goal: "G2", start: "empty" })
    cleanup()
    open()
    await press("Open the test copy")
    await frame()
    expect(screen.queryByText("What is in it")).toBeNull()
  })

  it("is not there at all where no factory can open one: then the pictures are", async () => {
    open({}, ALL.filter((name) => !name.startsWith("products.")))
    await screen.findByText(/The product cannot run here yet/, undefined, find)
    expect(screen.queryByRole("radio", { name: "Use it" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Open the test copy" })).toBeNull()
  })
})

describe("pointing", () => {
  const point = async (words: string) => {
    await press("Something is not right")
    const layer = await button(/Point at the place/)
    fireEvent.keyDown(layer, { key: "ArrowDown", shiftKey: true })
    fireEvent.keyDown(layer, { key: "ArrowLeft" })
    fireEvent.click(layer, { detail: 0 })
    const box = await screen.findByRole("region", { name: "What is not right here?" })
    fireEvent.change(within(box).getByRole("textbox"), { target: { value: words } })
    return box
  }

  it("at the running product becomes work in the goal, with the words and the place", async () => {
    const service = open()
    await press("Open the test copy")
    await frame()
    await point("The button is too small.")
    await press("Send to the team")
    await waitFor(() => expect(bodies(service, REMARK)).toHaveLength(1))
    expect(bodies(service, REMARK)[0]).toMatchObject({ goal: "G2", text: "The button is too small.", place: expect.stringMatching(/^48% from the left and 60% from the top, phone, 390 by \d+$/) })
    await button("Note 1: The button is too small.. Show the place")
    expect(await button("Something is not right")).toBeTruthy()
  })

  it("at a picture goes to everybody in the goal, and says which picture it was", async () => {
    const service = open({ "/projects/shop/messages": { id: "m1" } })
    await view("Pictures")
    await point("The sum is wrong.")
    await press("Send to the team")
    await waitFor(() => expect(bodies(service, "/projects/shop/messages")).toHaveLength(1))
    expect(bodies(service, "/projects/shop/messages")[0]).toMatchObject({ to: "G2", text: expect.stringMatching(/^The sum is wrong\.\n\nIn the picture of point 3, “The sum is right” from .+, 48% from the left and 60% from the top\.$/) })
  })

  it("can be for later: then it is an improvement of its own", async () => {
    const service = open({ "/projects/shop/signals": { improvement: { id: "I1" } } })
    await view("Pictures")
    await point("The colour is pale. It could be stronger.")
    fireEvent.click(screen.getByRole("radio", { name: "For later" }))
    await press("Note it for later")
    await waitFor(() => expect(service.asked.some(({ method, path }) => method === "POST" && path.includes("signals"))).toBe(true))
    expect(service.asked.find(({ method, path }) => method === "POST" && path.includes("signals"))!.body).toMatchObject({ kind: "fault", title: "The colour is pale.", about: "product" })
  })

  it("keeps the words when it did not arrive, and never sends a key", async () => {
    open({ [REMARK]: refuse(503, "not-now", "The factory is busy.") })
    await press("Open the test copy")
    await frame()
    const box = await point("The button is too small.")
    await press("Send to the team")
    await within(box).findByRole("alert", undefined, find)
    expect(within(box).getByRole<HTMLTextAreaElement>("textbox").value).toBe("The button is too small.")
    fireEvent.change(within(box).getByRole("textbox"), { target: { value: "It shows ghp_0123456789abcdefghijABCDEFGHIJ012345" } })
    expect((await button("Send to the team")).getAttribute("aria-disabled")).toBe("true")
  })

  it("ends with Escape, and the button that began it has the focus again", async () => {
    open()
    await view("Pictures")
    const box = await point("Nothing")
    fireEvent.keyDown(within(box).getByRole("textbox"), { key: "Escape" })
    expect(screen.queryByRole("region", { name: "What is not right here?" })).toBeNull()
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Something is not right"))
  })

  it("is not offered to somebody who cannot say anything here", async () => {
    open({}, READS)
    await screen.findByText(/The product cannot run here yet/, undefined, find)
    expect(screen.queryByRole("button", { name: "Something is not right" })).toBeNull()
  })
})

describe("how it was tried", () => {
  it("goes from step to step with the record of who tried it, and plays only when it is told to", async () => {
    open()
    await view("How it was tried")
    const film = await screen.findByRole("region", { name: "How it was tried" }, find)
    expect(within(film).getByText("Point 1 of 3")).toBeTruthy()
    expect(within(film).getByText("Both plants were there.")).toBeTruthy()
    fireEvent.keyDown(film, { key: "ArrowRight" })
    expect(within(film).getByText("I am sure that it is right.")).toBeTruthy()
    fireEvent.click(within(film).getByRole("button", { name: "Step 3: The sum is right" }))
    expect(within(film).getByText("The sum was 20.50.")).toBeTruthy()
    expect(within(film).getByRole("button", { name: "Play it again" })).toBeTruthy()
  })

  it("is not there when nobody tried it, and then the page says so", async () => {
    open({ "/projects/shop/goals/G2": picture({ validation: null }) }, READS)
    await screen.findByText("There is nothing to try yet", undefined, find)
  })

  it("says that the pictures could not be loaded, and does not say that there are none", async () => {
    open({ "/projects/shop/proof": refuse(500, "broken", "It broke.") }, READS)
    await screen.findByText(/What was seen could not be loaded/, undefined, find)
    expect(screen.queryByText("There is nothing to try yet")).toBeNull()
  })
})
