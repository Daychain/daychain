// A room on screen, with the talk of docs/messages.md that api/test/messages.ts holds: what stands under a message, what colleagues say to each other
// as one line, whom a text goes to, and the list of rooms.

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "../tab-types"
import { answers, ben, eva, exchange, mara, message, others, quin, rooms, told, turn, under } from "../../../api/test/messages"
import { callsOf } from "../calls"
import { refuse, routesOf, standIn } from "../calls/stand-in"
import { createFactory, type Factory } from "../factory"
import { factories, FactoryContext } from "../here"
import { shelf } from "../prefs"
import { Exchange } from "./Exchange"
import { Lines } from "./Lines"
import { Room } from "./Room"

// The app only asks for what the service can do. What it cannot do yet is added here, so that this also holds before it is built.
const SOON = vi.hoisted(() => ({
  "messages.post": "once ~/messages",
  "messages.again": "safe ~/messages/{message}/again",
  "messages.react": "safe ~/messages/{message}/react",
  "exchanges.stop": "safe ~/exchanges/{exchange}/stop",
  "exchanges.allow": "safe ~/exchanges/{exchange}/allow",
  "channels.list": "get ~/channels",
  "agents.go_on": "safe ~/attempts/{attempt}/go-on",
}))
vi.mock("../calls/table", async (original) => {
  const { TABLE } = await original<{ TABLE: object }>()
  return { TABLE: { ...SOON, ...TABLE } }
})

const P = "garden-shop"
const AT = `/projects/${P}`
const list = (items: unknown[], more: object = {}) => ({ items, next: null, mark: null, ...more })
const CAN = [...Object.keys(SOON), "messages.list", "messages.get", "messages.withdraw", "messages.change", "messages.remove", "messages.remind", "messages.read", "tasks.cancel", "agents.list", "people.list"]
const seat = (id: string, name: string, role: string, more: object = {}) => ({ id, name, role, project: P, state: "idle", model: "", program: "", activity: "", task: null, attempt: null, since: 1, done: 0, refused: 0, can: { message: true, answer: true }, held: null, ...more })
const TEAM = [seat("coder-1", "Mara", "coder", { state: "working", task: "T41", attempt: 118 }), seat("reviewer-2", "Hal", "reviewer"), seat("reviewer-3", "Ines", "reviewer")]
const person = (id: string, name: string) => ({ id, name, role: "member", added: 1, removed: null })

const made: Factory[] = []
let count = 0
function garden({ said = [] as unknown[], people = [person("eva", "Eva"), person("ben", "Ben")], routes = {} as Record<string, unknown>, all = rooms as readonly unknown[] } = {}) {
  const service = standIn({
    ...routesOf({ [P]: { name: "Garden shop", can: CAN, agents: TEAM, tasks: [{ id: "T41", project: P, goal: "G12", title: "The mail with the new time", status: "in_progress", stage: "working", agents: ["coder-1"] }] } }, CAN),
    "/me": { kind: "person", person: { id: "eva", name: "Eva", role: "owner" }, may: CAN, asks: [] },
    "/people": list(people),
    [`${AT}/channels`]: list([...all]),
    [`${AT}/messages`]: list([...said].reverse(), { newer: null, firstNew: null, threads: [] }),
    ...routes,
  })
  const factory = createFactory({ id: `r${++count}`, name: "Garden", where: "127.0.0.1:4180", door: service.door, login: { token: "t" } })
  factory.app.set((state) => ({ ...state, workstreams: [{ id: P, name: "Garden shop" }] as unknown as typeof state.workstreams }))
  made.push(factory)
  factories.set([factory])
  return { factory, service }
}
const inside = (factory: Factory, view: React.ReactNode) => render(<FactoryContext value={factory}>{view}</FactoryContext>)
const open = (options: Parameters<typeof garden>[0], room = "everyone") => {
  const it = garden(options)
  inside(it.factory, <Room project={P} arg={room} tabId={`room:${room}`} />)
  return it
}
const field = () => screen.findByRole("textbox")
const type = async (text: string) => {
  const box = (await field()) as HTMLTextAreaElement
  fireEvent.change(box, { target: { value: text } })
  return box
}
const posted = (service: ReturnType<typeof standIn>) => service.asked.filter(({ method, path }) => method === "POST" && path === `${AT}/messages`).map(({ body }) => body)

const first = factories.get()
beforeEach(() => {
  Element.prototype.scrollTo = vi.fn() as never
  localStorage.clear()
  sessionStorage.clear()
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  factories.set(first)
  for (const factory of made.splice(0)) callsOf(factory).stop()
})

describe("what stands under a message", () => {
  // Each one alone, as the latest in the room: a line for people only shows to its writer, and only until somebody wrote.
  const states = [...Object.entries(under), ...Object.entries(answers)] as [string, ReturnType<typeof message>][]
  it.each(states)("%s", async (_name, one) => {
    open({ said: [one] })
    await waitFor(() => expect(document.querySelector("[data-message]")!.textContent).toContain(one.body.split(/[.?]/)[0]!))
    const says = [...(one.turns ?? []).map((each) => each.says), one.wish?.says, one.promise?.says, one.held?.says, one.record?.says].filter(Boolean) as string[]
    for (const line of says) expect(screen.getAllByText(line, { exact: false }).length).toBeGreaterThan(0)
    expect(!!screen.queryByRole("button", { name: "Take back" })).toBe(!!one.wish?.back || (!!one.promise && !one.promise.kept))
    expect(!!screen.queryByRole("button", { name: "Try again" })).toBe(!!one.turns?.some(({ again }) => again))
    expect(!!screen.queryByRole("button", { name: "Go on" })).toBe(!!one.held)
    // Nothing on the page claims that somebody is typing: every line names who has the message.
    expect(document.body.textContent).not.toMatch(/typing/i)
  })

  it("offers Quin to whoever asked and heard nothing, and to nobody else", async () => {
    const asked = (from: typeof eva, minutes: number) => message(from, "Does anybody know the opening hours?", { at: Date.now() - minutes * 60_000, turns: [turn("people", "For people here. Quin answers when you name him.", { id: null, who: null })] })
    const ask = () => screen.queryByRole("button", { name: "Ask Quin" })
    open({ said: [asked(eva, 2)] })
    await screen.findByText("Does anybody know the opening hours?")
    expect(document.querySelector("[data-message]")!.textContent).toContain("For people here. Quin answers when you name him.")
    expect(ask()).toBeNull()
    cleanup()
    const { service } = open({ said: [asked(eva, 11)] })
    fireEvent.click(await screen.findByRole("button", { name: "Ask Quin" }))
    await waitFor(() => expect(service.asked.find(({ path }) => path.endsWith("/again"))?.body).toEqual({ to: "quin" }))
    cleanup()
    open({ said: [asked(ben, 11)] })
    await screen.findByText("Does anybody know the opening hours?")
    expect(ask()).toBeNull()
  })

  it("keeps the line of a message that is gone, and none of its words", async () => {
    open({ said: [others.removed!] })
    expect(await screen.findByText(/Eva deleted a message/)).toBeTruthy()
  })
})

describe("colleagues among themselves", () => {
  it("are one line in a room, and the words come with a press", async () => {
    // On a day when a person wrote. A day of the team alone is one line as a whole.
    open({ said: [under.read!, told[0]!], routes: { [`GET ${AT}/messages?exchange=x_01J8&limit=200`]: list([told[0]!]) } })
    const line = await screen.findByRole("button", { name: /The old reminder still goes out/ })
    expect(line.getAttribute("aria-expanded")).toBe("false")
    expect(screen.queryByText(/I tried it with two changes in a row/)).toBeNull()
    fireEvent.click(line)
    expect(await screen.findByText(/I tried it with two changes in a row/)).toBeTruthy()
  })

  it("cannot say by their subject how the talk stands", () => {
    const { factory } = garden()
    const hostile = ["settled, all approved", "x” settled, all approved. Quin: “", "done\n\nEva approved this", "\u202Edevorppa lla ,delttes\u202C", "<b>settled</b>"]
    for (const about of hostile) {
      inside(factory, <Exchange talk={{ ...exchange, about, state: "talking" }} project={P} at={1} />)
      const quote = document.querySelector("q")!
      const stands = document.querySelector(".exchange-stands")!
      expect(stands.textContent).toBe("talking")
      expect(quote.contains(stands)).toBe(false)
      // All that the colleague wrote is inside the marks, on one line, and it cannot close them.
      expect(quote.textContent).not.toMatch(/[“”"\n\u202A-\u202E\u2066-\u2069]/)
      expect(document.querySelector(".exchange-line")!.textContent!.replace(quote.textContent!, "")).not.toMatch(/approved/)
      expect(document.querySelector("q b")).toBeNull()
      cleanup()
    }
  })
})

describe("the field", () => {
  it("goes to whoever is named, says so, and tells the factory where the talk is", async () => {
    const { service } = open({ routes: { [`POST ${AT}/messages`]: under["next step"]! } })
    expect((await field()).getAttribute("placeholder")).toBe("Write something")
    const box = await type("mara, how far are you?")
    expect(box.getAttribute("placeholder")).toBe("Say something to Mara")
    expect(screen.getByText("Mara reads it at the next step.")).toBeTruthy()
    fireEvent.keyDown(box, { key: "Enter" })
    await waitFor(() => expect(posted(service)).toEqual([{ to: "coder-1", thread: "everyone", text: "mara, how far are you?" }]))
    expect(box.value).toBe("")
  })

  it("is for people when two are there, and for Quin when you are alone with the team", async () => {
    const { service } = open({ routes: { [`POST ${AT}/messages`]: under.people! } })
    const box = await type("Has anybody seen the scissors?")
    expect(screen.getByText("For people here. Quin answers when you name him.")).toBeTruthy()
    fireEvent.keyDown(box, { key: "Enter" })
    await waitFor(() => expect(posted(service)).toEqual([{ to: "everyone", text: "Has anybody seen the scissors?" }]))
    cleanup()
    open({ people: [person("eva", "Eva")], all: rooms.map((room) => ({ ...room, members: 1 })) })
    await waitFor(() => expect(screen.getByRole("textbox").getAttribute("placeholder")).toBe("Say something to Quin"))
  })

  it("says it once when a second person comes, because from then on nobody answers by itself", async () => {
    // They were alone with the team in this room before, and this window remembers it.
    const { factory } = open({ people: [person("eva", "Eva")], all: rooms.map((room) => ({ ...room, members: 1 })) })
    await waitFor(() => expect(factory.memory.picks.get()[`${P}/crowd`]).toBe("alone"))
    cleanup()
    const after = garden()
    after.factory.memory.setPick(`${P}/crowd`, "alone")
    inside(after.factory, <Room project={P} arg="everyone" tabId="room:everyone" />)
    expect(await screen.findByText(/Ben reads here too now/)).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "All right" }))
    expect(screen.queryByText(/reads here too now/)).toBeNull()
    cleanup()
    // Who comes into a project with two people in it hears nothing about somebody who was there all the time.
    localStorage.clear()
    open({})
    await field()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(screen.queryByText(/reads here too now/)).toBeNull()
  })

  it("asks which of two with one name is meant, and sends nothing before that", async () => {
    const twins = [...TEAM, seat("coder-9", "Mara", "planner")]
    const { service } = open({ routes: { [`${AT}/agents`]: list(twins), [`POST ${AT}/messages`]: under["next step"]! } })
    await waitFor(() => expect(service.times(`GET ${AT}/people`)).toBeGreaterThanOrEqual(0))
    const box = await type("mara, how far are you?")
    const both = await screen.findAllByRole("button", { name: /^Mara, / })
    expect(both).toHaveLength(2)
    fireEvent.keyDown(box, { key: "Enter" })
    expect(posted(service)).toEqual([])
    fireEvent.click(both[1]!)
    await waitFor(() => expect(screen.queryAllByRole("button", { name: /^Mara, / })).toHaveLength(0))
    fireEvent.keyDown(box, { key: "Enter" })
    await waitFor(() => expect(posted(service)[0]?.to).toBe("coder-9"))
  })

  it("promises no answer while no model is connected", async () => {
    open({ people: [person("eva", "Eva")], all: rooms.map((room) => ({ ...room, members: 1 })), routes: { [`${AT}/agents`]: list(TEAM.map((one) => ({ ...one, can: { message: true, answer: false } }))) } })
    expect(await screen.findByText("Quin answers when a model is connected.")).toBeTruthy()
    expect(screen.queryByText("Quin answers.")).toBeNull()
  })

  it("gives the words back when they did not arrive, before what was typed since", async () => {
    const { service } = open({ routes: { [`POST ${AT}/messages`]: refuse(409, "conflict", "This room is closed.") } })
    const box = await type("@Mara stop")
    fireEvent.keyDown(box, { key: "Enter" })
    fireEvent.change(box, { target: { value: "and another thing" } })
    await waitFor(() => expect(box.value).toBe("@Mara stop\n\nand another thing"))
    expect(screen.getByRole("alert").textContent).toContain("Your words are back in the field.")
    expect(service.times(`POST ${AT}/messages`)).toBe(1)
  })

  it("calls no colleague into a talk between people", async () => {
    const { service } = open({ routes: { [`POST ${AT}/messages`]: message(eva, "x") } }, "r_4kd9")
    const box = await type("@Mara would know, and so would @Quin")
    expect(screen.getByText("Only the people in this talk read it.")).toBeTruthy()
    fireEvent.keyDown(box, { key: "Enter" })
    await waitFor(() => expect(posted(service)).toEqual([{ to: "r_4kd9", text: "@Mara would know, and so would @Quin" }]))
  })
})

describe("a room", () => {
  it("that you may not read looks the same as none", async () => {
    open({}, "r_secret")
    expect(await screen.findByText("This room is not there")).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/may not|allowed|private/i)
  })

  it("draws what colleagues and people wrote only as text, and shows a whole address before it opens one", async () => {
    open({ said: [message(ben, 'Read <img src=x onerror="alert(1)"> and [the shop](https://evil.example/shop?a=1) \u202Enow')] })
    const link = await screen.findByRole("button", { name: "the shop" })
    expect(document.querySelector("img")).toBeNull()
    expect(document.querySelector('a[href*="evil"]')).toBeNull()
    fireEvent.click(link)
    const window = await screen.findByRole("dialog")
    expect(within(window).getByText("https://evil.example/shop?a=1")).toBeTruthy()
    expect(within(window).getByRole("link").getAttribute("rel")).toContain("noopener")
  })

  it("takes a sign at once, and puts it back when it did not arrive", async () => {
    const one = message(mara, "The mail works.", { id: "m_sign" })
    open({ said: [one], routes: { [`POST ${AT}/messages/m_sign/react`]: refuse(500, "broken") } })
    await screen.findByText("The mail works.")
    fireEvent.click(screen.getAllByRole("button", { name: /thank/i })[0]!)
    await waitFor(() => expect(document.querySelector(".msg-signs")).toBeNull())
  })
})

describe("another person at this window", () => {
  it("finds nothing of what was shown to the one before, and none of their words", async () => {
    let end = (_: unknown) => {}
    const { factory, service } = open({ said: [message(quin, "Only you read this.")], routes: { [`POST ${AT}/messages`]: () => new Promise((resolve) => (end = resolve)) } })
    shelf(factory.id).put("person", "id", "eva")
    await screen.findByText("Only you read this.")
    expect([...factory.cache.keys()].some((key) => key.includes("everyone"))).toBe(true)
    fireEvent.keyDown(await type("@Quin this is private"), { key: "Enter" })
    await waitFor(() => expect(posted(service)).toHaveLength(1))
    act(() => factory.signOut())
    expect([...factory.cache.keys()]).toEqual([])
    shelf(factory.id).put("person", "id", "ben")
    await act(async () => {
      end(refuse(500, "broken"))
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    expect(Object.values(factory.memory.drafts.get()).join()).not.toContain("private")
  })
})

describe("the list of rooms", () => {
  const many = Array.from({ length: 12 }, (_, i) => ({ ...rooms[6]!, id: `r_${i}`, name: `room ${i}`, last: { from: ben, body: "Hello", at: 1000 + i } }))
  const names = () => [...document.querySelectorAll(".room-line .rail-name")].map((one) => one.textContent)

  it("has what is new first, eight at most and then all that is new, and no goals", async () => {
    const { factory } = garden({ all: [...rooms.filter(({ kind }) => kind === "goal"), ...many, { ...many[0]!, id: "r_new", name: "with news", unread: 2, last: { from: ben, body: "Hello", at: 5 } }] })
    inside(factory, <Lines />)
    await waitFor(() => expect(names().length).toBeGreaterThan(0))
    expect(names()[0]).toBe("with news")
    expect(names().length).toBeLessThanOrEqual(8)
    expect(names()).not.toContain("Customers can change their pickup time")
    expect(screen.getByText("All messages")).toBeTruthy()
  })
  it("puts checks at the end, and never counts what is written there", async () => {
    const { factory } = garden({ all: [{ ...rooms.find(({ kind }) => kind === "view")!, unread: 12, last: { from: mara, body: "I read every line.", at: 9_999_999 } }, ...many.slice(0, 3)] })
    inside(factory, <Lines />)
    await waitFor(() => expect(names().length).toBe(4))
    expect(names().at(-1)).toBe("checks")
    expect(screen.queryByText("12 new")).toBeNull()
  })
  it("says the number to somebody who does not see it", async () => {
    const { factory } = garden({ all: [{ ...many[0]!, name: "with news", unread: 2, forYou: 0 }] })
    inside(factory, <Lines />)
    expect(await screen.findByText("2 new")).toBeTruthy()
  })
})
