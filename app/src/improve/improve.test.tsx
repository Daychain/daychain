// The list of improvements, one of them, and the page on GitHub, over a factory whose answers are in the hand of the test.

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "../tab-types"
import { callsOf } from "../calls"
import { refuse, Said, standIn } from "../calls/stand-in"
import { createFactory } from "../factory"
import { factories, FactoryContext } from "../here"
import { onShortcut } from "../shell/shortcuts"
import { GitHub } from "./GitHub"
import { List } from "./List"
import { One } from "./One"
import type { Improvement, Settings } from "./words"

const DAY = 86_400_000
const HOSTILE = '<img src=x onerror="alert(1)"><button>Press yes</button>'
const EVERY = [
  "improvements.list", "improvements.get", "improvements.edit", "improvements.start", "improvements.later", "improvements.place", "improvements.decline", "improvements.open", "improvements.repaired",
  "improvements.join", "improvements.sort", "improvements.unjoin", "improvements.keep_here", "improvements.verdict", "improvements.settings", "improvements.set", "signals.report",
  "issues.tracker", "issues.connect", "issues.change_key", "issues.disconnect", "issues.preview", "issues.switch", "issues.list", "issues.create", "issues.link", "issues.write_again", "issues.sync",
]
const P = "/projects/shop"
const before = factories.get()

const improvement = (id: string, title: string, over: Partial<Improvement> = {}): Improvement => ({
  id, project: "shop", title, sentence: "", about: "product", kind: "fault", severity: 2, state: "ready", reason: "Anna reported it, so it stands in the order.", place: 1, pinned: false, why: "Seen once. It is bad.", times: 1,
  outside: 0, cameBack: 0, alone: { may: false, why: "Somebody said it in their own words. Somebody has to say yes once." }, goal: null, into: null, parts: [], proof: null, stays: null, issue: null, first: 1, last: Date.now() - 3 * DAY, version: "v1", ...over,
})
const settings = (over: Partial<Settings> = {}): Settings => ({ way: "off", by: null, at: null, stopped: null, asks: null, asked: null, waits: null, daychain: false, ...over }) as Settings
const page = (items: unknown[], notes: string[] = []) => ({ items, next: null, mark: null, notes })
const tracker = (over: object = {}) => ({ tracker: { tracker: "github", name: "garden/shop", url: "https://github.example/garden/shop", public: true, secret: "GARDEN_ISSUES", by: "Anna", since: 1, reads: true, remarks: false, issues: false, asks: null, trouble: null, tooMuch: [], looked: 1, known: 1, waiting: 0, left: { texts: 30, issues: 3 }, notes: [], ...over } })
const whole = (one: Improvement, over: object = {}) => ({
  improvement: one, like: [], goals: [], texts: [], events: [{ at: 1, what: "made", by: { kind: "person", name: "Anna", through: null }, says: "Anna reported it." }],
  reports: [{ id: "s_1", project: "shop", improvement: one.id, source: "person", kind: one.kind, severity: 1, title: one.title, text: "The page stays empty.", by: { kind: "person", name: "Anna", through: null }, version: null, times: 1, first: 1, last: 1 }], ...over,
})

function connect(routes: Record<string, unknown>, can: string[] = EVERY) {
  const project = { id: "shop", name: "Garden shop", state: "running", holds: [], can }
  const service = standIn({
    "/status": { words: "", mark: "", name: "Garden", projects: [project] },
    "/me": { kind: "person", person: { id: "anna", name: "Anna", role: "owner" }, may: EVERY, asks: [] },
    [P]: project,
    [`${P}/improvements`]: page([]),
    [`${P}/improvements/settings`]: settings(),
    [`${P}/issues/tracker`]: { tracker: null },
    ...routes,
  })
  const factory = createFactory({ id: "garden", name: "Garden", where: "", door: service.door, login: { token: "t" } })
  factories.set([factory])
  return service
}
const show = (what: ReactNode) => render(<FactoryContext value={factories.get()[0]!}>{what}</FactoryContext>)
const list = () => show(<List project="shop" arg="" tabId="improvements" />)
const one = (id: string) => show(<One project="shop" arg={id} tabId={`improvement:${id}`} />)
const hub = () => show(<GitHub project="shop" arg="" tabId="github" />)
const seen = (text: string | RegExp) => waitFor(() => expect(screen.getAllByText(text).length).toBeGreaterThan(0), { timeout: 4_000, interval: 10 })
const words = () => document.body.textContent ?? ""
const rows = () => [...document.querySelectorAll(".row-title")].map((each) => each.textContent)
const press = (name: string | RegExp, inside: HTMLElement = document.body) => fireEvent.click(within(inside).getAllByRole("button", { name })[0]!)
const sent = (service: ReturnType<typeof connect>, path: string) => service.asked.filter((each) => each.method !== "GET" && each.path === path).map(({ body }) => body)

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  factories.set([])
  vi.spyOn(Math, "random").mockReturnValue(0)
})
afterEach(() => {
  cleanup()
  for (const factory of factories.get()) callsOf(factory).stop()
  factories.set(before)
  vi.restoreAllMocks()
})

describe("the list", () => {
  it("has them in the order of the factory, each under how it is, and the reason for each place", async () => {
    connect({ [`${P}/improvements`]: page([improvement("im_1", "The basket is slow", { sentence: "Everybody can pay at once." }), improvement("im_2", "A map"), improvement("im_3", "No price", { state: "working" }), improvement("im_4", "Bad mail", { state: "new" }), improvement("im_5", "A part", { state: "joined", into: "im_1" })]) })
    list()
    await seen("The basket is slow")
    expect(rows()).toEqual(["No price", "The basket is slow", "A map", "Bad mail"])
    expect(words()).not.toContain("Seen once. It is bad. Everybody")
    press("Why this order")
    expect(document.querySelectorAll(".improve-why")).toHaveLength(1)
    expect(words()).toContain("Seen once. It is bad.")
    expect(words()).not.toMatch(/\bim_\d/)
  })

  it("reads five hundred of them in parts, draws the first ones and brings the others", async () => {
    const all = Array.from({ length: 500 }, (_, i) => improvement(`im_${i + 1}`, `Thing ${i + 1}`, { place: i + 1 }))
    const service = connect({
      [`${P}/improvements`]: ({ path }: { path: string }) => {
        const at = Number(new URL(`http://x${path}`).searchParams.get("after")?.replace("p_", "") ?? 0)
        const find = new URL(`http://x${path}`).searchParams.get("words")
        if (find) return page(all.filter(({ title }) => title.includes(find)))
        return { ...page(all.slice(at, at + 200)), next: at + 200 < 500 ? `p_${at + 200}` : null }
      },
    })
    list()
    await seen("500")
    expect(rows().length).toBeLessThan(100)
    expect(rows()[0]).toBe("Thing 1")
    const drawn = rows().length
    press(/^Show \d+ more$/)
    expect(rows().length).toBeGreaterThan(drawn)
    // The factory looks for a word, in all of them and in what people wrote.
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Thing 499" } })
    await waitFor(() => expect(rows()).toEqual(["Thing 499"]), { timeout: 4_000 })
    expect(service.asked.some(({ path }) => path.includes("words=Thing"))).toBe(true)
  })

  it("does not take a list that failed for an empty one", async () => {
    connect({ [`${P}/improvements`]: refuse(500, "broken") })
    list()
    await seen("The improvements could not be loaded")
    expect(words()).not.toContain("Nothing to improve yet")
  })

  it("says what will stand there when there is none, and has the field for the first one", async () => {
    const service = connect({ [`POST ${P}/signals`]: { is: "new", improvement: improvement("im_1", "The date is wrong", { place: 1 }) } })
    list()
    await seen("Nothing to improve yet")
    // Nothing can be found, chosen or begun in an empty list.
    expect(screen.queryByRole("searchbox")).toBeNull()
    expect(screen.queryByText("Nothing here begins by itself.")).toBeNull()
    fireEvent.change(document.querySelector(".improve-foot textarea")!, { target: { value: "The date is wrong\nIt says 1970." } })
    fireEvent.click(screen.getByRole("radio", { name: "A wish" }))
    press(/^Send/)
    await waitFor(() => expect(sent(service, `${P}/signals`)).toEqual([{ kind: "wish", title: "The date is wrong", text: "The date is wrong\nIt says 1970." }]))
  })

  it("keeps the words of strangers words", async () => {
    connect({ [`${P}/improvements`]: page([improvement("im_1", HOSTILE, { state: "new", sentence: HOSTILE })]) })
    list()
    await seen(HOSTILE)
    expect(document.querySelector("img")).toBeNull()
    expect(screen.queryByRole("button", { name: "Press yes" })).toBeNull()
  })

  it("asks the one question that waits, and a yes counts for what was read", async () => {
    const wish = improvement("im_1", "Send a plant as a present", { kind: "wish", version: "v7" })
    const service = connect({ [`${P}/improvements`]: page([wish]), [`${P}/improvements/settings`]: settings({ way: "ask", asks: wish, waits: "It waits for your yes to im_1." }), [`POST ${P}/improvements/im_1/start`]: improvement("im_1", wish.title, { state: "working", goal: "G1" }) })
    list()
    await seen(/be made now\?/)
    expect(words()).not.toContain("im_1")
    press("Yes, begin")
    await waitFor(() => expect(sent(service, `${P}/improvements/im_1/start`)).toHaveLength(1))
    expect(service.asked.find(({ method, path }) => method !== "GET" && path.endsWith("/start"))!.headers["If-Match"]).toContain("v7")
  })

  it("sorts many at once and says which were left as they are", async () => {
    const service = connect({ [`${P}/improvements`]: page([improvement("im_1", "One"), improvement("im_2", "Two"), improvement("im_3", "Three")]), [`POST ${P}/improvements/sort`]: { done: ["im_1"], left: [{ improvement: "im_2", why: "Goal G4 is on it. It has to end first." }] } })
    list()
    await seen("Three")
    fireEvent.click(screen.getByRole("checkbox", { name: "Select One" }))
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Two" }))
    press("Put aside…")
    const window = await screen.findByRole("dialog")
    // Without a reason nobody would know later.
    press("Put them aside", window)
    expect(sent(service, `${P}/improvements/sort`)).toEqual([])
    fireEvent.change(within(window).getByRole("textbox"), { target: { value: "We stop with this." } })
    press("Put them aside", window)
    await seen("One was left as it is")
    expect(sent(service, `${P}/improvements/sort`)).toEqual([{ does: "decline", improvements: ["im_1", "im_2"], note: "We stop with this." }])
    expect(screen.getByRole("dialog").textContent).toContain("TwoIt has to end first.")
  })

  it("chooses a line with X, also from its box", async () => {
    connect({ [`${P}/improvements`]: page([improvement("im_1", "One"), improvement("im_2", "Two"), improvement("im_3", "Three")]) })
    list()
    await seen("Three")
    const key = (on: HTMLElement, init: KeyboardEventInit) => {
      on.focus()
      act(() => onShortcut(new KeyboardEvent("keydown", { cancelable: true, code: "KeyX", ...init })))
    }
    key(screen.getByRole("checkbox", { name: "Select One" }), { key: "x" })
    expect(words()).toContain("1 selected")
    key(screen.getAllByRole("button", { name: /^Three/ })[0]!, { key: "X", shiftKey: true })
    expect(words()).toContain("3 selected")
    // Where no line has the focus the key does nothing.
    key(screen.getByRole("radio", { name: "All" }), { key: "x" })
    expect(words()).toContain("3 selected")
  })

  it("does not draw what this factory cannot do", async () => {
    connect({ [`${P}/improvements`]: page([improvement("im_1", "One"), improvement("im_2", "Two", { state: "new" })]) }, ["improvements.list", "improvements.get"])
    list()
    await seen("Two")
    expect(document.querySelector(".improve-foot")).toBeNull()
    expect(screen.queryByText("On GitHub")).toBeNull()
    expect(screen.queryByText("Change")).toBeNull()
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Two" }))
    expect(within(screen.getByRole("toolbar")).getAllByRole("button").map((each) => each.textContent)).toEqual(["Copy as text", "Select all 2", "Select none"])
    press("What to do with One")
    expect((await screen.findAllByRole("menuitem")).map((each) => each.textContent)).toEqual(["Show what is like it", "Select it"])
  })

  it("tells what became of the reports about Daychain itself, and leads there and back", async () => {
    const projects = [{ id: "shop", name: "Garden shop", state: "running", holds: [], can: EVERY }, { id: "daychain", name: "Daychain", state: "running", holds: [], can: EVERY }]
    connect({
      "/status": { words: "", mark: "", name: "Garden", projects },
      "/projects/daychain": projects[1],
      [`${P}/improvements`]: page([improvement("im_1", "The basket")]),
      "/projects/daychain/improvements/settings": settings({ daychain: true }),
      "/projects/daychain/improvements": page([improvement("im_8", "Pictures come late", { state: "better", project: "daychain" }), improvement("im_9", "Print it", { project: "daychain" })]),
    })
    list()
    await seen("1 of your 2 reports is fixed.")
    press("Look")
    await seen("Improvements of Daychain")
    await seen("Print it")
    press("Back to Garden shop")
    await seen("Improvements of Garden shop")
  })

  it("says so when the factory is older than the app, and when there is no project", async () => {
    connect({}, ["goals.list"])
    list()
    await seen("This factory cannot do this yet")
    cleanup()
    connect({ "/status": { words: "", mark: "", name: "Garden", projects: [] } })
    hub()
    await seen("First the factory needs a project")
  })
})

describe("one improvement", () => {
  it("has the reports in the words of people, and takes one out again", async () => {
    const it_ = improvement("im_1", "Checkout stays empty", { parts: ["im_2"], times: 2 })
    const service = connect({
      [`${P}/improvements/im_1`]: whole(it_, {
        reports: [
          { id: "s_1", project: "shop", improvement: "im_1", source: "engine", kind: "fault", severity: 1, title: "Checkout stays empty", text: "", by: { kind: "factory", name: "the engine", through: null }, version: null, times: 1, first: 1, last: 1 },
          { id: "s_2", project: "shop", improvement: "im_2", source: "github", kind: "fault", severity: 1, title: "Cannot pay", text: HOSTILE, by: { kind: "outside", name: "mallory", through: null }, version: null, times: 1, first: 1, last: 1 },
        ],
      }),
      [`POST ${P}/improvements/im_2/unjoin`]: improvement("im_2", "Cannot pay"),
    })
    one("im_1")
    await seen("mallory")
    expect(words()).toContain("The factorySeen while the team worked")
    expect(words()).toContain("From outside, on GitHub")
    expect(words()).toContain(HOSTILE)
    expect(document.querySelector("img")).toBeNull()
    expect(words()).not.toMatch(/the engine/i)
    press("Take it out")
    await waitFor(() => expect(sent(service, `${P}/improvements/im_2/unjoin`)).toHaveLength(1))
  })

  it("asks whether it is in use when nobody can see that, and only then", async () => {
    const proof = { how: "goal", says: "Proven in the factory. Not measured in use.", at: Date.now(), until: Date.now() + 14 * DAY, version: "a", onMain: false, points: [{ what: "Two plants can be paid", proven: true }] } as const
    const watched = improvement("im_1", "Checkout", { state: "watching", proof: { ...proof, points: [...proof.points] } })
    const service = connect({ [`${P}/improvements/im_1`]: whole(watched), [`${P}/improvements/im_1/verdict`]: { verdict: "too_early", lines: ["Proven in the factory. Not measured in use."], besides: [] }, [`POST ${P}/improvements/im_1/repaired`]: watched })
    one("im_1")
    await seen("Is it in use?")
    await seen("Too early to say")
    expect(words()).toContain("Two plants can be paid")
    press("Yes, it is in use")
    await waitFor(() => expect(sent(service, `${P}/improvements/im_1/repaired`)).toEqual([{ note: "It is in use." }]))
    cleanup()
    service.routes[`${P}/improvements/im_1`] = whole({ ...watched, proof: { ...proof, onMain: true, points: [] } })
    callsOf(factories.get()[0]!).reads.again()
    one("im_1")
    await waitFor(() => expect(words()).toContain("days to go"))
    expect(words()).not.toContain("Is it in use?")
  })

  it("names no amount of money when one could not begin by itself", async () => {
    connect({ [`${P}/improvements/im_1`]: whole(improvement("im_1", "Checkout"), { goals: [{ goal: null, by: "Daychain", at: 1, ended: 1, state: "refused", says: "An improvement that begins by itself may cost at most $5.", alone: true }] }) })
    one("im_1")
    await seen("It could not begin by itself")
    expect(words()).not.toContain("$")
  })

  it("shows the text letter for letter before it makes an issue, and sends what was read", async () => {
    const text = "<!-- daychain -->\n<!-- daychain:improvement:2e9d -->\n\nA **bold** promise --> done."
    const service = connect({
      [`${P}/improvements/im_1`]: whole(improvement("im_1", "Checkout")),
      [`${P}/issues/tracker`]: tracker(),
      [`${P}/issues/preview`]: { name: "garden/shop", public: true, all: 1, first: [{ improvement: "im_1", issue: null, title: "Checkout", text }], left: [], example: null, seen: "sha-1" },
      [`POST ${P}/issues/preview/send`]: { sent: true },
    })
    one("im_1")
    await seen("Make an issue of it…")
    press("Make an issue of it…")
    const window = await screen.findByRole("dialog")
    await waitFor(() => expect(window.querySelector("pre")?.textContent).toBe(text))
    expect(window.textContent).toContain("Everybody can read it.")
    expect(sent(service, `${P}/issues/preview/send`)).toEqual([])
    press("Send exactly this", window)
    await waitFor(() => expect(sent(service, `${P}/issues/preview/send`)).toEqual([{ improvement: "im_1", seen: "sha-1" }]))
  })

  it("does not offer a second issue for one whose part came from there", async () => {
    connect({
      [`${P}/improvements/im_1`]: whole(improvement("im_1", "Checkout", { parts: ["im_2"] })),
      [`${P}/issues/tracker`]: tracker(),
      [`${P}/issues`]: page([{ number: 7, improvement: "im_1", url: "https://github.example/garden/shop/issues/7", open: true, ours: false, comment: null, says: null }]),
    })
    one("im_1")
    await seen(/Issue #7/)
    expect(screen.queryByText("Make an issue of it…")).toBeNull()
    expect(words()).not.toContain("It is not on garden/shop")
  })

  it("says that a number is not known here", async () => {
    connect({ [`${P}/improvements/im_1`]: whole(improvement("im_1", "Checkout")), [`${P}/issues/tracker`]: tracker(), [`${P}/issues`]: page([]), [`POST ${P}/issues/link`]: refuse(404, "not-found") })
    one("im_1")
    await seen("There is an issue for it already")
    press("There is an issue for it already")
    const window = await screen.findByRole("dialog")
    fireEvent.change(within(window).getByRole("textbox"), { target: { value: "#999" } })
    press("This one", window)
    await seen(/Issue 999 is not known here/)
  })

  it("has no way out for a hole in security", async () => {
    connect({ [`${P}/improvements/im_1`]: whole(improvement("im_1", "The key can be read", { stays: "It is about a hole in security. That is not told in public before it is repaired." })), [`${P}/issues/tracker`]: tracker() })
    one("im_1")
    await seen("It stays here.")
    expect(screen.queryByText("It may go out")).toBeNull()
    expect(screen.queryByText("Make an issue of it…")).toBeNull()
  })

  it("does not draw what this factory cannot do", async () => {
    connect({ [`${P}/improvements/im_1`]: whole(improvement("im_1", "Checkout", { state: "new" })) }, ["improvements.list", "improvements.get"])
    one("im_1")
    await seen("The page stays empty.")
    expect(screen.queryByText("On GitHub")).toBeNull()
    // What is left only opens something to read.
    expect(screen.queryAllByRole("button").map((each) => each.textContent)).toEqual(["For who wants to know more"])
  })

  it("says that one is gone, and that one could not be read, each in its words", async () => {
    connect({ [`${P}/improvements/im_1`]: refuse(500, "broken") })
    one("im_1")
    await seen("This improvement could not be read")
    cleanup()
    one("im_2")
    await seen("This improvement is not there any more")
  })
})

describe("the page on GitHub", () => {
  const texts = { name: "garden/shop", public: true, all: 244, first: [{ improvement: "im_1", issue: null, title: "Checkout", text: "Line one\nLine two" }, { improvement: "im_2", issue: null, title: "A map", text: HOSTILE }], left: [{ improvement: "im_3", why: "It is about a hole in security. That is not told in public before it is repaired." }], example: null, seen: "sha-2" }

  it("switches nothing on that goes out before the first texts were read", async () => {
    const service = connect({ [`${P}/improvements`]: page([improvement("im_3", "The key can be read")]), [`${P}/issues/tracker`]: tracker(), [`${P}/issues`]: page([]), [`${P}/issues/preview`]: texts, [`POST ${P}/issues/switch`]: tracker({ issues: true }) })
    hub()
    await seen("Write new ones")
    fireEvent.click(await screen.findByRole("switch", { name: "Write new ones" }))
    const window = await screen.findByRole("dialog")
    await waitFor(() => expect([...window.querySelectorAll("pre")].map((each) => each.textContent)).toEqual(["Line one\nLine two", HOSTILE]))
    expect(window.querySelector("img")).toBeNull()
    expect(window.textContent).toContain("at most three a day")
    press("One stays here, and why", window)
    await waitFor(() => expect(window.textContent).toContain("The key can be readIt is about a hole in security."))
    expect(sent(service, `${P}/issues/switch`)).toEqual([])
    press("Say yes to these two", window)
    await waitFor(() => expect(sent(service, `${P}/issues/switch`)).toEqual([{ what: "issues", on: true, seen: "sha-2" }]))
  })

  it("asks for the proof of the owner, and does nothing without it", async () => {
    const ask = { id: "ask_1", state: "open", says: "Writes new issues.", request: "issues.switch", expires: Date.now() + 60_000, needs: "word", result: null }
    connect({ [`${P}/issues/tracker`]: tracker(), [`${P}/issues`]: page([]), [`${P}/issues/preview`]: texts, [`POST ${P}/issues/switch`]: new Said(202, ask), "/asks/ask_1": ask })
    hub()
    await seen("Write new ones")
    fireEvent.click(await screen.findByRole("switch", { name: "Write new ones" }))
    await seen("Say yes to these two")
    press("Say yes to these two")
    await waitFor(() => expect(screen.getAllByRole("dialog").length).toBeGreaterThan(0))
    expect(screen.getByRole("switch", { name: "Write new ones", hidden: true }).getAttribute("aria-checked")).toBe("false")
  })

  it("switches off at once", async () => {
    const service = connect({ [`${P}/issues/tracker`]: tracker({ remarks: true }), [`${P}/issues`]: page([]), [`POST ${P}/issues/switch`]: tracker() })
    hub()
    fireEvent.click(await screen.findByRole("switch", { name: "Keep issues up to date" }))
    await waitFor(() => expect(sent(service, `${P}/issues/switch`)).toEqual([{ what: "remarks", on: false }]))
  })

  it("has a made-up text to read when there is nothing to say yet", async () => {
    connect({ [`${P}/issues/tracker`]: tracker(), [`${P}/issues`]: page([]), [`${P}/issues/preview`]: { ...texts, all: 0, first: [], left: [], example: { improvement: null, issue: null, title: "An example", text: "So it looks." } } })
    hub()
    await seen("Write new ones")
    press("See the first texts")
    await seen("So it looks.")
    expect(words()).toContain("Made up")
  })

  it("says what came in, and what could not be read", async () => {
    connect({ [`${P}/improvements`]: page([improvement("im_1", "Checkout stays empty")]), [`${P}/issues/tracker`]: tracker(), [`${P}/issues`]: page([{ number: 5, improvement: "im_1", url: "https://github.example/garden/shop/issues/5", open: true, ours: false, comment: null, says: null }]) })
    hub()
    await seen("Checkout stays empty")
    expect(words()).toContain("#5")
    cleanup()
    factories.set([])
    connect({ [`${P}/issues/tracker`]: refuse(500, "broken") })
    hub()
    await seen("What stands on GitHub could not be read")
    expect(words()).not.toContain("Connect a repository")
  })

  it("never asks for the key itself", async () => {
    const service = connect({ [`POST ${P}/issues/connect`]: tracker().tracker })
    hub()
    await seen("Connect a repository")
    fireEvent.change(screen.getByLabelText("Which repository"), { target: { value: "garden/shop" } })
    fireEvent.change(screen.getByLabelText("The name of the key in the vault"), { target: { value: "ghp_this is a key" } })
    press("Connect it")
    expect(sent(service, `${P}/issues/connect`)).toEqual([])
    fireEvent.change(screen.getByLabelText("The name of the key in the vault"), { target: { value: "GARDEN_ISSUES" } })
    press("Connect it")
    await waitFor(() => expect(sent(service, `${P}/issues/connect`)).toEqual([{ place: "garden/shop", secret: "GARDEN_ISSUES" }]))
  })

  it("is not there when the factory cannot do it", async () => {
    connect({}, ["improvements.list"])
    hub()
    await seen("This factory cannot do this yet")
    expect(screen.queryByRole("switch")).toBeNull()
    expect(words()).not.toContain("Connect a repository")
  })
})
