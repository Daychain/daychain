// Taking the app off this Mac: the page says beforehand what goes and what stays. What is done is asked and done by the app itself.

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import type { Info } from "../../../shell/ui/calls"
import { callsOf } from "../calls"
import { routesOf, standIn } from "../calls/stand-in"
import { createFactory, HERE, type Factory } from "../factory"
import { FactoryContext, factories } from "../here"
import { native } from "../native"
import { Settings } from "../settings/Settings"
import { ui } from "../ui"

const made: Factory[] = []
const before = factories.get()
/** The page "This computer" in an app that has these calls, for the factory of this Mac or for one elsewhere. */
function open(calls: string[], id: string = HERE, answer: () => unknown = () => ({ goes: true })) {
  const sent: string[] = []
  const info = { calls, choices: { login: "none" }, notices: { off: [] }, version: "1", system: "macOS 15.2" } as unknown as Info
  vi.stubGlobal("__TAURI_INTERNALS__", { invoke: async (name: string) => (sent.push(name), name === "desktop_info" ? info : name === "take_off" ? answer() : null) })
  native.set((state) => ({ ...state, on: true, info }))
  const may = ["factory.about", "factory.doctor", "backups.create", "backups.list"]
  const service = standIn({ ...routesOf({}, may), "/about": { name: "Garden", key: "k", version: "0.4.0", zone: "UTC", can: may }, "/doctor": { ok: true, lines: [] }, "/backups": { items: [], next: null, mark: null }, "POST /backups/create": { id: "job_1", operation: "backups.create", state: "done", says: "", result: null, fault: null } })
  const factory = createFactory({ id, name: "Garden", where: id === HERE ? location.host : "garden.example.com", door: service.door, login: { token: "t" } })
  made.push(factory)
  factories.set([factory])
  render(<FactoryContext value={factory}><Settings {...({ project: "", arg: "machine", tabId: "setting" } as unknown as Parameters<typeof Settings>[0])} /></FactoryContext>)
  return { sent, service }
}
afterEach(() => {
  cleanup()
  for (const factory of made.splice(0)) callsOf(factory).stop()
  factories.set(before)
  native.set((state) => ({ ...state, on: false, info: null }))
  vi.unstubAllGlobals()
})

it("says what goes, what is asked and what stays, and leaves the rest to the app", async () => {
  const { sent, service } = open(["desktop_info", "take_off"])
  await screen.findByRole("heading", { name: "Take Daychain off this Mac" })
  const words = document.body.textContent
  for (const part of [/does not start by itself any more/, /the command in the Terminal/, /what you wrote and did not send/, /its keys/, /To the Trash|the Trash/, /copies for safety/, /factories on other computers/i]) expect(words).toMatch(part)
  fireEvent.click(await screen.findByRole("button", { name: "Make a copy first" }))
  await waitFor(() => expect(service.asked.some(({ method, path }) => method === "POST" && path === "/backups/create")).toBe(true))
  expect(sent).not.toContain("take_off")
  fireEvent.click(screen.getByRole("button", { name: "Take it off…" }))
  await waitFor(() => expect(sent).toContain("take_off"))
})

it("says why when the app did not ask", async () => {
  open(["desktop_info", "take_off"], HERE, () => {
    throw "A window of the app is open, or was closed just now."
  })
  fireEvent.click(await screen.findByRole("button", { name: "Take it off…" }))
  await waitFor(() => expect(JSON.stringify(ui.get())).toContain("was closed just now"))
})

it("is only there for the factory of this Mac, in an app that can do it", async () => {
  open(["desktop_info"])
  await screen.findByRole("heading", { name: "The app on this Mac" })
  expect(screen.queryByText("Take Daychain off this Mac")).toBeNull()
  cleanup()
  open(["desktop_info", "take_off"], "c_7")
  await screen.findByRole("heading", { name: "The app on this Mac" })
  expect(screen.queryByText("Take Daychain off this Mac")).toBeNull()
})
