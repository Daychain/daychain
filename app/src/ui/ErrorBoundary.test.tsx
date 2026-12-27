import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { Age } from "./Age"
import { ErrorBoundary } from "./ErrorBoundary"

let broken = true
function Fragile() {
  if (broken) throw new RangeError("Invalid time value")
  return <p>The view</p>
}

beforeEach(() => {
  broken = true
  // React reports what a boundary caught. The tests cause it on purpose.
  vi.spyOn(console, "error").mockImplementation(() => {})
})
afterEach(cleanup)

test("a view that cannot be drawn costs that view and nothing around it", () => {
  render(
    <>
      <nav>The rail</nav>
      <ErrorBoundary view="team">
        <Fragile />
      </ErrorBoundary>
    </>,
  )
  expect(screen.getByText("The rail")).toBeTruthy()
  expect(screen.getByRole("alert").textContent).toContain("This view could not be shown.")

  // Still broken: trying again says so again instead of leaving the place empty.
  fireEvent.click(screen.getByRole("button", { name: "Try again" }))
  expect(screen.getByRole("alert")).toBeTruthy()

  broken = false
  fireEvent.click(screen.getByRole("button", { name: "Try again" }))
  expect(screen.getByText("The view")).toBeTruthy()
  expect(screen.queryByRole("alert")).toBeNull()
})

test("another tab in the same place is drawn, not held back by the one that failed", () => {
  const { rerender } = render(
    <ErrorBoundary view="team">
      <Fragile />
    </ErrorBoundary>,
  )
  expect(screen.getByRole("alert")).toBeTruthy()
  rerender(
    <ErrorBoundary view="chat">
      <p>Another tab</p>
    </ErrorBoundary>,
  )
  expect(screen.getByText("Another tab")).toBeTruthy()
  expect(screen.queryByRole("alert")).toBeNull()
})

test("the outermost one offers to load the window again", () => {
  render(
    <ErrorBoundary whole>
      <Fragile />
    </ErrorBoundary>,
  )
  expect(screen.getByRole("alert").textContent).toContain("Daychain could not show this window.")
  expect(screen.getByRole("button", { name: "Load it again" })).toBeTruthy()
})

test("a time in nanoseconds draws as an unknown time and breaks nothing", () => {
  const { container } = render(
    <ErrorBoundary view="team">
      <Age at={1.7e18} />
    </ErrorBoundary>,
  )
  expect(screen.queryByRole("alert")).toBeNull()
  const time = container.querySelector("time")!
  expect(time.textContent).toBe("unknown time")
  expect(time.hasAttribute("datetime")).toBe(false)
})
