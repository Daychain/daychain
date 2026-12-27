// What is in the picture. jsdom draws nothing, so the places are given and the brush writes down what it was told to draw.
// That the pixels are gone from the file as well is proven in a browser.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "../tab-types"
import { colour, lookAt, type Look } from "./look"
import { fileOf, NO_COVERS, paint, type Covers } from "./paint"

const KEY = ["sk", "ant", "api03", "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6"].join("-")
const FOREIGN = ["Vera Brandt cannot pay", "/Users/anna/garden/plan.txt", KEY, "Garden shop", "typed and not sent"]

function brush() {
  const drawn: string[] = []
  const cleared: number[][] = []
  const to = new Proxy({} as Record<string, unknown>, {
    get: (own, name: string) =>
      name in own ? own[name] : name === "measureText" ? (text: string) => ({ width: text.length * 7, fontBoundingBoxAscent: 10, fontBoundingBoxDescent: 3 }) : (...args: unknown[]) => void (name === "fillText" ? drawn.push(String(args[0])) : name === "clearRect" ? cleared.push(args as number[]) : 0),
    set: (own, name: string, value) => ((own[name] = value), true),
  }) as unknown as CanvasRenderingContext2D
  return { to, drawn, cleared }
}

const rect = { left: 10, top: 10, right: 410, bottom: 30, width: 400, height: 20, x: 10, y: 10, toJSON: () => ({}) } as DOMRect
beforeEach(() => {
  vi.stubGlobal("Path2D", class { arc() {} moveTo() {} lineTo() {} closePath() {} roundRect() {} ellipse() {} })
  Element.prototype.getBoundingClientRect = () => rect
  Range.prototype.getClientRects = () => [rect] as unknown as DOMRectList
  Range.prototype.getBoundingClientRect = () => rect
})
afterEach(() => (document.body.replaceChildren(), vi.unstubAllGlobals()))

function pageWith(): HTMLElement {
  const root = document.createElement("div")
  root.innerHTML = `<nav><b>Home</b><b>Improvements</b><kbd>K</kbd></nav><h1></h1><p></p><p></p><p></p><textarea></textarea><input type="text" placeholder="Find or do anything"><div contenteditable="true"></div><img alt=""><svg><circle cx="1" cy="1" r="1"/></svg>`
  const [name, path, key] = root.querySelectorAll("p")
  root.querySelector("h1")!.textContent = FOREIGN[0]!
  ;[name!.textContent, path!.textContent, key!.textContent] = [FOREIGN[3]!, FOREIGN[1]!, FOREIGN[2]!]
  root.querySelector("textarea")!.value = FOREIGN[4]!
  root.querySelector("[contenteditable]")!.textContent = "Home"
  Object.defineProperty(root.querySelector("[contenteditable]")!, "isContentEditable", { value: true })
  document.body.append(root)
  return root
}
const drawnOf = (look: Look, covers: Covers): string[] => {
  const { to, drawn } = brush()
  paint(to, look, covers, 1)
  return drawn
}
const every = (look: Look): Covers => ({ shown: new Set(look.marks.map((_, i) => i)), over: [] })

describe("the picture of a report", () => {
  it("draws the words of the app and no other", () => {
    const drawn = drawnOf(lookAt(pageWith()), NO_COVERS)
    expect(drawn).toEqual(expect.arrayContaining(["Home", "Improvements", "Find or do anything"]))
    for (const words of FOREIGN) expect(drawn.join("\n")).not.toContain(words)
  })
  it("shows a line that somebody uncovered, but never a key and never what was typed", () => {
    const look = lookAt(pageWith())
    const drawn = drawnOf(look, every(look)).join("\n")
    expect(drawn).toContain(FOREIGN[0])
    expect(drawn).not.toContain(KEY)
    expect(drawn).not.toContain(FOREIGN[4])
    expect(look.marks.filter((mark) => mark.is === "words" && mark.never).length).toBeGreaterThanOrEqual(2)
  })
  it("keeps no word of a field that somebody typed into, not even in its list", () => expect(JSON.stringify(lookAt(pageWith()))).not.toContain(FOREIGN[4]))
  it("never draws a picture of the product", () => {
    const { marks } = lookAt(pageWith())
    expect(marks.filter(({ is }) => is === "picture")).toHaveLength(1)
  })
  it("takes the pixels away under what was covered by hand, after everything else was drawn", () => {
    const { to, cleared } = brush()
    paint(to, lookAt(pageWith()), { shown: new Set(), over: [{ x: 5, y: 6, w: 70, h: 80 }] }, 1)
    expect(cleared).toEqual([[5, 6, 70, 80]])
  })
  it("says so when this browser makes no picture", async () => {
    HTMLCanvasElement.prototype.getContext = (() => null) as never
    await expect(fileOf(lookAt(pageWith()), NO_COVERS)).rejects.toThrow("makes no picture")
  })
  it("knows a colour that nobody sees from one without any blue", () => {
    for (const none of ["", "none", "transparent", "rgba(0, 0, 0, 0)", "rgba(10, 20, 30, 0.0)", "oklch(0.5 0.1 200 / 0)", "rgb(1 2 3 / 0%)"]) expect(colour(none), none).toBeNull()
    for (const some of ["rgb(111, 143, 0)", "rgb(0, 0, 0)", "rgba(0, 0, 0, 0.5)", "oklch(0.5 0.1 0)", "rgb(1 2 0)"]) expect(colour(some), some).toBe(some)
  })
})
