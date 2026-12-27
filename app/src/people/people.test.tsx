// The two pages against a factory that answers what each test says: who sees what, what waits for a yes, what failed, and
// what appears by itself once a factory can do it.

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { callsOf } from "../calls"
import { refuse, Said, standIn } from "../calls/stand-in"
import { createFactory, type Factory } from "../factory"
import { FactoryContext } from "../here"
import { ui } from "../ui"
import { firstGrant } from "./allowed"
import { connecting, guest, inviting, person } from "./asked"
import { Guests } from "./Guests"
import { People } from "./People"

const page = (items: unknown[] = []) => ({ items, next: null, mark: null })
const now = Date.now()
const somebody = (id: string, name: string, role = "member", more: object = {}) => ({ id, name, role, added: now - 9e8, removed: null, here: false, ...more })
const [ANNA, BEN] = [somebody("anna", "Anna Berg", "owner", { here: true }), somebody("ben", "Ben Hartog")]
const device = (id: string, of: string, name: string, more: object = {}) => ({ id, person: of, name, surface: "browser", added: now - 9e6, used: now - 6e6, ends: now + 9e8, signedOut: null, ...more })
const CLAUDE = { id: "claude", name: "Claude Code for Anna Berg", for: ANNA, kind: "claude-code", says: "daychain-mcp", trusts: null, grant: firstGrant(now), made: now - 9e6, used: now - 5e6, usedToday: { usd: 1.8, goals: 1, calls: 7 }, state: "on" }
const invite = (more: object = {}) => ({ id: "iv_1", for: "Olaf, as a viewer: can read everything", form: "code", by: { kind: "person", id: "anna", name: "Anna Berg", for: null }, ends: now + 9e5, state: "open", ...more })
const MAY = ["people.change_role", "people.remove", "people.assign", "invites.create", "invites.withdraw", "devices.sign_out", "programs.create", "programs.stop", "programs.start", "programs.change", "programs.give", "programs.renew", "records.list"]
const form = (name: string, ...fields: string[]) => ({ name, does: "Does it.", input: { properties: Object.fromEntries(fields.map((field) => [field, {}])) } })

let made: Factory[] = []
function open(Page: typeof People, routes: Record<string, unknown> = {}, { role = "owner", may = MAY }: { role?: string; may?: string[] } = {}) {
  const service = standIn({
    "/me": { kind: "person", person: { ...ANNA, role }, device: { id: "mac" }, may, asks: [] },
    "/status": { words: "", mark: "", name: "Garden", state: "running", projects: [{ id: "shop", name: "Garden shop" }], waiting: [], working: 0 },
    "/people": page([ANNA, BEN]),
    "/devices": page([device("mac", "anna", "MacBook"), device("phone", "ben", "Phone of Ben")]),
    "/programs": page(),
    "/invites": page(),
    "/asks": page(),
    "/records": page(),
    "/factory/settings": { name: "Garden", address: null },
    ...routes,
  })
  const factory = createFactory({ id: `f${made.length}`, name: "Garden", where: "127.0.0.1:4180", door: service.door, login: { token: "t" } })
  made.push(factory)
  render(<FactoryContext value={factory}><Page {...({ project: "shop", arg: "", tabId: `t${made.length}` } as Parameters<typeof People>[0])} /></FactoryContext>)
  return { service, factory }
}
const words = () => document.body.textContent ?? ""
const seen = (text: string | RegExp) => waitFor(() => expect(screen.queryAllByText(text).length, `"${text}" in: ${words()}`).toBeGreaterThan(0), { timeout: 4_000, interval: 10 })
const button = (name: string | RegExp) => screen.getByRole("button", { name })
const press = async (name: string | RegExp) => {
  await waitFor(() => button(name), { timeout: 4_000, interval: 10 })
  await act(async () => void fireEvent.click(button(name)))
}
const sent = (service: ReturnType<typeof standIn>, path: string) => service.asked.filter((each) => each.method === "POST" && each.path === path).map(({ body }) => body)

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  vi.spyOn(Math, "random").mockReturnValue(0)
})
afterEach(() => {
  cleanup()
  for (const factory of made) callsOf(factory).stop()
  made = []
  for (const store of [inviting, person, guest]) act(() => store.set(null))
  act(() => connecting.set(null))
  ui.set((state) => ({ ...state, question: null }))
  vi.useRealTimers()
})

describe("the people", () => {
  it("stand with their role and what they are on", async () => {
    open(People)
    await seen("Ben Hartog")
    await seen(/answers what is about direction\. Phone of Ben/)
    await seen(/^Decides everything\. This (Mac|computer)$/)
    expect(button("Role of Ben Hartog: Member")).toBeTruthy()
    // Nobody changes their own role by accident: it has no menu.
    expect(screen.queryByRole("button", { name: /Role of Anna/ })).toBeNull()
  })

  it("are never an empty list when they could not be read", async () => {
    open(People, { "/people": () => refuse(500, "failed", "The disk is full.") })
    await seen("The people could not be read")
    expect(words()).not.toMatch(/Nobody/)
  })

  it("say it when only the devices or the invitations could not be read", async () => {
    open(People, { "/devices": () => refuse(500, "failed"), "/invites": () => refuse(500, "failed") })
    await seen("Their devices could not be read.")
    await seen("The invitations could not be read")
    await seen("Ben Hartog")
  })

  it("show somebody without rights no button at all", async () => {
    open(People, {}, { role: "viewer", may: [] })
    await seen("Ben Hartog")
    await seen("Who may say yes to what")
    for (const name of [/^Invite/, /^Connect my/, /^Role of/, /^Say who/]) expect(screen.queryByRole("button", { name })).toBeNull()
  })

  it("are searched and counted from nine on, also when they come in parts", async () => {
    const team = Array.from({ length: 30 }, (_, i) => somebody(`p${i}`, `Person ${i}`, i % 2 ? "member" : "viewer"))
    open(People, {
      "/people": ({ path }: { path: string }) => (/after=/.test(path) ? { items: team.slice(15), next: null, mark: null } : { items: [ANNA, ...team.slice(0, 15)], next: "15", mark: null }),
    })
    await seen("Person 29")
    expect(screen.getByRole("radio", { name: /Everybody/ }).textContent).toMatch(/31/)
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "person 2 viewer" } })
    await waitFor(() => expect(screen.queryByText("Person 3")).toBeNull())
    expect(screen.queryByText("Person 20")).toBeTruthy()
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zzz" } })
    await seen("Nobody here fits “zzz”.")
  })

  it("keep the last owner, and say why", async () => {
    open(People, { "/people": page([{ ...ANNA, role: "member" }, somebody("finn", "Finn Ortega", "owner")]), "/me": { kind: "person", person: { ...ANNA, id: "other" }, device: null, may: MAY, asks: [] } })
    await press(/^Finn Ortega/)
    await seen("Finn is the only owner. Make somebody else an owner first.")
    const out = button(/Take Finn out/)
    expect(out.getAttribute("aria-disabled") ?? String((out as HTMLButtonElement).disabled)).toBe("true")
  })

  it("are taken out after one more press, and what the factory answers is said", async () => {
    const { service } = open(People, { "POST /people/ben/remove": { person: { ...BEN, removed: now }, devices: 1, programs: 0 }, "/operations/people.remove": form("people.remove", "person") })
    await press(/^Ben Hartog/)
    await press(/Take Ben out/)
    await seen(/All devices and outside agents of Ben are signed out at once/)
    expect(sent(service, "/people/ben/remove")).toEqual([])
    await press("Take Ben out")
    await waitFor(() => expect(sent(service, "/people/ben/remove").length).toBe(1))
    expect(screen.queryByRole("button", { name: "Who takes over" })).toBeNull()
  })

  it("say what went wrong, and that nothing changed", async () => {
    open(People, { "POST /people/ben/role": () => refuse(409, "not-now", "Not at this moment.") })
    await press("Role of Ben Hartog: Member")
    await act(async () => void fireEvent.click(screen.getByRole("menuitemradio", { name: /^Viewer/ })))
    await seen(/Ben has the same role as before\./)
  })
})

describe("what appears once a factory can do it", () => {
  const Ben = { ...BEN, projects: [{ project: "shop", role: "viewer" }], decides: ["legal"] }

  it("is not drawn before", async () => {
    open(People, { "/operations/people.change_role": form("people.change_role", "person", "role") })
    await press(/^Ben Hartog/)
    await seen("What Ben may do")
    expect(screen.queryByText("In single projects")).toBeNull()
  })

  it("is a role in a single project", async () => {
    const { service } = open(People, { "/people": page([ANNA, Ben]), "/operations/people.change_role": form("people.change_role", "person", "role", "project"), "POST /people/ben/role": Ben })
    await press(/^Ben Hartog/)
    await seen("In single projects")
    await press("Role in Garden shop: Viewer")
    await act(async () => void fireEvent.click(screen.getByRole("menuitemradio", { name: /^Member/ })))
    await waitFor(() => expect(sent(service, "/people/ben/role")).toEqual([{ role: "member", project: "shop" }]))
  })

  it("is who takes over, and who is asked about what", async () => {
    const { service } = open(People, { "/people": page([ANNA, Ben, somebody("vera", "Vera", "viewer")]), "/operations/people.remove": form("people.remove", "person", "to"), "POST /people/ben/remove": { person: Ben, devices: 0, programs: 0 } })
    await seen(/goes to Ben Hartog/)
    await press(/^Ben Hartog/)
    await press(/Take Ben out/)
    await press("Who takes over")
    // Somebody who only looks cannot answer, so nothing can go to them.
    expect(screen.queryByRole("menuitemradio", { name: "Vera" })).toBeNull()
    await act(async () => void fireEvent.click(screen.getByRole("menuitemradio", { name: "Anna Berg" })))
    await press("Take Ben out")
    await waitFor(() => expect(sent(service, "/people/ben/remove")).toEqual([{ to: "anna" }]))
  })
})

describe("a way in", () => {
  it("shows a code once, and that somebody came in with it", async () => {
    let state = "open"
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setInterval", "clearInterval"] })
    const { service } = open(People, { "POST /invites": { invite: invite(), code: "ABCD-EFGH-JKLM", link: null }, "/invites": () => page([invite({ state })]) })
    await press("Invite somebody")
    fireEvent.change(screen.getByRole("textbox", { name: "Who is it?" }), { target: { value: "Olaf Brandt" } })
    await press("Make the code")
    await seen("ABCD-EFGH-JKLM")
    // Without an address there is no link, so nothing is said about how long one works.
    expect(sent(service, "/invites")).toEqual([{ person: "Olaf Brandt", role: "viewer" }])
    state = "used"
    await act(async () => void (await vi.advanceTimersByTimeAsync(3_100)))
    await seen("Olaf is in.")
    expect(words()).not.toContain("ABCD-EFGH-JKLM")
  })

  it("is a link with a time when the factory has an address", async () => {
    const { service } = open(People, { "/factory/settings": { address: "https://factory.example.com" }, "POST /invites": { invite: invite({ form: "link" }), code: null, link: "https://factory.example.com/#s=ONCE" }, "/invites": page([invite({ form: "link" })]) })
    await seen("Ben Hartog")
    await press("Invite somebody")
    fireEvent.change(screen.getByRole("textbox", { name: "Who is it?" }), { target: { value: "Olaf" } })
    await act(async () => void fireEvent.click(screen.getByRole("radio", { name: "Three days" })))
    await press("Make the link")
    await seen("https://factory.example.com/#s=ONCE")
    expect(sent(service, "/invites")).toEqual([{ person: "Olaf", role: "viewer", hours: 72 }])
  })

  it("says it when the code was only shown where the yes was given", async () => {
    open(People, { "POST /invites": { invite: invite(), code: null, link: null }, "/invites": page([invite()]) })
    await press("Connect my phone")
    await press("Make a code anyway")
    await seen("The code was shown where you said yes, and only there.")
    expect(screen.queryByRole("button", { name: /Copy/ })).toBeNull()
  })
})

describe("the outside agents", () => {
  it("have one card when there is one: what it may do, its limits, and what it did", async () => {
    open(Guests, {
      "/programs": page([CLAUDE]),
      "/records": page([
        { at: now - 5e6, by: { kind: "program", id: "claude", name: CLAUDE.name, for: "Anna Berg" }, operation: "goals.create", target: "G2", ok: true, ask: null, detail: 'shop, title: "A gift card <b>now</b>"' },
        { at: now - 6e6, by: { kind: "program", id: "claude", name: CLAUDE.name, for: "Anna Berg" }, operation: "people.remove", target: null, ok: false, ask: null, detail: "not-allowed: no" },
      ]),
    })
    await seen("Read, talk, start goals, answer questions and review. Never: put live, keys, protection, people.")
    await seen("10 dollars a day, 5 for a goal. 10 goals a day. 1.80 dollars today.")
    await seen("What it did today")
    // The words of a program are text, whatever stands in them.
    await seen("A gift card <b>now</b>")
    await seen("Refused. It was not given this.")
  })

  it("are never none when they could not be read, and neither is what one did", async () => {
    open(Guests, { "/programs": () => refuse(500, "failed") })
    await seen("The outside agents could not be read")
    expect(words()).not.toMatch(/No outside agent is in/)
    cleanup()
    open(Guests, { "/programs": page([CLAUDE]), "/records": () => refuse(500, "failed") })
    await seen("What it did could not be read")
    expect(words()).not.toMatch(/It has not (come|changed)/)
  })

  it("are shut out with one press, and let in again where the press was", async () => {
    let state = "on"
    const { service } = open(Guests, {
      "/programs": () => page([{ ...CLAUDE, state }]),
      "POST /programs/claude/stop": () => ((state = "off"), { ...CLAUDE, state }),
      "POST /programs/claude/start": () => ((state = "on"), { ...CLAUDE, state }),
    })
    await press("Shut out")
    await seen(/Shut out by you/)
    expect(sent(service, "/programs/claude/stop")).toEqual([{ forGood: false }])
    await press("Let it in again")
    await waitFor(() => button("Shut out"), { timeout: 4_000 })
  })

  it("stay in, and say so, when shutting out did not work", async () => {
    open(Guests, { "/programs": page([CLAUDE]), "POST /programs/claude/stop": () => refuse(500, "failed", "x") })
    await press("Shut out")
    await seen(/Claude Code for Anna Berg is still in\./)
    expect(button("Shut out")).toBeTruthy()
  })

  it("show no sign-in on the screen", async () => {
    open(Guests, { "/programs": page([CLAUDE]), "POST /programs/claude/renew": { program: CLAUDE, token: "dcp_SECRET" } })
    await press(/^More for/)
    await act(async () => void fireEvent.click(screen.getByRole("menuitem", { name: /Give it a new sign-in/ })))
    await seen("Copy the sign-in")
    expect(document.documentElement.outerHTML).not.toContain("dcp_SECRET")
  })

  it("say what a member may know, and offer nothing that only an owner can", async () => {
    open(Guests, { "/programs": page([CLAUDE]) }, { role: "member", may: ["programs.stop", "programs.create"] })
    await seen(/It asked the factory 7 times today and started one goal\./)
    expect(screen.queryByRole("button", { name: /Change what it may do/ })).toBeNull()
  })

  it("keep the limits that were typed, and nothing that is no number", async () => {
    const { service } = open(Guests, { "/programs": page([CLAUDE]), "POST /programs/claude/change": CLAUDE })
    await press(/Change what it may do/)
    const field = await screen.findByRole("textbox", { name: "Dollars a day" })
    fireEvent.change(field, { target: { value: "ten" } })
    const keep = button("Keep it like this")
    expect(keep.getAttribute("aria-disabled") ?? String((keep as HTMLButtonElement).disabled)).toBe("true")
    fireEvent.change(field, { target: { value: "2,5" } })
    await press("Keep it like this")
    await waitFor(() => expect((sent(service, "/programs/claude/change")[0]?.grant as { limits: object }).limits).toEqual({ ...CLAUDE.grant.limits, usdPerDay: 2.5 }))
  })
})

describe("connecting one", () => {
  const choose = async (name: RegExp) => {
    await waitFor(() => screen.getByRole("radio", { name }), { timeout: 4_000 })
    await act(async () => void fireEvent.click(screen.getByRole("radio", { name })))
  }

  it("has the line for this factory, waits for the request, and says connected only after a real call", async () => {
    let programs: object[] = []
    let asks: object[] = []
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setInterval", "clearInterval"] })
    open(Guests, { "/programs": () => page(programs), "/asks": () => page(asks) })
    await choose(/^Claude Code/)
    await seen("daychain connect claude-code")
    await seen(/Waiting for Claude Code to ask/)
    const look = () => act(async () => void (await vi.advanceTimersByTimeAsync(3_100)))
    asks = [{ id: "ask_1", code: "K7QM", operation: "programs.create", input: { kind: "claude-code", name: "Claude Code" }, project: null, by: { kind: "program", id: "x", name: "Claude Code", for: null }, does: ["Lets Claude Code in."], costs: null, state: "open", made: now, ends: now + 6e5, always: null, settledBy: null, carried: null, result: null, changed: [], seen: "s", text: "{}", ways: [] }]
    await look()
    await seen(/K7QM/)
    asks = []
    programs = [{ ...CLAUDE, made: Date.now(), used: null, state: "waits" }]
    await look()
    await seen(/It is let in and has not asked anything yet/)
    // The command tries the line itself, which is no proof that the program works.
    programs = [{ ...CLAUDE, made: Date.now() - 2_000, used: Date.now() }]
    await look()
    await seen(/the line to the factory works/)
    expect(words()).not.toContain("Claude Code is connected")
    programs = [{ ...CLAUDE, made: Date.now() - 2_000, used: Date.now() + 5_000 }]
    await look()
    await seen("Claude Code is connected.")
  }, 20_000)

  it("has three lines for another computer, and none while nothing outside reaches the factory", async () => {
    open(Guests)
    await choose(/^Codex/)
    await choose(/^On another computer/)
    await seen(/Nothing outside reaches this factory yet\./)
    expect(words()).not.toContain("factories:add")
    expect(words()).not.toMatch(/Waiting for Codex|The lines need/)
    cleanup()
    act(() => connecting.set(null))
    open(Guests, { "/factory/settings": { address: "https://factory.example.com" } })
    await choose(/^Codex/)
    await choose(/^On another computer/)
    await seen("daychain factories:add https://factory.example.com --name Garden")
    await seen("daychain connect codex --at Garden")
  })

  it("takes any other program under its own name", async () => {
    open(Guests)
    await choose(/^Something else/)
    const field = await screen.findByRole("textbox", { name: "What is it called?" })
    fireEvent.change(field, { target: { value: "Night Helper" } })
    // The lines come while somebody types, and the field stays the same one, with the cursor in it.
    expect(screen.getByRole("textbox", { name: "What is it called?" })).toBe(field)
    const pre = await waitFor(() => screen.getByLabelText("the settings"))
    expect(JSON.parse(pre.textContent!).mcpServers.daychain.args).toEqual(["mcp", "--as", "night-helper"])
    expect(within(pre.parentElement!).getByRole("button", { name: "Copy the settings" })).toBeTruthy()
  })

  it("is not offered to somebody who may not let one in", async () => {
    open(Guests, {}, { role: "viewer", may: [] })
    await seen("No outside agent works for you at the moment.")
    expect(screen.queryByText("Let another one in")).toBeNull()
  })
})

// `Said` is what a request looks like on the line: the yes is asked for, and nothing has changed.
it("a new role that needs a yes says that it waits", async () => {
  const ask = { id: "ask_2", code: "M3TR", operation: "people.change_role", input: {}, project: null, by: { kind: "person", id: "anna", name: "Anna Berg", for: null }, does: ["Makes Ben a viewer."], costs: null, state: "open", made: now, ends: now + 6e5, always: null, settledBy: null, carried: null, result: null, changed: [], seen: "s", text: "{}", ways: [] }
  open(People, { "POST /people/ben/role": new Said(202, ask), "/asks/ask_2": ask })
  await press("Role of Ben Hartog: Member")
  await act(async () => void fireEvent.click(screen.getByRole("menuitemradio", { name: /^Viewer/ })))
  await seen("Waits for your yes")
  expect(button(/Role of Ben Hartog: Member/)).toBeTruthy()
})

it("shows a new role as soon as the yes was carried out", async () => {
  let ask = { id: "ask_3", code: "M3TR", operation: "people.change_role", input: {}, project: null, by: { kind: "person", id: "anna", name: "Anna Berg", for: null }, does: ["Makes Ben a viewer."], costs: null, state: "open", made: now, ends: now + 6e5, always: null, settledBy: null as unknown, carried: null as string | null, result: null as unknown, changed: [], seen: "s", text: "{}", ways: [] }
  let role = "member"
  const { factory } = open(People, { "POST /people/ben/role": new Said(202, ask), "/asks/ask_3": () => ask, "/people": () => page([ANNA, { ...BEN, role }]) })
  await press("Role of Ben Hartog: Member")
  await act(async () => void fireEvent.click(screen.getByRole("menuitemradio", { name: /^Viewer/ })))
  await seen("Waits for your yes")
  role = "viewer"
  ask = { ...ask, state: "yes", carried: "done", result: { ...BEN, role } }
  act(() => callsOf(factory).reads.look("asks.get", { ask: "ask_3" }))
  // No event tells it, and the list is asked again by itself only every half a minute.
  await waitFor(() => button("Role of Ben Hartog: Viewer"), { timeout: 4_000 })
})
