import { cleanup, render } from "@testing-library/react"
import type { Workstream } from "@protocol"
import { afterEach, beforeEach, expect, test } from "vitest"
import { Workbench } from "../bench/Workbench"
import { here } from "../here"
import { Over } from "../start/Gate"
import { setWorkstreams } from "../state"
import frame from "../styles/frame.css?raw"
import start from "../styles/start.css?raw"
import "../tab-types"
import { ui } from "../ui"
import { Sheet } from "../ui/Sheet"
import { Column } from "./Column"
import { PhoneHead } from "./Phone"
import { TopBar } from "./TopBar"

const demo = { id: "demo", name: "Demo", state: "running", reason: "", waiting: 0, working: 0, synced: 0, counts: { todo: 0, in_progress: 0, in_review: 0, done: 0, canceled: 0 } } as unknown as Workstream

// Whatever still comes in afterwards would be drawn into a page that is gone.
afterEach(cleanup)
beforeEach(() => ui.set((state) => ({ ...state, shell: true })))

// The desktop shell moves the window by this mark and by nothing else: a Mac window ignores -webkit-app-region here.
test("every row at the top of the window can be grabbed in the desktop shell", () => {
  // The two panes of a fresh workbench, the conversation and the work beside it.
  Object.assign(window, { innerWidth: 1900 })
  here.app.set((state) => setWorkstreams(state, [demo]))
  here.bench.enter("demo")
  const { container } = render(
    <>
      <Column />
      <TopBar />
      <Workbench />
    </>,
  )
  const rows = [...container.querySelectorAll(".rail-window, .top, .column-header")]
  expect(rows.map((row) => [row.classList[0], row.getAttribute("data-tauri-drag-region")])).toEqual([
    ["rail-window", "deep"],
    ["top", "deep"],
    ["column-header", "deep"],
    ["column-header", "deep"],
  ])
})

// A large text turns the window into the form of a phone, also on a Mac.
test("the head of the small form can be grabbed too", () => {
  const { container } = render(<PhoneHead />)
  expect(container.querySelector(".phone-head")!.getAttribute("data-tauri-drag-region")).toBe("deep")
})

test("what lies over the whole window leaves its top to be grabbed, and has nothing under the buttons of the window", () => {
  const { container } = render(<Over />)
  const over = container.querySelector(".start-over")!
  expect(over.hasAttribute("data-shell")).toBe(true)
  expect(over.querySelector(":scope > .window-edge-tall")!.hasAttribute("data-tauri-drag-region")).toBe(true)
  cleanup()
  render(
    <Sheet open onClose={() => {}} side="center" label="Find or do anything">
      <button type="button">First</button>
    </Sheet>,
  )
  const layer = document.querySelector(".sheet-layer")!
  // Under the sheet and over what darkens the window.
  expect([...layer.children].map((each) => each.classList[0])).toEqual(["sheet-backdrop", "window-edge", "sheet"])
  expect(layer.querySelector(".window-edge-tall")!.hasAttribute("data-tauri-drag-region")).toBe(true)
})

test("in a browser there is no such edge, so a press beside a sheet closes it everywhere", () => {
  ui.set((state) => ({ ...state, shell: false }))
  const { container } = render(<Over />)
  render(
    <Sheet open onClose={() => {}} side="center" label="Find or do anything">
      <button type="button">First</button>
    </Sheet>,
  )
  expect(container.querySelector(".window-edge")).toBeNull()
  expect(document.querySelector(".sheet-layer > .window-edge")).toBeNull()
})

// They have one size, whatever size the text has. So no row counts their room in text.
test("each row that stands under the buttons of the window keeps their room free", () => {
  const rule = (css: string, of: string) => css.split("}").find((each) => each.split("{")[0]!.trim().endsWith(of))?.split("{")[1] ?? ""
  for (const of of [".rail-window", ".top[data-controls]", ".rail-small[data-shell] ~ .stage > .top", ".shell-phone[data-shell] > .phone-head"]) expect(rule(frame, of), of).toContain("var(--window-buttons)")
  expect(rule(start, ".start-over[data-shell]")).toContain("padding-top")
})
