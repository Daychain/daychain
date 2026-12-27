// The yes from the app and from a browser: what the person sees, what goes to the factory, and what never does.

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { Question } from "../ask/Question"
import { Request } from "../ask/Request"
import { asked } from "../ask/samples"
import { SystemAsk } from "../ask/SystemAsk"
import { useWaiting } from "../ask/waiting"
import { callsOf } from "../calls"
import { refuse, Said, standIn } from "../calls/stand-in"
import { createFactory, HERE, type Factory } from "../factory"
import { FactoryContext } from "../here"
import { keepKeys, keyIn, lookKey } from "./key"
import { Lost } from "./Lost"
import { factories } from "../here"
import { allOver } from "../slots"
import { createStore } from "../store"
import { Ways } from "./Ways"

const CARD = { id: "pr_mac", key: "BB3V", name: "MacBook" }
const TEXT = '{"v":2}'
const way = (id: string, kind: string, name: string, counts: number | null = null) => ({ id, kind, name, made: 1, used: null, counts })
const ways = (...items: unknown[]) => ({ items, factory: "f_7", person: "anna" })
const mine = {
  id: "ask_5", code: "K7QM", operation: "questions.answer", input: {}, project: "shop", by: { kind: "person", id: "anna", name: "Anna", for: null, through: "app" }, does: ["Answers this question."], costs: null, words: null, seen: "s5",
  made: Date.now(), ends: Date.now() + 900_000, state: "open", settledBy: null, carried: null, result: null, ways: ["daychain confirm K7QM", "http://localhost:3000/confirm/K7QM"], always: null, text: TEXT,
}

const made: Factory[] = []
/** The app around the page: answers a call with what the test says. */
function app(answers: Partial<Record<"yes_ask" | "yes_key", (form: Record<string, unknown>) => unknown>>) {
  const called: [string, unknown][] = []
  ;(globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
    invoke: async (name: string, form: Record<string, unknown>) => {
      if (name === "desktop_info") return { calls: ["desktop_info", "yes_ask", "yes_key"] }
      called.push([name, form])
      const answer = answers[name as "yes_ask"]
      if (!answer) throw "The app has no such call."
      return answer(form)
    },
  }
  return called
}

function factoryWith(routes: Record<string, unknown>, id = "garden") {
  const service = standIn({
    "/me": { kind: "person", person: { id: "anna", name: "Anna", role: "owner" }, may: ["questions.answer", "asks.settle", "proofs.list"], asks: [], protocol: 1 },
    "/projects/shop": { id: "shop", name: "Garden shop", state: "running", holds: [], can: [] }, "/factory": { name: "Garden", projects: [{ id: "shop", name: "Garden shop" }] },
    "/goals/G8": { goal: { id: "G8", title: "Search", state: "running" }, contract: null, tasks: [], questions: [], validation: null }, "/trouble": { items: [], next: null, mark: null },
    "/projects/shop/questions/Q4": asked(), "/questions": { items: [asked()], next: null, mark: null }, "/proofs": ways(way("pr_mac", "app", "MacBook")),
    ...routes,
  })
  const factory = createFactory({ id, name: "Garden", where: location.host, door: service.door, login: { token: "t1" } })
  made.push(factory)
  const sent = () => service.asked.filter(({ method }) => method === "POST").map(({ path, body }) => [path, body])
  return { factory, service, sent }
}
/** Everything that lies over the window, as the frame draws it. */
const Over = () => allOver().map((View, at) => <View key={at} />)
const inside = (factory: Factory, what: ReactNode) => render(<FactoryContext.Provider value={factory}>{what}</FactoryContext.Provider>)
const button = (name: string | RegExp) => screen.getByRole("button", { name })

/** A question whose answer needs a proof, and a factory that takes the yes of the app. */
function proving() {
  const all = factoryWith({ "POST /projects/shop/questions/Q4/answer": new Said(202, { ...mine, text: undefined }), "GET /asks/ask_5": mine })
  const answered = { ...asked(), answered: { by: { kind: "person", id: "anna", name: "Anna", for: null, through: "app" }, at: 1, words: "Show them", option: "a", state: "saved" } }
  const end = (state: string, result: unknown = null) => (all.service.routes["GET /asks/ask_5"] = { ...mine, state, carried: state === "yes" ? "done" : null, result, text: null })
  all.service.routes["POST /asks/ask_5/settle"] = () => end("yes", answered)
  all.service.routes["POST /asks/ask_5/withdraw"] = () => end("withdrawn")
  return all
}

afterEach(() => {
  cleanup()
  for (const factory of made.splice(0)) {
    callsOf(factory).stop()
    factory.stop()
  }
  delete (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__
  vi.restoreAllMocks()
})

describe("in the app", () => {
  it("is one press, the window of the system, and the answer is given", async () => {
    const called = app({ yes_key: () => CARD, yes_ask: () => ({ done: "signed", answer: "MEUC" }) })
    const { factory, sent } = proving()
    const all = [factory]
    inside(factory, <><Question of={asked()} /><SystemAsk factories={all} /></>)
    fireEvent.click(await screen.findByRole("button", { name: /^Answer/ }))
    await screen.findByText("You answered")
    // The app got the text of the factory letter for letter, and the factory the proof of the app.
    expect(called.filter(([name]) => name === "yes_ask")).toEqual([["yes_ask", { text: TEXT }]])
    expect(sent().at(-1)).toEqual(["/asks/ask_5/settle", { seen: "s5", yes: true, proof: { kind: "app", answer: "MEUC" } }])
    expect(screen.queryByRole("alertdialog")).toBeNull()
  })

  it("takes the request back when the window of the system was closed, and keeps the choice", async () => {
    const called = app({ yes_key: () => CARD, yes_ask: () => ({ done: "closed" }) })
    const { factory, sent } = proving()
    const all = [factory]
    inside(factory, <><Question of={asked()} /><SystemAsk factories={all} /></>)
    fireEvent.click(await screen.findByRole("button", { name: /^Answer/ }))
    await screen.findByText("You did not say yes to it.")
    expect(sent().map(([path]) => path)).toEqual(["/projects/shop/questions/Q4/answer", "/asks/ask_5/withdraw"])
    expect(called.filter(([name]) => name === "yes_ask")).toHaveLength(1)
  })

  it("says why when the window did not open, and asks again after a press", async () => {
    let first = true
    app({ yes_key: () => CARD, yes_ask: () => { if (first) { first = false; throw "A window of the app is open, or was closed just now." } return { done: "signed", answer: "MEUC" } } })
    const { factory } = proving()
    const all = [factory]
    inside(factory, <><Question of={asked()} /><SystemAsk factories={all} /></>)
    fireEvent.click(await screen.findByRole("button", { name: /^Answer/ }))
    const page = await screen.findByRole("alertdialog")
    expect(within(page).getByText(/was closed just now/)).toBeTruthy()
    fireEvent.click(within(page).getByRole("button", { name: "Say yes…" }))
    await screen.findByText("You answered")
  })

  it("is let in once by a way that is there already, and leads to that way meanwhile", async () => {
    app({ yes_key: () => CARD, yes_ask: () => ({ done: "unknown" }) })
    const opened = vi.spyOn(window, "open").mockReturnValue(null)
    const { factory, service, sent } = factoryWith({ "/proofs": ways(way("pr_key", "passkey", "Safari")), "POST /proofs": new Said(202, { ...mine, id: "ask_6", operation: "proofs.add", does: ["Lets the app in."] }) })
    service.routes["GET /asks/ask_6"] = { ...mine, id: "ask_6", operation: "proofs.add" }
    inside(factory, <Request of={{ ...mine, by: { ...mine.by, kind: "program", name: "Claude Code", for: "Anna" } } as never} />)
    fireEvent.click(await screen.findByRole("button", { name: "Go on to your yes…" }))
    expect(opened.mock.calls[0]![0]).toBe("http://localhost:3000/confirm/K7QM")
    fireEvent.click(button("Let this app in…"))
    await waitFor(() => expect(sent()).toEqual([["/proofs", { kind: "app", name: "MacBook", answer: "BB3V" }]]))
    // The other way said yes.
    service.routes["/proofs"] = ways(way("pr_key", "passkey", "Safari"), way("pr_mac", "app", "MacBook"))
    service.routes["GET /asks/ask_6"] = { ...mine, id: "ask_6", operation: "proofs.add", state: "yes", carried: "done", result: way("pr_mac", "app", "MacBook") }
    act(() => callsOf(factory).reads.gap())
    await screen.findByRole("button", { name: "Say yes…" })
  })

  /** An app that is new here, where the only way of before was the app on a Mac with this name. */
  const stranger = (name: string, more: Record<string, unknown> = {}) => {
    const all = factoryWith({ "/proofs": ways(way("pr_key", "word", "My word"), way("pr_old", "app", name)), "POST /proofs": new Said(202, { ...mine, id: "ask_6", code: "Q2WX", operation: "proofs.add", does: ["Lets the app in."] }), ...more }, HERE)
    all.service.routes["GET /asks/ask_6"] = { ...mine, id: "ask_6", code: "Q2WX", operation: "proofs.add" }
    inside(all.factory, <Request of={{ ...mine, by: { ...mine.by, kind: "program", name: "Claude Code", for: "Anna" } } as never} />)
    return all
  }

  it("says what it waits for while another way has to let it in", async () => {
    app({ yes_key: () => CARD })
    stranger("Studio")
    // It is about the app, and nobody has to make a passkey that needs the same yes.
    expect((await screen.findByRole("button", { name: "Let this app in…" })).className).toContain("button-primary")
    expect(screen.queryByRole("button", { name: /passkey/ })).toBeNull()
    expect(document.body.textContent).toContain("This app on “MacBook” cannot say yes for you here yet. You let it in once, with your word “My word” or the app on “Studio”.")
    fireEvent.click(button("Let this app in…"))
    await screen.findByText(/It waits for your yes there. It is the one with the code Q2WX/)
  })

  it("has a way out right there when that Mac is gone, and says so of one with the name of this Mac", async () => {
    const called = app({ yes_key: () => CARD })
    const { factory, service } = stranger("MacBook")
    await screen.findByRole("button", { name: "Let this app in…" })
    expect(document.body.textContent).toContain("with the app on “MacBook” or your word “My word”")
    expect(document.body.textContent).toContain("“MacBook” is the name of this Mac as well.")
    expect(document.body.textContent).not.toContain("It waits in the app on “MacBook”")
    fireEvent.click(button("All of them are gone…"))
    expect(screen.getByText(/after one day/)).toBeTruthy()
    expect(called.some(([, form]) => !!(form as { lost?: boolean }).lost)).toBe(false)
    service.routes["/proofs"] = ways(way("pr_old", "app", "MacBook"), way("pr_mac", "app", "MacBook", Date.now() + 86_400_000))
    fireEvent.click(button("Take their place"))
    await screen.findByText(/when one day has passed/)
    expect(called).toContainEqual(["yes_key", { at: "here", lost: true }])
    expect(keyIn(factory).get().is).toBe("late")
  })

  it("never speaks of this browser in the app", async () => {
    app({ yes_key: () => { throw "This Mac has no safe place for a key." } })
    inside(factoryWith({ "/proofs": ways(way("pr_old", "app", "Studio")) }).factory, <Request of={{ ...mine, by: { ...mine.by, kind: "program", name: "Claude Code", for: "Anna" } } as never} />)
    await screen.findByRole("button", { name: "Make a passkey for your browser…" })
    expect(document.body.textContent).not.toContain("this browser")
  })

  it("makes itself known at another factory right after signing in, and only where nobody has a way yet", async () => {
    app({ yes_key: ({ at }) => ({ ...CARD, id: at === "a" ? "pr_f_8" : "pr_f_7" }) })
    const fresh = factoryWith({ "/proofs": { ...ways(), factory: "f_8" }, "POST /proofs": way("pr_f_8", "app", "MacBook") }, "a")
    const old = factoryWith({ "/proofs": ways(way("pr_word", "word", "My word")) }, "b")
    const late = factoryWith({ "/proofs": ways(), "POST /proofs": refuse(409, "not-now", "Your first way needs a sign-in that is less than ten minutes old.") }, "c")
    const stop = keepKeys(createStore([fresh.factory, old.factory, late.factory]))
    await waitFor(() => expect([fresh, old, late].map(({ factory }) => keyIn(factory).get().is)).toEqual(["ready", "stranger", "not"]))
    expect(old.sent()).toEqual([])
    expect(keyIn(late.factory).get()).toMatchObject({ why: expect.stringContaining("ten minutes") })
    stop()
  })

  it("carries on with an older call after the yes, so that nobody sends it twice", async () => {
    app({ yes_key: () => CARD, yes_ask: () => ({ done: "signed", answer: "MEUC" }) })
    const { factory, service } = proving()
    service.routes["POST /api/pair/start"] = new Said(409, { error: "This waits for your yes.", ask: { id: "ask_5", code: "K7QM" } })
    service.routes["POST /asks/ask_5/settle"] = () => (service.routes["GET /asks/ask_5"] = { ...mine, state: "yes", carried: "done", result: { code: "ABCD-EFGH", invite: { ends: 1234 } }, text: null })
    const all = [factory]
    inside(factory, <SystemAsk factories={all} />)
    let got: unknown
    await act(async () => void (got = await factory.api.pairStart()))
    expect(got).toEqual({ ok: true, data: { code: "ABCD-EFGH", expires: 1234 } })
    expect(service.asked.filter(({ path }) => path === "/api/pair/start")).toHaveLength(1)
  })
})

describe("in a browser", () => {
  it("asks once, however many parts of the app bring the window for it along", async () => {
    const { factory } = proving()
    await Promise.all([import("../ask/tabs"), import("../start/tabs")])
    const before = factories.get()
    factories.set([factory])
    inside(factory, <><Question of={asked()} /><Over /></>)
    fireEvent.click(await screen.findByRole("button", { name: /^Answer/ }))
    // Counted by hand: the upper one of two hides the lower one from whoever asks by its role.
    const sheets = () => document.querySelectorAll('[role="alertdialog"]').length
    await waitFor(() => expect(sheets()).toBeGreaterThan(0))
    // React shows what is loaded late up to 300 ms apart.
    await act(() => new Promise((resolve) => setTimeout(resolve, 600)))
    expect(sheets()).toBe(1)
    factories.set(before)
  })

  it("says where the code stands when the yes was given on another page, which showed it once", async () => {
    const { factory, service } = proving()
    service.routes["POST /api/pair/start"] = new Said(409, { error: "This waits for your yes.", ask: { id: "ask_5", code: "K7QM" } })
    service.routes["GET /asks/ask_5"] = { ...mine, state: "yes", carried: "done", result: { code: null, invite: { ends: 1234 } }, text: null }
    let got: unknown
    await act(async () => void (got = await factory.api.pairStart()))
    expect(got).toMatchObject({ ok: false, error: expect.stringContaining("stands where you said yes") })
  })

  it("makes a passkey first when there is none, without a word that has to be typed anywhere", async () => {
    const opened = vi.spyOn(window, "open").mockReturnValue(null)
    const { factory, service } = factoryWith({ "GET /asks/ask_5": mine })
    service.routes["POST /confirm/new/ticket"] = { once: "tk_abc" }
    inside(factory, <Request of={{ ...mine, by: { ...mine.by, kind: "program", name: "Claude Code", for: "Anna" } } as never} />)
    fireEvent.click(await screen.findByRole("button", { name: "Make a passkey for this browser…" }))
    await waitFor(() => expect(opened.mock.calls[0]?.[0]).toBe("http://localhost:3000/confirm/new#tk_abc/K7QM"))
    expect(screen.getByText(/It waits in the app on “MacBook” as well/)).toBeTruthy()
    // The command is there for who wants it, and nobody has to look at it.
    expect(screen.queryByText("daychain confirm K7QM")).toBeNull()
    fireEvent.click(button(/In a terminal/))
    expect(screen.getByText("daychain confirm K7QM")).toBeTruthy()
    // The passkey is made in another tab. This one notices, and leads to the yes from then on.
    service.routes["/proofs"] = ways(way("pr_mac", "app", "MacBook"), way("pr_key", "passkey", "Safari"))
    await screen.findByRole("button", { name: "Go on to your yes…" }, { timeout: 4_000 })
  })
})

describe("what waits for you", () => {
  const Count = ({ of }: { of: Factory[] }) => <p>{useWaiting(of).things.map(({ key }) => key).join(" ") || "none"}</p>
  it("has what you asked for in a browser and another app that wants in, and not what an app of yours just asked", async () => {
    const items = [
      { ...mine, id: "ask_app" }, { ...mine, id: "ask_browser", by: { ...mine.by, through: "browser" } }, { ...mine, id: "ask_mac", operation: "proofs.add" },
      { ...mine, id: "ask_ben", by: { ...mine.by, id: "ben", name: "Ben", through: "browser" } },
    ]
    const { factory } = factoryWith({ "/questions": { items: [], next: null, mark: null }, "/asks": { items, next: null, mark: null }, "/proposals": { items: [], next: null, mark: null }, "/approvals": { digest: null, asks: [], problems: [] } })
    const all = [factory]
    inside(factory, <Count of={all} />)
    await screen.findByText("garden/request/ask_browser garden/request/ask_mac")
  })
})

describe("the ways in the settings", () => {
  it("shows them, and a lost one can be stopped by whoever did not say so", async () => {
    const { factory, service, sent } = factoryWith({ "/proofs": ways(way("pr_key", "passkey", "Safari"), way("pr_new", "app", "Another Mac", Date.now() + 80_000_000)) })
    service.routes["POST /proofs/pr_new/remove"] = () => ((service.routes["/proofs"] = ways(way("pr_key", "passkey", "Safari"))), { ok: true })
    const before = factories.get()
    factories.set([factory])
    inside(factory, <><Ways /><Lost /></>)
    const window_ = await screen.findByRole("alertdialog", { name: "Somebody wants to say yes in your name" })
    fireEvent.click(within(window_).getByRole("button", { name: "It was not me" }))
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull())
    expect(sent()).toEqual([["/proofs/pr_new/remove", {}]])
    await waitFor(() => expect(screen.queryByText(/Another Mac/)).toBeNull())
    expect(screen.getByText("Your only one")).toBeTruthy()
    factories.set(before)
  })

  it("leaves it to the app to say at a factory elsewhere that all ways are lost, and shows why when that did not work", async () => {
    const called = app({ yes_key: ({ lost }) => { if (lost) throw "The factory did not take it: Only the app or the command on the factory's own computer can do this."; return CARD } })
    const { factory, sent } = factoryWith({ "/proofs": ways(way("pr_old", "app", "Old Mac")) }, "c_7")
    await act(async () => void (await lookKey(factory)))
    inside(factory, <Ways />)
    fireEvent.click(await screen.findByRole("button", { name: "All of these are lost" }))
    await screen.findByText(/on the factory's own computer can do this/)
    expect(called).toContainEqual(["yes_key", { at: "c_7", lost: true }])
    // The page itself says nothing of it to the factory: that is refused there, because any page could.
    expect(sent()).toEqual([])
  })

  it("lets this app take the place of lost ones, at this computer over the app's own door", async () => {
    const called = app({ yes_key: () => CARD })
    const { factory, service, sent } = factoryWith({ "/proofs": ways(way("pr_old", "app", "Old Mac")) }, HERE)
    await act(async () => void (await lookKey(factory)))
    inside(factory, <Ways />)
    service.routes["/proofs"] = ways(way("pr_old", "app", "Old Mac"), way("pr_mac", "app", "MacBook", Date.now() + 86_400_000))
    fireEvent.click(await screen.findByRole("button", { name: "All of these are lost" }))
    await screen.findByText(/MacBook”, this one/)
    expect(called).toContainEqual(["yes_key", { at: "here", lost: true }])
    expect(sent()).toEqual([])
    expect(keyIn(factory).get().is).toBe("late")
  })
})
