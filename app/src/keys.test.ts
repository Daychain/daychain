import { afterEach, describe, expect, it, vi } from "vitest"
import { ACTIONS, actionOf } from "./actions"
import "./tab-types"
import { actionFor, clashes, firstKeys, hint, keyOf, keysOf, keyStore, orderly, printed, resetKeys, setKeys, setKeySet, spoken } from "./keys"

const press = (key: string, more: Partial<KeyboardEvent> = {}) => ({ key, code: "", metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...more })
afterEach(() => {
  resetKeys()
  setKeySet("auto")
})

describe("the keys that come with the app", () => {
  it.each([["mac", true], ["other", false]] as const)("give no key to two actions on %s", (set, apple) => {
    setKeySet(set)
    for (const action of ACTIONS) for (const key of firstKeys(action, apple)) expect(clashes(action.id, key).map((each) => each.id), `${action.id} ${key}`).toEqual([])
  })

  it("are written in the one order in which a press is read", () => {
    for (const action of ACTIONS) for (const apple of [true, false]) for (const key of firstKeys(action, apple)) expect(orderly(orderly(key))).toBe(orderly(key))
    setKeySet("mac")
    expect(actionFor(press("d", { metaKey: true, shiftKey: true, code: "KeyD" }))?.action.id).toBe("pane.down")
    setKeySet("other")
    expect(actionFor(press("D", { ctrlKey: true, shiftKey: true, code: "KeyD" }))?.action.id).toBe("pane.down")
  })

  it("leave what belongs to text and to the browser alone", () => {
    setKeySet("mac")
    for (const letter of ["c", "v", "x", "a", "z", "f", "r", "q", "h", "m"]) expect(actionFor(press(letter, { metaKey: true, code: `Key${letter.toUpperCase()}` })), letter).toBeNull()
    // Control on a Mac is for text: Control+K deletes to the end of the line.
    expect(actionFor(press("k", { ctrlKey: true, code: "KeyK" }))).toBeNull()
  })

  it("find a tab by its number", () => {
    setKeySet("mac")
    const found = actionFor(press("3", { metaKey: true, code: "Digit3" }))
    expect(found).toMatchObject({ digit: 3 })
  })
})

describe("a press", () => {
  it("is read by what is printed on the key, and by its place where that is another sign", () => {
    expect(keyOf(press("∂", { altKey: true, metaKey: true, code: "KeyD" }), true)).toBe("Alt+Mod+D")
    expect(keyOf(press("!", { shiftKey: true, altKey: true, code: "Digit1" }), false)).toBe("Alt+Shift+1")
    expect(keyOf(press("л", { ctrlKey: true, code: "KeyK" }), false)).toBe("Mod+K")
    expect(keyOf(press("Shift", { shiftKey: true, code: "ShiftLeft" }), true)).toBeNull()
  })

  it("is printed the way the keyboard shows it, and said in words", () => {
    expect(printed("Shift+Mod+D", true)).toBe("⇧⌘D")
    expect(printed("Shift+Mod+D", false)).toBe("Shift+Ctrl+D")
    expect(spoken("Mod+[", true)).toBe("Command left bracket")
  })
})

describe("a person's own keys", () => {
  it("take the place of the first ones everywhere, and are there after a reload", async () => {
    setKeySet("mac")
    setKeys("box.open", ["Mod+J"])
    expect(hint("box.open")).toBe("⌘J")
    expect(actionFor(press("j", { metaKey: true, code: "KeyJ" }))?.action.id).toBe("box.open")
    expect(actionFor(press("k", { metaKey: true, code: "KeyK" }))).toBeNull()
    vi.resetModules()
    const again = await import("./keys")
    expect(again.hint("box.open")).toBe("⌘J")
  })

  it("say with what they collide, also with a row of digits", () => {
    setKeySet("mac")
    expect(clashes("chat.new", keysOf(actionOf("box.open"))[0]!).map((each) => each.id)).toEqual(["box.open"])
    const digits = ACTIONS.find((each) => keysOf(each).some((key) => key.endsWith("#")))!
    expect(clashes("chat.new", keysOf(digits).find((key) => key.endsWith("#"))!.replace("#", "4")).map((each) => each.id)).toContain(digits.id)
  })

  it("can be none, and go back one by one or all at once", () => {
    setKeys("box.open", [])
    setKeys("chat.new", ["F8"])
    expect(hint("box.open")).toBeUndefined()
    resetKeys("box.open")
    expect(keysOf(actionOf("box.open"))).toEqual(firstKeys(actionOf("box.open")))
    expect(keysOf(actionOf("chat.new"))).toEqual(["F8"])
    resetKeys()
    expect(keyStore.get().own).toEqual({})
    expect(localStorage.getItem("daychain.keys")).toBeNull()
  })
})
