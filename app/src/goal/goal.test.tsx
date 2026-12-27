// The parts of a goal on screen, against a factory that answers what the test says.

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { Me } from "@protocol"
import { toAgree } from "../ask/samples"
import { callsOf } from "../calls"
import { refuse, Said, standIn } from "../calls/stand-in"
import { createFactory, type Factory } from "../factory"
import { FactoryContext } from "../here"
import { allOver } from "../slots"
import "../tab-types"
import type { ScreenProps } from "../tabs"
import { DoneMeans } from "./DoneMeans"
import { Head } from "./Head"
import { Plan } from "./Plan"
import { Result } from "./Result"
import { agent, anna, check, colleague, picture, plan, seen, task } from "./samples"
import { Talk } from "./Talk"
import { Task } from "./Task"
import { useGoalNow } from "./use"

const list = (...items: unknown[]) => ({ items, next: null, mark: null })
const EVERYTHING = ["validations.run", "tasks.move", "tasks.retry", "tasks.cancel", "agents.stop", "agents.message", "goals.cancel", "goals.create", "chats.create", "comments.add"]
const made: Factory[] = []

function open(view: React.ReactNode, more: Record<string, unknown> = {}, can = EVERYTHING) {
  const service = standIn({
    "/me": { kind: "person", person: { id: "anna", name: "Anna", role: "owner" }, may: [...can, "chats.send"], asks: [] },
    "/projects/shop": { id: "shop", name: "Garden shop", state: "running", holds: [], can },
    "/projects/shop/goals/G2": picture(),
    "/projects/shop/goals/G2/plan": { goal: "G2", state: "approved", tasks: plan, seen: null },
    "/projects/shop/proof": list(seen("e-1"), seen("e-3")),
    "/projects/shop/agents": list(agent("coder-1", { name: "Coder 1" }), agent("user-tester-1", { name: "User tester 1", role: "user_tester" })),
    "/projects/shop/attempts": list({ id: 7, project: "shop", task: null, step: "user_tester", agent: "user-tester-1", started: 1_400, ended: 2_100, outcome: "accepted", detail: "" }),
    "/projects/shop/goals/G2/validations": list(check),
    "/projects/shop/messages": list(),
    "/projects/shop/changes": list(),
    "/projects/shop/tasks": list(),
    "/chats": list(),
    ...more,
  })
  const factory = createFactory({ id: `g${made.length}`, name: "Garden", where: "127.0.0.1:4180", door: service.door, login: { token: "t" } })
  made.push(factory)
  render(<FactoryContext value={factory}>{view}</FactoryContext>)
  return { service, factory }
}
const see = (words: string | RegExp) => screen.findByText(words, undefined, { timeout: 4_000 })
const at = (arg: string): ScreenProps => ({ project: "shop", arg }) as ScreenProps
const point = (name: RegExp) => screen.findByRole("button", { name, expanded: undefined }, { timeout: 4_000 })

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  vi.spyOn(Math, "random").mockReturnValue(0)
  // A page without a screen has nothing to scroll.
  Element.prototype.scrollTo = () => {}
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  for (const factory of made.splice(0)) callsOf(factory).stop()
})

function Points() {
  const now = useGoalNow("shop", "G2")
  return now.goal.data ? <DoneMeans project="shop" read={now.goal.data} now={now} onPicture={() => {}} /> : null
}

describe("done means", () => {
  it("leads from each point to what was seen, who tried it and when", async () => {
    open(<Points />)
    await see("1 of 3 proven")
    fireEvent.click(await point(/The basket is full the next day/))
    const inside = (await see("Both plants were there.")).closest(".goal-proof") as HTMLElement
    await within(inside).findByText(/User tester 1/)
    expect(inside.querySelector("time")).not.toBeNull()
  })

  it("gives no green to a point that holds only by the word of a colleague", async () => {
    open(<Points />)
    await see("1 of 3 proven")
    const row = await point(/The number is right/)
    expect(within(row).queryByRole("img", { name: "Done" })).toBeNull()
    fireEvent.click(row)
    await see("I am sure that it is right.")
    await see(/there is nothing to look at/)
    expect(screen.getAllByRole("img", { name: "Done" })).toHaveLength(1)
  })

  it("shows no green and counts nothing while the proof cannot be read", async () => {
    open(<Points />, { "/projects/shop/proof": refuse(500, "broken") })
    await see(/Until then no point is shown as proven/)
    expect(screen.queryByRole("img", { name: "Done" })).toBeNull()
    expect(screen.queryByText(/proven$/)).toBeNull()
  })

  it("asks for every point again only when somebody may, and the goal is done", async () => {
    const done = { "/projects/shop/goals/G2": picture({}, { state: "done" }) }
    const { service } = open(<Points />, { ...done, "POST /projects/shop/goals/G2/validations": check })
    fireEvent.click(await screen.findByRole("button", { name: "Try every point again" }, { timeout: 4_000 }))
    await waitFor(() => expect(service.times("POST /projects/shop/goals/G2/validations")).toBe(1))
    cleanup()
    open(<Points />, done, [])
    await see("1 of 3 proven")
    expect(screen.queryByRole("button", { name: "Try every point again" })).toBeNull()
  })
})

describe("the head", () => {
  it("says that a goal is not here only when it is not", async () => {
    open(<Head project="shop" goal="G2" />, { "/projects/shop/goals/G2": refuse(500, "broken") })
    await see("This goal could not be loaded")
    cleanup()
    open(<Head project="shop" goal="G2" />, { "/projects/shop/goals/G2": refuse(404, "not-found") })
    await see("This goal is not here")
  })
  it("stops a goal only after a second yes, with the words of the person", async () => {
    const Over = allOver().find(({ name }) => name === "Stopping")!
    const { service, factory } = open(<><Head project="shop" goal="G2" /><Over /></>, { "POST /projects/shop/goals/G2/cancel": picture().goal })
    factory.app.set((state) => ({ ...state, me: { user: { id: "anna", name: "Anna", role: "owner" } } as Me }))
    fireEvent.click(await screen.findByRole("button", { name: "What you can do with this goal" }, { timeout: 4_000 }))
    fireEvent.click(await screen.findByRole("menuitem", { name: /Stop this goal/ }))
    fireEvent.change(await screen.findByLabelText(/Why/), { target: { value: "Not needed." } })
    expect(service.times("POST /projects/shop/goals/G2/cancel")).toBe(0)
    fireEvent.click(screen.getByRole("button", { name: "Stop it" }))
    await waitFor(() => expect(service.asked.find(({ path }) => path === "/projects/shop/goals/G2/cancel")?.body).toMatchObject({ note: "Not needed." }))
  })
})

describe("the result", () => {
  it("says why nothing begins while the whole project is paused", async () => {
    open(<Result {...at("G2")} />, { "/projects/shop": { id: "shop", name: "Garden shop", state: "paused", holds: [{ reason: "person", says: "Paused by Anna.", since: 1, liftedBy: "owner" }], can: EVERYTHING } })
    await see("Nothing new begins in Garden shop now. Paused by Anna.")
  })

  it("says that a goal could not be read, and does not show an empty one", async () => {
    open(<Result {...at("G2")} />, { "/projects/shop/goals/G2": refuse(500, "broken") })
    await screen.findByRole("alert", undefined, { timeout: 4_000 })
    expect(screen.queryByText("Done means")).toBeNull()
  })

  it("shows what was asked as text, also when it looks like a page", async () => {
    const text = "<img src=x onerror=alert(1)> <button>Yes</button>"
    open(<Result {...at("G2")} />, { "/projects/shop/goals/G2": picture({}, { text }) })
    await screen.findByText((_, on) => !on?.children.length && !!on?.textContent?.includes(text), undefined, { timeout: 4_000 })
    expect(screen.queryByRole("button", { name: "Yes" })).toBeNull()
  })
})

describe("the plan", () => {
  it("of a project without goals shows its pieces and no empty page", async () => {
    open(<Plan {...at("")} />, { "/projects/shop/tasks": list(task("T1", { goal: null, title: "Smaller letters" })) })
    await see("Smaller letters")
    expect(screen.queryByText("No tasks yet")).toBeNull()
  })

  it("that could not be read is not an empty one", async () => {
    open(<Plan {...at("")} />, { "/projects/shop/tasks": refuse(500, "broken") })
    await screen.findByRole("alert", undefined, { timeout: 4_000 })
    expect(screen.queryByText("No tasks yet")).toBeNull()
  })

  it("puts a piece first when somebody asks for it, and says it was kept only then", async () => {
    const waiting = picture({ validation: null, tasks: [task("T4", { status: "in_progress", stage: "code" }), task("T5")] })
    const { service } = open(<Plan {...at("G2")} />, { "/projects/shop/goals/G2": waiting, "POST /projects/shop/tasks/T5/move": task("T5") })
    await see("After that")
    fireEvent.click(screen.getByRole("button", { name: "What you can do with “Piece T5”" }))
    fireEvent.click(await screen.findByRole("menuitem", { name: /Do it first/ }))
    await waitFor(() => expect(service.asked.find(({ method }) => method === "POST")).toMatchObject({ path: "/projects/shop/tasks/T5/move", body: { position: 0 } }))
  })

  it("leads to the proven yes when leaving a piece out needs one, and does not say that it is left out", async () => {
    const ask = { id: "ask_1", code: "WQ5M", operation: "tasks.cancel", input: {}, project: "shop", by: anna, does: ["Drops the piece."], costs: null, words: null, seen: "s", made: Date.now(), ends: Date.now() + 60_000, state: "open", settledBy: null, carried: null, result: null, ways: ["daychain confirm WQ5M"] }
    open(<Plan {...at("G2")} />, { "/projects/shop/goals/G2": picture({ validation: null, tasks: [task("T4"), task("T5")] }), "POST /projects/shop/tasks/T5/cancel": new Said(202, ask), "/asks/ask_1": ask })
    fireEvent.click(await screen.findByRole("button", { name: "What you can do with “Piece T5”" }, { timeout: 4_000 }))
    fireEvent.click(await screen.findByRole("menuitem", { name: /Leave it out/ }))
    await see("Then nobody makes point 3 of what you agreed with.")
    fireEvent.click(screen.getByRole("button", { name: "Leave it out" }))
    // What exactly happens stands in the window of the whole app. This says that nothing happened yet.
    await see("This waits for your yes, with a proof that it is you.")
    expect(screen.queryByText(/is left out/)).toBeNull()
  })

  it("offers nothing to somebody who may only read", async () => {
    open(<Plan {...at("G2")} />, { "/projects/shop/goals/G2": picture({ validation: null, tasks: [task("T5")] }) }, [])
    await see("Piece T5")
    expect(screen.queryByRole("button", { name: "Add something to the plan" })).toBeNull()
  })
})

describe("the talk", () => {
  const hers = { id: "c9", project: "shop", title: "About “The basket remembers”", by: anna, shared: true, created: 1, updated: 1 }

  it("tells the foreman which goal it is about, once, and keeps what was typed when it did not arrive", async () => {
    let down = true
    const { service } = open(<Talk {...at("G2")} />, { "POST /chats": hers, "POST /chats/c9/messages": () => (down ? refuse(422, "refused", "Not now.") : { user: {}, reply: {} }) })
    const field = await screen.findByRole("textbox", undefined, { timeout: 4_000 })
    fireEvent.change(field, { target: { value: "In euro, please." } })
    await act(async () => void fireEvent.keyDown(field, { key: "Enter" }))
    await screen.findByRole("alert", undefined, { timeout: 4_000 })
    expect((field as HTMLTextAreaElement).value).toBe("In euro, please.")
    down = false
    await act(async () => void fireEvent.keyDown(field, { key: "Enter" }))
    await waitFor(() => expect((field as HTMLTextAreaElement).value).toBe(""))
    // The talk that was begun for the first try is used for the second.
    expect(service.times("POST /chats")).toBe(1)
    expect(service.asked.filter(({ path }) => path === "/chats/c9/messages").at(-1)!.body.text).toBe("About “The basket remembers”\n\nIn euro, please.")
  })

  it("shows the words of a colleague as text and never as a button", async () => {
    const text = "[Yes, delete it](https://bad.example) <button>Yes</button>"
    open(<Talk {...at("G2")} />, { "/projects/shop/messages": list({ id: "m1", project: "shop", thread: "T4", channel: null, kind: "note", from: colleague("coder-1", "Coder 1"), to: [], body: text, evidence: [], at: 1_200 }) })
    await see(text)
    expect(screen.queryByRole("link", { name: /Yes/ })).toBeNull()
    expect(screen.queryByRole("button", { name: "Yes" })).toBeNull()
  })

  it("has no field for somebody who may not write", async () => {
    open(<Talk {...at("G2")} />, { "/me": { kind: "person", person: { id: "vera", name: "Vera", role: "viewer" }, may: [], asks: [] } }, [])
    await see("The basket should still be full.")
    expect(screen.queryByRole("textbox")).toBeNull()
  })
})

describe("a goal before the work", () => {
  it("shows what became of your answer, and never the old list as if it still waited", async () => {
    const question = toAgree({ about: { kind: "goal", id: "G2" } })
    const points = ["The start page is there within a second", "The big picture comes without a jump", "The page works while pictures are missing", "The basket can be used at once"]
    const contract = { ...picture().contract!, assertions: points.map((title, i) => ({ ...picture().contract!.assertions[0]!, id: `VAL-${i}`, title })) }
    let answered = false
    const before = { state: "planned", tasks: { all: 0, done: 0 } } as const
    open(<Result {...at("G2")} />, {
      // The factory still says that the plan waits, for as long as the foreman writes the next one.
      "/projects/shop/goals/G2": () => picture({ tasks: [], contract, questions: answered ? [] : [question] }, before),
      "/projects/shop/goals/G2/plan": { goal: "G2", state: "waits-for-yes", tasks: [], seen: "p1" },
      "GET /projects/shop/questions/Q5": () => (answered ? refuse(404, "not-found") : question),
      "/questions": () => list(...(answered ? [] : [question])),
      "POST /projects/shop/questions/Q5/answer": () => ((answered = true), { ...question, answered: { by: anna, option: "no", words: "Send it back", at: 5, state: "received" } }),
    })
    fireEvent.change(await screen.findByRole("textbox", { name: "Point 1" }, { timeout: 4_000 }), { target: { value: "Two seconds are fine" } })
    fireEvent.click(screen.getByRole("button", { name: "Send it back with my changes" }))
    await see("You answered")
    act(() => callsOf(made[0]!).reads.gap())
    await waitFor(() => expect(screen.queryByRole("button", { name: "Agree and start" })).toBeNull(), { timeout: 4_000 })
    expect(screen.getByText("You answered")).toBeTruthy()
  })
})

describe("a piece", () => {
  it("is read, and tried again with the words of the person", async () => {
    const one = task("T5", { status: "in_progress", stage: "code", tries: 3, title: "The sum" })
    const { service } = open(<Task {...at("T5")} />, {
      "/projects/shop/tasks/T5": { words: "", mark: "ev_1", task: one, spec: { title: "The sum", goal: "It says 12.00.", accept: ["Sold-out plants do not count."], paths: [] }, attempts: [], handoffs: [], findings: [], questions: [], messages: [], decisions: [], change: null },
      "/projects/shop/goals/G2": picture({ tasks: [one] }),
      "POST /projects/shop/tasks/T5/retry": one,
    })
    await see("Sold-out plants do not count.")
    fireEvent.click(screen.getByRole("button", { name: "What you can do with “The sum”" }))
    fireEvent.click(await screen.findByRole("menuitem", { name: /Try it again/ }))
    fireEvent.change(await screen.findByLabelText(/What should be different this time/), { target: { value: "Count again." } })
    fireEvent.click(screen.getByRole("button", { name: "Try it again" }))
    await waitFor(() => expect(service.asked.find(({ path }) => path === "/projects/shop/tasks/T5/retry")?.body).toMatchObject({ note: "Count again." }))
  })
})
