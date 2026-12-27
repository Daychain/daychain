// Several factories in one desktop app: each has a way of its own and a sign-in that no page sees, and nothing of one reaches another.

import { act, cleanup, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { views, type ConnectionView } from "../factories/connect"
import { FactoryContext, factories, factoryOf, here } from "../here"
import { native } from "../native"
import "../tab-types"
import { SignedOut } from "../start/SignedOut"
import { keepFar } from "./far"

const since = Date.now()
const view = (id: `c_${string}`, state: ConnectionView["state"] = { is: "ready", since, slow: false }, more: Partial<ConnectionView> = {}): ConnectionView =>
  ({ id, name: `Factory ${id}`, where: `${id}.example`, login: "olive", kind: "ssh", mark: { short: "x", colour: "1" }, state, ...more }) as unknown as ConnectionView
const OUT: ConnectionView["state"] = { is: "stopped", why: "signed-out", since, lastSeen: null } as unknown as ConnectionView["state"]

type Asked = { connection: string; path: string; headers: Record<string, string>; to: string; method: string }
let asked: Asked[]
let stopped: string[]
let steps: unknown[]
let outlets: ((sent: unknown) => void)[]
const answer = (one: Asked, status: number, body: unknown) => {
  const to = outlets[Number(one.to.split(":")[1])]!
  to({ index: 0, message: { status, headers: [["content-type", "application/json"]] } })
  to({ index: 1, message: new TextEncoder().encode(JSON.stringify(body)).buffer })
  to({ index: 2, message: { end: true } })
}
const soon = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)))

let end = () => {}
beforeEach(() => {
  ;[asked, stopped, steps, outlets] = [[], [], [], []]
  vi.stubGlobal("fetch", () => new Promise(() => {}))
  vi.stubGlobal("__TAURI_INTERNALS__", {
    transformCallback: (run: (sent: unknown) => void) => outlets.push(run) - 1,
    unregisterCallback: () => {},
    invoke: async (name: string, form: Record<string, unknown>) => {
      if (name === "factory_ask") asked.push(form as unknown as Asked)
      if (name === "factory_stop") stopped.push(form.to as string)
      if (name === "add_start") {
        steps.push(form)
        return { attempt: "a_1", step: "code", factoryName: "Studio" }
      }
      return null
    },
  })
  views.set([])
  end = keepFar()
})
afterEach(() => {
  cleanup()
  views.set([])
  end()
  native.set((state) => ({ ...state, info: null }))
  localStorage.clear()
  vi.unstubAllGlobals()
})
const ids = () => factories.get().map(({ id }) => id)

it("makes a factory of each one in the list, and the one of these pages stays the first", () => {
  views.set([view("c_1"), view("c_2", OUT), view("c_3", { is: "off" } as ConnectionView["state"]), view("c_4", undefined, { kind: "here" })])
  expect(ids()).toEqual(["here", "c_1", "c_2"])
  expect(factoryOf("c_1")!.seat.get()).toEqual({ name: "Factory c_1", where: "c_1.example" })
  expect(!!factoryOf("c_1")!.login.get().token).toBe(true)
  expect(factoryOf("c_2")!.login.get().token).toBeNull()
})

it("asks each one over its own line, and never says a sign-in", async () => {
  here.login.set((state) => ({ ...state, token: "the owner's own" }))
  views.set([view("c_1"), view("c_2")])
  const [one, two] = [factoryOf("c_1")!, factoryOf("c_2")!]
  const [first, second] = [one.api.me(), two.api.me()]
  await soon()
  expect(asked.map(({ connection, path }) => [connection, path])).toEqual([["c_1", "/api/me"], ["c_2", "/api/me"]])
  expect(JSON.stringify(asked)).not.toMatch(/authorization|bearer|kept by|owner's/i)
  // The answers come the other way round, and each reaches the one that asked.
  answer(asked[1]!, 200, { user: { id: "two" } })
  answer(asked[0]!, 200, { user: { id: "one" } })
  expect([await first, await second]).toMatchObject([{ ok: true, data: { user: { id: "one" } } }, { ok: true, data: { user: { id: "two" } } }])
  expect(JSON.stringify({ ...localStorage })).not.toContain("kept by")
})

it("keeps what was made at one apart from the others, and takes it away with its factory", () => {
  views.set([view("c_1"), view("c_2")])
  factoryOf("c_1")!.memory.setDraft("chat:1", "for the first")
  factoryOf("c_1")!.memory.flush()
  factoryOf("c_2")!.memory.setDraft("chat:1", "for the second")
  factoryOf("c_2")!.memory.flush()
  // Switched off: it is not talked with, and what was typed waits.
  views.set([view("c_1", { is: "off" } as ConnectionView["state"]), view("c_2")])
  expect(ids()).toEqual(["here", "c_2"])
  views.set([view("c_1"), view("c_2")])
  expect(factoryOf("c_1")!.memory.drafts.get()["chat:1"]).toBe("for the first")
  // Taken off the device while it was switched off.
  views.set([view("c_1", { is: "off" } as ConnectionView["state"]), view("c_2")])
  views.set([view("c_2")])
  expect(ids()).toEqual(["here", "c_2"])
  expect(Object.keys(localStorage).filter((name) => name.includes("c_1"))).toEqual([])
  expect(factoryOf("c_2")!.memory.drafts.get()["chat:1"]).toBe("for the second")
})

it("follows the app when somebody signs in or out there, and tries again once it answers", () => {
  views.set([view("c_1", { is: "away", why: "asleep", since, lastSeen: null } as unknown as ConnectionView["state"])])
  const one = factoryOf("c_1")!
  expect(one.login.get().token).not.toBeNull()
  const again = vi.spyOn(one, "tryAgain")
  views.set([view("c_1")])
  expect(again).toHaveBeenCalledOnce()
  views.set([view("c_1", OUT)])
  expect(one.login.get().token).toBeNull()
  expect(here.login.get().note).toBe("")
  views.set([view("c_1", undefined, { name: "Studio" })])
  expect(one.login.get().token).not.toBeNull()
  expect(one.seat.get().name).toBe("Studio")
  // Somebody comes back to this window, which looks again at what is kept.
  window.dispatchEvent(new Event("focus"))
  expect(one.login.get().token).not.toBeNull()
})

it("asks for a new code where this device was signed out, and not for a token", async () => {
  native.set((state) => ({ ...state, on: true, info: { calls: ["add_start", "add_reply", "add_cancel", "connections_watch", "connection_change", "connection_remove", "connection_try"] } as never }))
  views.set([view("c_1", OUT)])
  render(<FactoryContext value={factoryOf("c_1")!}><SignedOut /></FactoryContext>)
  expect(await screen.findByRole("textbox", { name: /your code/i })).toBeTruthy()
  expect(screen.queryByRole("button", { name: "I have a link or a code" })).toBeNull()
  expect(steps).toEqual([{ again: "c_1" }])
  cleanup()
  render(<FactoryContext value={here}><SignedOut /></FactoryContext>)
  expect(screen.getByRole("button", { name: "I have a link or a code" })).toBeTruthy()
})
