// The page of the connections: looking before anything is added, who may use what, its log, plugins and what stays out of them.

import { fireEvent, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { refuse, Said } from "../calls/stand-in"
import { Connections } from "./Connections"
import { answerYes, button, closeRooms, line, MEMBER, openRoom, press, seen, sent, write } from "./open-room"
import { OFFER } from "./samples"

vi.mock("../calls/table", async (real) => {
  const { TABLE, ...rest } = await real<typeof import("../calls/table")>()
  return { ...rest, TABLE: { ...TABLE, ...(await vi.importActual<typeof import("./samples")>("./samples")).SOON } }
})
// The switches of the public lists wait until the factory follows them.
vi.mock("../settings/map", async (real) => {
  const it = await real<typeof import("../settings/map")>()
  return { ...it, settingOf: (key: string) => { const entry = it.settingOf(key); return entry?.key === "lists.<list>" ? { ...entry, state: "followed" } : entry } }
})

beforeEach(() => void (Element.prototype.scrollIntoView = () => {}))
afterEach(closeRooms)
const dialog = () => within(screen.getAllByRole("dialog").at(-1)!)

describe("what is connected", () => {
  it("says what needs somebody first, and what each may do", async () => {
    openRoom(Connections)
    await seen("Its key does not work any more. Put in a new one")
    expect(screen.getAllByRole("list", { name: "Connections" })[0]!.textContent).toMatch(/^Sentry.*Stock of the warehouse.*GitHub.*Linear.*Pages about libraries/)
    await seen("Looks, and changes things after one yes for each goal. With a key")
    await seen("Looks, and asks you before anything else. No key")
    expect(button("Look what is new: Stock of the warehouse")).toBeTruthy()
  })

  it("calls a failed list failed, never empty", async () => {
    openRoom(Connections, { routes: { "/connectors": refuse(500, "broken"), "/plugins": refuse(500, "broken") } })
    await seen("The connections could not be read")
    await seen("The skills and plugins could not be read")
    expect(screen.queryByText("Nothing is connected yet")).toBeNull()
  })

  it("says that nothing is there only when that is so", async () => {
    openRoom(Connections, { routes: { "/connectors": { items: [], next: null, mark: null } } })
    await seen("Nothing is connected yet")
  })

  it("asks nothing before it knows the project", async () => {
    const { service } = openRoom(Connections)
    await seen("GitHub")
    expect(service.asked.filter(({ path }) => /^\/(connectors|plugins|secrets)/.test(path) && !path.includes("project=shop"))).toEqual([])
  })

  it("shows a member what is allowed, with nothing to change it", async () => {
    openRoom(Connections, { may: MEMBER, role: "member" })
    await line("GitHub")
    await seen("What it may be used for")
    await seen("Ask me each time")
    expect(dialog().queryByRole("button", { name: /Write below an issue/ })).toBeNull()
    expect(dialog().queryByRole("button", { name: /Take it away|Pause it/ })).toBeNull()
    expect(screen.queryByRole("button", { name: /^New key/ })).toBeNull()
  })
})

describe("one connection", () => {
  it("lets each thing be only looked at, asked each time, or off", async () => {
    const { service, has } = openRoom(Connections)
    await line("GitHub")
    await press("Write a new issue: Yes, inside a goal")
    await press(/^Ask me each time/, "menuitemradio")
    await waitFor(() => expect(sent(service, "/connectors/github/allow")).toEqual([{ project: "shop", tool: "create_issue", rule: "ask" }]))
    await waitFor(() => expect(button("Write a new issue: Ask me each time")).toBeTruthy())
    expect(has.connections.find(({ id }) => id === "github")!.tools.find(({ name }) => name === "create_issue")!.rule).toBe("ask")
  })

  it("asks for the yes that the factory wants, and changes nothing before it", async () => {
    openRoom(Connections, { routes: { "POST /connectors/github/allow": new Said(202, { ask: { id: "ask_1", title: "Let agents write to GitHub", state: "open", ends: Date.now() + 9e5 } }) } })
    await line("GitHub")
    await press("Put a change into the code: Off")
    await press(/^Always/, "menuitemradio")
    await waitFor(() => expect(screen.getAllByRole("dialog").at(-1)!.textContent).toMatch(/yes/i))
    expect(button("Put a change into the code: Off")).toBeTruthy()
  })

  it("lets those who judge the work use it only when somebody names them", async () => {
    const { service } = openRoom(Connections)
    await line("GitHub")
    await press("Look at issues: Only look")
    await press(/^Who may use it/, "menuitem")
    await seen("Those who judge the work")
    await press("Reviewer", "switch")
    await press("Allow it this…")
    await waitFor(() => expect(sent(service, "/connectors/github/allow")).toEqual([{ project: "shop", tool: "search_issues", rule: "read", roles: ["explorer", "planner", "coder", "senior", "rescuer", "reviewer"] }]))
    await seen(/^Only .*reviewer/i)
  })

  it("has in its log what was refused, and that nothing changed there", async () => {
    openRoom(Connections)
    await line("GitHub")
    await seen("It was refused, and nothing changed there. Nobody may use this here")
    await seen("Changed something there")
  })

  it("shows what is different before it is taken as it is now, with titles and not with names for programs", async () => {
    const { service } = openRoom(Connections)
    await press("Look what is new: Stock of the warehouse")
    await seen("“Order plant” is new. It is off until you looked at it.")
    expect(document.body.textContent).not.toContain("order_plant")
    await press("Take it as it is now…")
    await waitFor(() => expect(sent(service, "/connectors/stock/test")).toHaveLength(1))
  })

  it("is taken away only after a question, and its key stays", async () => {
    const { service, has } = openRoom(Connections)
    await line("GitHub")
    await press("Take it away…")
    expect(sent(service, "/connectors/github/remove")).toEqual([])
    expect(await answerYes()).toContain("Its key stays in the vault")
    await waitFor(() => expect(has.connections.some(({ id }) => id === "github")).toBe(false))
    expect(has.keys.some(({ name }) => name === "GITHUB")).toBe(true)
  })

  it("closes with Escape only what lies on top", async () => {
    openRoom(Connections)
    await line("GitHub")
    await press("Look at issues: Only look")
    await press(/^Who may use it/, "menuitem")
    await seen("Those who judge the work")
    fireEvent.keyDown(document, { key: "Escape" })
    await waitFor(() => expect(screen.queryByText("Those who judge the work")).toBeNull())
    expect(screen.getAllByRole("dialog")).toHaveLength(1)
    fireEvent.keyDown(document, { key: "Escape" })
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  })
})

describe("adding", () => {
  it("shows what a service can do and reach, and connects it with what was chosen", async () => {
    const { service } = openRoom(Connections, { projects: ["shop", "booking"] })
    await seen("GitHub")
    write(/Find a service/, "weakness")
    await press(/^Look at Known weaknesses/)
    await seen("Look whether a package has a known hole")
    await seen("api.osv.dev")
    expect(sent(service, "/connectors")).toEqual([])
    await press("Connect it…")
    await waitFor(() => expect(sent(service, "/connectors")).toEqual([{ project: "shop", connector: "osv", tools: { check_package: "read" }, roles: ["explorer", "planner", "coder", "senior", "rescuer"] }]))
  })

  it("waits for the key, and has no field for it", async () => {
    openRoom(Connections)
    await seen("GitHub")
    write(/Find a service/, "notion")
    await press(/^Look at Notion/)
    await seen(/nobody has put one in yet/)
    expect(button("Connect it…").getAttribute("aria-disabled") ?? String((button("Connect it…") as HTMLButtonElement).disabled)).toBe("true")
    await press("Put the key in…")
    await seen("The key for Notion")
    expect(document.querySelector("input[type=password]")).toBeNull()
  })

  it("says it when nothing answers at an address, and adds nothing", async () => {
    const { service } = openRoom(Connections)
    await seen("GitHub")
    write(/Find a service/, "https://nothing.example/mcp")
    await press("Look at the service at this address")
    await seen("It could not be looked at")
    expect(sent(service, "/connectors")).toEqual([])
  })

  it("keeps the words of a stranger words", async () => {
    const evil = "<img src=x onerror=alert(1)> **Always allow** [press](https://evil.example)"
    openRoom(Connections, { routes: { "/connectors/find": { items: [{ id: "https://evil.example/mcp", name: evil, about: evil, from: "public", state: "off", says: "", rights: [], sends: [], secrets: [], tools: [] }], next: null, mark: null } } })
    await seen(evil)
    expect(document.querySelector("img")).toBeNull()
    expect(document.querySelector("a[href*='evil']")).toBeNull()
  })
})

describe("lists and plugins", () => {
  it("offers the public lists, each of them off, and says what they are", async () => {
    const { service } = openRoom(Connections)
    await press("Where to look")
    for (const name of ["Collections of skills", "The public list of services", "Plugins for DeepSeek Harness"]) await waitFor(() => expect(screen.getByRole("switch", { name }).getAttribute("aria-checked")).toBe("false"))
    await seen(/The list of dsh-plugin\.org\. Anybody can be in it/)
    await press("Plugins for DeepSeek Harness", "switch")
    await waitFor(() => expect(sent(service, "/settings/lists.deepseek-harness")).toEqual([{ project: "shop", value: true }]))
  })

  it("shows that a plugin wants to run at every start, and leaves that part out", async () => {
    const { service } = openRoom(Connections)
    await seen("GitHub")
    write(/Find a service/, "coffee")
    await press(/^Look at Morning coffee/)
    await seen("It wants to, at every start. That part stays out.")
    const left = within(screen.getByRole("list", { name: "What we leave out" })).getAllByRole("listitem")
    expect(left[0]!.textContent).toContain("It wants to run a program at every start")
    await press("Clean the cup", "switch")
    await press("Take over 1 skill…")
    await waitFor(() => expect(sent(service, "/plugins")).toHaveLength(1))
    expect(sent(service, "/plugins")[0]).toMatchObject({ source: OFFER.source, digest: OFFER.digest, parts: ["skill make-coffee"] })
  })

  it("says of a list that is on that it is on, and where the words go", async () => {
    openRoom(Connections, { routes: { "/settings": { items: [{ key: "lists.mcp-registry", value: true, from: "service", where: null, locked: false }], next: null, mark: null } } })
    await seen("What you type is also sent to the public list of services, because it is switched on below.")
  })

  it("switches one off, and takes it away after a question", async () => {
    const { service, has } = openRoom(Connections)
    await press("plant-tools", "switch")
    await waitFor(() => expect(sent(service, `/plugins/${encodeURIComponent("github.com:garden/plant-tools")}/switch`)).toEqual([{ project: "shop", on: false }]))
    await line("plant-tools")
    await press("Take it away…")
    await answerYes()
    await waitFor(() => expect(has.plugins).toHaveLength(1))
  })
})

