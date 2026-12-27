import { afterEach, describe, expect, it, vi } from "vitest"
import { calm, LOOK, lookStore, scaleOf, setLook, stepText } from "./look"
import { viewport } from "./ui"

const root = document.documentElement
afterEach(() => {
  for (const part of LOOK) setLook(part.part, part.first)
  vi.unstubAllGlobals()
})

describe("how the app looks", () => {
  it("puts each choice on the page, and leaves nothing there for the first ones", () => {
    expect(root.dataset).toMatchObject({})
    setLook("theme", "light")
    setLook("density", "close")
    setLook("motion", "less")
    setLook("text", "largest")
    expect({ ...root.dataset }).toMatchObject({ theme: "light", density: "close", motion: "less" })
    expect(root.style.fontSize).toBe("150%")
    expect(calm()).toBe(true)
    for (const part of LOOK) setLook(part.part, part.first)
    expect(["theme", "density", "motion", "contrast"].filter((name) => name in root.dataset)).toEqual([])
    expect(root.style.fontSize).toBe("")
    expect(Object.keys(localStorage).filter((key) => /theme|density|motion|text/.test(key))).toEqual([])
  })

  it("follows the system in its contrast, and has the strongest one as a choice", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(prefers-contrast: more)" }))
    setLook("theme", "dark")
    expect(root.dataset.contrast).toBeUndefined()
    setLook("theme", "system")
    expect(root.dataset.contrast).toBe("more")
    vi.unstubAllGlobals()
    setLook("theme", "contrast")
    expect(root.dataset).toMatchObject({ contrast: "more" })
    expect(root.dataset.theme).toBeUndefined()
  })

  it("shows the keys beside things only for who asked for them", () => {
    setLook("hints", "on")
    expect(root.dataset.hints).toBe("shown")
    setLook("hints", "off")
    expect("hints" in root.dataset).toBe(false)
  })

  it("steps the text and stops at both ends", () => {
    for (let i = 0; i < 9; i++) stepText(1)
    expect(lookStore.get().text).toBe("double")
    for (let i = 0; i < 9; i++) stepText(-1)
    expect(lookStore.get().text).toBe("small")
  })

  it("counts the width of the window in text", () => {
    expect(viewport(1440, scaleOf("normal"))).toBe("wide")
    expect(viewport(1440, scaleOf("largest"))).toBe("narrow")
    expect(viewport(1280, scaleOf("double"))).toBe("phone")
  })
})
