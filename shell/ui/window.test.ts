import { beforeEach, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const script = readFileSync(join(import.meta.dir, "window.js"), "utf8").trimEnd()
const place = globalThis as Record<string, unknown>

/** As much of a store as the script uses: its names are its own keys, as in a browser. */
class Kept {
  [name: string]: unknown
  constructor(items: Record<string, string> = {}) {
    Object.assign(this, items)
  }
  getItem(name: string) {
    return Object.hasOwn(this, name) ? this[name] : null
  }
  setItem(name: string, to: string) {
    this[name] = to
  }
  removeItem(name: string) {
    delete this[name]
  }
}
const DEVICE = { "daychain.f/this/bench": "all", "daychain.f/this/w/main/bench": "m", "daychain.f/this/w/2/bench": "two", "daychain.f/c_1/w/2/bench": "two there", "daychain.f/this/w/22/bench": "no", "daychain.w/2/": "x" }
const names = () => Object.keys(place.localStorage as object).sort()
/** What the app puts in: `windows.rs`. */
const opens = (name: string, back: boolean) => (0, eval)(`${script}(${JSON.stringify(name)}, ${back})`)

beforeEach(() => {
  place.window = place.top = place
  place.localStorage = new Kept(DEVICE)
  place.sessionStorage = new Kept()
  delete place.__DAYCHAIN_WINDOW__
})

test("a window that comes back finds what it had", () => {
  opens("2", true)
  expect(place.__DAYCHAIN_WINDOW__).toBe("2")
  expect(names()).toEqual(Object.keys(DEVICE).sort())
})

test("a new one with an old name does not find what another left there", () => {
  opens("2", false)
  expect(names()).toEqual(["daychain.f/this/bench", "daychain.f/this/w/22/bench", "daychain.f/this/w/main/bench", "daychain.w/2/"])
  // It loads again: now what is there is its own.
  ;(place.localStorage as Kept).setItem("daychain.f/this/w/2/bench", "mine")
  opens("2", false)
  expect(names()).toContain("daychain.f/this/w/2/bench")
})

test("a frame in a page is no window, and a page without a store still knows its name", () => {
  place.top = {}
  opens("2", false)
  expect(place.__DAYCHAIN_WINDOW__).toBeUndefined()
  expect(names()).toHaveLength(6)
  place.top = place
  Object.defineProperty(place, "sessionStorage", { configurable: true, get: () => { throw new Error("off") } })
  opens("main", false)
  expect(place.__DAYCHAIN_WINDOW__).toBe("main")
  Object.defineProperty(place, "sessionStorage", { configurable: true, writable: true, value: new Kept() })
})
