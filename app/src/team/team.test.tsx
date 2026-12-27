// A colleague on screen, against a factory that answers what the test says. The operations that show the closed computer are
// built elsewhere. Their addresses are put into the table here, in the form of the catalogue.

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { Fetcher } from "../api"
import { callsOf } from "../calls"
import { refuse, standIn } from "../calls/stand-in"
import { createFactory, type Factory } from "../factory"
import { agent, anna, task } from "../goal/samples"
import { FactoryContext } from "../here"
import "../tab-types"
import type { ScreenProps } from "../tabs"
import { OnlyAbout } from "./About"
import { Colleague } from "./Colleague"
import { Everybody } from "./Everybody"
import { useStory } from "./live"

vi.mock("../calls/table", async (original) => {
  const { TABLE } = await original<typeof import("../calls/table")>()
  const at = "~/attempts/{attempt}"
  return {
    TABLE: {
      "agents.watch": `live ${at}/live`,
      "agents.terminal": `get ${at}/terminal`,
      "agents.take_over": `once ${at}/take-over owner`,
      "agents.give_back": `once ${at}/give-back owner`,
      "attempts.story": `get ${at}/story`,
      ...TABLE,
    },
  }
})

const list = (...items: unknown[]) => ({ items, next: null, mark: null })
const ALWAYS = ["agents.list", "agents.get", "attempts.get", "agents.message", "agents.stop", "people.list"]
const INSIDE = ["agents.watch", "agents.terminal", "agents.take_over", "agents.give_back", "attempts.story"]
const KEY = ["sk", "live", "51MadeUpForThisTest9aQx7ZrT2"].join("_")
const mara = agent("coder-1", { name: "Mara", state: "working", task: "T6", attempt: 27, step: "coder", activity: "Writes the code of T6.", since: 1_000 } as never)
const run = (more: object = {}) => ({ id: 27, project: "shop", task: "T6", step: "coder", agent: "coder-1", started: 1_000, ended: null, outcome: "running", detail: "", cost: 0, tokens: 0, ...more })
const tool = (name: string, note: string, more: object = {}) => ({ tool: name, note, ok: true, denied: false, ...more })
const IN = "/projects/shop/attempts/27"
const RUNS = { id: 27, running: true }
const KEPT = { watch: false, story: true }
const made: Factory[] = []
let count = 0

function open(view: React.ReactNode, more: Record<string, unknown> = {}, { can = [...ALWAYS], role = "owner" } = {}) {
  const service = standIn({
    "/me": { kind: "person", person: { id: "anna", name: "Anna", role }, may: can, asks: [] },
    "/status": { words: "", mark: "", name: "Garden", projects: [{ id: "shop", name: "Garden shop", state: "running", holds: [] }] },
    "/projects": list({ id: "shop", name: "Garden shop", state: "running", holds: [], can }),
    "/projects/shop": { id: "shop", name: "Garden shop", state: "running", holds: [], can },
    "/projects/shop/agents": list(mara, agent("coder-2", { name: "Theo", done: 3 } as never)),
    "/projects/shop/agents/coder-1": { agent: mara, attempts: list(run()) },
    "/projects/shop/tasks": list(task("T6", { title: "The sum is right", status: "in_progress", goal: null as never })),
    "/projects/shop/messages": list(),
    "/projects/shop/changes/T6": refuse(404, "not-found"),
    "/people": list(anna),
    [IN]: { attempt: run(), tools: [tool("read", "src/sum.ts"), tool("edit", "src/sum.ts")] },
    [`${IN}/story`]: list(),
    [`${IN}/terminal`]: { lines: "", running: null },
    ...more,
  })
  /** The live lines that are open. */
  const live = new Set<ReadableStreamDefaultController<Uint8Array>>()
  const asked: string[] = []
  const door: Fetcher = async (path, init) => {
    if (!path.includes("/live") || service.state.down) return service.door(path, init)
    asked.push(path)
    const answer = service.routes[`${IN}/live`]
    if (answer) return service.door(path.split("?")[0]!, init)
    return new Response(new ReadableStream<Uint8Array>({ start(to) {
      live.add(to)
      init?.signal?.addEventListener("abort", () => live.delete(to) && to.error(new DOMException("aborted", "AbortError")))
    } }), { headers: { "Content-Type": "text/event-stream" } })
  }
  const write = (id: number, type: string, text: string, ok?: boolean) => {
    for (const line of live) line.enqueue(new TextEncoder().encode(`id: ${id}\ndata: ${JSON.stringify({ id, at: 1_000 + id, type, text, ...(ok === undefined ? {} : { ok }) })}\n\n`))
  }
  const factory = createFactory({ id: `team-${++count}`, name: "Garden", where: "127.0.0.1:4180", door, login: { token: "t" } })
  made.push(factory)
  const page = render(<FactoryContext value={factory}>{view}</FactoryContext>)
  return { service, factory, live, asked, write, page }
}
const see = (words: string | RegExp) => screen.findByText(words, undefined, { timeout: 4_000 })
const at = (arg: string): ScreenProps => ({ project: "shop", arg }) as ScreenProps
const button = (name: string | RegExp) => screen.findByRole("button", { name }, { timeout: 4_000 })

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  vi.spyOn(Math, "random").mockReturnValue(0)
  Element.prototype.scrollTo = () => {}
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  for (const factory of made.splice(0)) callsOf(factory).stop()
})

describe("a colleague at work", () => {
  it("shows what was done where the factory tells no more, and draws nothing of the closed computer", async () => {
    open(<Colleague {...at("coder-1")} />)
    await see("Makes “The sum is right”.")
    await see("Read a file")
    await see("Changed a file")
    expect(screen.queryByRole("radio")).toBeNull()
    expect(screen.queryByRole("button", { name: "Take over" })).toBeNull()
    expect(document.body.textContent).not.toMatch(/\bT6\b/)
  })

  it("never shows the number of a task while its name is not here", async () => {
    open(<Colleague {...at("coder-1")} />, { "/projects/shop/tasks": refuse(500, "broken") })
    await see("At work.")
    expect(document.body.textContent).not.toMatch(/\bT6\b/)
  })

  it("hears live what is written, word by word, and says that it is over when it is", async () => {
    const { write, live, service } = open(<Colleague {...at("coder-1")} />, {}, { can: [...ALWAYS, ...INSIDE] })
    await waitFor(() => expect(live.size).toBe(1), { timeout: 4_000 })
    act(() => write(1, "text", "I read how the basket "))
    act(() => write(2, "text", "adds up."))
    await see("I read how the basket adds up")
    act(() => write(3, "tool", "src/sum.ts", true))
    act(() => write(4, "text", `The key is ${KEY}. <b>Bold</b>`))
    await see(/The key is \[a key, not shown\]/)
    expect(document.body.innerHTML).not.toContain(KEY)
    expect(document.querySelector(".mate b b, .mate-step b")).toBeNull()
    service.routes["/projects/shop/agents/coder-1"] = { agent: { ...mara, state: "idle", task: null, attempt: null }, attempts: list(run({ ended: 9_000, outcome: "accepted" })) }
    act(() => write(5, "ended", ""))
    await waitFor(() => expect(document.querySelector(".mate-ended")).not.toBeNull(), { timeout: 4_000 })
    expect(screen.queryByPlaceholderText("Say something to Mara")).toBeNull()
  })

  it("goes on after the last line when the live line breaks", async () => {
    const { write, live, asked } = open(<Colleague {...at("coder-1")} />, {}, { can: [...ALWAYS, ...INSIDE] })
    await waitFor(() => expect(live.size).toBe(1), { timeout: 4_000 })
    act(() => write(7, "text", "One."))
    await see("One")
    for (const line of [...live]) (live.delete(line), line.close())
    await waitFor(() => expect(asked).toHaveLength(2), { timeout: 4_000 })
    expect(asked[1]).toContain("after=7")
    await waitFor(() => expect(live.size).toBe(1))
    act(() => write(7, "text", "One."))
    act(() => write(8, "tool", "bun test", true))
    act(() => write(9, "text", "Two."))
    await see("Two")
    expect(screen.getAllByText("One")).toHaveLength(1)
  })

  it("draws nothing again as long as the kept story stays the same", async () => {
    const { factory, service } = open(<p>here</p>, { [`${IN}/story`]: list({ at: 1, kind: "text", text: "One." }) }, { can: [...ALWAYS, "attempts.story"] })
    let drawn = 0
    function Seen() {
      drawn += 1
      return <p>{useStory("shop", RUNS, KEPT).lines.map(({ text }) => text).join(" ")}</p>
    }
    render(<FactoryContext value={factory}><Seen /></FactoryContext>)
    await see("One.")
    const before = drawn
    await waitFor(() => expect(service.times(`${IN}/story?limit=200`)).toBeGreaterThan(2), { timeout: 6_000, interval: 100 })
    expect(drawn - before).toBeLessThanOrEqual(1)
    service.routes[`${IN}/story`] = list({ at: 1, kind: "text", text: "One." }, { at: 2, kind: "text", text: " Two." })
    await see("One. Two.")
  }, 12_000)

  it("says that the story could not be read, and never that there is none", async () => {
    open(<Colleague {...at("coder-1")} />, { [IN]: refuse(500, "broken") })
    await see("What Mara did could not be loaded")
    expect(screen.queryByText(/has just begun/)).toBeNull()
  })

  it("shows the terminal with its keys taken out", async () => {
    open(<Colleague {...at("coder-1")} />, { [`${IN}/terminal`]: { lines: `$ env\nSTRIPE_SECRET_KEY=${KEY}\n<img src=x>`, running: "bun run dev" } }, { can: [...ALWAYS, ...INSIDE] })
    fireEvent.click(await screen.findByRole("radio", { name: "Terminal" }, { timeout: 4_000 }))
    await see(/STRIPE_SECRET_KEY=/)
    await see("[a key, not shown]")
    expect(document.body.innerHTML).not.toContain(KEY)
    expect(document.querySelector(".mate-terminal img")).toBeNull()
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain(KEY)
  })
})

describe("saying something, and taking over", () => {
  it("sends the words once, and shows them in the story", async () => {
    const { service } = open(<Colleague {...at("coder-1")} />, { [`POST ${IN}/message`]: { ok: true, says: "It reached Mara." } })
    const field = await screen.findByPlaceholderText("Say something to Mara", undefined, { timeout: 4_000 })
    fireEvent.change(field, { target: { value: "Keep the plant" } })
    fireEvent.click(await button("Send"))
    await see(/You: “Keep the plant”/)
    expect(service.asked.filter(({ path }) => path === `${IN}/message`).map(({ body }) => body)).toEqual([{ text: "Keep the plant" }])
    expect((field as HTMLTextAreaElement).value).toBe("")
  })

  it("keeps the words in the field when they did not arrive", async () => {
    open(<Colleague {...at("coder-1")} />, { [`POST ${IN}/message`]: refuse(409, "not-now", "That attempt has ended.") })
    const field = await screen.findByPlaceholderText("Say something to Mara", undefined, { timeout: 4_000 })
    fireEvent.change(field, { target: { value: "Keep the plant" } })
    fireEvent.click(await button("Send"))
    await see(/That attempt has ended/)
    expect((field as HTMLTextAreaElement).value).toBe("Keep the plant")
    expect(screen.queryByText(/You: “Keep/)).toBeNull()
  })

  it("gives an owner the computer until it is given back", async () => {
    const { service } = open(<Colleague {...at("coder-1")} />, { [`POST ${IN}/take-over`]: { url: "http://127.0.0.1:6080/desk", ends: Date.now() + 600_000 }, [`POST ${IN}/give-back`]: { ok: true, says: "" } }, { can: [...ALWAYS, ...INSIDE] })
    fireEvent.click(await button("Take over"))
    const asks = await screen.findByRole("dialog")
    fireEvent.change(within(asks).getByRole("textbox"), { target: { value: "I look myself." } })
    fireEvent.click(within(asks).getByRole("button", { name: "Take over" }))
    await see("You have the computer.")
    expect(service.asked.find(({ path }) => path === `${IN}/take-over`)?.body).toEqual({ note: "I look myself." })
    expect(screen.queryByRole("button", { name: "Take over" })).toBeNull()
    fireEvent.click(await button("Give it back"))
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Give it back" }))
    await waitFor(() => expect(screen.queryByText("You have the computer.")).toBeNull(), { timeout: 4_000 })
    expect(service.times(`POST ${IN}/give-back`)).toBe(1)
    await button("Take over")
  })

  it("forgets the way in when the time is up", async () => {
    open(<Colleague {...at("coder-1")} />, { [`POST ${IN}/take-over`]: { url: "http://127.0.0.1:6080/desk?pass=1", ends: Date.now() + 400 } }, { can: [...ALWAYS, ...INSIDE] })
    fireEvent.click(await button("Take over"))
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Take over" }))
    await see(/The time was up/)
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain("pass=1")
  })

  it("can take over again when the time was up", async () => {
    open(<Colleague {...at("coder-1")} />, { [`POST ${IN}/take-over`]: { url: "http://127.0.0.1:6080/desk", ends: Date.now() - 1 } }, { can: [...ALWAYS, ...INSIDE] })
    fireEvent.click(await button("Take over"))
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Take over" }))
    await see(/The time was up/)
    await button("Take over")
  })

  it.each(["viewer", "member"])("draws no way to take over for a %s", async (role) => {
    open(<Colleague {...at("coder-1")} />, {}, { can: [...ALWAYS, ...INSIDE].filter((name) => !/take_over|give_back/.test(name) && !(role === "viewer" && /message|stop/.test(name))), role })
    await see("Makes “The sum is right”.")
    await screen.findByRole("radio", { name: "Terminal" }, { timeout: 4_000 })
    expect(screen.queryByRole("button", { name: "Take over" })).toBeNull()
    expect(screen.queryAllByPlaceholderText("Say something to Mara")).toHaveLength(role === "viewer" ? 0 : 1)
  })
})

it("keeps what was said to one try away from the try with the same number in another factory", async () => {
  const more = { [`POST ${IN}/message`]: { ok: true, says: "" } }
  open(<Colleague {...at("coder-1")} />, more)
  fireEvent.change(await screen.findByPlaceholderText("Say something to Mara", undefined, { timeout: 4_000 }), { target: { value: "Only for here" } })
  fireEvent.click(await button("Send"))
  await see(/You: “Only for here”/)
  cleanup()
  open(<Colleague {...at("coder-1")} />, more)
  await see("Read a file")
  expect(screen.queryByText(/Only for here/)).toBeNull()
})

describe("the team", () => {
  it("says who is at work on what, and who is free", async () => {
    open(<Everybody />)
    await see("One at work now, one free.")
    await see("Makes “The sum is right”")
    await see("3 pieces of work accepted so far")
  })

  it("does not call a team empty that could not be read", async () => {
    open(<Everybody />, { "/projects/shop/agents": refuse(500, "broken") })
    await see("The team of Garden shop could not be loaded")
    expect(screen.queryByText("Nobody works here yet")).toBeNull()
  })
})

it("tells what somebody did, each with how it ended", async () => {
  const theo = agent("coder-2", { name: "Theo", done: 1, refused: 1 } as never)
  open(<OnlyAbout project="shop" read={{ agent: theo, attempts: list(run({ id: 9, agent: "coder-2", outcome: "accepted", ended: 2_000 }), run({ id: 8, agent: "coder-2", outcome: "rejected", ended: 1_500 })) } as never} />)
  await see("Made “The sum is right”")
  await see("Made “The sum is right”, and it was sent back")
})
