// What no factory can do yet, on screen: nothing of it, and all of it once the table of the calls knows its name.

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { callsOf } from "../calls"
import { refuse } from "../calls/stand-in"
import { createFactory, type Factory } from "../factory"
import { FactoryContext } from "../here"
import type { ScreenProps } from "../tabs"
import { ui } from "../ui"
import { Review } from "./Review"
import { attempt, change, diffOf, factoryWith, READS, WRITES } from "./samples"

const SOON = vi.hoisted(() => ({
  "changes.send_back": "once ~/changes/{change}/send-back",
  "changes.explain": "get ~/changes/{change}/explain",
  "changes.undo": "once ~/changes/{change}/undo",
  "attempts.compare": "get ~/attempts/compare",
}))
vi.mock("../calls/table", async (real) => {
  const { TABLE, ...rest } = await real<typeof import("../calls/table")>()
  return { ...rest, TABLE: { ...TABLE, ...SOON } }
})

const made: Factory[] = []
const CAN = [...READS, ...WRITES, ...Object.keys(SOON)]
function open(more: Record<string, unknown> = {}, can = CAN) {
  const service = factoryWith({ "/projects/shop/changes/T4/explain": { by: "a model", text: "Two people cannot take the **same** hour.", of: "s1" }, ...more }, can)
  const factory = createFactory({ id: "soon", name: "Garden", where: "127.0.0.1:4180", door: service.door, login: { token: "t" } })
  made.push(factory)
  render(<FactoryContext value={factory}><Review {...({ project: "shop", arg: "T4" } as ScreenProps)} /></FactoryContext>)
  return service
}
const button = (name: string | RegExp) => screen.findByRole("button", { name }, { timeout: 4_000 })
const press = async (name: string | RegExp) => fireEvent.click(await button(name))
const see = (words: string | RegExp) => screen.findByText(words, undefined, { timeout: 4_000 })
const inWords = async () => {
  await see("People can move an appointment")
  fireEvent.click(screen.getByRole("radio", { name: "In words" }))
}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  Element.prototype.scrollTo = () => {}
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  for (const factory of made.splice(0)) callsOf(factory).stop()
})

describe("what is still to come", () => {
  it("shows nothing of it to somebody who may not do it here", async () => {
    open({}, [...READS, ...WRITES])
    await inWords()
    await see("What was written")
    expect(screen.queryByText("A walk through it")).toBeNull()
  })

  it("has the walk through a change, and says when the lines changed since then", async () => {
    open({ "/projects/shop/changes/T4/explain": { by: "a model", text: "Two people cannot take the **same** hour. <img src=x>", of: "s0" } })
    await inWords()
    await see("A walk through it")
    await see("Written by a model, before the last lines changed")
    expect((await see("same")).tagName).toBe("STRONG")
    expect(document.querySelector(".review-words img")).toBeNull()
  })

  it("sends the change back with all notes in one go, and with what the reader had seen", async () => {
    const service = open({ "POST /projects/shop/changes/T4/send-back": change({ state: "sent-back" }) })
    const file = (await screen.findByRole("region", { name: "src/move.ts" }, { timeout: 4_000 }))
    fireEvent.click(await within(file).findByRole("button", { name: "Write a note on line 2, new" }))
    fireEvent.change(await screen.findByRole("textbox", { name: /What about/ }), { target: { value: "Why true?" } })
    await press("Keep the note")
    await press("Write about all of it")
    fireEvent.change(await screen.findByRole("textbox", { name: /What about/ }), { target: { value: "Nearly." } })
    await press("Keep the note")
    await see("Theo gets the change back and does it again with your notes.")
    await press("Send 2 to Theo")
    await waitFor(() => expect(service.asked.filter((one) => one.method === "POST").map((one) => [one.path, one.body])).toEqual([["/projects/shop/changes/T4/send-back", { seen: "s1", text: "Nearly.", notes: [{ file: "src/move.ts", line: 2, text: "Why true?" }] }]]))
    await waitFor(() => expect(screen.queryByText("Not sent yet")).toBeNull())
    // They stay beside their lines.
    await see("Why true?")
  })

  it("lays two tries beside each other, and takes no notes and ticks there", async () => {
    const task = { words: "", mark: "ev_1", task: { id: "T4", project: "shop", goal: null, title: "Piece", status: "todo", stage: "in_review", reason: "", waiting: false, blockedBy: [], agents: [], cost: 0, tokens: 0, tries: 2, version: "v1", updated: 1 }, spec: { title: "", goal: "", fulfils: [] }, attempts: [attempt(9), attempt(7)], handoffs: [], messages: [], findings: [], change: null }
    open({
      "/projects/shop/tasks/T4": task,
      "/projects/shop/attempts/compare": { one: attempt(7), other: attempt(9), diff: { text: diffOf("src/move.ts", "-const open = 1\n+const open = 2", "@@ -2,1 +2,1 @@"), files: [], next: null } },
    })
    await inWords()
    await press("What is different between the first and the second")
    await screen.findByText((_, at) => at?.tagName === "CODE" && at.textContent === "const open = 2", undefined, { timeout: 4_000 })
    await see("Notes belong to the change itself, not to two of its tries")
    expect(screen.queryByRole("checkbox", { name: /Seen/ })).toBeNull()
    expect(screen.queryByRole("button", { name: /Write/ })).toBeNull()
  })

  it("reads on where two tries differ in much, says when that fails, and says when work of others is among it", async () => {
    let fails = true
    const code = diffOf("src/move.ts", "-const open = 1\n+const open = 2", "@@ -2,1 +2,1 @@"), later = diffOf("src/page.tsx", "+<p>Later</p>", "@@ -0,0 +1,1 @@")
    open({
      "/projects/shop/tasks/T4": { words: "", mark: "ev_1", task: { id: "T4", project: "shop", goal: null, title: "Piece", status: "todo", stage: "in_review", reason: "", waiting: false, blockedBy: [], agents: [], cost: 0, tokens: 0, tries: 2, version: "v1", updated: 1 }, spec: { title: "", goal: "", fulfils: [] }, attempts: [attempt(9), attempt(7)], handoffs: [], messages: [], findings: [], change: null },
      "/projects/shop/attempts/compare": ({ path }: { path: string }) => {
        const more = path.includes("after=p_2")
        if (more && fails) return refuse(500, "broken")
        return { one: attempt(7), other: attempt(9), apart: true, diff: { text: more ? later : code, files: [], next: more ? null : "p_2" } }
      },
    })
    await inWords()
    await press("What is different between the first and the second")
    await see(/work of others is among these lines too/)
    await press("Read on")
    await see(/The next part could not be read/)
    fails = false
    await press("Read on")
    await screen.findByText((_, at) => at?.tagName === "CODE" && at.textContent === "<p>Later</p>", undefined, { timeout: 4_000 })
    expect(screen.queryByRole("button", { name: "Read on" })).toBeNull()
    expect([...document.querySelectorAll("code")].some((at) => at.textContent === "const open = 2")).toBe(true)
  })

  it("undoes a change that is in the project, and asks before it does", async () => {
    const service = open({ "/projects/shop/changes/T4": change({ state: "merged" }), "POST /projects/shop/changes/T4/undo": {} })
    await see("It is in the project already.")
    await press("Undo this change")
    expect(service.times("POST /projects/shop/changes/T4/undo")).toBe(0)
    expect(ui.get().question?.title).toBe("Undo “People can move an appointment”?")
    ui.get().question!.run()
    await waitFor(() => expect(service.times("POST /projects/shop/changes/T4/undo")).toBe(1))
  })
})
