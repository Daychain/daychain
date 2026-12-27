// Automations: what was said in one sentence and how it was understood, and the two doors to the outside, whose key is only copied.

import { fireEvent, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { refuse } from "../calls/stand-in"
import { Automations } from "./Automations"
import { answerYes, closeRooms, line, openRoom, press, seen, sent, VIEWER, write } from "./open-room"

vi.mock("../calls/table", async (real) => {
  const { TABLE, ...rest } = await real<typeof import("../calls/table")>()
  return { ...rest, TABLE: { ...TABLE, ...(await vi.importActual<typeof import("./samples")>("./samples")).SOON } }
})
const KEY = "made-up-key-of-an-address-51c0"

beforeEach(() => void (Element.prototype.scrollIntoView = () => {}))
afterEach(() => {
  closeRooms()
  vi.restoreAllMocks()
})

describe("what starts by itself", () => {
  it("stands there with when it starts and what it does", async () => {
    openRoom(Automations)
    await seen(/^Every morning at /)
    await seen("Tell me what was done at night and what waits for me.")
    await seen(/^Next: (today|tomorrow) at /)
    await seen("It failed three times in a row, so it rests until somebody looks at it")
    await seen("When a goal is done")
  })

  it("is not called empty when it could not be read", async () => {
    openRoom(Automations, { routes: { "/projects/shop/automations": refuse(500, "broken") } })
    await seen("The automations could not be read")
    expect(screen.queryByText("Nothing starts by itself yet")).toBeNull()
  })

  it("shows a viewer no switch", async () => {
    openRoom(Automations, { may: VIEWER, role: "viewer" })
    await seen("When a goal is done")
    expect(screen.queryByRole("switch")).toBeNull()
    expect(screen.queryByLabelText("Say what should happen, and when")).toBeNull()
  })

  it("shows how a sentence was understood, and sends that only after a press", async () => {
    const { service } = openRoom(Automations)
    await seen("When a goal is done")
    write("Say what should happen, and when", "Every Friday, tell me what customers asked for")
    fireEvent.keyDown(screen.getByLabelText("Say what should happen, and when"), { key: "Enter" })
    await seen("This is how we understood it. Change what is not right.")
    await seen(/^Every Friday at /)
    expect((screen.getByLabelText("What should happen") as HTMLTextAreaElement).value).toBe("Tell me what customers asked for")
    expect(sent(service, "/projects/shop/automations")).toEqual([])
    await press("Let it start by itself…")
    await waitFor(() => expect(sent(service, "/projects/shop/automations")).toHaveLength(1))
    expect(sent(service, "/projects/shop/automations")[0]).toMatchObject({ name: "Tell me what customers asked for", what: "Tell me what customers asked for", cron: "0 8 * * 5", usdPerRun: 2, runsPerDay: 1 })
    await waitFor(() => expect((screen.getByLabelText("Say what should happen, and when") as HTMLInputElement).value).toBe(""))
  })

  it("keeps the words when somebody changes their mind", async () => {
    openRoom(Automations)
    await seen("When a goal is done")
    write("Say what should happen, and when", "Tell me something nice")
    await press("Add…")
    await seen("We did not find when it should start. Choose it here.")
    await press("Never mind")
    expect((screen.getByLabelText("Say what should happen, and when") as HTMLInputElement).value).toBe("Tell me something nice")
  })

  it("rests, goes on, and is deleted after a question", async () => {
    const { has } = openRoom(Automations)
    await line("Every Monday at 6:00 AM").catch(() => line("Every Monday at 06:00"))
    await seen("The list of packages did not answer.")
    await press("Let it go on")
    await waitFor(() => expect(has.autos[1]!.state).toBe("active"))
    await press("Delete it…")
    await answerYes()
    await waitFor(() => expect(has.autos).toHaveLength(2))
  })
})

describe("the doors to the outside", () => {
  it("gives a key once, to copy, and never draws it", async () => {
    const copied: string[] = []
    Object.assign(navigator, { clipboard: { writeText: async (text: string) => void copied.push(text) } })
    openRoom(Automations, { routes: { "POST /webhooks": { webhook: { id: "wh_1", url: "https://hooks.example.com/daychain", types: ["goal."], state: "on" }, secret: KEY } } })
    await press("Add an address…")
    write("Its address", "https://hooks.example.com/daychain")
    await press("Tell this address…")
    await seen("hooks.example.com hears what happens here")
    expect(document.documentElement.outerHTML).not.toContain(KEY)
    await press("Copy the key")
    await waitFor(() => expect(copied).toEqual([KEY]))
    expect(document.documentElement.outerHTML).not.toContain(KEY)
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain(KEY)
  })

  it("keeps the lines for programs folded, and says when the key was shown somewhere else", async () => {
    const inlet = { id: "in_1", project: "shop", name: "Status page", form: "plain", url: "https://daychain.example/in/in_1", state: "on", reach: null, made: 1, last: null }
    openRoom(Automations, { routes: { "/projects/shop/inlets": { items: [], next: null, mark: null }, "POST /projects/shop/inlets": { inlet, secret: null, link: null, how: ["Open the settings of the other service.", 'curl https://daychain.example/in/in_1 -H "Authorization: Bearer $KEY"'] } } })
    await press("Make an address…")
    write("Its name", "Status page")
    await press("Make the address")
    await seen(/^The key was shown where somebody said yes, and only there\./)
    await seen("Open the settings of the other service.")
    expect(screen.queryByText(/curl/)).toBeNull()
    expect(screen.queryByRole("button", { name: /Copy the key|with the key in it/ })).toBeNull()
    await press("For whoever sets up the other service")
    await seen(/curl/)
  })
})
