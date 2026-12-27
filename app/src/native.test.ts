// The page in the desktop app: what it hands over, in which forms, and what it does when the app says something. The app itself
// is a stand-in here; the examples it accepts are in shell/ui/calls.json, which its own tests read too.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { Attention, Me, Workstream } from "@protocol"
import type { DesktopEvent } from "../../shell/ui/calls"
import { ACTIONS } from "./actions"
import { factories, here, proving } from "./here"
import { firstKeys, setKeySet } from "./keys"
import { setLook } from "./look"
import { hear, line, link, menuKey, menusOf, newsOf, nothingKnown, seatOf } from "./native-link"
import { initialState, mergeAttention, setConnection, setLoad, setOpenAttention, setWorkstreams, type AppState } from "./state"
import "./tab-types"
import { setPalette, setQuestion, ui } from "./ui"

const stream = (id: string, more: Partial<Workstream> = {}): Workstream => ({ id, name: `The ${id}`, engine: "fixture", repo: "", branch: "main", state: "running", reason: "", counts: { todo: 1, in_progress: 0, in_review: 0, done: 3, canceled: 0 }, waiting: 0, working: 1, spend: { today: 0, cap: null, total: 0 }, synced: 1, ...more })
const question = (id: string, more: Partial<Attention> = {}): Attention => ({ id, workstream: "w", kind: "question", class: "promise", task: null, title: `Question ${id}`, body: "", options: [], opened: 1, resolved: null, resolvedBy: null, answer: null, ...more })
const fill = (streams: Workstream[], change = (state: AppState) => state, role = "owner") =>
  here.app.set(() => {
    let state = setConnection(setWorkstreams(initialState, streams), "open", 0)
    for (const load of ["me", "workstreams", ...streams.map((ws) => `attention:${ws.id}`)]) state = setLoad(state, load, "ready")
    return change({ ...state, me: { user: { id: "olive", name: "Olive", role } } as Me })
  })

type Sent = { name: string; form: Record<string, unknown> }
let sent: Sent[]
let say: (event: DesktopEvent) => void
let posted: string[]
function app({ main = true, refuse = [] as string[], calls = [] as string[] } = {}) {
  sent = []
  let index = 0
  const outlets: ((message: unknown) => void)[] = []
  say = (message) => outlets.forEach((outlet) => outlet({ index: index++, message }))
  vi.stubGlobal("__TAURI_INTERNALS__", {
    transformCallback: (run: (message: unknown) => void) => outlets.push(run) - 1,
    invoke: async (name: string, form: Record<string, unknown>) => {
      if (refuse.includes(name)) throw "The app does not do this."
      sent.push({ name, form })
      if (name === "desktop_info") return { version: "1", system: "macOS", processor: "arm64", window: { main, zoom: 1, full: false }, choices: { login: "off", menu_bar: true, key: null }, notices: { quiet: null, off: [], sound: false }, updates: false, calls }
      return name === "notice_show" ? "shown" : null
    },
  })
}
const still = () => new Promise((resolve) => setTimeout(resolve, 40))
const of = (name: string) => sent.filter((each) => each.name === name).map((each) => each.form)

let unlink = () => {}
beforeEach(() => {
  setKeySet("mac")
  posted = []
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      posted.push(`${path} ${String(init.body ?? "")}`)
      return Response.json(stream("w", { state: path.endsWith("/pause") ? "paused" : "running" }))
    }
    // A service from before the newer calls. How it is with them: native/alerts.test.ts.
    if (path.startsWith("/api/v1/") && !path.endsWith("/events")) return Response.json({ error: "There is nothing at this address." }, { status: 404 })
    return new Promise<Response>(() => {})
  })
  vi.spyOn(console, "error").mockImplementation(() => {})
  here.login.set((state) => ({ ...state, token: "held" }))
  here.bench.clear()
  fill([stream("w")])
  here.bench.enter("w")
})
afterEach(() => {
  unlink()
  unlink = () => {}
  here.stop()
  here.bench.clear()
  setPalette(false)
  setQuestion(null)
  setKeySet("auto")
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("what the app is told", () => {
  it("is every factory in the form that it takes, with the same number as the rail", () => {
    fill([stream("w", { waiting: 2, working: 3 }), stream("v", { waiting: 1, working: 0 })])
    expect(seatOf(here)).toEqual({ id: "here", name: "This factory", state: "running", waiting: 3, working: 3, here: true, may: "pause" })
    fill([stream("w", { state: "paused", holds: ["person"] } as Partial<Workstream>)])
    expect(seatOf(here)).toMatchObject({ state: "paused", may: "continue" })
    // What the engine lifts by itself has no button, and a viewer has none at all.
    fill([stream("w", { state: "paused", holds: ["limit"] } as Partial<Workstream>)])
    expect(seatOf(here).may).toBeNull()
    fill([stream("w")], undefined, "viewer")
    expect(seatOf(here).may).toBeNull()
    fill([stream("w", { state: "unreachable" })])
    expect(seatOf(here).state).toBe("stuck")
    fill([stream("w")], (state) => setConnection(state, "down", 1))
    expect(seatOf(here)).toMatchObject({ state: "away", may: null })
  })

  it("counts no agents of the example: they are played, and quitting stops none of them", () => {
    fill([stream("demo", { waiting: 2, working: 3 }), stream("w", { working: 1 })])
    expect(seatOf(here)).toMatchObject({ working: 1, waiting: 2 })
    fill([stream("demo", { working: 3 })])
    expect(seatOf(here).working).toBe(0)
  })

  it("is the size of its text, so that the windows of the system are as large", async () => {
    app({ calls: ["text_size"] })
    unlink = await link(1)
    setLook("text", "largest")
    expect(of("text_size")).toEqual([{ times: 1 }, { times: 1.5 }])
    setLook("theme", "dark")
    expect(of("text_size")).toHaveLength(2)
    setLook("text", "normal")
    setLook("theme", "system")
    unlink()
    // An app from before does not have the call.
    app()
    unlink = await link(1)
    expect(of("text_size")).toEqual([])
  })

  it("is names of one clean line, as the app wants them", () => {
    expect(line("  My\u202e factory\n two ", 40)).toBe("My factory two")
    expect(line("x".repeat(60), 40)).toHaveLength(40)
  })

  it("comes in order: the names of the factories before any message about them", async () => {
    app()
    fill([stream("w")], (state) => setOpenAttention(state, "w", [question("q1")]))
    unlink = await link(1)
    await still()
    const names = sent.map((each) => each.name)
    expect(names.indexOf("status_show")).toBeGreaterThan(-1)
    expect(names.indexOf("status_show")).toBeLessThan(names.indexOf("notice_show"))
    expect(of("notice_show")).toEqual([{ id: "q1", factory: "here", kind: "needs_you", text: "Question q1", open: { kind: "question", factory: "here", id: "q1", in: "w" } }])
    expect(names).toContain("menu_show")
    expect(names).toContain("desktop_watch")
  })

  it("is said by the first window only, and the menus by every one", async () => {
    app({ main: false })
    fill([stream("w")], (state) => setOpenAttention(state, "w", [question("q1")]))
    unlink = await link(1)
    await still()
    expect(of("status_show")).toEqual([])
    expect(of("notice_show")).toEqual([])
    expect(of("menu_show")).toHaveLength(1)
  })

  it("is not said twice, and nothing stops when the app refuses one of them", async () => {
    app({ refuse: ["menu_show"] })
    unlink = await link(1)
    await still()
    expect(of("status_show")).toHaveLength(1)
    here.app.set((state) => ({ ...state }))
    await still()
    expect(of("status_show")).toHaveLength(1)
    fill([stream("w", { waiting: 1 })])
    await still()
    expect(of("status_show")).toHaveLength(2)
  })
})

describe("what is news", () => {
  it("is a question that opens, once, and its message goes when somebody answered", () => {
    const known = nothingKnown()
    fill([stream("w")], (state) => setOpenAttention(state, "w", [question("q1"), question("q2", { kind: "engine", title: "The engine asks" })]))
    expect(newsOf(here, known).tell.map(({ id, kind }) => [id, kind])).toEqual([["q1", "needs_you"], ["q2", "stuck"]])
    expect(newsOf(here, known)).toEqual({ tell: [], gone: [] })
    here.app.set((state) => mergeAttention(state, "w", [question("q1", { resolved: 5 })]))
    expect(newsOf(here, known)).toEqual({ tell: [], gone: ["q1"] })
  })

  it("is the last task that is done, and not that all were done before", () => {
    const known = nothingKnown()
    fill([stream("w", { counts: { todo: 0, in_progress: 0, in_review: 0, done: 3, canceled: 0 } })])
    expect(newsOf(here, known).tell).toEqual([])
    fill([stream("w")])
    newsOf(here, known)
    fill([stream("w", { counts: { todo: 0, in_progress: 0, in_review: 0, done: 4, canceled: 0 } })])
    expect(newsOf(here, known).tell).toMatchObject([{ kind: "finished", text: "Every task in The w is done." }])
  })

  it("is an engine that stands still, once a day however often it comes and goes", () => {
    const known = nothingKnown()
    const down = () => fill([stream("w", { state: "unreachable", reason: "No answer." })])
    down()
    const [first] = newsOf(here, known, "2026-01-02").tell
    expect(first).toMatchObject({ kind: "stuck", text: "The w: No answer." })
    fill([stream("w")])
    expect(newsOf(here, known, "2026-01-02").gone).toEqual([first!.id])
    down()
    expect(newsOf(here, known, "2026-01-02").tell[0]!.id).toBe(first!.id)
  })

  it("opens the factory when an id has signs that the app does not take", () => {
    fill([stream("w")], (state) => setOpenAttention(state, "w", [question("q 1/x")]))
    const [one] = newsOf(here, nothingKnown()).tell
    expect(one!.id).toMatch(/^[A-Za-z0-9._:@~+-]+$/)
    expect(one!.open).toEqual({ kind: "factory", factory: "here" })
  })
})

describe("the menus", () => {
  it("are made of the list of actions, each at most once, with keys that the app takes", () => {
    const menus = menusOf()
    const all = menus.flatMap(({ items }) => items).filter((item): item is { id: string; title: string; key?: string; off?: boolean } => "id" in item)
    expect(all.length).toBeGreaterThan(40)
    expect(new Set(all.map((each) => each.id)).size).toBe(all.length)
    for (const { id } of all) expect(ACTIONS.some((each) => each.id === id), id).toBe(true)
    const keys = all.flatMap(({ key }) => (key ? [key] : []))
    expect(new Set(keys).size).toBe(keys.length)
    // What every Mac app has already stays with it.
    for (const taken of ["mod+c", "mod+v", "mod+q", "shift+mod+w"]) expect(keys).not.toContain(taken)
    expect(keys).toEqual(expect.arrayContaining(["mod+k", "mod+n", "mod+t", "mod+w", "mod+f", "mod+,"]))
  })

  it("have every key, but for those of a view, of nine things, and of every Mac app", () => {
    const keys = new Map(menusOf().flatMap(({ items }) => items.flatMap((item) => ("id" in item ? [[item.id, item.key]] : []))))
    const without = ACTIONS.filter((action) => action.run && !action.keys && keys.get(action.id)).map(({ id }) => id)
    // Find in the window: in a browser the browser does it.
    expect(without).toEqual(["page.find"])
    const missing = ACTIONS.filter((action) => action.run && firstKeys(action, true).some((key) => !key.endsWith("#")) && !keys.get(action.id)).map(({ id }) => id)
    expect(missing).toEqual([])
  })

  it("are the ones that the tests of the app try, too", async () => {
    // shell/src-tauri reads this file and checks that the app takes all of it. After a change of the actions: vitest -u.
    await expect(`${JSON.stringify(menusOf(), null, 1)}\n`).toMatchFileSnapshot("../../shell/ui/menus.json")
  })

  it("write a key as the app reads it, or none", () => {
    expect(menuKey("Alt+Shift+Mod+Left")).toBe("alt+shift+mod+left")
    expect(menuKey("Mod+Shift+A")).toBe("shift+mod+a")
    expect(menuKey("Shift+F6")).toBe("shift+f6")
    for (const none of ["?", "F", "F13", "Mod+#", "Mod+C", "Mod+PageDown", "Shift+K"]) expect(menuKey(none), none).toBeUndefined()
  })

  it("switch off what cannot be done now, and everything behind a dialog", () => {
    const entry = (id: string) => menusOf().flatMap(({ items }) => items).find((item) => "id" in item && item.id === id) as { off?: boolean }
    expect(entry("tab.reopen").off).toBe(true)
    expect(entry("tab.new").off).toBeUndefined()
    setPalette(true)
    expect(entry("tab.new").off).toBe(true)
    expect(entry("box.open").off).toBeUndefined()
  })
})

describe("what the app says", () => {
  it("whether the window has a screen of its own, so the room for its buttons is given back", async () => {
    hear({ event: "full", on: true })
    expect(document.documentElement.hasAttribute("data-full")).toBe(true)
    hear({ event: "full", on: false })
    expect(document.documentElement.hasAttribute("data-full")).toBe(false)
  })

  it("opens the thing, and presses nothing", () => {
    hear({ event: "open", item: { kind: "question", factory: "here", id: "q1", in: "w" }, from: "link" })
    expect(here.bench.activePane().tabs.find((tab) => tab.uid === here.bench.activePane().active)?.id).toBe("home")
    expect(ui.get().pointed).toEqual({ factory: "here", in: "w", id: "q1" })
    hear({ event: "open", item: { kind: "task", factory: "here", id: "T9", in: "w" }, from: "notice" })
    expect(here.bench.activePane().tabs.some((tab) => tab.id === "goal-task:T9")).toBe(true)
    hear({ event: "open", item: { kind: "task", factory: "elsewhere", id: "T1", in: "w" }, from: "link" })
    expect(ui.get().said.text).toContain("not connected")
    expect(posted).toEqual([])
  })

  it("does what stands in the menu, and nothing behind a dialog", () => {
    hear({ event: "menu", id: "app.keys" })
    expect(ui.get().keys).toBe(true)
    const before = here.bench.activePane().tabs.length
    hear({ event: "menu", id: "tab.new" })
    expect(here.bench.activePane().tabs).toHaveLength(before)
  })

  it("pauses at once when asked in the menu bar, and shows what held it before it goes on", async () => {
    hear({ event: "factory", factory: "here", do: "pause" })
    await still()
    expect(posted).toEqual(["/api/workstreams/w/pause {}"])
    fill([stream("w", { state: "paused", holds: ["person", "limit"] } as Partial<Workstream>)])
    hear({ event: "factory", factory: "here", do: "continue" })
    await still()
    expect(posted).toHaveLength(1)
    expect(ui.get().question?.text).toContain("a person paused it")
    ui.get().question!.run()
    await still()
    expect(posted[1]).toBe('/api/workstreams/w/continue {"lifts":["person"]}')
  })

  it("asks for everything again after a sleep", () => {
    const again = vi.spyOn(factories.get()[0]!, "tryAgain")
    hear({ event: "woke", slept: 3600 })
    expect(again).toHaveBeenCalledTimes(1)
  })

  it("arrives in the order it was said", async () => {
    app()
    unlink = await link(1)
    say({ event: "menu", id: "app.keys" })
    expect(ui.get().keys).toBe(true)
  })
})

describe("the way to the service", () => {
  const good = async () => new Response("{}")

  it("is proven before the first call and after each break, and not for every call", async () => {
    let asked = 0
    const door = vi.fn(good)
    const way = proving(door, async () => (asked++, true))
    await way("/api/me")
    await way("/api/workstreams")
    expect(asked).toBe(1)
    door.mockRejectedValueOnce(new TypeError("refused"))
    await expect(way("/api/me")).rejects.toThrow()
    await way("/api/me")
    expect(asked).toBe(2)
    way.lost!()
    await way("/api/me")
    expect(asked).toBe(3)
  })

  it("sends nothing to a program that cannot prove itself, and asks again with the next call", async () => {
    let known = false
    const door = vi.fn(good)
    const way = proving(door, async () => known)
    await expect(way("/api/me", { headers: { Authorization: "Bearer secret" } })).rejects.toThrow("Something else answers")
    expect(door).not.toHaveBeenCalled()
    known = true
    await way("/api/me")
    expect(door).toHaveBeenCalledTimes(1)
  })

  it("does not take a call that was taken back for a break", async () => {
    let asked = 0
    const stop = new AbortController()
    const way = proving(async () => { throw new DOMException("aborted", "AbortError") }, async () => (asked++, true))
    stop.abort()
    await expect(way("/api/me", { signal: stop.signal })).rejects.toThrow()
    await expect(way("/api/me", { signal: stop.signal })).rejects.toThrow()
    expect(asked).toBe(1)
  })
})
