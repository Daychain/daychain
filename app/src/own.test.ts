import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { dropLayout, keepLayout, keptLayouts } from "./bench/layouts"
import { here } from "./here"
import { hidden, setHidden, showAll } from "./hidden"
import { keyStore, resetKeys, setKeys, setKeySet } from "./keys"
import { lookStore, setLook } from "./look"
import { bringOwn, writeOwn } from "./own"
import "./tab-types"

const clean = () => {
  resetKeys()
  setKeySet("auto")
  showAll()
  setLook("theme", "system")
  setLook("text", "normal")
  for (const { id } of [...keptLayouts.get()]) dropLayout(id)
}
beforeEach(clean)
afterEach(clean)

describe("the settings as a file", () => {
  it("are the same after they were taken over somewhere else", () => {
    setLook("theme", "dark")
    setKeys("tab.new", ["Alt+N"])
    setHidden("page.everyone", true)
    here.bench.enter("w")
    keepLayout("Mine", here.bench.space().root, "w")
    const file = writeOwn()
    expect(file).not.toMatch(/token|"w"/)
    clean()
    expect(bringOwn(file)).toEqual({ ok: true, says: "Taken over: the look, the keys, one layout, what is hidden." })
    expect(lookStore.get().theme).toBe("dark")
    expect(keyStore.get().own).toEqual({ "tab.new": ["Alt+N"] })
    expect(hidden.get().has("page.everyone")).toBe(true)
    expect(keptLayouts.get().map((each) => each.name)).toEqual(["Mine"])
    // Again replaces the layout of the same name and does not add a second one.
    bringOwn(file)
    expect(keptLayouts.get()).toHaveLength(1)
  })

  it("that are something else change nothing, and what cannot be read in them costs only itself", () => {
    setLook("theme", "dark")
    for (const bad of ["", "{", "[]", '{"version":1}', '{"daychain":"settings","version":9}']) expect(bringOwn(bad).ok, bad).toBe(false)
    expect(lookStore.get().theme).toBe("dark")
    const { ok } = bringOwn(JSON.stringify({ daychain: "settings", version: 1, look: { theme: "<b>", text: "large" }, keys: { "tab.new": ["Mod+V", "Alt+N"], "tab.close": 7 }, layouts: [{ name: 5 }, null], hidden: ["page.everyone", "everything"] }))
    expect(ok).toBe(true)
    expect(lookStore.get()).toMatchObject({ theme: "dark", text: "large" })
    expect(keyStore.get().own).toEqual({ "tab.new": ["Alt+N"] })
    expect(keptLayouts.get()).toEqual([])
    expect([...hidden.get()]).toEqual(["page.everyone"])
  })
})
