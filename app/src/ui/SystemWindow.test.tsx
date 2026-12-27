import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { SystemWindow } from "./SystemWindow"

const yes = vi.fn()
const no = vi.fn()
beforeEach(() => (yes.mockClear(), no.mockClear()))
afterEach(cleanup)
const ask = (more = {}) => render(<SystemWindow open place="this Mac" title="Put it live?" facts={[["What happens", "Customers have it at once."]]} yes="Yes, put it live" onYes={yes} onNo={no} {...more} />)

describe("a question of the system", () => {
  it("has the focus on what changes nothing", () => {
    ask()
    expect(document.activeElement?.textContent).toBe("Not now")
    expect(screen.getByRole("alertdialog", { name: "Put it live?" })).toBeTruthy()
  })

  it("takes Escape and a press beside it as no", () => {
    ask()
    fireEvent.keyDown(document, { key: "Escape" })
    fireEvent.click(document.querySelector(".sheet-backdrop")!)
    expect([yes.mock.calls.length, no.mock.calls.length]).toEqual([0, 2])
  })

  it("lets the button stand out that keeps things as they are, when the other one protects less", () => {
    ask({ weaker: true, yes: "Let them send" })
    expect(screen.getByRole("button", { name: "Keep it as it is" }).className).toContain("button-primary")
    expect(screen.getByRole("button", { name: "Let them send" }).className).toBe("button")
  })
})
