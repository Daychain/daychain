import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { IconSearch } from "@tabler/icons-react"
import { Button, IconButton } from "./Button"

beforeEach(() => void vi.useFakeTimers())
afterEach(() => (cleanup(), vi.useRealTimers()))
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms))

describe("a button", () => {
  it("that is off stays where it is, does nothing and says why, also to a screen reader", () => {
    const press = vi.fn()
    render(<Button off="It can go live when every point is proven." onPress={press}>Put it live</Button>)
    const button = screen.getByRole("button", { name: "Put it live" })
    fireEvent.click(button)
    expect(press).not.toHaveBeenCalled()
    expect(button.getAttribute("aria-disabled")).toBe("true")
    expect(button.hasAttribute("disabled")).toBe(false)
    expect(document.getElementById(button.getAttribute("aria-describedby")!)!.textContent).toBe("It can go live when every point is proven.")
  })

  it("cannot be pressed twice while it is on its way", () => {
    const press = vi.fn()
    const { rerender } = render(<Button onPress={press}>Send</Button>)
    fireEvent.click(screen.getByRole("button"))
    rerender(<Button onPress={press} busy>Send</Button>)
    fireEvent.click(screen.getByRole("button"))
    expect(press).toHaveBeenCalledTimes(1)
  })

  it("that is off does not send the form around it", () => {
    const send = vi.fn((event: { preventDefault: () => void }) => event.preventDefault())
    render(<form onSubmit={send}><Button submit off="Write something first.">Send</Button></form>)
    fireEvent.click(screen.getByRole("button"))
    expect(send).not.toHaveBeenCalled()
  })
})

describe("the word beside a sign", () => {
  it("comes when the pointer rests on it and not when it only passes, and goes with any key", () => {
    render(<IconButton icon={IconSearch} label="Find something" />)
    const button = screen.getByRole("button", { name: "Find something" })
    const shown = () => document.querySelector(".tip")?.textContent ?? null
    fireEvent.pointerOver(button, { pointerType: "mouse" })
    wait(200)
    fireEvent.pointerOut(button, { pointerType: "mouse" })
    wait(1000)
    expect(shown()).toBeNull()
    fireEvent.pointerOver(button, { pointerType: "mouse" })
    wait(500)
    expect(shown()).toBe("Find something")
    fireEvent.keyDown(window, { key: "a" })
    expect(shown()).toBeNull()
  })

  it("does not come for a finger", () => {
    render(<IconButton icon={IconSearch} label="Find something" />)
    fireEvent.pointerOver(screen.getByRole("button"), { pointerType: "touch" })
    wait(1000)
    expect(document.querySelector(".tip")).toBeNull()
  })
})
