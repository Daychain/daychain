// The page Live and going live, against a made-up product that keeps what is changed.

import { act, cleanup, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { refuse } from "../calls/stand-in"
import { button, press, seen, sent, write } from "../connect/open-room"
import { Going } from "./Going"
import { closeLive, MEMBER, openLive } from "./open-live"
import { ProductTab } from "./ProductTab"
import { Sign } from "./Sign"

vi.mock("../calls/table", async (real) => {
  const { TABLE, ...rest } = await real<typeof import("../calls/table")>()
  return { ...rest, TABLE: { ...TABLE, ...(await vi.importActual<typeof import("./samples")>("./samples")).SOON } }
})
const AT = "/projects/shop"

beforeEach(() => void (Element.prototype.scrollIntoView = () => {}))
afterEach(() => {
  cleanup()
  closeLive()
  localStorage.clear()
  sessionStorage.clear()
  vi.restoreAllMocks()
})

describe("what customers have now", () => {
  it("stands there with how it is, since when, what waits and what was before", async () => {
    openLive(ProductTab)
    await seen("Reminders to water, by mail")
    await seen("All is well")
    await seen(/^Version 14, since (yesterday|\w+day)/)
    await seen("2,310 visitors, and no errors.")
    await seen("Customers can search for plants by name")
    await seen(/Five of six promises were seen working .* Not proven: Search on a slow phone line\./)
    await seen("The basket keeps the address")
    // Only the one right before can be had back in one step.
    expect(screen.getAllByRole("button", { name: "Go back to this…" })).toHaveLength(1)
  })

  it("is not called empty when it could not be asked", async () => {
    openLive(ProductTab, { routes: { [`${AT}/releases`]: refuse(500, "broken") } })
    await seen("What is live could not be asked")
    await seen(/Your product itself/)
    expect(screen.queryByText("Nothing is live yet")).toBeNull()
  })

  it("says that nothing is live yet when that was read", async () => {
    openLive(ProductTab, { routes: { [`${AT}/releases`]: { items: [], next: null, mark: null }, [`${AT}/places`]: { items: [], next: null, mark: null } } })
    await seen("Nothing is live yet")
    expect(button("Choose where it runs…")).toBeTruthy()
  })

  it("says first that customers have trouble, and hears of it without being asked", async () => {
    const { has, service } = openLive(ProductTab)
    await seen("All is well")
    expect(screen.queryByRole("alert")).toBeNull()
    Object.assign(has.places[0]!, { state: "down", says: "Four of five visitors see an error since 10:38." })
    act(() => service.tell({ type: "place.changed", project: "shop" }))
    await seen(/Garden shop/)
    const card = await screen.findByRole("alert")
    expect(within(card).getByRole("heading").textContent).toBe("Garden shop does not work for your customers")
    expect(card.textContent).toContain("Four of five visitors see an error since 10:38.")
    expect(card.textContent).toContain("It does not go back by itself.")
    // One strong button, and no second one below for the same.
    expect(screen.getAllByRole("button", { name: "Go back to version 13…" })).toHaveLength(1)
  })

  it("goes back with one press when the window of the yes says all of it", async () => {
    const { has, service, settle } = openLive(ProductTab, { asks: ["releases.roll_back"] })
    await press("Go back to this…")
    await waitFor(() => expect(sent(service, `${AT}/releases/14/roll-back`)).toEqual([{}]))
    await seen(/This waits for your yes/)
    expect(has.places[0]!.release).toBe("14")
    settle([...has.asks.keys()][0]!, true)
    act(() => service.tell({ type: "ask.settled", id: [...has.asks.keys()][0]! }))
    await seen(/Anna Berg went back\./)
    await waitFor(() => expect(has.places[0]!.release).toBe("13"))
    await seen(/^Version 13, since today/)
  })

  it("does not ask for what already happens", async () => {
    const { has, service, settle } = openLive(ProductTab, { asks: ["releases.roll_back"], pace: 1_500 })
    Object.assign(has.places[0]!, { state: "down" })
    act(() => service.tell({ type: "place.changed", project: "shop" }))
    await press("Go back to version 13…")
    await seen(/Do you want all of this|This waits for your yes/)
    const [ask] = [...has.asks.keys()]
    settle(ask!, true)
    act(() => service.tell({ type: "ask.settled", id: ask! }))
    await seen("Going back to version 13")
    expect(screen.getByRole("alert").textContent).toContain("Customers get version 13 again.")
    expect(screen.queryByText("What you can do")).toBeNull()
    expect(screen.queryByRole("button", { name: "Go back to version 13…" })).toBeNull()
  }, 15_000)

  it("shows what would be lost before the button works, and lets only an owner agree", async () => {
    const { has, service } = openLive(ProductTab)
    has.releases[1]!.data = "breaks"
    act(() => service.tell({ type: "release.changed", project: "shop" }))
    await press("Go back to this…")
    await seen(/leaves your site/)
    await seen("214 orders since yesterday, 16:05 are set aside. They do not come back by themselves.")
    const window = screen.getByRole("dialog")
    expect(within(window).getByRole("button", { name: "Go back to version 13…" }).getAttribute("aria-disabled") ?? within(window).getByRole("button", { name: "Go back to version 13…" }).hasAttribute("disabled")).toBeTruthy()
    expect(sent(service, `${AT}/releases/14/roll-back`)).toEqual([])
    await press("What came in since then may be lost", "switch")
    await act(async () => within(window).getByRole("button", { name: "Go back to version 13…" }).click())
    await waitFor(() => expect(sent(service, `${AT}/releases/14/roll-back`)).toEqual([{ data: true }]))
  })

  it("reads what it wrote as text, whatever stands in it", async () => {
    openLive(ProductTab)
    await seen("All is well")
    await press("What it wrote", "radio")
    await seen(/<b>Not bold<\/b> <img src=x onerror=alert\(1\)>/)
    expect(document.querySelector(".product-log img")).toBeNull()
  })

  it("shows a member no switch and no address to add", async () => {
    openLive(ProductTab, { may: MEMBER, role: "member" })
    await seen("All is well")
    await press("Where it runs", "radio")
    await seen("shop.garden.example")
    expect(screen.queryByRole("switch")).toBeNull()
    expect(screen.queryByRole("button", { name: "Add an address…" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Close it for good…" })).toBeNull()
    // Going back is for every member.
    await press("Now", "radio")
    await seen("Go back to this…")
  })
})

describe("where it runs", () => {
  const open = async () => {
    const it = openLive(ProductTab)
    await seen("All is well")
    await press("Where it runs", "radio")
    await seen("The computer of this factory")
    return it
  }

  it("shows the entries of an address letter for letter, and looks again", async () => {
    const { service } = await open()
    await seen("CNAME")
    await seen("www")
    await press("Look again")
    await waitFor(() => expect(sent(service, `${AT}/places/live/domains/www.garden.example/check`)).toHaveLength(1))
    await waitFor(() => expect(screen.queryByText("CNAME")).toBeNull())
  })

  it("lets it go back by itself with one switch, and off again", async () => {
    const { service } = await open()
    await press("Go back by itself", "switch")
    await waitFor(() => expect(sent(service, `${AT}/places/live/allow-alone`)).toEqual([{ backMinutes: 30 }]))
    await seen("Goes back by itself if it fails in the first 30 minutes")
    await press("Go back by itself", "switch")
    await waitFor(() => expect(sent(service, `${AT}/places/live/allow-alone`)).toEqual([{ backMinutes: 30 }, { backMinutes: null }]))
  })

  it("changes the settings of the version that was seen", async () => {
    const { service, has } = await open()
    await press("Change…")
    await waitFor(() => expect(screen.getByLabelText("Settings, one on each line")).toBeTruthy())
    write("Settings, one on each line", "SHOP_NAME = Garden\nCURRENCY = EUR")
    await seen("The settings count from the next version on. Nothing changes for your customers now.")
    await press("Keep it like this")
    await waitFor(() => expect(sent(service, `${AT}/places/live/change`)).toEqual([{ settings: { SHOP_NAME: "Garden", CURRENCY: "EUR" }, memoryMb: 512, diskMb: 2_048 }]))
    expect(service.asked.find(({ path, headers }) => path.endsWith("/live/change") && !("Daychain-Try" in headers))!.headers["If-Match"]).toBe('"v7"')
    expect(has.places[0]!.settings.SHOP_NAME).toBe("Garden")
  })

  it("closes it only when its name was written", async () => {
    const { service, has } = await open()
    await press("Close it for good…")
    await seen("Your customers do not reach the shop any more.")
    await press("Close it for good")
    expect(sent(service, `${AT}/places/live/remove`)).toEqual([])
    write(/^Write “live” here/, "live")
    await press("Close it for good")
    await waitFor(() => expect(sent(service, `${AT}/places/live/remove`)).toEqual([{ name: "live" }]))
    await waitFor(() => expect(has.places.map(({ id }) => id)).toEqual(["trial"]))
  })

  it("looks at the computer before it offers a place", async () => {
    const { service, has } = await open()
    await press("Make one…")
    await press("Look whether it can carry your product")
    await seen("It can carry your product.")
    await seen("Makes the place “trial-2”. Nothing runs there yet.")
    await press("Make this place")
    await waitFor(() => expect(sent(service, `${AT}/places`)).toEqual([{ place: "trial-2", kind: "trial", memoryMb: 512 }]))
    await waitFor(() => expect(has.places).toHaveLength(3))
  })
})

describe("copies of what customers entered", () => {
  it("say whether they were opened, and that they lie on the same computer", async () => {
    openLive(ProductTab)
    await seen("All is well")
    await press("Its data", "radio")
    await seen(/The one of the day · It was opened, and it is whole: 1,204 customers and 3,118 orders/)
    await seen(/The one of the day · Nobody has opened it yet/)
    await seen(/The one of the day · It is damaged: The list of orders ends in the middle/)
    await seen(/All of them lie on the same computer as your product/)
  })
  it("are put back only after what is lost was read", async () => {
    const { service } = openLive(ProductTab)
    await seen("All is well")
    await press("Its data", "radio")
    await waitFor(() => expect(screen.getAllByRole("button", { name: /^What to do with the copy of/ })).toHaveLength(4))
    await act(async () => screen.getAllByRole("button", { name: /^What to do with the copy of/ })[1]!.click())
    await press("Put it in the place of the data…", "menuitem")
    await seen(/What they entered since then goes away from your site/)
    await seen("The shop is off for about 20 seconds.")
    await press("Put it back…")
    await waitFor(() => expect(sent(service, `${AT}/places/live/copies/cp_7/restore`)).toHaveLength(1))
  })
})

describe("going live", () => {
  it("says everything before the yes, and goes only with what was seen", async () => {
    const { service, has, settle } = openLive(Going, { arg: "15", asks: ["releases.go_live"], pace: 1_100 })
    await seen("Customers find a plant by typing a part of its name.")
    for (const name of ["New for customers", "Goes to", "Proven", "Not proven", "Your data", "Going back", "What was worked out", "May reach", "Gets the keys"]) await seen(name)
    await seen("Search on a slow phone line")
    await seen("Why you are asked")
    await press("Put it live…")
    await waitFor(() => expect(sent(service, `${AT}/releases/15/go-live`)).toEqual([{ offer: "of_3", seen: "sha256:9f2c" }]))
    await seen(/This waits for your yes/)
    expect(has.places[0]!.release).toBe("14")
    const [ask] = [...has.asks.keys()]
    settle(ask!, true)
    act(() => service.tell({ type: "ask.settled", id: ask! }))
    await seen("Going live")
    // Nobody tells of a step, only of the end. They have to move all the same.
    await screen.findByText("It answers. Visitors are sent over.", {}, { timeout: 5_000 })
    await screen.findByText("Your customers have it", {}, { timeout: 7_000 })
    expect(has.places[0]!.release).toBe("15")
    // What was asked stays readable.
    await seen("Customers find a plant by typing a part of its name.")
    expect(screen.queryByRole("button", { name: "Put it live…" })).toBeNull()
  }, 20_000)

  it("sends nothing twice when what was seen is not true any more", async () => {
    const { has, service } = openLive(Going, { arg: "15" })
    await seen("Put it live…")
    has.offer!.seen = "sha256:other"
    await press("Put it live…")
    await seen(/Read the offer again/)
    expect(has.places[0]!.release).toBe("14")
    await press("Read the offer again")
    await waitFor(() => expect(service.times(`${AT}/releases/15`)).toBeGreaterThan(1), { timeout: 4_000 })
  })

  it("takes a no only with a reason", async () => {
    const { has, service } = openLive(Going, { arg: "15" })
    await press("Not yet…")
    await press("Not yet")
    expect(sent(service, `${AT}/releases/15/refuse`)).toEqual([])
    write("What is still missing", "It has to work on a slow phone too.")
    await press("Not yet")
    await waitFor(() => expect(sent(service, `${AT}/releases/15/refuse`)).toEqual([{ offer: "of_3", note: "It has to work on a slow phone too." }]))
    expect(has.releases[0]!.state).toBe("not_ready")
  })

  it("lets a person say what is new in words of their own", async () => {
    const { has } = openLive(Going, { arg: "15" })
    await press("Say it in your words")
    write("What is new for customers, one thing on each line", "You can search now.\n\nIt remembers your last five.")
    await press("Keep these words")
    await waitFor(() => expect(has.offer!.changes).toEqual(["You can search now.", "It remembers your last five."]))
  })

  it("shows a member the same page without the answer", async () => {
    openLive(Going, { arg: "15", may: MEMBER, role: "member" })
    await seen("An owner of this factory decides when your customers get it. You see the same page as the owner.")
    expect(screen.queryByRole("button", { name: "Put it live…" })).toBeNull()
  })

  it("says that nothing waits, and that it could not be loaded, and never the one for the other", async () => {
    openLive(Going, { arg: "G99" })
    await seen("Nothing waits to go live")
    cleanup()
    openLive(Going, { arg: "15", routes: { [`${AT}/releases/15`]: refuse(500, "broken") } })
    await seen("The offer could not be loaded")
    expect(screen.queryByRole("button", { name: "Put it live…" })).toBeNull()
  })
})

describe("the mark beside Live", () => {
  it("is there only when customers notice something", async () => {
    const { has, service } = openLive(Sign)
    await waitFor(() => expect(service.times(`${AT}/places?limit=200`)).toBeGreaterThan(0))
    expect(document.querySelector(".mark")).toBeNull()
    has.places[1]!.state = "down"
    act(() => service.tell({ type: "place.changed", project: "shop" }))
    await waitFor(() => expect(service.times(`${AT}/places?limit=200`)).toBeGreaterThan(1), { timeout: 4_000 })
    expect(document.querySelector(".mark")).toBeNull()
    has.places[0]!.state = "down"
    act(() => service.tell({ type: "place.changed", project: "shop" }))
    await waitFor(() => expect(document.querySelector(".mark-wrong")).not.toBeNull(), { timeout: 4_000 })
  })
})

describe("a factory that cannot do it yet", () => {
  it("shows what is finished, and claims nothing to be live", async () => {
    openLive(ProductTab, { may: ["goals.list", "projects.result"], routes: { [`${AT}/goals`]: { items: [{ id: "G1", project: "shop", title: "Reminders to water", state: "done", updated: Date.now(), questions: 0 }], next: null, mark: null } } })
    await seen("Your team cannot put it online yet")
    await seen("Reminders to water")
    expect(button("Save the finished work")).toBeTruthy()
    expect(screen.queryByText("All is well")).toBeNull()
  })
})
