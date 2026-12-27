// The list of actions is what menus, buttons, keys and the box for everything are made from. Here is what has to hold for
// every line in it, and that each names an operation the service really has.

import { describe, expect, it } from "vitest"
import { TABLE } from "./calls/table"
import { ACTIONS, can, contextOf, menuOf } from "./actions"
import { here } from "./here"
import { firstKeys } from "./keys"
import { OPERATION } from "./operations"
import "./tab-types"
import { typeOf } from "./tabs"

const sources = Object.entries(import.meta.glob<string>("./**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true })).filter(([file]) => !file.includes(".test."))
// The catalogue belongs to another part of the project and imports what a browser has not, so its names are read as text.
const catalogue = Object.values(import.meta.glob<string>("../../api/operations/*.ts", { query: "?raw", import: "default", eager: true })).join("\n")

describe("the list of actions", () => {
  it("names each one once, with a short name and one plain sentence", () => {
    expect(new Set(ACTIONS.map((each) => each.id)).size).toBe(ACTIONS.length)
    expect(new Set(ACTIONS.map((each) => each.name)).size).toBe(ACTIONS.length)
    for (const { id, name, does } of ACTIONS) {
      expect(name.length, id).toBeLessThanOrEqual(42)
      expect(does, id).toMatch(/^[A-Z].*\.$/)
      expect(does.length, id).toBeLessThanOrEqual(110)
    }
  })

  it("says how each is done: by itself, or by a view that is there", () => {
    for (const { id, run, view } of ACTIONS) {
      expect(!!run || !!view, id).toBe(true)
      if (view) expect(typeOf(view), id).not.toBeNull()
    }
  })

  it("names an operation of the service or says that there is none", () => {
    const real = new Set<string>([...Object.values(OPERATION), ...Object.keys(TABLE)])
    for (const { id, calls } of ACTIONS) if (calls !== null) expect(real.has(calls), id).toBe(true)
  })

  it("asks only for operations that are in the catalogue of the service", () => {
    // Without that part beside it, for example in a copy of the app alone, there is nothing to compare with.
    if (catalogue) for (const name of new Set<string>(Object.values(OPERATION))) expect(catalogue.includes(`"${name}"`), name).toBe(true)
  })

  it("gives nobody who may only look a way to change something", () => {
    // Without a person, and so without any right.
    const context = contextOf(here)
    for (const action of ACTIONS.filter((each) => each.who !== "viewer")) expect(can(action, context), action.id).toBe(false)
    expect(menuOf(["app"], context).some((item) => ACTIONS.find((each) => each.id === item.id)!.who !== "viewer")).toBe(false)
  })

  it("is the only place that listens for shortcut keys", () => {
    // A key that a component catches by itself would be missing from the settings and could collide unseen.
    const own = sources.filter(([, text]) => /metaKey|ctrlKey/.test(text)).map(([file]) => file.slice(2))
    // The strip and the menus only look whether a modifier is held, to leave such a press alone.
    expect(own.sort()).toEqual(["bench/Strip.tsx", "keys.ts", "shell/shortcuts.ts", "ui/Menu.tsx"])
  })

  it("prints a key only for an action that has one", () => {
    expect(ACTIONS.filter((each) => firstKeys(each, true).length).length).toBeGreaterThan(30)
    for (const [file, text] of sources) for (const [, id] of text.matchAll(/(?:hint|actionOf|useAction)\("([^"]+)"/g)) expect(ACTIONS.some((each) => each.id === id), `${id} in ${file}`).toBe(true)
  })
})
