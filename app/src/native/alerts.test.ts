// What calls a person, and what does not: from the list that the factory keeps for them, together with what waits at Home.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { Question } from "../ask/classes"
import { allTabs } from "../bench/tree"
import { callsOf } from "../calls"
import { routesOf, standIn, until, wait } from "../calls/stand-in"
import { createFactory, type Factory } from "../factory"
import { factories } from "../here"
import { waitingThings } from "../waiting"
import "../tab-types"
import { alertsOf, quietFor, sinceLast, watchAlerts } from "./alerts"
import { allowed, callFromBrowser, follow, messageOf } from "./browser"
import { keepTitle, titleOf } from "./number"
import { show } from "./show"
import { ui } from "../ui"

const NOW = Date.now()
const list = (items: unknown[] = []) => ({ items, next: null, mark: null })
const note = (n: number, kind: string, about: string, more = {}) => ({ id: `n_${n}`, project: "shop", about: { kind, id: about }, says: `Notice ${n}`, at: NOW - 1_000 * (100 - n), read: false, ...more })
const rules = (more = {}) => ({ ways: ["app", "browser"].map((way) => ({ way, on: true, to: null })), about: ["question", "goal-done", "trouble", "limit"], quiet: null, ...more })
const question = (id: string, project = "shop") => ({ id, project, title: `Question ${id}`, opened: 1, kind: "question", needs: "member", class: "promise" }) as unknown as Question

let there: ReturnType<typeof standIn>
let factory: Factory
let stops: (() => void)[] = []
const first = factories.get()
/** What Home shows. */
const waits = (...ids: string[]) => waitingThings.set({ things: ids.map((id) => ({ kind: "question", key: `f/question/shop/${id}`, factory, place: "", since: 1, question: question(id) })), unknown: [] })
const ids = (way: "app" | "browser" = "app") => {
  const now = alertsOf(factory, way)
  return typeof now === "string" ? now : now.map(({ kind, says, to }) => [kind, says, to?.id])
}

beforeEach(() => {
  there = standIn({ ...routesOf({ shop: { name: "Shop" } }), "/notices": list(), "/notices/settings": rules(), "/about": { zone: "UTC", name: "Shop", version: "1", key: null, addresses: [] } })
  factory = createFactory({ id: "f", name: "This factory", where: "", door: there.door, login: { token: "t" } })
  factories.set([factory])
  ui.set((state) => ({ ...state, factory: "f" }))
  waits()
})
afterEach(() => {
  for (const stop of stops.splice(0)) stop()
  callsOf(factory).stop()
  factories.set(first)
  waitingThings.set({ things: [], unknown: [] })
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})
const watched = async (changed = () => {}) => {
  stops.push(watchAlerts(factory, changed))
  await until(() => alertsOf(factory, "app") !== "unknown" || there.times("/notices/settings") > 0)
  await wait(30)
}

describe("what somebody is told", () => {
  it("is what waits, what is finished and what is stuck, the oldest first", async () => {
    there.routes["/notices"] = list([note(5, "goal", "G2"), note(4, "summary", "summary"), note(3, "trouble", "t_1"), note(2, "question", "Q8"), note(1, "question", "shop:q:Q7:1")])
    there.routes["/trouble"] = list([{ id: "t_1" }])
    waits("Q7", "Q8")
    await watched()
    expect(ids()).toEqual([["needs_you", "Notice 1", "Q7"], ["needs_you", "Notice 2", "Q8"], ["stuck", "Notice 3", undefined], ["finished", "Notice 5", "G2"]])
  })

  it("is nothing that is over: answered here, put right, or finished two days ago", async () => {
    there.routes["/notices"] = list([note(4, "goal", "G2", { at: NOW - 2 * 86_400_000 }), note(3, "trouble", "t_1"), note(2, "question", "Q8"), note(1, "question", "Q7", { at: NOW - 9 * 86_400_000 })])
    waits("Q7")
    await watched()
    // What waits does so however old it is.
    expect(ids()).toEqual([["needs_you", "Notice 1", "Q7"]])
    // As long as it is not known what waits, the list of the factory counts.
    waitingThings.set({ things: [], unknown: [{ factory, why: null }] })
    expect(ids()).toEqual([["needs_you", "Notice 1", "Q7"], ["needs_you", "Notice 2", "Q8"]])
  })

  // The project of an engine that does not run, and the example, are read from the store. There a question has its long name in the list, too.
  it("is a question whatever name it has in the list, and opens the one that Home shows", async () => {
    there.routes["/notices"] = list([note(2, "question", "shop:q:D1-1:4xt2pp"), note(1, "question", "shop:q:Q7:1")])
    waits("shop:q:D1-1:4xt2pp", "Q7")
    await watched()
    expect(ids()).toEqual([["needs_you", "Notice 1", "Q7"], ["needs_you", "Notice 2", "shop:q:D1-1:4xt2pp"]])
    waits("Q7")
    expect(ids()).toEqual([["needs_you", "Notice 1", "Q7"]])
  })

  it("is also an answer to what somebody asked before they left, which leads to its room", async () => {
    there.routes["/notices"] = list([note(1, "message", "m_5")])
    there.routes["/notices/settings"] = rules({ about: ["answer"] })
    await watched()
    expect(ids()).toEqual([["answered", "Notice 1", "m_5"]])
    await until(() => there.lines() > 0)
    there.routes["/notices"] = list([note(2, "message", "m_6"), note(1, "message", "m_5")])
    there.tell({ type: "turn.changed", id: "t_6", project: "shop" })
    await until(() => ids().length === 2, 5_000)
    there.routes["/projects/shop/messages/m_5"] = { id: "m_5", channel: "coder-1", new: true }
    there.routes["/projects/shop/messages/m_6"] = { id: "m_6", channel: "coder-1", new: false }
    there.routes["/projects/shop/channels"] = list([{ id: "coder-1", kind: "colleague", name: "Mara" }])
    const opened = () => allTabs(factory.bench.space().root).map(({ id }) => id)
    show({ kind: "message", factory: "f", id: "m_5", in: "shop" })
    await until(() => opened().includes("room:coder-1"))
    // One that was read already is somewhere further up.
    show({ kind: "message", factory: "f", id: "m_6", in: "shop" })
    await until(() => opened().includes("room:coder-1/m_6"))
    // When it cannot be found, the room that everybody reads is better than nothing.
    show({ kind: "message", factory: "f", id: "m_7", in: "shop" })
    await until(() => opened().includes("everyone"))
  }, 10_000)

  it("has everything that Home counts: also a request for a yes", async () => {
    waitingThings.set({ unknown: [], things: [{ kind: "request", key: "f/request/ask_7", factory, place: "", since: 1, ask: { id: "ask_7", does: ["Puts version 14 live."], operation: "releases.go", by: { kind: "program", name: "Codex", for: "Olive" } } } as never] })
    await watched()
    expect(ids()).toEqual([["needs_you", "Waits for your yes: Puts version 14 live.", "ask_7"]])
    there.routes["/notices/settings"] = rules({ about: ["trouble"] })
    callsOf(factory).reads.look("notices.settings", {})
    await until(() => ids().length === 0)
  })

  it("follows what the person chose, on each way by itself", async () => {
    there.routes["/notices"] = list([note(1, "question", "Q7")])
    there.routes["/notices/settings"] = rules({ ways: [{ way: "app", on: false, to: null }, { way: "browser", on: true, to: null }] })
    waits("Q7")
    await watched()
    expect(ids("app")).toEqual([])
    expect(ids("browser")).toHaveLength(1)
  })

  it("is nothing while it is quiet, in the time of the factory", async () => {
    expect(quietFor({ from: "22:00", to: "07:00" }, "UTC", Date.UTC(2026, 0, 1, 23, 30, 10))).toBe(7.5 * 3_600_000 - 10_000)
    expect(quietFor({ from: "22:00", to: "07:00" }, "Asia/Tokyo", Date.UTC(2026, 0, 1, 23, 30))).toBe(0)
    expect(quietFor({ from: "13:00", to: "14:00" }, "nowhere/at-all", Date.UTC(2026, 0, 1, 13, 59))).toBe(60_000)
    expect(quietFor({ from: "08:00", to: "08:00" }, "UTC", Date.UTC(2026, 0, 1, 8))).toBe(0)
    there.routes["/notices"] = list([note(1, "question", "Q7")])
    there.routes["/notices/settings"] = rules({ quiet: { from: "22:00", to: "07:00" } })
    waits("Q7")
    await watched()
    expect(alertsOf(factory, "app", Date.UTC(2026, 0, 1, 23))).toBe("unknown")
    expect(alertsOf(factory, "app", Date.UTC(2026, 0, 1, 12))).toHaveLength(1)
  })

  it("is not known while the factory is away, and a service from before the list is no silence", async () => {
    waits("Q7")
    there.routes["/notices"] = list([note(1, "question", "Q7")])
    await watched()
    expect(ids()).toHaveLength(1)
    there.state.down = true
    there.drop()
    callsOf(factory).tryNow()
    await until(() => alertsOf(factory, "app") === "unknown")
    const old = createFactory({ id: "old", name: "Old", where: "", door: async () => Response.json({ error: "no" }, { status: 404 }), login: { token: "t" } })
    stops.push(watchAlerts(old, () => {}))
    await until(() => alertsOf(old, "app") === "not-there")
    callsOf(old).stop()
  })

  it("comes by itself when a goal is done", async () => {
    let told = 0
    await watched(() => (told += 1))
    await until(() => there.lines() > 0)
    there.routes["/notices"] = list([note(1, "goal", "G2")])
    there.tell({ type: "goal.done", id: "G2" })
    await until(() => ids().length === 1, 5_000)
    expect(told).toBeGreaterThan(0)
  }, 10_000)

  it("is told once, and taken back once", () => {
    const known = new Set<string>()
    const id = (one: string) => one
    expect(sinceLast(["a", "b"], known, id)).toEqual({ tell: ["a", "b"], gone: [] })
    expect(sinceLast(["b", "c"], known, id)).toEqual({ tell: ["c"], gone: ["a"] })
    expect(sinceLast(["b", "c"], known, id)).toEqual({ tell: [], gone: [] })
  })
})

describe("in a browser", () => {
  type Shown = { title: string; body: string; tag: string; onclick: (() => void) | null; closed: boolean }
  let shown: Shown[]
  const stub = (permission: string) => {
    shown = []
    class Notification {
      static permission = permission
      onclick = null
      closed = false
      constructor(readonly title: string, options: { body: string; tag: string }) {
        Object.assign(this, options)
        shown.push(this as unknown as Shown)
      }
      close() {
        this.closed = true
      }
    }
    vi.stubGlobal("Notification", Notification)
    vi.stubGlobal("isSecureContext", true)
  }

  it("says what is missing before it calls anybody", () => {
    expect(allowed()).toBe("never")
    stub("default")
    expect(allowed()).toBe("not-asked")
    callFromBrowser()
    expect(there.asked).toEqual([])
    vi.stubGlobal("isSecureContext", false)
    expect(allowed()).toBe("never")
  })

  it("three questions within a moment are one message, and a press opens the first and answers nothing", async () => {
    stub("granted")
    vi.spyOn(document, "hasFocus").mockReturnValue(false)
    vi.spyOn(window, "focus").mockImplementation(() => {})
    there.routes["/notices"] = list([note(3, "question", "Q9"), note(2, "question", "Q8"), note(1, "question", "Q7")])
    waits("Q7", "Q8", "Q9")
    stops.push(follow())
    await until(() => shown.length === 1)
    expect(shown[0]).toMatchObject({ title: "Factory", body: "Three things need you." })
    shown[0]!.onclick!()
    expect(ui.get().pointed).toEqual({ factory: "f", in: "shop", id: "Q7" })
    expect(there.asked.filter(({ method }) => method !== "GET")).toEqual([])
    // Another one within the twenty minutes waits. A page that was opened anew does not say the same again.
    there.routes["/notices"] = list([note(4, "goal", "G2"), note(1, "question", "Q7")])
    there.tell({ type: "question.asked" })
    stops.push(follow())
    await wait(2_400)
    expect(shown).toHaveLength(1)
  }, 15_000)

  it("is closed when it was answered elsewhere, and nobody is called who looks at it", async () => {
    stub("granted")
    const looks = vi.spyOn(document, "hasFocus").mockReturnValue(false)
    there.routes["/notices"] = list([note(1, "question", "Q7")])
    waits("Q7")
    stops.push(follow())
    await until(() => shown.length === 1)
    expect(shown[0]).toMatchObject({ title: "Factory: needs you", body: "Notice 1", closed: false })
    waits()
    await until(() => shown[0]!.closed)
    looks.mockReturnValue(true)
    localStorage.clear()
    waits("Q7")
    await wait(2_200)
    expect(shown).toHaveLength(1)
  }, 15_000)

  it("an answer does not wait for the twenty minutes after another message", async () => {
    stub("granted")
    vi.spyOn(document, "hasFocus").mockReturnValue(false)
    there.routes["/notices"] = list([note(1, "question", "Q7")])
    there.routes["/notices/settings"] = rules({ about: ["question", "answer"] })
    waits("Q7", "Q8")
    stops.push(follow())
    await until(() => shown.length === 1)
    there.routes["/notices"] = list([note(4, "message", "m_6"), note(3, "message", "m_5"), note(2, "question", "Q8"), note(1, "question", "Q7")])
    there.tell({ type: "turn.changed", id: "t_6", project: "shop" })
    await until(() => shown.length === 2, 6_000)
    expect(shown[1]).toMatchObject({ title: "Factory", body: "Two answers for you." })
    await wait(2_200)
    expect(shown).toHaveLength(2)
  }, 15_000)

  it("has the same words for several as the app", () => {
    const one = (kind: "needs_you" | "stuck" | "finished", id: string) => ({ factory, alert: { id, kind, says: "x", to: null } })
    expect(messageOf([one("stuck", "a"), one("finished", "b"), one("finished", "c")]).body).toBe("One thing is stuck, two things are finished.")
  })
})

describe("the title of a window", () => {
  it("says in a browser how much waits, and in the app only what is in it", async () => {
    stops.push(callsOf(factory).reads.watch("factory.status", {}, () => {}))
    await until(() => titleOf(true).endsWith("Factory") && !titleOf(true).endsWith("This factory"))
    factory.bench.go("home")
    expect(titleOf(true)).toBe("Home · Factory")
    expect(titleOf(false)).toBe("Home · Factory")
    stops.push(keepTitle(1))
    await until(() => document.title === "Home · Factory")
  })
})
