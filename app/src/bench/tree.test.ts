import { describe, expect, it } from "vitest"
import { allTabs, beside, evenOut, findPane, fitting, moveLine, moveTab, newPane, newSplit, newTab, panes, putAtEdge, putBeside, readNode, rects, takePane, type Node, type Pane, type Split } from "./tree"

const pane = (...ids: string[]): Pane => newPane("talk", ids.map((id) => newTab("w", id)))
const names = (node: Node) => panes(node).map((each) => each.tabs.map((tab) => tab.id).join("+"))
const sizes = (node: Node) => (node as Split).sizes.map((size) => Number(size.toFixed(3)))
const sum = (node: Node): number[] => (node.type === "pane" ? [] : [node.sizes.reduce((a, b) => a + b, 0), ...node.parts.flatMap(sum)])
const tabOf = (node: Node, id: string) => allTabs(node).find((tab) => tab.id === id)!.uid

describe("splitting and taking away", () => {
  it("puts a pane on every side, in one row where the direction is the same", () => {
    const [a, b, c] = [pane("a"), pane("b"), pane("c")]
    const row = putBeside(a, a.id, "right", b)
    const three = putBeside(row, a.id, "right", c)
    expect(names(three)).toEqual(["a", "c", "b"])
    expect((three as Split).parts.every((part) => part.type === "pane")).toBe(true)
    expect(sizes(three)).toEqual([0.25, 0.25, 0.5])
    const below = putBeside(three, b.id, "up", pane("d"))
    expect(names(below)).toEqual(["a", "c", "d", "b"])
    expect((below as Split).parts[2]).toMatchObject({ type: "split", way: "column" })
  })

  it("gives the room of a pane that goes to its neighbours, and unfolds a split that is left with one", () => {
    const [a, b, c] = [pane("a"), pane("b"), pane("c")]
    const tree = newSplit("row", [a, newSplit("column", [b, c])], [0.3, 0.7])
    const left = takePane(tree, c.id)!
    expect(left).toMatchObject({ way: "row", parts: [{ id: a.id }, { id: b.id }] })
    expect(sizes(left)).toEqual([0.3, 0.7])
    expect(takePane(left, a.id)).toBe(b)
    expect(takePane(b, b.id)).toBeNull()
  })

  it("never lets the parts of a split add up to anything but the whole", () => {
    let tree: Node = pane("0")
    const sides = ["right", "down", "left", "up"] as const
    for (let i = 1; i < 40; i++) {
      const all = panes(tree)
      tree = i % 5 === 0 ? putAtEdge(tree, sides[i % 4]!, pane(`${i}`)) : putBeside(tree, all[(i * 7) % all.length]!.id, sides[i % 4]!, pane(`${i}`))
      if (i % 6 === 0) tree = takePane(tree, panes(tree)[i % 3]!.id)!
      for (const total of sum(tree)) expect(total).toBeCloseTo(1, 9)
    }
    // The panes tile the whole without a hole and without lying over each other.
    const area = [...rects(tree).values()].reduce((all, rect) => all + rect.w * rect.h, 0)
    expect(area).toBeCloseTo(1, 9)
  })
})

describe("moving a tab", () => {
  const a = pane("a1", "a2")
  const b = pane("b1")
  const tree = newSplit("row", [a, b])

  it("goes to another pane, and a pane without tabs goes away", () => {
    const next = moveTab(tree, tabOf(tree, "b1"), { pane: a.id, at: 1 })
    expect(names(next)).toEqual(["a1+b1+a2"])
    expect(next).toMatchObject({ type: "pane", active: tabOf(tree, "b1") })
  })

  it("gets a pane of its own at the side it is dropped at, and along a side of everything", () => {
    const beside = moveTab(tree, tabOf(tree, "a2"), { pane: b.id, side: "down" })
    expect(names(beside)).toEqual(["a1", "b1", "a2"])
    const edge = moveTab(tree, tabOf(tree, "a2"), { edge: "left" })
    expect(names(edge)).toEqual(["a2", "a1", "b1"])
  })

  it("is the same tree when the drop would change nothing", () => {
    expect(moveTab(tree, tabOf(tree, "b1"), { pane: b.id, side: "right" })).toBe(tree)
    expect(moveTab(tree, tabOf(tree, "a1"), { pane: a.id, at: 0 })).toBe(tree)
    expect(moveTab(tree, "nobody", { pane: a.id })).toBe(tree)
  })

  it("keeps pinned tabs in front, wherever it is dropped", () => {
    const pinned = newPane("talk", [newTab("w", "p", { pinned: true }), newTab("w", "x"), newTab("w", "y")])
    expect(names(moveTab(pinned, tabOf(pinned, "y"), { pane: pinned.id, at: 0 }))).toEqual(["p+y+x"])
  })
})

describe("sizes", () => {
  it("stops a line before a pane gets too small to use", () => {
    const tree = newSplit("row", [pane("a"), pane("b")])
    expect(sizes(moveLine(tree, tree.id, 0, 0.2))).toEqual([0.7, 0.3])
    expect(sizes(moveLine(tree, tree.id, 0, 5, 0.1))).toEqual([0.9, 0.1])
    expect(sizes(moveLine(tree, tree.id, 0, -5, 0.1))).toEqual([0.1, 0.9])
  })

  it("evens out by panes and not by parts", () => {
    const tree = newSplit("row", [pane("a"), newSplit("column", [newSplit("row", [pane("b"), pane("c")], [0.9, 0.1]), pane("d")])], [0.9, 0.1])
    const even = evenOut(tree) as Split
    expect(sizes(even)).toEqual([0.333, 0.667])
    expect(sizes((even.parts[1] as Split).parts[0]!)).toEqual([0.5, 0.5])
  })

  it("finds the pane at each side", () => {
    const [a, b, c] = [pane("a"), pane("b"), pane("c")]
    const tree = newSplit("row", [a, newSplit("column", [b, c], [0.7, 0.3])])
    expect(beside(tree, a.id, "right")).toBe(b.id)
    expect(beside(tree, c.id, "up")).toBe(b.id)
    expect(beside(tree, c.id, "left")).toBe(a.id)
    expect(beside(tree, a.id, "left")).toBeNull()
  })
})

describe("what fits in a window", () => {
  const least = { w: 336, h: 192 }
  const five = newSplit("row", [pane("a"), pane("b"), newSplit("column", [pane("c"), pane("d")]), pane("e")])

  it("loses no pane from a very wide window to a small one and back", () => {
    const active = panes(five)[2]!.id
    expect(fitting(five, active, 3400, 1380, least)).toBe(five)
    const small = fitting(five, active, 1040, 780, least)
    expect(panes(small).length).toBeLessThan(5)
    expect(findPane(small, active)).not.toBeNull()
    // What was left out is only not shown: the tree that is kept is the one from before.
    expect(fitting(five, active, 3400, 1380, least)).toBe(five)
    expect(names(five)).toEqual(["a", "b", "c", "d", "e"])
  })

  it("never shows a pane smaller than it can be used at, at any width", () => {
    const uneven = newSplit("row", [pane("a"), pane("b"), pane("c")], [0.05, 0.05, 0.9])
    for (let width = 400; width < 3500; width += 50) {
      for (const tree of [five, uneven]) {
        const shown = fitting(tree, panes(tree)[1]!.id, width, 1380, least)
        for (const rect of rects(shown).values()) expect(rect.w * width).toBeGreaterThanOrEqual(Math.min(width, least.w) - 1)
      }
    }
  })
})

describe("what was kept", () => {
  it("comes back the same", () => {
    const tree = newSplit("row", [pane("a", "b"), pane("c")], [0.3, 0.7])
    expect(readNode(JSON.parse(JSON.stringify(tree)))).toEqual(tree)
  })

  it("keeps what can be read of a damaged file, and gives nothing for something else", () => {
    const tree = newSplit("row", [pane("a"), pane("b")])
    const raw = JSON.parse(JSON.stringify(tree))
    raw.parts[0].tabs = "gone"
    expect(names(readNode(raw)!)).toEqual(["b"])
    raw.parts[1].tabs.push({ uid: 4 })
    expect(names(readNode(raw)!)).toEqual(["b"])
    for (const bad of [null, 3, "x", [], {}, { type: "split" }, { type: "pane", id: 1 }]) expect(readNode(bad)).toBeNull()
    // Shares that are no shares: the panes stay, with the same room each.
    expect(sizes(readNode({ ...JSON.parse(JSON.stringify(tree)), sizes: [0, -4] })!)).toEqual([0.5, 0.5])
  })
})
