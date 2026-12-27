// A plain browser says what it can do of what the desktop app does, and never leaves out why not.

import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import BrowserCalls from "./BrowserCalls"

const words = (): string => document.body.textContent ?? ""
let may: NotificationPermission
const asked = vi.fn(async () => (may = "denied"))

beforeEach(() => {
  may = "default"
  vi.stubGlobal("isSecureContext", true)
  vi.stubGlobal("Notification", { get permission() { return may }, requestPermission: asked })
})
afterEach(() => {
  cleanup()
  asked.mockClear()
  vi.unstubAllGlobals()
})

it("asks for leave only after a press, and says how to change a no", async () => {
  render(<BrowserCalls />)
  expect(words()).toContain("It may not call you yet")
  expect(asked).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole("button", { name: "Let it call me" }))
  await screen.findByText(/was told not to/)
  expect(asked).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole("button")).toBeNull()
  // Changed in the settings of the browser meanwhile.
  may = "granted"
  fireEvent.focus(window)
  await screen.findByText(/calls you while a page/)
})

it("says why it cannot at an address without a certificate, and what the app does more", () => {
  vi.stubGlobal("isSecureContext", false)
  render(<BrowserCalls />)
  expect(words()).toContain("only for an address with https")
  expect(words()).toContain("number in the title")
  expect(screen.queryByRole("button")).toBeNull()
})
