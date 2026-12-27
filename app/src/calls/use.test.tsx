// What a screen gets from the calls: its own factory's answers, one press that is one change, and what it may draw.

import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { errors } from "../../../api/operations/errors"
import type { Factory } from "../factory"
import { FactoryContext } from "../here"
import { createStore } from "../store"
import { callsOf, detailsOf, fateOf, useCan, useChange, useEach, useList, useRead, wordsOf } from "./index"
import { problem } from "./line"
import { Said, standIn } from "./stand-in"

const page = (...ids: string[]) => ({ items: ids.map((id) => ({ id })), next: null, mark: null })
const me = (role: string, more: object = {}) => ({ kind: "person", person: { id: "anna", name: "Anna", role }, may: ["goals.create", "goals.list"], asks: ["goals.cancel"], ...more })
const made: Factory[] = []
/** As much of a factory as the calls need. */
function factoryOf(id: string, routes: Record<string, unknown>) {
  const service = standIn(routes)
  const login = createStore<{ token: string | null }>({ token: "t" })
  const factory = { id, door: service.door, login, ended: () => login.set({ token: null }) } as unknown as Factory
  made.push(factory)
  return { factory, service }
}
const inside = (factory: Factory, view: React.ReactNode) => render(<FactoryContext value={factory}>{view}</FactoryContext>)
const settle = (done: () => boolean, timeout = 4_000) => waitFor(() => expect(done()).toBe(true), { timeout, interval: 10 })

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  vi.spyOn(Math, "random").mockReturnValue(0)
})
afterEach(() => {
  cleanup()
  for (const factory of made.splice(0)) callsOf(factory).stop()
})

describe("useRead and useList", () => {
  it("say loading, there, and what went wrong", async () => {
    const { factory, service } = factoryOf("a", { "/projects/shop/goals": page("G1") })
    function Goals() {
      const goals = useRead("goals.list", { project: "shop" })
      const [tasks] = useList("tasks.list", { project: "shop" })
      return <p>{goals.is}: {goals.data?.items.length ?? "nothing known"}. {tasks.is === "failed" && wordsOf(tasks.why, "Garden").what}</p>
    }
    inside(factory, <Goals />)
    expect(screen.getByText(/loading: nothing known/)).toBeTruthy()
    await settle(() => !!screen.queryByText("there: 1. This is not there any more."))
    // A new object with the same words is the same question.
    expect(service.times("/projects/shop/goals")).toBe(1)
  })

  it("ask nothing while there is nothing to ask", () => {
    const { factory, service } = factoryOf("a", {})
    function Goal({ goal }: { goal: string | null }) {
      return <p>{useRead("goals.get", goal === null ? null : { project: "shop", goal }).is}</p>
    }
    inside(factory, <Goal goal={null} />)
    expect(screen.getByText("loading")).toBeTruthy()
    expect(service.asked).toEqual([])
  })
})

describe("useEach", () => {
  it("shows each factory as it is, and the one that is away holds up nobody", async () => {
    const [garden, studio] = [factoryOf("garden", { "/projects": page("garden") }), factoryOf("studio", { "/projects": page("studio") })]
    studio.service.state.down = true
    const all = [garden.factory, studio.factory]
    let drawn = 0
    function Projects() {
      drawn += 1
      return <ul>{useEach(all, "projects.list", {}).map(({ factory, got }) => <li key={factory.id}>{factory.id} {got.is} {got.data?.items.map(({ id }) => id)}</li>)}</ul>
    }
    render(<Projects />)
    await settle(() => !!screen.queryByText("garden there garden") && !!screen.queryByText(/studio failed/))
    expect(drawn).toBeLessThan(6)
    studio.service.state.down = false
    callsOf(studio.factory).tryNow()
    await settle(() => !!screen.queryByText("studio there studio"))
  })
})

describe("useChange", () => {
  function Send({ name }: { name: "goals.create" }) {
    const { now, busy, send, again } = useChange(name)
    return (
      <>
        <button type="button" disabled={busy} onClick={() => void send({ project: "shop", title: "Search" }, { says: "your goal" })}>Send</button>
        <button type="button" onClick={again}>Again</button>
        <p>{now.is}{now.is === "asks" && ` ${now.ask.code}`}{(now.is === "no" || now.is === "lost") && ` ${wordsOf(now.why, "Garden").what}`}</p>
      </>
    )
  }

  it("sends once, whatever is pressed, and says what became of it", async () => {
    const { factory, service } = factoryOf("a", { "POST /projects/shop/goals": { id: "G1" } })
    service.state.slow = 20
    inside(factory, <Send name="goals.create" />)
    const button = screen.getByText("Send") as HTMLButtonElement
    act(() => {
      button.click()
      button.click()
    })
    expect(button.disabled).toBe(true)
    await settle(() => !!screen.queryByText("done"))
    expect(service.times("POST /projects/shop/goals")).toBe(1)
    act(() => screen.getByText("Again").click())
    expect(screen.getByText("idle")).toBeTruthy()
  })

  it("says that it does not know, and then that nothing was done", async () => {
    const { factory, service } = factoryOf("a", { "POST /projects/shop/goals": { id: "G1" } })
    service.state.lose = "question"
    inside(factory, <Send name="goals.create" />)
    act(() => screen.getByText("Send").click())
    await settle(() => !!screen.queryByText("unsure"))
    await settle(() => !!screen.queryByText("no This did not get through."), 9_000)
  }, 12_000)

  it("shows the request that waits for a yes, and its end", async () => {
    let ask = { id: "ask_1", code: "K7QM", operation: "goals.create", state: "open", does: [], ways: [], result: null as unknown }
    const { factory, service } = factoryOf("a", { "POST /projects/shop/goals": new Said(202, ask), "/asks/ask_1": () => ask })
    inside(factory, <Send name="goals.create" />)
    act(() => screen.getByText("Send").click())
    await settle(() => !!screen.queryByText("asks K7QM"))
    ask = { ...ask, state: "yes", result: { id: "G1" } }
    await settle(() => service.lines() === 1)
    service.tell({ type: "ask.settled", id: "ask_1", project: null })
    await settle(() => !!screen.queryByText("done"))
  })
})

describe("useCan", () => {
  function Button() {
    return <p>{(["goals.create", "goals.cancel", "goals.pause" as "goals.create", "invites.create"] as const).map((name) => useCan(name, "shop")).join(" ")}</p>
  }
  it("tells what the project, the person and the line allow", async () => {
    const can = ["goals.create", "goals.cancel"]
    const { factory, service } = factoryOf("a", { "/me": me("member"), "/projects/shop": { id: "shop", can } })
    inside(factory, <Button />)
    expect(screen.getByText("unknown unknown unknown unknown")).toBeTruthy()
    // It cannot pause a goal, so nothing is drawn. Inviting is not up to a member, and has nothing to do with the project.
    await settle(() => !screen.queryByText(/unknown/))
    expect(screen.getByText(/^yes yes no/)).toBeTruthy()
    service.state.down = true
    service.drop()
    await settle(() => !!screen.queryByText(/^away away no/))
  })
})

describe("the words", () => {
  it("are there for everything that can go wrong, without a code or a number in them", () => {
    for (const code of Object.keys(errors)) {
      const { what, now } = wordsOf(problem(code, "Title", "The service says what the matter is."), "Garden")
      expect(what, code).toMatch(/^[A-Z].*\.$/)
      expect(`${what} ${now}`, code).not.toMatch(/rq_|\b\d{3}\b|undefined/)
      if (code.includes("-")) expect(`${what} ${now}`).not.toContain(code)
    }
  })

  it("never say of a change that it was not sent when nobody knows that", () => {
    for (const is of ["looking", "arrived", "not", "lost"] as const) expect(Object.values(fateOf({ says: "your answer", is })).join(" ")).not.toMatch(/not sent/)
    expect(wordsOf(problem("not-done", "", ""), "Garden").now).toBe("Nothing was done. You can send it again.")
  })

  it("keep the number for who has to look into it", () => {
    expect(detailsOf({ ...problem("broken", "Something broke", "It broke."), request: "rq_7" }, 0)).toBe("Something broke. It broke.\nCode: broken\nNumber: rq_7\nTime: 1970-01-01T00:00:00.000Z")
  })
})
