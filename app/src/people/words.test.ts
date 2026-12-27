// The words and lines of the two pages, each against what the factory really sends.

import { describe, expect, it } from "vitest"
import type { Ask } from "../calls"
import { DAY, firstGrant, isMore, sayHours, sayLimit, sayMay, type Grant, type Program } from "./allowed"
import { asksIn, cameOf, faceIs, signInOf } from "./known"
import { asName, onlyHere, quoted, stepsFor, wayTo } from "./lines"
import { PROGRAMS } from "./programs"
import { pathOf, qrOf } from "./qr"
import { didOf, howOf, projectOf, quoteOf, whatCame, type Entry } from "./record"
import { decidesOf, projectsOf, sayNames, sayPerson, takes, type Device, type Person } from "./team"

const grant = (more: Partial<Grant> = {}): Grant => ({ ...firstGrant(0), ...more })
const program = (more: Partial<Program> = {}): Program => ({ id: "p1", name: "Claude Code for Anna", for: { id: "anna", name: "Anna", role: "owner", added: 0, removed: null }, kind: "claude-code", says: "daychain-mcp", trusts: null, grant: grant(), made: 1_000, used: null, usedToday: { usd: 0, goals: 0, calls: 0 }, state: "on", ...more })
const entry = (more: Partial<Entry>): Entry => ({ at: 1, by: { kind: "program", id: "p1", name: "Claude Code", for: "Anna" }, operation: "goals.create", target: "G2", ok: true, ask: null, detail: null, ...more }) as Entry
const ask = (more: object): Ask => ({ id: "ask_1", code: "K7QM", operation: "releases.go_live", state: "open", by: { kind: "program", id: "p1", name: "Claude Code", for: "Anna" }, input: {}, carried: null, settledBy: null, ...more }) as unknown as Ask

describe("the lines to copy", () => {
  it("are one line on the computer of the factory", () => {
    expect(stepsFor({ id: "codex" }, null).map(({ line }) => line)).toEqual(["daychain connect codex"])
  })
  it("name the factory first on another computer", () => {
    expect(stepsFor({ id: "claude-code" }, wayTo("https://factory.example.com/", "Garden shop")).map(({ line }) => line)).toEqual([
      "daychain factories:add https://factory.example.com --name 'Garden shop'",
      "daychain sign-in --at 'Garden shop'",
      "daychain connect claude-code --at 'Garden shop'",
    ])
  })
  it("are not shown for an address that the command refuses", () => {
    for (const address of [null, "", "http://factory.example.com", "https://localhost:4180", "https://127.0.0.1", "https://[::1]", "factory.example.com", "javascript:alert(1)"]) expect(wayTo(address, "x"), String(address)).toBeNull()
    expect(wayTo("anna@factory.example.com", "x")).toEqual({ address: "anna@factory.example.com", name: "x" })
  })
  it("hold a name in quotes that a shell would read as something else", () => {
    expect(quoted("Garden")).toBe("Garden")
    expect(quoted("Anna's; rm -rf ~")).toBe(`'Anna'\\''s; rm -rf ~'`)
    expect(quoted("$(whoami)")).toBe("'$(whoami)'")
    expect(asName("  Night Helper! 2 ")).toBe("night-helper-2")
    expect(onlyHere("nonsense::")).toBe(true)
  })
})

describe("knowing a program again", () => {
  const [claude, codex] = [PROGRAMS.find(({ id }) => id === "claude-code")!, PROGRAMS.find(({ id }) => id === "codex")!]
  const cursor = PROGRAMS.find(({ id }) => id === "cursor")!
  it("takes a request only for the program that asks", () => {
    const asking = ask({ operation: "programs.create", input: { kind: "claude-code", name: "Claude Code" } })
    expect(asksIn(claude, asking)).toBe(true)
    expect(asksIn(codex, asking)).toBe(false)
    expect(asksIn(cursor, ask({ operation: "programs.create", by: { kind: "program", id: "x", name: "Cursor", for: null }, input: { kind: "agent", name: "Cursor" } }))).toBe(true)
    expect(asksIn(claude, { ...asking, state: "yes" })).toBe(false)
  })
  it("takes the newest sign-in of this person, and none that is shut out", () => {
    const all = [program({ id: "old", made: 1 }), program({ id: "new", made: 5 }), program({ id: "off", made: 9, state: "off" }), program({ id: "ben", made: 9, for: { id: "ben", name: "Ben", role: "member", added: 0, removed: null } })]
    expect(signInOf(claude, all, "anna")?.id).toBe("new")
    expect(signInOf(codex, all, "anna")).toBeNull()
  })
  it("says connected only after a call that the command did not make itself", () => {
    expect(cameOf(program(), null)).toBe("not")
    expect(cameOf(program({ used: 3_000 }), 3_000)).toBe("tried")
    expect(cameOf(program({ used: 9_000 }), 3_000)).toBe("yes")
    expect(cameOf(program({ used: 1_000 + 61_000 }), null)).toBe("yes")
  })
})

it("opens the eyes of an outside agent only while it calls", () => {
  const now = Date.now()
  expect(faceIs({ state: "on", used: now - 20_000 }, now)).toBe("working")
  expect(faceIs({ state: "on", used: now - 90_000 }, now)).toBe("idle")
  expect(faceIs({ state: "on", used: null }, now)).toBe("idle")
  expect(faceIs({ state: "off", used: now - 20_000 }, now)).toBe("idle")
})

describe("what it may do", () => {
  it("is said in a sentence, with what it never does", () => {
    expect(sayMay(grant())).toBe("Read, talk, start goals, answer questions and review. Never: put live, keys, protection, people.")
    expect(sayMay(grant({ may: ["run"] }))).toMatch(/Asks first: put live, keys, protection, people\./)
    expect(sayMay(grant({ role: "viewer" }))).toMatch(/^Read, and nothing else\./)
  })
  it("denies nothing when something was allowed one by one", () => {
    expect(sayMay(grant({ may: ["work", "releases.go_live"] }))).not.toMatch(/Never/)
  })
  it("has its limits as the design says them", () => {
    expect(sayLimit({ grant: grant(), usedToday: { usd: 1.8, goals: 1, calls: 4 } })).toBe("10 dollars a day, 5 for a goal. 10 goals a day. 1.80 dollars today.")
    expect(sayLimit({ grant: grant({ limits: { ...grant().limits, usdPerDay: null, usdPerGoal: null, goalsPerDay: null } }), usedToday: { usd: 0, goals: 0, calls: 0 } })).toBe("Only the limits of the factory. Nothing used today.")
    expect(sayHours({ from: "09:00", to: "18:00", days: [5, 1, 2, 3, 4] })).toBe("Monday to Friday, 09:00 to 18:00")
    expect(sayHours({ from: "09:00", to: "18:00", days: [1, 3] })).toBe("Monday, Wednesday, 09:00 to 18:00")
  })
  it("needs a yes only for more", () => {
    const had = grant()
    const limits = (more: object): Grant => ({ ...had, limits: { ...had.limits, ...more } })
    expect(isMore(had, had)).toBe(false)
    expect(isMore(had, limits({ usdPerDay: 2 }))).toBe(false)
    expect(isMore(had, limits({ hours: { from: "09:00", to: "18:00", days: [1] } }))).toBe(false)
    for (const next of [limits({ usdPerDay: 11 }), limits({ usdPerDay: null }), { ...had, may: ["run"] }, { ...had, may: ["work", "limits.set"] }, { ...had, ends: had.ends + DAY }, { ...had, role: "owner" as const }]) expect(isMore(had, next), JSON.stringify(next)).toBe(true)
    expect(isMore({ ...had, projects: ["shop"] }, had)).toBe(true)
    expect(isMore(limits({ hours: { from: "09:00", to: "18:00", days: [1] } }), had)).toBe(true)
  })
})

describe("what it did", () => {
  it("has the words of an entry, also when they are cut or full of quotes", () => {
    expect(quoteOf('garden-shop, title: "A \\"gift\\" card", text: "x"', "title")).toBe('A "gift" card')
    expect(quoteOf('garden-shop, text: "A very long wish that', "text")).toBe("A very long wish that…")
    expect(quoteOf("garden-shop", "title")).toBeNull()
    expect(quoteOf(null, "title")).toBeNull()
  })
  it("knows its project only when the entry names one", () => {
    const projects = [{ id: "garden" }, { id: "garden-shop" }]
    expect(projectOf({ detail: 'garden-shop, title: "x"' }, projects)).toBe("garden-shop")
    expect(projectOf({ detail: "" }, projects)).toBeNull()
  })
  it("never says that something was done which was only tried or asked for", () => {
    const refused = entry({ operation: "limits.set", ok: false })
    const asked = entry({ operation: "limits.set", ask: "ask_1" })
    expect(didOf("limits.set", howOf(refused, null))).toBe("Tried to change a limit")
    expect(didOf("limits.set", howOf(asked, null))).toBe("Asked to change a limit")
    expect(didOf("limits.set", howOf(asked, ask({ state: "no" })))).toBe("Asked to change a limit")
    expect(didOf("limits.set", howOf(asked, ask({ state: "yes", carried: "failed" })))).toBe("Asked to change a limit")
    expect(didOf("limits.set", howOf(asked, ask({ state: "yes", carried: "done" })))).toBe("Changed a limit")
    expect(didOf("something.new")).toBeNull()
    expect(didOf("toString")).toBeNull()
  })
  it("says what came of it", () => {
    expect(whatCame(entry({}), null, "A gift card")).toEqual({ mark: "done", says: "A gift card" })
    expect(whatCame(entry({ ok: false, detail: "limit: over 10 dollars" }), null, null).says).toBe("Refused. That was over its limit.")
    expect(whatCame(entry({ ok: false, detail: "something-new: ?" }), null, null).says).toBe("It was not done.")
    const waits = entry({ operation: "releases.go_live", ask: "ask_1", detail: "asked, K7QM" })
    expect(whatCame(waits, null, null)).toEqual({ mark: "waiting", says: "Not its call. It asked a person." })
    expect(whatCame(waits, ask({}), null).says).toBe("Not its call. It waits for a yes, with the code K7QM.")
    expect(whatCame(waits, ask({ state: "yes", carried: "done", settledBy: { name: "Anna" } }), null)).toEqual({ mark: "done", says: "Anna said yes, with the code K7QM." })
    expect(whatCame(waits, ask({ state: "yes", carried: "failed", settledBy: { name: "Anna" } }), null).mark).toBe("wrong")
  })
})

describe("the people", () => {
  const anna = { id: "anna", name: "Anna Berg", role: "owner", added: 0, removed: null } as Person
  const device = (id: string, name: string, used: number): Device => ({ id, person: "anna", name, surface: "browser", added: 0, used, ends: 9, signedOut: null })
  it("have a line with the device in front first", () => {
    const devices = [device("a", "Phone of Anna", 5), device("b", "MacBook", 1)]
    const o = { own: "b", here: "This Mac", short: false }
    expect(sayPerson(anna, devices, [{ name: "Codex for Anna Berg" }], o)).toBe("Decides everything. This Mac, Phone of Anna and Codex")
    expect(sayPerson(anna, devices, [], { ...o, short: true })).toBe("This Mac and Phone of Anna")
    expect(sayPerson(anna, [], [], { ...o, short: true })).toBe("Decides everything")
  })
  it("are never counted as 1 more", () => {
    expect(sayNames(["a", "b", "c"])).toBe("a, b and c")
    expect(sayNames(["a", "b", "c", "d"])).toBe("a, b and 2 more")
  })
  it("have single projects and questions only when the factory tells them", () => {
    expect(projectsOf(anna)).toBeNull()
    expect(decidesOf(anna)).toBeNull()
    expect(projectsOf({ ...anna, projects: [{ project: "shop", role: "member" }, { project: 3 }, null] } as Person)).toEqual([{ project: "shop", role: "member" }])
    expect(decidesOf({ ...anna, decides: ["legal", "nonsense"] } as Person)).toEqual(["legal"])
    expect(takes({ properties: { person: {}, project: {} } }, "project")).toBe(true)
    expect(takes({ properties: { person: {} } }, "toString")).toBe(false)
    expect(takes(null, "project")).toBe(false)
  })
})

describe("the picture for a camera", () => {
  it("has the three corners, and is none when the text is too long", () => {
    const cells = qrOf("https://factory.example.com/#s=ABCD")!
    expect(cells.length).toBe(cells[0]!.length)
    expect((cells.length - 17) % 4).toBe(0)
    for (const [x, y] of [[0, 0], [cells.length - 7, 0], [0, cells.length - 7]] as const) expect([cells[y]![x], cells[y + 1]![x + 1], cells[y + 3]![x + 3]].map(Boolean)).toEqual([true, false, true])
    expect(pathOf(cells)).toMatch(/^M/)
    expect(qrOf("x".repeat(667))).toBeNull()
  })
})
