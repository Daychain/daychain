// "This Mac" in the settings: it promises a call only when macOS lets the app call, and every window can change it.

import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import type { Calls, Info } from "../../../shell/ui/calls"
import { native } from "../native"
import MacSettings from "../shell/MacSettings"

const INFO: Info = { version: "1", system: "macOS 15.2", processor: "arm64", window: { main: true, zoom: 1, full: false }, choices: { login: "off", menu_bar: true, key: null }, notices: { quiet: null, off: [], sound: false }, updates: false, calls: [] }
let sent: [string, unknown][]
function app(may: Calls["notice_permission"]["answer"], main = true) {
  sent = []
  vi.stubGlobal("__TAURI_INTERNALS__", {
    invoke: async (name: string, form: { ask?: boolean }) => {
      sent.push([name, form])
      if (name === "desktop_info") return { ...INFO, window: { ...INFO.window, main } }
      if (name === "notice_permission") return form.ask ? "allowed" : may
      return null
    },
  })
  render(<MacSettings />)
}

afterEach(() => {
  cleanup()
  native.set((state) => ({ ...state, on: false, info: null }))
  vi.unstubAllGlobals()
})

it("says what is so when nobody was asked yet, and asks macOS after a press", async () => {
  app("not_asked")
  await screen.findByText(/does not call you yet/)
  expect(document.body.textContent).not.toMatch(/This Mac (can call|calls) you/)
  fireEvent.click(screen.getByRole("button", { name: "Let this Mac call me" }))
  await screen.findByText(/This Mac calls you while the app is not in front/)
  expect(sent).toContainEqual(["notice_permission", { ask: true }])
})

it("can be changed in a second window as in the first", async () => {
  app("allowed", false)
  fireEvent.click(await screen.findByRole("checkbox", { name: /With a sound/ }))
  expect(sent).toContainEqual(["notice_rules", { quiet: null, off: [], sound: true }])
})
