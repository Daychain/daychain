// The settings against a factory that answers what the test says. The two operations that write any setting are not built yet:
// here the table of the calls knows them, so what they bring is proven before they are there.

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { callsOf } from "../calls"
import { refuse, routesOf, Said, standIn } from "../calls/stand-in"
import { createFactory, type Factory } from "../factory"
import { FactoryContext, factories } from "../here"
import { ui } from "../ui"
import { Settings } from "./Settings"

const SOON = vi.hoisted(() => ({ on: { "settings.set": "safe /settings/{key} owner", "settings.reset": "safe /settings/{key}/reset owner" } as Record<string, string> }))
vi.mock("../calls/table", async (real) => {
  const { TABLE, ...rest } = await real<typeof import("../calls/table")>()
  return { ...rest, TABLE: { ...TABLE, ...SOON.on } }
})

const page = (items: unknown[] = []) => ({ items, next: null, mark: null })
const item = (key: string, value: unknown, more: object = {}) => ({ key, value, about: "", from: "import", where: "settings/standard.yaml:28", locked: false, protected: false, ...more })
const ITEMS = [item("limits.slots", 2), item("autonomy.merge", "ask"), item("autonomy.plan", "ask"), item("manner", null), item("budgets.dayUsd", 20, { protected: true }), item("paths.sensitive", ["**/payment/**"], { from: "organization", locked: true }), item("workers/coder/model", { type: "claude-code", model: "sonnet" }), item("workers/planner/model", { type: "claude-code", model: "opus" })]
const TODAY = ["settings.list", "settings.get", "autonomy.set", "limits.get", "limits.set", "imports.list", "notices.settings", "notices.change", "improvements.settings", "improvements.set", "models.list", "providers.list", "accounts.list", "rules.list", "records.list"]
const LATER = ["settings.set", "settings.reset"]
const NOTICES = { ways: [{ way: "app", on: true, to: "This Mac" }], about: ["question"], quiet: null }

const before = factories.get()
const made: Factory[] = []
function open(arg = "", { may = TODAY, ...routes }: { may?: string[]; [path: string]: unknown } = {}) {
  const service = standIn({
    ...routesOf({ shop: { name: "Shop", can: may } }, may),
    "/settings": page(ITEMS),
    "/imports": page([{ source: "github.com:daychain/daychain@v1", digest: "sha256:1", newer: null }]),
    "/records": page(),
    "/projects/shop/limits": { lines: [{ of: "day", who: null, usd: 20, used: 5 }] },
    "/projects/shop/improvements/settings": { way: "ask", by: null, at: null, stopped: null, asks: null, daychain: false },
    "/notices/settings": NOTICES,
    "/models": page(), "/providers": page(), "/accounts": page(), "/rules": page(),
    ...routes,
  })
  const factory = createFactory({ id: `f${made.length}`, name: "Garden", where: "127.0.0.1:1", door: service.door, login: { token: "t" } })
  made.push(factory)
  factories.set([factory])
  render(
    <FactoryContext value={factory}>
      <Settings {...({ project: "", arg, tabId: "setting" } as unknown as Parameters<typeof Settings>[0])} />
    </FactoryContext>,
  )
  return service
}
const SLOW = { timeout: 5_000, interval: 10 }
const row = (key: string) => waitFor(() => document.querySelector<HTMLElement>(`[data-setting="${key}"]`) ?? Promise.reject(new Error(`no row ${key} in: ${document.body.textContent?.slice(0, 600)}`)), SLOW)
const full = async (key: string, words: string | RegExp) => {
  await waitFor(async () => expect((await row(key)).textContent).toMatch(words), SLOW)
  return within(await row(key))
}
const search = async (words: string) => fireEvent.change(await screen.findByLabelText("Find a setting"), { target: { value: words } })
const sent = (service: ReturnType<typeof standIn>) => service.asked.filter(({ method, headers }) => method === "POST" && headers["Daychain-Try"] !== "1").map(({ path, body }) => [path, body])
const TRIAL = { would: ["Finished work goes in without you."], possible: true, checked: true, problem: null, asks: true, costs: null, files: [] }

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})
afterEach(() => {
  cleanup()
  made.splice(0).forEach((factory) => callsOf(factory).stop())
  factories.set(before)
  ui.set((state) => ({ ...state, question: null }))
})

describe("the first page", () => {
  it("has ten things, and no amount of money", async () => {
    open()
    await full("limits.slots", "As it came with Daychain")
    await row("look.text")
    expect(document.querySelectorAll(".set-line")).toHaveLength(10)
    expect(document.querySelector(".set-main")!.textContent).not.toMatch(/\$\d/)
  })
})

describe("a setting", () => {
  it("that the organization fixed cannot be changed, and says by whom", async () => {
    open("", { may: [...TODAY, ...LATER] })
    await search("payment")
    const it = await full("paths.sensitive", "Fixed by your organization")
    expect(it.queryByRole("button", { name: /Change|Put it back/ })).toBeNull()
    fireEvent.click(it.getByRole("button", { name: "More" }))
    expect(it.queryByRole("textbox")).toBeNull()
    expect(it.queryByText("Where it counts")).toBeNull()
  })

  it("does nothing before a yes when it would protect less", async () => {
    const service = open("", { "POST /projects/shop/autonomy": ({ headers }: { headers: Record<string, string> }) => (headers["Daychain-Try"] === "1" ? TRIAL : new Said(202, { id: "ask_1", state: "open", code: "VPCY", says: "", operation: "autonomy.set", input: {}, by: { name: "Olive" }, made: 1, ends: Date.now() + 60_000 })) })
    fireEvent.click((await full("autonomy.merge", "Finished work")).getByRole("radio", { name: "Go on without asking" }))
    const asked = within(await screen.findByRole("alertdialog", undefined, SLOW))
    expect(asked.getByText(/Less protection: Finished work/)).toBeTruthy()
    expect(asked.getByText("Finished work goes in without you.")).toBeTruthy()
    expect(sent(service)).toEqual([])
    fireEvent.click(asked.getByRole("button", { name: "Keep it as it is" }))
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull())
    expect(sent(service)).toEqual([])
    expect((await full("autonomy.merge", "")).getByRole("radio", { name: "Ask me" }).getAttribute("aria-checked")).toBe("true")

    fireEvent.click((await full("autonomy.merge", "")).getByRole("radio", { name: "Go on without asking" }))
    fireEvent.click(within(await screen.findByRole("alertdialog", undefined, SLOW)).getByRole("button", { name: /Make it weaker/ }))
    await waitFor(() => expect(sent(service)).toEqual([["/projects/shop/autonomy", { step: "merge", mode: "auto" }]]), SLOW)
    // It is still as it was: only the factory can say that somebody proved to be a person.
    expect((await full("autonomy.merge", "")).getByRole("radio", { name: "Ask me" }).getAttribute("aria-checked")).toBe("true")
  })

  it("is saved at once when it protects more, without another question", async () => {
    const service = open("", { "/settings": page([item("autonomy.merge", "auto")]), "POST /projects/shop/autonomy": ({ headers }: { headers: Record<string, string> }) => (headers["Daychain-Try"] === "1" ? { ...TRIAL, asks: false } : { key: "autonomy.merge" }) })
    fireEvent.click((await full("autonomy.merge", "Finished work")).getByRole("radio", { name: "Ask me" }))
    await waitFor(() => expect(sent(service)).toHaveLength(1), SLOW)
    expect(screen.queryByRole("alertdialog")).toBeNull()
  })

  it("that cannot be written from here says where it is written, and has no switch that does nothing", async () => {
    open("money")
    const it = await full("limits.slots", "Set in factory.yaml")
    expect(it.queryByRole("textbox")).toBeNull()
    expect(it.getByText("2")).toBeTruthy()
  })

  it("can be written as soon as the factory can: a number is sent once, and not with every step", async () => {
    const service = open("money", { may: [...TODAY, ...LATER], "POST /settings/limits.slots": { says: [], files: [], needsYes: false } })
    const it = await full("limits.slots", "Agents at the same time")
    fireEvent.click(it.getByRole("button", { name: "Higher" }))
    fireEvent.click(it.getByRole("button", { name: "Higher" }))
    expect((it.getByRole("textbox") as HTMLInputElement).value).toBe("4")
    expect(sent(service)).toEqual([])
    fireEvent.click(it.getByRole("button", { name: "Save" }))
    await waitFor(() => expect(sent(service)).toEqual([["/settings/limits.slots", { project: "shop", value: 4 }]]), SLOW)
  })

  it("says what was wrong, and keeps what was typed", async () => {
    open("money", { may: [...TODAY, ...LATER], "POST /settings/limits.slots": refuse(422, "refused", "A level above does not allow more than two.") })
    const it = await full("limits.slots", "Agents at the same time")
    fireEvent.change(it.getByRole("textbox"), { target: { value: "9" } })
    fireEvent.keyDown(it.getByRole("textbox"), { key: "Enter" })
    await waitFor(() => expect(it.getByText(/A level above does not allow/)).toBeTruthy(), SLOW)
    expect((it.getByRole("textbox") as HTMLInputElement).value).toBe("9")
  })

  it("of many is about one of them, and its name chooses another", async () => {
    open("models")
    const it = await full("workers/<worker>/model", "Claude Code, sonnet")
    fireEvent.click(it.getByRole("button", { name: /for Coder/ }))
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "Planner" }))
    await full("workers/<worker>/model", "Claude Code, opus")
  })

  it("shows what was chosen in the app since, with who and when", async () => {
    open("", { "/records": page([{ id: 2, at: Date.now(), by: { kind: "person", id: "ben", name: "Ben", for: null, through: "browser" }, from: "", operation: "autonomy.set", target: "shop", detail: "shop, step: merge, mode: auto", ask: null, ok: true }]) })
    const it = await full("autonomy.merge", "Ben, today")
    expect(it.getByRole("radio", { name: "Go on without asking" }).getAttribute("aria-checked")).toBe("true")
    expect(it.getByRole("button", { name: "Back to Ask me" })).toBeTruthy()
  })
})

describe("what does not come", () => {
  it("is never an empty list", async () => {
    open("money", { "/settings": refuse(500, "broken", "The engine did not answer.") })
    await waitFor(() => expect(screen.getByText("What is set could not be read")).toBeTruthy(), SLOW)
    expect(document.querySelector('[data-setting="limits.slots"]')).toBeNull()
  })

  it("is no fault in the example, which has no factory files", async () => {
    open("money", { "/settings": refuse(409, "not-now", "The example has no factory of its own.") })
    await full("limits.slots", "The factory does not say what it is set to")
    expect(screen.queryByText("What is set could not be read")).toBeNull()
  })

  it("is read again when somebody wants it", async () => {
    const service = open("money", { "/settings": refuse(500, "broken") })
    await waitFor(() => expect(screen.getByText("What is set could not be read")).toBeTruthy(), SLOW)
    service.routes["/settings"] = page(ITEMS)
    fireEvent.click(screen.getAllByRole("button", { name: /Try it now|Try again/ })[0]!)
    await full("limits.slots", "Agents at the same time")
  })
})

describe("quiet hours", () => {
  it("are sent once somebody has left the field", async () => {
    const service = open("alerts", { "/notices/settings": { ...NOTICES, quiet: { from: "22:00", to: "07:00" } }, "POST /notices/settings": NOTICES })
    const it = await full("alerts.quiet", "For you, on all your devices")
    const from = it.getByLabelText("from")
    fireEvent.change(from, { target: { value: "21:30" } })
    expect(sent(service)).toEqual([])
    fireEvent.blur(from)
    await waitFor(() => expect(sent(service)).toEqual([["/notices/settings", { quietFrom: "21:30", quietTo: "07:00" }]]), SLOW)
  })
})
