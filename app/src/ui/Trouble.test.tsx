import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { Loading } from "./Loading"
import { Picture } from "./Picture"
import { TroubleCard } from "./Trouble"

afterEach(() => (cleanup(), vi.useRealTimers()))

describe("what is not there", () => {
  it("trouble has its three parts, and never shows the technical text", () => {
    const { container } = render(<TroubleCard title="The goals could not be read" works="The rest." we="We try again." you="Nothing." onRetry={() => {}} details="ECONNREFUSED 127.0.0.1" />)
    expect([...container.querySelectorAll("dt")].map((each) => each.textContent)).toEqual(["What still works", "What we do", "What you can do"])
    expect(container.textContent).not.toContain("ECONNREFUSED")
    expect(screen.getByRole("button", { name: "Try again now" })).toBeTruthy()
  })

  it("something that comes at once shows no shapes and says nothing", () => {
    vi.useFakeTimers()
    render(<Loading shape="list" what="The list" />)
    const shapes = document.querySelector(".loading-shapes")!
    act(() => void vi.advanceTimersByTime(140))
    expect([shapes.hasAttribute("data-late"), screen.getByRole("status").textContent]).toEqual([false, ""])
    act(() => void vi.advanceTimersByTime(20))
    expect([shapes.hasAttribute("data-late"), screen.getByRole("status").textContent]).toEqual([true, "The list is being read"])
  })

  it("a picture that could not be shown says so, and the next one starts afresh", () => {
    const open = vi.fn()
    const { rerender } = render(<Picture src="/a.png" alt="The page" onOpen={open} />)
    fireEvent.error(screen.getByRole("img"))
    expect(screen.getByText("The picture could not be shown")).toBeTruthy()
    expect(screen.queryByRole("button")).toBeNull()
    rerender(<Picture src="/b.png" alt="The page" onOpen={open} />)
    expect(screen.getByRole("img").getAttribute("src")).toBe("/b.png")
  })
})
