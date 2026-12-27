// The review of a change on screen, against a factory that answers what the test says.

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { callsOf } from "../calls"
import { refuse } from "../calls/stand-in"
import { createFactory, type Factory } from "../factory"
import { FactoryContext } from "../here"
import type { ScreenProps } from "../tabs"
import { Review } from "./Review"
import { agent, anna, attempt, change, CODE, diffOf, diffs, factoryWith, list, READS, remark, TESTS } from "./samples"

/** What the keys do here. That a key finds its action needs the whole app, and is seen in the browser. */
const hands = new Set<{ id: string; run: () => void; ready: () => boolean }>()
vi.mock("../actions", async (real) => ({ ...(await real<typeof import("../actions")>()), offer: (hand: { id: string; run: () => void; ready: () => boolean }) => (hands.add(hand), () => void hands.delete(hand)) }))
const does = async (id: string) => act(async () => [...hands].findLast((hand) => hand.id === id && hand.ready())!.run())

const made: Factory[] = []
function open(service = factoryWith()) {
  const factory = createFactory({ id: "shop-factory", name: "Garden", where: "127.0.0.1:4180", door: service.door, login: { token: "t" } })
  made.push(factory)
  const drawn = render(<FactoryContext value={factory}><Review {...({ project: "shop", arg: "T4" } as ScreenProps)} /></FactoryContext>)
  return { service, factory, ...drawn }
}
/** Closes the app: what it kept is all that the next one knows. */
const leave = (unmount: () => void, factory: Factory) => (unmount(), factory.memory.flush(), callsOf(factory).stop())
const see = (words: string | RegExp) => screen.findByText(words, undefined, { timeout: 4_000 })
/** The code of a line is drawn in pieces: colours, what changed in it, what was found. */
const isLine = (words: string) => (_: string, at: Element | null) => at?.tagName === "CODE" && at.textContent!.includes(words)
const line = (words: string) => screen.findAllByText(isLine(words), undefined, { timeout: 4_000 }).then((all) => all[0]!)
const noLine = (words: string) => expect(screen.queryAllByText(isLine(words))).toEqual([])
const button = (name: string | RegExp) => screen.findByRole("button", { name }, { timeout: 4_000 })
const press = async (name: string | RegExp) => fireEvent.click(await button(name))
/** Presses the number of a line, as a mouse or a finger does. */
const onLine = async (name: string, file = "src/move.ts") => {
  await line("const open")
  const at = within(document.querySelector(`[data-file="${file}"]`) as HTMLElement).getByRole("button", { name })
  fireEvent.click(at)
}
async function write(words: string) {
  fireEvent.change(await screen.findByRole("textbox", { name: /What about/ }), { target: { value: words } })
  await press("Keep the note")
}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  Element.prototype.scrollTo = () => {}
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  for (const factory of made.splice(0)) callsOf(factory).stop()
})

describe("a change to read", () => {
  it("says first in words what it is, who made it and for what, and then its lines", async () => {
    open()
    expect((await see("People can move an appointment")).tagName).toBe("H1")
    await see("It can be moved now.")
    await see("The basket remembers")
    await see("Somebody else reads it")
    await line("const open = false")
    expect(screen.getByRole("navigation", { name: "Files" }).textContent).toContain("move.ts")
    expect(screen.getAllByText("move.test.ts").length).toBeGreaterThan(0)
  })

  it("has no number to press and no field for somebody who may only read", async () => {
    open(factoryWith({}, READS, "viewer"))
    await line("const open = false")
    await see("You can read all of it. People who may change things here can write notes.")
    expect(screen.queryByRole("button", { name: /Write/ })).toBeNull()
  })

  it("says that the lines could not be read, and never that there are none", async () => {
    const { service } = open(factoryWith({ "/projects/shop/changes/T4/diff": refuse(500, "broken") }))
    await button("Read the lines again")
    expect(screen.queryByText(/Nothing was written/)).toBeNull()
    // What it is in words is there all the same.
    expect(screen.getByText("People can move an appointment")).toBeTruthy()
    service.routes["/projects/shop/changes/T4/diff"] = diffs(CODE)
    await press("Read the lines again")
    await line("const open = false")
  })

  it("says that notes could not be read, and still shows the lines", async () => {
    open(factoryWith({ "/projects/shop/changes/T4/comments": refuse(500, "broken") }))
    await line("const open = false")
    await see(/The notes on this change/)
  })

  it("keeps text as text, and names a sign that nobody sees", async () => {
    const { container } = open(factoryWith({ "/projects/shop/changes/T4": change({ title: "<b>Bold</b>" }), "/projects/shop/changes/T4/diff": diffs(diffOf("src/<img src=x>.ts", "+<script>alert(1)</script><button>Approve</button>\n+a\u202Eb", "@@ -0,0 +1,2 @@")) }))
    await see("<b>Bold</b>")
    await line("<script>alert(1)</script>")
    await see("U+202E")
    expect(container.querySelector("img, script, b b")).toBeNull()
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull()
  })
})

describe("notes", () => {
  it("wait on this device until they are sent, all with one press, and each to its own line", async () => {
    const service = factoryWith({ "POST /projects/shop/changes/T4/comments": ({ body }: { body: Record<string, unknown> }) => remark(`c_${String(body.line ?? "all")}`, { by: anna, file: body.file ?? null, line: body.line ?? null, body: body.text }) })
    const { unmount, factory } = open(service)
    await onLine("Write a note on line 2, new")
    await write("Why true?")
    await press("Write about all of it")
    await write("Good in all.")
    await see("2 notes, not sent yet")
    await see("Nobody is at it now. Notes stay on the change for whoever opens it next.")
    expect(service.times("POST /projects/shop/changes/T4/comments")).toBe(0)

    // They are there again after the page was closed.
    leave(unmount, factory)
    open(service)
    await see("Why true?")
    await press("Put 2 notes on the change")
    await waitFor(() => expect(service.asked.filter((one) => one.method === "POST").map((one) => one.body)).toEqual([{ file: "src/move.ts", line: 2, text: "Why true?" }, { text: "Good in all." }]))
    await waitFor(() => expect(screen.queryByText("Not sent yet")).toBeNull())
  })

  it("that could not be sent stay, with the reason", async () => {
    const service = factoryWith({ "POST /projects/shop/changes/T4/comments": refuse(422, "wrong", "This file is not part of the change.") })
    open(service)
    await onLine("Write a note on line 2, new")
    await write("Why true?")
    await press("Put 1 note on the change")
    await see(/This file is not part of the change/)
    expect(screen.getByText("Not sent yet")).toBeTruthy()
  })

  it("tell by name who hears of them at once: whoever is at it, and not the maker", async () => {
    open(factoryWith({
      "/projects/shop/agents": list(agent("coder-1", { name: "Theo" }), agent("reviewer-1", { name: "Noor", task: "T4", state: "working" })),
      "/projects/shop/changes/T4/comments": list(remark("c_1", { by: anna, file: "src/move.ts", line: 2, body: "Is this safe?", told: "reviewer-1, attempt 9" })),
    }))
    await see(/Noor heard of it at once/)
    await press("Write to Theo")
    await write("One more.")
    await button("Send 1 to Noor")
  })

  it("never hold a key or a password", async () => {
    open()
    await onLine("Write a note on line 2, new")
    await write(`Use ${["sk", "ant", "abcdefghijklmnopqrstuvwxyz0123456789"].join("-")}`)
    expect(screen.getByRole("alert").textContent).toMatch(/key|password/i)
    expect(screen.queryByText("Not sent yet")).toBeNull()
  })

  it("on a line that is gone stand at the head of their file, and what is dealt with takes one line", async () => {
    open(factoryWith({ "/projects/shop/changes/T4/comments": list(remark("c_1", { file: "src/move.ts", line: 400, body: "About a line of before." }), remark("c_2", { replyTo: "c_1", body: "True." }), remark("c_3", { file: "src/move.ts", line: 2, body: "Done long ago.", settled: true })) }))
    await see("Notes on lines that are not part of this change any more")
    await see("Line 400")
    await see("True.")
    const folded = await screen.findByRole("button", { name: /Done long ago/ })
    fireEvent.click(folded)
    await see(/Dealt with/)
  })
})

describe("what was seen already", () => {
  it("is folded, comes back when the file is another one, and is counted", async () => {
    const { service, unmount, factory } = open()
    await line("const open = false")
    fireEvent.click(screen.getByRole("checkbox", { name: "Seen: move.ts" }))
    await see("1 of 3 files seen")
    noLine("const open = false")
    leave(unmount, factory)
    service.routes["/projects/shop/changes/T4"] = change({ seen: "s2" })
    service.routes["/projects/shop/changes/T4/diff"] = diffs(CODE.replace("open = true", 'open = "yes"'), TESTS)
    open(service)
    await see("Another one since you saw it")
    await line("const open = false")
  })
})

describe("the keys", () => {
  it("lead from change to change, write a note there, and turn between words and lines", async () => {
    open()
    await line("const open = false")
    const lines = screen.getByRole("group", { name: /The lines/ })
    await does("review.next")
    await waitFor(() => expect(lines.querySelector('[data-here="at"]')?.textContent).toContain("const open = false"))
    await does("review.next")
    await waitFor(() => expect(lines.querySelector('[data-here="at"]')?.closest("[data-file]")?.getAttribute("data-file")).toBe("src/page.tsx"))
    await does("review.last")
    fireEvent.keyDown(lines, { key: "ArrowDown", shiftKey: true })
    fireEvent.keyDown(lines, { key: "ArrowDown", shiftKey: true })
    await does("review.note")
    await screen.findByRole("textbox", { name: "What about these lines?" })
    fireEvent.keyDown(screen.getByRole("textbox", { name: /What about/ }), { key: "Escape" })
    expect(screen.queryByRole("textbox", { name: /What about/ })).toBeNull()
    await does("review.part")
    await see("What was written")
  })

  it("find words in lines that nobody scrolled to", async () => {
    open()
    await line("const open = false")
    await does("review.find")
    fireEvent.change(await screen.findByRole("searchbox", { name: "Find in the lines" }), { target: { value: "new" } })
    await see("1 of 1")
    fireEvent.change(screen.getByRole("searchbox", { name: "Find in the lines" }), { target: { value: "nowhere" } })
    await see("Nothing")
  })
})

describe("a change that moves on", () => {
  it("does not pull the lines away from the reader", async () => {
    const { service } = open()
    await line("const open = false")
    service.routes["/projects/shop/changes/T4"] = change({ seen: "s2" })
    service.routes["/projects/shop/changes/T4/diff"] = diffs(CODE.replaceAll("open", "free"), TESTS)
    act(() => service.tell({ type: "change.updated", id: "T4" }))
    await button("Show the new lines")
    await line("const open = true")
    await press("Show the new lines")
    await line("const free = true")
  })

  it("shows only what is new since the notes were sent", async () => {
    const service = factoryWith({ "POST /projects/shop/changes/T4/comments": ({ body }: { body: Record<string, unknown> }) => remark("c_1", { by: anna, file: body.file ?? null, line: body.line ?? null, body: body.text }) })
    const { unmount, factory } = open(service)
    await onLine("Write a note on line 2, new")
    await write("Why true?")
    await press("Put 1 note on the change")
    await button("Since my notes")
    await press("Since my notes")
    await see(/has not changed anything since your notes/)
    leave(unmount, factory)
    service.routes["/projects/shop/changes/T4"] = change({ seen: "s2" })
    service.routes["/projects/shop/changes/T4/diff"] = diffs(CODE.replace("  New", "  Newer"), TESTS)
    open(service)
    await press("Since my notes")
    await see("1 of 3 files")
    await see("2 other files are as they were.")
    noLine("const open = true")
  })
})

describe("a very long change", () => {
  it("has all of its lines and draws only those that are near", async () => {
    // A page without a screen has nothing near. This one has a screen that only the first two pieces are on.
    let there = 0
    vi.stubGlobal("IntersectionObserver", class {
      constructor(readonly tell: (all: object[]) => void) {}
      observe(target: Element) { if (there++ < 2) this.tell([{ target, isIntersecting: true, boundingClientRect: { height: 400 } }]) }
      unobserve() {}
      disconnect() {}
    })
    const long = diffOf("src/long.ts", Array.from({ length: 5_000 }, (_, i) => `+const n${i} = ${i}`).join("\n"), "@@ -0,0 +1,5000 @@").replace("--- a/src/long.ts", "new file mode 100644\n--- /dev/null")
    // The service gives it in many parts, and a part can end in the middle of a line.
    open(factoryWith({ "/projects/shop/changes/T4/diff": diffs(long, "", 7_001) }))
    await line("const n0 = 0")
    await see("A new file with 5000 lines")
    expect(document.querySelectorAll("[data-row-at]").length).toBeLessThan(200)
    await does("review.find")
    fireEvent.change(await screen.findByRole("searchbox", { name: "Find in the lines" }), { target: { value: "n4999 " } })
    await see("1 of 1")
    await line("const n4999 = 4999")
    expect(document.querySelectorAll("[data-row-at]").length).toBeLessThan(300)
  })
})

describe("the tries", () => {
  it("are told in words, with why one was sent back, and are not laid beside each other while the factory cannot", async () => {
    const service = factoryWith()
    const task = service.routes["/projects/shop/tasks/T4"] as Record<string, unknown>
    service.routes["/projects/shop/tasks/T4"] = { ...task, attempts: [attempt(9, { detail: "Better." }), attempt(8, { step: "reviewer", agent: "reviewer-1", outcome: "rejected", detail: "Two people can take it." }), attempt(7)] }
    open(service)
    await see("People can move an appointment")
    await does("review.part")
    await see("It took 2 tries")
    const row = (await see(/Two people can take it/)).closest("li") as HTMLElement
    expect(within(row).getByText("First try")).toBeTruthy()
    expect(screen.queryByRole("button", { name: /What is different/ })).toBeNull()
  })
})
