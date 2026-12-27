// Where the button of a trouble leads: to a page that is there, and to the right part of the settings.

import { beforeEach, expect, it } from "vitest"
import { activeTab } from "../bench/tree"
import { here } from "../here"
import "../tab-types"
import { pageIn, waysOf } from "./ways"

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})

it("leads to the part of the settings, and knows when it is open already", () => {
  const front = () => activeTab(here.bench.activePane())?.id ?? ""
  const ways = waysOf(here)
  ways.models!()
  expect(front()).toBe("setting:models")
  expect(pageIn(front())).toBe("models")
  ways.computer!()
  expect(front()).toBe("setting:machine")
  expect(pageIn(front())).toBe("computer")
  // Another part of the settings is not the page of a trouble.
  expect(pageIn("setting:look")).toBeUndefined()
})

it("has no way to a page that this app does not have", () => {
  expect(waysOf(here).signIn).toBeUndefined()
  expect(pageIn("")).toBeUndefined()
})
