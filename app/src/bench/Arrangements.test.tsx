// Keeping the panes under a name, and what was kept: used again, replaced and removed in the same small window.

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, expect, it } from "vitest"
import { here } from "../here"
import "../tab-types"
import { setArranging, ui } from "../ui"
import { Arrangements } from "./Arrangements"
import { keptLayouts } from "./layouts"

beforeEach(() => {
  localStorage.clear()
  keptLayouts.set([])
  here.bench.enter("w")
  render(<Arrangements />)
  act(() => setArranging(true))
})
afterEach(() => {
  act(() => setArranging(false))
  cleanup()
})

const keep = (name: string): void => {
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: name } })
  fireEvent.click(screen.getByRole("button", { name: "Keep it" }))
}

it("keeps the panes under a name, and says when the name is taken", () => {
  keep("Morning")
  expect(keptLayouts.get().map(({ name }) => name)).toEqual(["Morning"])
  expect(ui.get().arranging).toBe(false)
  act(() => setArranging(true))
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Morning" } })
  expect(screen.getByText(/takes its place/)).toBeTruthy()
  keep("Morning")
  expect(keptLayouts.get()).toHaveLength(1)
})

it("keeps nothing without a name", () => {
  keep("   ")
  expect(keptLayouts.get()).toEqual([])
  expect(ui.get().arranging).toBe(true)
})

it("brings one back, and removes one", () => {
  keep("Morning")
  act(() => setArranging(true))
  fireEvent.click(screen.getByRole("button", { name: /^Morning/ }))
  expect(ui.get().arranging).toBe(false)
  act(() => setArranging(true))
  fireEvent.click(screen.getByRole("button", { name: "Remove “Morning”" }))
  expect(keptLayouts.get()).toEqual([])
})
