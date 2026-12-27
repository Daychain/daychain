import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { PointMarks, Points, type Point } from "./Points"

afterEach(cleanup)
const POINTS: Point[] = [
  { id: "a", title: "A customer can cancel", state: "done", how: "Tried in a browser" },
  { id: "b", title: "It costs what you decide", state: "waiting", onOpen: vi.fn() },
]

describe("what was agreed, point by point", () => {
  it("opens the proof of a point below it, and only asks for it then", () => {
    const proof = vi.fn(() => <p>Lena pressed it.</p>)
    render(<Points label="Done means" points={POINTS} proof={proof} />)
    expect(proof).not.toHaveBeenCalled()
    const point = screen.getByRole("button", { name: /A customer can cancel/ })
    fireEvent.click(point)
    expect(screen.getByText("Lena pressed it.")).toBeTruthy()
    expect(point.getAttribute("aria-expanded")).toBe("true")
    fireEvent.click(point)
    expect(screen.queryByText("Lena pressed it.")).toBeNull()
  })

  it("leads to the question that a point waits for", () => {
    render(<Points label="Done means" points={POINTS} />)
    fireEvent.click(screen.getByRole("button", { name: /It costs what you decide/ }))
    expect(POINTS[1]!.onOpen).toHaveBeenCalledTimes(1)
  })

  it("has no button where nothing opens", () => {
    render(<Points label="Done means" points={[POINTS[0]!]} />)
    expect(screen.queryByRole("button")).toBeNull()
  })

  it("is a row of marks that says how many are proven, and does not count one that failed", () => {
    render(<PointMarks states={["done", "watching", "wrong", "todo"]} />)
    expect(screen.getByRole("img", { name: "2 of 4 proven" })).toBeTruthy()
  })
})
