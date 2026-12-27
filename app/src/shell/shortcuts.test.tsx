// Keys that act on the app: which modifier counts, and what waits while a dialog is open.

import { cleanup } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import type { Me } from "@protocol"
import { here } from "../here"
import { initialState } from "../state"
import "../tab-types"
import { routeOf, setArranging, setPalette, ui } from "../ui"
import { hasMod, onShortcut } from "./shortcuts"

const press = (init: KeyboardEventInit) => {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init })
  onShortcut(event)
  return event
}
const platform = (name: string) => Object.defineProperty(navigator, "platform", { value: name, configurable: true })

beforeEach(() => {
  platform("Linux x86_64")
  ui.set((state) => ({ ...state, palette: null, arranging: false, keys: false, sheet: null }))
  here.bench.clear()
  here.bench.enter("w")
})
afterEach(() => {
  cleanup()
  here.app.set(() => initialState)
})

describe("the shortcut modifier", () => {
  it("is Command alone on an Apple device and Control alone elsewhere", () => {
    expect(hasMod({ metaKey: true, ctrlKey: false }, true)).toBe(true)
    expect(hasMod({ metaKey: false, ctrlKey: true }, true)).toBe(false)
    expect(hasMod({ metaKey: true, ctrlKey: true }, true)).toBe(false)
    expect(hasMod({ metaKey: false, ctrlKey: true }, false)).toBe(true)
    expect(hasMod({ metaKey: true, ctrlKey: false }, false)).toBe(false)
  })

  it("leaves Control to text editing on a Mac", () => {
    platform("MacIntel")
    // Control+K deletes to the end of the line there, Control+B moves back one character.
    expect(press({ code: "KeyK", key: "k", ctrlKey: true }).defaultPrevented).toBe(false)
    expect(press({ code: "KeyB", key: "b", ctrlKey: true }).defaultPrevented).toBe(false)
    expect(ui.get().palette).toBeNull()
    expect(press({ code: "KeyK", key: "k", metaKey: true }).defaultPrevented).toBe(true)
    expect(ui.get().palette).toBe("")
  })
})

describe("while a dialog is open", () => {
  it("does not open or close tabs behind a window, and still opens the palette", () => {
    setArranging(true)
    const before = routeOf(here)
    expect(press({ code: "KeyN", key: "n", ctrlKey: true }).defaultPrevented).toBe(false)
    expect(press({ code: "KeyW", key: "w", ctrlKey: true }).defaultPrevented).toBe(false)
    expect(press({ code: "KeyB", key: "b", ctrlKey: true }).defaultPrevented).toBe(false)
    expect(routeOf(here)).toEqual(before)

    expect(press({ code: "KeyK", key: "k", ctrlKey: true }).defaultPrevented).toBe(true)
    expect(ui.get().palette).toBe("")
    // With the palette open the same key closes it again, and nothing else gets through.
    expect(press({ code: "KeyN", key: "n", ctrlKey: true }).defaultPrevented).toBe(false)
    expect(press({ code: "KeyK", key: "k", ctrlKey: true }).defaultPrevented).toBe(true)
    expect(ui.get().palette).toBeNull()
  })

  it("opens a new talk when nothing is in the way", () => {
    setPalette(false)
    here.app.set((state) => ({ ...state, me: { user: { id: "olive", name: "Olive", role: "owner" } } as Me }))
    expect(press({ code: "KeyN", key: "n", ctrlKey: true }).defaultPrevented).toBe(true)
    expect(routeOf(here).conv).toBe("foreman:new")
  })
})
