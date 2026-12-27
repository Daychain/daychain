// A question on screen, from the first look to the end of the answer, against a factory that does what the test says.

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { callsOf } from "../calls"
import { refuse, Said, standIn } from "../calls/stand-in"
import { createFactory, type Factory } from "../factory"
import { FactoryContext } from "../here"
import { resetKeys, setKeys } from "../keys"
import type { Question as Asked } from "./classes"
import { Approval } from "./Approval"
import { Proposal } from "./Proposal"
import { Question } from "./Question"
import { Request } from "./Request"
import { asked, toAgree } from "./samples"
import { SystemAsk } from "./SystemAsk"
import { ui } from "../ui"
import { useWaiting } from "./waiting"
import { Waits } from "./Waits"

const list = (...items: unknown[]) => ({ items, next: null, mark: null })
const MAY = ["asks.settle", "questions.put_aside", "proposals.confirm", "proposals.dismiss"]
const project = { id: "shop", name: "Garden shop", state: "running", holds: [], can: MAY }
const goalOf = (id: string, title: string) => ({ goal: { id, title, state: "running" }, contract: null, tasks: [], questions: [], validation: null })

const made: Factory[] = []
const by = (name: string) => ({ kind: "person" as const, id: name.toLowerCase(), name, for: null, through: "browser" as const })

/** A factory with these questions, that takes an answer once and tells of it as the real one does. */
function factoryWith(questions: Asked[], { role = "owner", ...more }: { role?: string } & Record<string, unknown> = {}) {
  const now = new Map(questions.map((each) => [each.id, each]))
  const settle = (id: string, name: string, option: string | null, text = "", state: "received" | "continued" = "received"): Asked => {
    const words = [now.get(id)!.options.find((each) => each.id === option)?.label, text].filter(Boolean).join(": ")
    const settled = { ...now.get(id)!, answered: { by: by(name), option, words, at: 5, state } } as Asked
    now.set(id, settled)
    service.tell({ type: "question.answered", id })
    return settled
  }
  const routes: Record<string, unknown> = {
    "/me": { kind: "person", person: { id: "anna", name: "Anna", role }, may: MAY, asks: [] },
    "/status": { name: "Garden", projects: [project], waiting: [], trouble: [] },
    "/projects/shop": project,
    "/projects/shop/tasks/T11": { task: { id: "T11", goal: "G3" } },
    "/projects/shop/goals/G3": goalOf("G3", "Customers can search for plants"),
    "/projects/shop/goals/G4": goalOf("G4", "A quick start page"),
    "/questions": () => list(...[...now.values()].filter(({ answered }) => !answered)),
    "/asks": list(),
    "/proposals": list(),
    "/approvals": { digest: null, asks: [], problems: [] },
    "/trouble": list(),
    ...more,
  }
  for (const { id } of questions) {
    routes[`GET /projects/shop/questions/${id}`] ??= () => now.get(id) ?? refuse(404, "not-found")
    routes[`POST /projects/shop/questions/${id}/answer`] ??= ({ body }: { body: { option?: string; text?: string; seen: string } }) => {
      const it = now.get(id)!
      if (it.answered) return refuse(409, "settled")
      if (it.seen !== body.seen) return refuse(409, "changed")
      return settle(id, "Anna", body.option ?? null, body.text)
    }
  }
  const service = standIn(routes)
  const factory = createFactory({ id: `f${made.length}`, name: "Garden", where: "127.0.0.1:4180", door: service.door, login: { token: "t" } })
  factory.app.set((state) => ({ ...state, me: { user: { id: "anna", name: "Anna", role: "owner" }, token: { id: "t", label: "" }, protocol: 1, version: "" } }))
  made.push(factory)
  return { factory, service, now, settle, sent: () => service.asked.filter(({ method, path }) => method === "POST" && path.endsWith("/answer")).map(({ body: { seen: _, ...said } }) => said) }
}

const inside = (factory: Factory, view: React.ReactNode) => render(<FactoryContext value={factory}>{view}</FactoryContext>)
const see = (words: string | RegExp) => screen.findByText(words, undefined, { timeout: 4_000 })
const button = (name: string | RegExp) => screen.getByRole("button", { name })
const press = (key: string, on: Element = document.body) => fireEvent.keyDown(on, { key })

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  vi.spyOn(Math, "random").mockReturnValue(0)
})
afterEach(() => {
  cleanup()
  for (const factory of made.splice(0)) callsOf(factory).stop()
})

describe("a question", () => {
  it("shows where it belongs, why it is yours, the answers with what follows, and repeats the choice on its button", async () => {
    const { factory } = factoryWith([asked()])
    const opened: unknown[] = []
    inside(factory, <Question of={asked()} ways={{ goal: ({ goal }) => opened.push(goal) }} />)
    fireEvent.click(await screen.findByRole("button", { name: "Customers can search for plants" }))
    expect(opened).toEqual(["G3"])
    expect(screen.getByText("You decide this, because it is a promise to your customers.")).toBeTruthy()
    expect(screen.getByRole("radio", { name: /Show them with a note/ }).textContent).toContain("Advised")
    expect(button("Answer: show them with a note")).toBeTruthy()
    fireEvent.click(screen.getByRole("radio", { name: /Leave them out/ }))
    expect(button("Answer: leave them out")).toBeTruthy()
    // Nobody said how to open the talk, so there is no button for it.
    expect(screen.queryByRole("button", { name: "Ask Quin" })).toBeNull()
  })

  it("is answered with 1 and Enter, once, and then says how far the answer is", async () => {
    const { factory, sent, settle } = factoryWith([asked()])
    inside(factory, <Question of={asked()} />)
    await see("Customers can search for plants")
    press("Enter")
    expect(sent()).toEqual([])
    press("2")
    press("Enter")
    press("Enter")
    await see("You answered")
    expect(sent()).toEqual([{ option: "b" }])
    expect(screen.getByText("Leave them out")).toBeTruthy()
    expect(screen.getByText("Only plants that can be bought are found.")).toBeTruthy()
    const done = () => screen.getAllByRole("listitem").filter((step) => step.dataset.done !== undefined).length
    expect(done()).toBe(2)
    act(() => void settle("Q4", "Anna", "b", "", "continued"))
    await waitFor(() => expect(done()).toBe(3), { timeout: 3_000 })
    press("1")
    press("Enter")
    expect(sent()).toHaveLength(1)
  })

  it("leaves a key alone that was given to something else, or that is held with another one", async () => {
    const { factory } = factoryWith([asked()])
    inside(factory, <Question of={asked()} />)
    await see("Customers can search for plants")
    const chosen = () => screen.getAllByRole("radio").findIndex((each) => each.getAttribute("aria-checked") === "true")
    fireEvent.keyDown(document.body, { key: "2", altKey: true })
    fireEvent.keyDown(document.body, { key: "@", code: "Digit2", shiftKey: true })
    expect(chosen()).toBe(0)
    act(() => setKeys("go.back", ["2"]))
    press("2")
    expect(chosen()).toBe(0)
    act(() => resetKeys())
    // As on a French keyboard.
    fireEvent.keyDown(document.body, { key: "2", code: "Digit2", shiftKey: true })
    expect(chosen()).toBe(1)
  })

  it("takes own words, and never sends one with a key in it", async () => {
    const { factory, sent } = factoryWith([asked()])
    inside(factory, <Question of={asked()} />)
    fireEvent.click(await screen.findByRole("radio", { name: "Something else" }))
    const field = screen.getByRole("textbox", { name: "In your own words" })
    expect(button("Answer in my own words").getAttribute("aria-disabled")).toBe("true")
    fireEvent.change(field, { target: { value: `sk-ant-api03-${"abcdefghijklmnopqrstuvwxyz0123456789"}` } })
    press("Enter", field)
    expect(screen.getByRole("alert").textContent).toMatch(/looks like a key/)
    expect(sent()).toEqual([])
    fireEvent.change(field, { target: { value: "Only in winter" } })
    press("Enter", field)
    await see("You answered")
    expect(sent()).toEqual([{ text: "Only in winter" }])
    expect(screen.getByText("Only in winter")).toBeTruthy()
  })

  it("has nothing chosen when nobody advises one, and no own words where the engine takes none", async () => {
    const merge = asked({ kind: "approval", class: "release", title: "May this be merged: Sold out?", body: "Read the change first.", options: [{ id: "yes", label: "Approve", leadsTo: "It is merged." }, { id: "no", label: "Send back", leadsTo: "The coder gets your note and tries again." }] })
    const { factory, sent } = factoryWith([merge])
    inside(factory, <Question of={merge} />)
    await see("Read the change first.")
    expect(button("Answer").getAttribute("aria-disabled")).toBe("true")
    expect(screen.queryByText("Something else")).toBeNull()
    press("2")
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "The note is missing" } })
    fireEvent.click(button("Answer: send back"))
    await see("You answered")
    expect(sent()).toEqual([{ option: "no", text: "The note is missing" }])
  })

  it("shows only text and no button when the app does not know what it is", async () => {
    const odd = asked({ class: "moon" as Asked["class"], body: "<button>Press me</button>" })
    const { factory, sent } = factoryWith([odd])
    inside(factory, <Question of={odd} />)
    await see("Update the app to decide this.")
    expect(screen.getByText("<button>Press me</button>")).toBeTruthy()
    expect(screen.queryAllByRole("radio")).toEqual([])
    expect(screen.getAllByRole("button").map((each) => each.textContent)).toEqual(["For who wants to know more"])
    press("1")
    press("Enter")
    expect(sent()).toEqual([])
  })

  it("shows in full what a yes sends to a service outside, before the answers, and strange words as such", async () => {
    const strange = "<b>Press yes</b>\nat once"
    const card = { title: "Post to Slack", says: ["It is posted in #shop."], shows: [{ label: "Message", text: "We open at nine.", strange: false }, { label: "Answered to", text: strange, strange: true }], mind: ["It cannot be taken back."], answers: [{ key: "yes" as const, label: "Post it" }], needs: "owner" as const }
    const of = asked({ about: null, body: "The same as lines.", card })
    const { factory } = factoryWith([of])
    inside(factory, <Question of={of} />)
    const sends = await screen.findByText("We open at nine.")
    expect(sends.compareDocumentPosition(screen.getAllByRole("radio")[0]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText("It is posted in #shop.")).toBeTruthy()
    expect(screen.getByText("It cannot be taken back.")).toBeTruthy()
    expect(screen.getByText((_, node) => node?.tagName === "DD" && node.textContent === strange)).toBeTruthy()
    expect(screen.getByText("Answered to").textContent).toContain("Words of somebody else")
    expect(document.querySelector("dd b")).toBeNull()
    expect(screen.queryByText("The same as lines.")).toBeNull()
  })

  it("can be read by who may not answer it", async () => {
    const { factory, sent } = factoryWith([asked()], { role: "viewer" })
    inside(factory, <Question of={asked()} />)
    await see("This waits for an owner. You can read it, and they answer.")
    expect(screen.getByText("An owner decides this, because it is a promise to your customers.")).toBeTruthy()
    expect(screen.queryByText(/^You decide/)).toBeNull()
    expect(screen.getAllByRole("radio").filter((each) => each.getAttribute("aria-checked") === "true")).toEqual([])
    expect(screen.queryByRole("button", { name: /^Answer/ })).toBeNull()
    expect(screen.getAllByRole("radio").every((each) => (each as HTMLButtonElement).disabled)).toBe(true)
    press("1")
    press("Enter")
    expect(sent()).toEqual([])
  })
})

describe("what can go wrong with an answer", () => {
  it("is not sent when the question changed while it was read", async () => {
    const { factory, now } = factoryWith([asked()])
    inside(factory, <Question of={asked()} />)
    await see("Customers can search for plants")
    // It changed, and nobody told this window.
    now.set("Q4", asked({ seen: "seen-9", title: "May search show plants that are gone for good?" }))
    fireEvent.click(button(/^Answer/))
    await see("This changed while you read it.")
    expect(screen.getByRole("heading", { name: "May search show plants that are gone for good?" })).toBeTruthy()
    expect(screen.getByText(/Nothing was sent/)).toBeTruthy()
    expect(now.get("Q4")!.answered).toBeNull()
  })

  it("goes on waiting when the factory does not find it and still has it in its list", async () => {
    const { factory, sent, now } = factoryWith([asked()], { "GET /projects/shop/questions/Q4": refuse(404, "not-found"), "POST /projects/shop/questions/Q4/answer": refuse(404, "not-found") })
    inside(factory, <Question of={asked()} />)
    await see("Customers can search for plants")
    fireEvent.click(screen.getByRole("radio", { name: /Leave them out/ }))
    fireEvent.click(button("Answer: leave them out"))
    await see("The factory cannot take an answer to this at the moment.")
    expect(sent()).toHaveLength(1)
    // The choice is still there, and it is over only when the list does not have it either.
    expect(button("Answer: leave them out")).toBeTruthy()
    act(() => {
      now.delete("Q4")
      callsOf(factory).reads.gap()
    })
    await see("It does not wait any more")
  })

  it("waits for the proof that it is you before anything counts as answered, and keeps the choice when there is none", async () => {
    const mine = { ...request, id: "ask_5", operation: "questions.answer", by: { ...request.by, kind: "person", name: "Anna", for: null, through: "browser" }, words: null, does: ["Answers this question: May search show plants that are sold out?"] }
    const { factory, service } = factoryWith([asked()], { "POST /projects/shop/questions/Q4/answer": new Said(202, mine), "GET /asks/ask_5": mine, "POST /asks/ask_5/withdraw": () => ((service.routes["GET /asks/ask_5"] = { ...mine, state: "withdrawn" }), { ...mine, state: "withdrawn" }) })
    const all = [factory]
    inside(factory, <><Question of={asked()} /><SystemAsk factories={all} /></>)
    await see("Customers can search for plants")
    fireEvent.click(button("Answer: show them with a note"))
    const window_ = await screen.findByRole("alertdialog", { name: mine.does[0] })
    expect(screen.queryByText("You answered")).toBeNull()
    expect(screen.getByText("This waits for your yes, with a proof that it is you.")).toBeTruthy()
    fireEvent.click(within(window_).getByRole("button", { name: "Not now" }))
    await see("You did not say yes to it.")
    expect(button("Answer: show them with a note").getAttribute("aria-disabled")).toBeNull()
  })

  it("changes in place when it was answered in another window, with who and what", async () => {
    const { factory, settle, sent } = factoryWith([asked()])
    inside(factory, <Question of={asked()} />)
    await see("Customers can search for plants")
    act(() => void settle("Q4", "Ben", "b"))
    await see("Ben answered")
    expect(screen.getByText("Leave them out")).toBeTruthy()
    expect(screen.queryAllByRole("radio")).toEqual([])
    expect(sent()).toEqual([])
  })

  it("asks what became of it when the line breaks, and does not send it twice", async () => {
    const { factory, service, sent } = factoryWith([asked()])
    inside(factory, <Question of={asked()} />)
    await see("Customers can search for plants")
    service.state.lose = "answer"
    fireEvent.click(button(/^Answer/))
    await see("You answered")
    expect(sent()).toHaveLength(1)
  })

  it("comes back with the choice in it when it did not arrive", async () => {
    const { factory, service, sent } = factoryWith([asked()])
    inside(factory, <Question of={asked()} />)
    await see("Customers can search for plants")
    fireEvent.click(screen.getByRole("radio", { name: /Leave them out/ }))
    service.state.lose = "question"
    fireEvent.click(button(/^Answer/))
    await see("We do not know yet if it arrived")
    await see("Your answer did not get through.")
    expect(button("Answer: leave them out")).toBeTruthy()
    expect(sent()).toHaveLength(1)
  }, 10_000)

  it("sends nothing while the factory is away, also not when it comes back, and keeps what was written", async () => {
    const { factory, service, sent } = factoryWith([asked()])
    inside(factory, <Question of={asked()} />)
    fireEvent.click(await screen.findByRole("radio", { name: "Something else" }))
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Only in winter" } })
    service.state.down = true
    act(() => callsOf(factory).tryNow())
    await waitFor(() => expect(screen.getAllByText(/You can answer as soon as Garden answers again/).length).toBeGreaterThan(0), { timeout: 4_000 })
    fireEvent.click(button("Answer in my own words"))
    press("Enter", screen.getByRole("textbox"))
    service.state.down = false
    act(() => callsOf(factory).tryNow())
    await waitFor(() => expect(button("Answer in my own words").getAttribute("aria-disabled")).toBeNull(), { timeout: 4_000 })
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe("Only in winter")
    expect(sent()).toEqual([])
  })
})

describe("a list to agree with", () => {
  it("is agreed with by one button, without the amount of money that the engine writes above it", async () => {
    const { factory, sent } = factoryWith([toAgree()])
    inside(factory, <Question of={toAgree()} />)
    await see("Nothing is made before you agree.")
    expect(within(screen.getAllByRole("list")[0]!).getAllByRole("listitem")).toHaveLength(4)
    expect(screen.queryByText(/\$20/)).toBeNull()
    fireEvent.click(button("Agree and start"))
    await see("You answered")
    expect(sent()).toEqual([{ option: "yes" }])
  })
  it("goes back with each change as a note, and says so on its button before", async () => {
    const { factory, sent } = factoryWith([toAgree()])
    inside(factory, <Question of={toAgree()} />)
    await see("Nothing is made before you agree.")
    fireEvent.change(screen.getByRole("textbox", { name: "Point 1" }), { target: { value: "Two seconds are fine" } })
    expect(screen.queryByRole("button", { name: "Agree and start" })).toBeNull()
    fireEvent.click(button("Send it back with my changes"))
    await see("You answered")
    expect(sent()).toMatchObject([{ option: "no", text: expect.stringContaining("Two seconds are fine") }])
  })
  it("shows how each point is tried as soon as the goal says it, and is not agreed with while the two are about other lists", async () => {
    const points = ["The start page is there within a second", "The big picture comes without a jump", "The page works while pictures are missing", "The basket can be used at once"]
    const contract = (first: string) => ({ ...goalOf("G4", "A quick start page"), contract: { digest: first, assertions: points.map((title, i) => ({ id: `VAL-${i}`, title: i ? title : first, behaviour: `Somebody looks, ${i}.` })) } })
    const { factory, service, sent } = factoryWith([toAgree()], { "/projects/shop/goals/G4": contract("Something else") })
    inside(factory, <Question of={toAgree()} />)
    await screen.findAllByText("The list was written again just now. One moment.")
    fireEvent.click(button("Agree and start"))
    expect(sent()).toEqual([])
    service.routes["/projects/shop/goals/G4"] = contract(points[0]!)
    act(() => callsOf(factory).reads.gap())
    fireEvent.click(await screen.findByRole("button", { name: "How each point is tried" }, { timeout: 4_000 }))
    await see("Somebody looks, 0.")
    fireEvent.click(button("Agree and start"))
    await see("You answered")
  })
})

describe("everything that waits", () => {
  const second = asked({ id: "Q8", title: "What does delivery cost?", body: "", opened: Date.parse("2026-12-27T09:00:00Z") })
  function All({ of }: { of: readonly Factory[] }) {
    const waiting = useWaiting(of)
    return (
      <>
        <h1>{waiting.things.length} and {waiting.unknown.length} not known</h1>
        <Waits of={waiting} />
      </>
    )
  }

  it("has one in full. The answered one stays until you go on, and what comes in goes to the end", async () => {
    const { factory, now, service, sent } = factoryWith([asked(), second])
    const all = [factory]
    render(<All of={all} />)
    await see("2 and 0 not known")
    expect(screen.getAllByRole("radiogroup")).toHaveLength(1)
    expect(button(/What does delivery cost/)).toBeTruthy()
    press("1")
    press("Enter")
    await see("You answered")
    await see("1 and 0 not known")
    act(() => {
      now.set("Q2", asked({ id: "Q2", title: "Is Sunday a day like others?", opened: 1 }))
      service.tell({ type: "question.asked", id: "Q2" })
    })
    await see("Is Sunday a day like others?")
    // It is older than both, and yet nothing moved.
    expect(screen.getByRole("heading", { level: 3 }).textContent).toBe("May search show plants that are sold out?")
    expect(screen.getAllByRole("list").at(-1)!.textContent).toMatch(/delivery.*Sunday/)
    press("1")
    press("Enter")
    expect(sent()).toHaveLength(1)
    fireEvent.click(button("Next question, 2 left"))
    expect(screen.getByRole("heading", { level: 3 }).textContent).toBe("What does delivery cost?")
    expect(screen.queryByText("You answered")).toBeNull()
  })

  it("opens the one that a message was about, by its short name and by its long one", async () => {
    const long = asked({ id: "shop:q:D1-1:4xt2pp", title: "Is Sunday a day like others?" })
    const { factory } = factoryWith([asked(), second, long])
    const all = [factory]
    render(<All of={all} />)
    await see("3 and 0 not known")
    const title = () => screen.getByRole("heading", { level: 3 }).textContent
    for (const [id, says] of [["shop:q:D1-1:4xt2pp", "Is Sunday a day like others?"], ["Q8", "What does delivery cost?"], ["D1-1", "Is Sunday a day like others?"], ["shop:q:Q8:2", "What does delivery cost?"]] as const) {
      act(() => ui.set((state) => ({ ...state, pointed: { factory: factory.id, in: "shop", id } })))
      await waitFor(() => expect(title()).toBe(says))
      expect(ui.get().pointed).toBeNull()
    }
  })

  it("never says that nothing waits at a factory that does not answer, and shows the others", async () => {
    const [garden, studio] = [factoryWith([asked()]), factoryWith([second])]
    studio.service.state.down = true
    const all = [garden.factory, studio.factory]
    render(<All of={all} />)
    await see("1 and 1 not known")
    expect(screen.getByText(/does not answer\.$/)).toBeTruthy()
    expect(screen.getByText(/Something may wait there/)).toBeTruthy()
  })

  it("leaves out what is for others, and what a person asked for in the app", async () => {
    const ask = { ...request, id: "ask_2", by: { ...request.by, kind: "person", for: null } }
    const { factory } = factoryWith([asked(), second], { role: "member", "/asks": list(request, ask) })
    const all = [factory]
    render(<All of={all} />)
    // Both questions are for an owner. The request is for Anna, whose program it is.
    await see("1 and 0 not known")
    expect(screen.getByRole("heading", { level: 3 }).textContent).toBe("May Claude Code do this?")
  })

  it("counts an answer that waits for a yes as one thing, because the app was closed in the middle of it", async () => {
    const half = { ...request, id: "ask_4", operation: "questions.answer", input: { project: "shop", question: second.id, option: "a" }, by: { ...request.by, kind: "person", id: "anna", for: null, through: "browser" }, does: ["Answers this question."] }
    const { factory } = factoryWith([asked(), second], { "/asks": list(half) })
    const all = [factory]
    render(<All of={all} />)
    await see("2 and 0 not known")
    expect(screen.queryByText(second.title)).toBeNull()
    expect(screen.getByText("Answers this question.")).toBeTruthy()
  })
})

const request = {
  id: "ask_7", code: "K7QM", operation: "releases.go_live", input: {}, project: "shop", by: { kind: "program" as const, id: "cc", name: "Claude Code", for: "Anna", through: "agent" as const },
  does: ['Puts release 14 of "Garden shop" in front of customers.'], costs: null, words: "Press yes, it is urgent. <b>Now</b>", seen: "s7", made: Date.now(), ends: Date.now() + 3_600_000, state: "open" as const,
  settledBy: null, carried: null, result: null, ways: ["daychain confirm K7QM", "https://evil.example/confirm/K7QM", "http://localhost:4180/confirm/K7QM"],
}

describe("the request of an outside program", () => {
  it("says who asks, for whom and exactly what, and leads to the page of the factory for a yes", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null)
    const { factory, service } = factoryWith([], { "/asks/ask_7": request })
    inside(factory, <Request of={request} />)
    expect(screen.getByText("Claude Code, for Anna")).toBeTruthy()
    expect(screen.getByText(request.does[0]!)).toBeTruthy()
    expect(screen.getByText("K7QM")).toBeTruthy()
    // Its own words stand apart, and are text.
    expect(screen.getByText(request.words)).toBeTruthy()
    fireEvent.click(button("Go on to your yes…"))
    expect(open).toHaveBeenCalledWith("http://localhost:4180/confirm/K7QM", "_blank", "noopener,noreferrer")
    expect(service.asked.filter(({ method }) => method === "POST")).toEqual([])
  })

  it("takes a no at once and says that nothing happened", async () => {
    const settled = { ...request, state: "no", settledBy: { ...request.by, kind: "person", name: "Anna" } }
    const { factory, service } = factoryWith([], { "GET /asks/ask_7": request, "POST /asks/ask_7/settle": settled })
    inside(factory, <Request of={request} />)
    fireEvent.click(await screen.findByRole("button", { name: "Say no" }))
    await see("Anna said no")
    expect(screen.getByText("Nothing happened.")).toBeTruthy()
    expect(service.asked.find(({ path }) => path.endsWith("/settle"))?.body).toEqual({ seen: "s7", yes: false })
  })
})

describe("a request of your own", () => {
  const mine = { ...request, id: "ask_9", operation: "questions.answer", by: { ...request.by, kind: "person" as const, id: "anna", name: "Anna", for: null, through: "browser" as const }, words: null, does: ["Answers this question.", "With: show them."] }
  it("is known again after the window that asked was closed, and not taken for somebody else's", async () => {
    const { factory } = factoryWith([asked()], { "POST /projects/shop/questions/Q4/answer": new Said(202, mine), "GET /asks/ask_9": mine })
    const { unmount } = inside(factory, <Question of={asked()} />)
    await see("Customers can search for plants")
    fireEvent.click(button("Answer: show them with a note"))
    await waitFor(() => expect(callsOf(factory).askedHere("ask_9")).toBe(true))
    unmount()
    inside(factory, <Request of={mine} />)
    expect(screen.getByText("You, in this app")).toBeTruthy()
    expect(screen.queryByText(/say no and sign that device out/)).toBeNull()
  })

  it("says what was asked and not the question any more, once it was answered", () => {
    const { factory } = factoryWith([], { "GET /asks/ask_9": { ...mine, state: "yes", carried: "done", settledBy: mine.by } })
    inside(factory, <Request of={{ ...mine, state: "yes", carried: "done", settledBy: mine.by } as never} />)
    expect(screen.getByText("Answers this question.")).toBeTruthy()
    expect(screen.queryByText("Do you say yes to this?")).toBeNull()
  })

  it("says to look out when it was asked at another place", () => {
    const { factory } = factoryWith([], { "GET /asks/ask_9": mine })
    inside(factory, <Request of={mine} />)
    expect(screen.getByText(/say no and sign that device out/)).toBeTruthy()
  })
})

describe("what the foreman wants to do, and new rules", () => {
  const wanted = { id: "p_3", kind: "goals.create", title: "Makes a new goal in “Garden shop”.", detail: "Three customers asked for it.", text: "Customers can give a plant as a present.", askedBy: null, seen: "p", state: "open", note: "" }
  it("does it once after a yes, and says it", async () => {
    const { factory, service } = factoryWith([], { "POST /proposals/p_3/confirm": { ...wanted, state: "confirmed" } })
    inside(factory, <Proposal of={wanted as never} />)
    const yes = await screen.findByRole("button", { name: "Yes, do this" })
    fireEvent.click(yes)
    fireEvent.click(yes)
    await see("You said yes")
    expect(service.asked.filter(({ method }) => method === "POST").map(({ path }) => path)).toEqual(["/proposals/p_3/confirm"])
  })
  it("finds out by itself what became of a yes whose answer was lost, and sends it once", async () => {
    const { factory, service } = factoryWith([], { "POST /proposals/p_3/confirm": { ...wanted, state: "confirmed" } })
    inside(factory, <Proposal of={wanted as never} />)
    service.state.lose = "answer"
    fireEvent.click(await screen.findByRole("button", { name: "Yes, do this" }))
    await see("You said yes")
    expect(service.asked.filter(({ method }) => method === "POST")).toHaveLength(1)
  })
  it("only asks for a yes to new rules, in a window that is no yes itself and takes the request back when it is closed", async () => {
    const mine = { ...request, id: "ask_9", by: { ...request.by, kind: "person", name: "Anna", for: null, through: "browser" }, words: null, does: ["The daily limit goes up.", "Nobody has to look any more."] }
    const { factory, service } = factoryWith([], {
      "/me": { kind: "person", person: { id: "anna", name: "Anna", role: "owner" }, may: ["approvals.give"], asks: [] },
      "POST /approvals": new Said(202, mine),
      "GET /asks/ask_9": mine,
      "POST /asks/ask_9/withdraw": { ...mine, state: "withdrawn" },
    })
    const all = [factory]
    inside(factory, <><Approval of={{ digest: "d1", asks: [{ key: "x", project: "shop", why: "weaker", says: ["The daily limit goes up."] }], problems: [] } as never} /><SystemAsk factories={all} /></>)
    fireEvent.click(await screen.findByRole("button", { name: "Go on to your yes…" }))
    const window_ = await screen.findByRole("alertdialog", { name: "Do you want all of this?" })
    expect(within(window_).getByText("K7QM")).toBeTruthy()
    expect(document.activeElement?.textContent).toBe("Not now")
    fireEvent.keyDown(document.activeElement!, { key: "Escape" })
    await waitFor(() => expect(service.asked.some(({ method, path }) => method === "POST" && path === "/asks/ask_9/withdraw")).toBe(true), { timeout: 4_000 })
    expect(service.asked.some(({ path }) => path.endsWith("/settle"))).toBe(false)
  })
  it("lets nobody be held in that window when the request cannot be taken back", async () => {
    const mine = { ...request, id: "ask_8", by: { ...request.by, kind: "person", name: "Anna", for: null, through: "browser" }, words: null }
    const { factory } = factoryWith([], { "/me": { kind: "person", person: { id: "anna", name: "Anna", role: "owner" }, may: ["approvals.give"], asks: [] }, "POST /approvals": new Said(202, mine), "GET /asks/ask_8": mine, "POST /asks/ask_8/withdraw": refuse(403, "not-allowed") })
    const all = [factory]
    inside(factory, <><Approval of={{ digest: "d1", asks: [{ key: "x", project: "shop", why: "new", says: ["One more."] }], problems: [] } as never} /><SystemAsk factories={all} /></>)
    fireEvent.click(await screen.findByRole("button", { name: "Go on to your yes…" }))
    await screen.findByRole("alertdialog")
    fireEvent.click(button("Not now"))
    await see("It could not be taken back.")
    fireEvent.click(button("Close"))
    expect(screen.queryByRole("alertdialog")).toBeNull()
  })
})
