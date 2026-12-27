// Each window of the desktop app finds its own arrangement again, also after the app was quit.

import { afterEach, beforeEach, expect, it } from "vitest"
import { shelf } from "../prefs"

const place = globalThis as { __DAYCHAIN_WINDOW__?: string }
const any = (_: unknown): _ is unknown => true
/** What a window of this name does. In a new one nothing is left of `sessionStorage`. */
function inWindow<T>(name: string | undefined, run: (it: ReturnType<typeof shelf>) => T, fresh = true): T {
  if (fresh) sessionStorage.clear()
  if (name === undefined) delete place.__DAYCHAIN_WINDOW__
  else place.__DAYCHAIN_WINDOW__ = name
  return run(shelf("this"))
}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})
afterEach(() => void delete place.__DAYCHAIN_WINDOW__)

it("brings each window back as it was", () => {
  inWindow("main", (it) => it.write("bench", "one pane"))
  inWindow("2", (it) => it.write("bench", "three panes"))
  // Quit and opened again.
  expect(inWindow("main", (it) => it.read("bench", null, any))).toBe("one pane")
  expect(inWindow("2", (it) => it.read("bench", null, any))).toBe("three panes")
  // One that nobody had yet begins like the one that was changed last.
  expect(inWindow("3", (it) => it.read("bench", null, any))).toBe("three panes")
})

it("keeps what this window did since it was opened over all of it", () => {
  inWindow("main", (it) => it.write("bench", "before"))
  expect(inWindow("main", (it) => (it.write("bench", "now"), it.read("bench", null, any)))).toBe("now")
  inWindow("2", (it) => it.write("bench", "another"), false)
  expect(inWindow("main", (it) => it.read("bench", null, any), true)).toBe("now")
})

it("leaves nothing of a person when they sign out", () => {
  inWindow("main", (it) => it.write("bench", "a"))
  inWindow("2", (it) => (it.write("bench", "b"), it.put("draft", "chat:1", "typed"), it.clear()))
  expect(Object.keys(localStorage)).toEqual([])
})

it("keeps what was typed once for all windows, and the browser as it was", () => {
  inWindow("2", (it) => it.put("draft", "chat:1", "typed"))
  expect(inWindow("main", (it) => it.entries("draft"))).toEqual(new Map([["chat:1", "typed"]]))
  localStorage.clear()
  inWindow(undefined, (it) => it.write("bench", "x"))
  expect(Object.keys(localStorage)).toEqual(["daychain.f/this/bench"])
})
