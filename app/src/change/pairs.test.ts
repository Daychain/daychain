// How lines are laid out: what stands against what, which words are others, and what is only white space.

import { describe, expect, it } from "vitest"
import { parseDiff, type DiffLine } from "../diff"
import { otherWords, rowsOf, spotOf, withAround, type Row } from "./pairs"

const file = (text: string) => parseDiff(`diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n${text}`)[0]!.lines
const drawn = (rows: Row[]) => rows.map((row) => (row.is === "gap" ? `~${row.hidden} ${row.says}`.trim() : row.is === "said" ? `\\${row.text}` : row.cells.map((cell) => (cell ? `${{ add: "+", del: "-", ctx: " " }[cell.is]}${cell.line.text}` : ".")).join(" | ")))
const cut = (text: string, marks: readonly (readonly [number, number])[]) => marks.map(([from, to]) => text.slice(from, to))

const MOVED = file(`@@ -4,6 +4,6 @@ export function open() {
 a
-const one = first(cart)
-  two()
+const one = second(cart)
+    two()
+three()
 b
-gone
 c
@@ -30,2 +31,2 @@ export function close() {
-x
+y
 z
`)

describe("the rows of a file", () => {
  it("stand below each other, what went before what came", () => {
    expect(drawn(rowsOf(MOVED, { beside: false, space: true }))).toEqual([
      "~3 export function open() {", " a", "-const one = first(cart)", "-  two()", "+const one = second(cart)", "+    two()", "+three()", " b", "-gone", " c", "~21 export function close() {", "-x", "+y", " z",
    ])
  })

  it("or old and new beside each other, each against what it became", () => {
    expect(drawn(rowsOf(MOVED, { beside: true, space: true }))).toEqual([
      "~3 export function open() {", " a |  a", "-const one = first(cart) | +const one = second(cart)", "-  two() | +    two()", ". | +three()", " b |  b", "-gone | .", " c |  c", "~21 export function close() {", "-x | +y", " z |  z",
    ])
  })

  it("leave out what is only white space when nobody wants it, and keep the new line", () => {
    const rows = rowsOf(MOVED, { beside: false, space: false })
    expect(drawn(rows).slice(1, 7)).toEqual([" a", "-const one = first(cart)", "+const one = second(cart)", "     two()", "+three()", " b"])
    // The number is that of the line as it is now.
    expect(rows[4]).toMatchObject({ at: "n6" })
  })

  it("have a name each that does not change with the way they are drawn", () => {
    const one = rowsOf(MOVED, { beside: false, space: true }).filter((row) => row.is === "line").map((row) => row.at)
    expect(new Set(one).size).toBe(one.length)
    expect(one.slice(0, 3)).toEqual(["n4", "o5", "o6"])
    expect(spotOf({ old: 9, new: null })).toBe("o9")
  })

  it("say how much stays the same also where a side has no lines", () => {
    // git names the line before the place when nothing is left of it, or nothing was there.
    expect(drawn(rowsOf(file("@@ -5,2 +4,0 @@\n-a\n-b\n@@ -10,0 +8,1 @@\n+c\n"), { beside: false, space: true }))).toEqual(["~4", "-a", "-b", "~3", "+c"])
  })

  it("say what the end of a file is without", () => {
    expect(drawn(rowsOf(file("@@ -1 +1 @@\n-a\n\\ No newline at end of file\n+a\n"), { beside: false, space: true }))).toEqual(["-a", "\\No newline at end of file", "+a"])
  })
})

describe("lines around a place", () => {
  const between = (from: number, to: number): DiffLine[] => Array.from({ length: to - from + 1 }, (_, i) => ({ kind: "ctx", old: from + i - 1, new: from + i, text: `line ${from + i}` }))
  it("close the gap when all of it is there", () => {
    const rows = drawn(rowsOf(withAround(MOVED, between(10, 30)), { beside: false, space: true }))
    expect(rows).toContain(" line 30")
    expect(rows.filter((row) => row.startsWith("~"))).toEqual(["~3 export function open() {", "~0 export function close() {"])
  })
  it("leave a smaller one when only the nearest are there", () => {
    const rows = drawn(rowsOf(withAround(MOVED, between(26, 30)), { beside: false, space: true }))
    expect(rows.slice(rows.indexOf(" c") + 1, rows.indexOf(" c") + 3)).toEqual(["~16", " line 26"])
  })
})

describe("other words", () => {
  const both = (old: string, now: string) => {
    const marks = otherWords(old, now)
    return [cut(old, marks.old), cut(now, marks.now)]
  }
  it("are only the words that are others", () => {
    expect(both("const total = sum(cart.lines)", "const total = sum(cart.lines, tax)")).toEqual([[], [", tax"]])
    expect(both("if (a && b) return x", "if (a || c) return x")).toEqual([["&& b"], ["|| c"]])
  })
  it("are not said when the lines have little in common", () => {
    expect(both("return left", "import { Mail } from './mail'")).toEqual([[], []])
    expect(both("", "a")).toEqual([[], []])
  })
  it("keep letters of every language whole", () => {
    expect(both("Übergröße für Anna", "Übergrößen für Anna")).toEqual([["Übergröße"], ["Übergrößen"]])
  })
  it("take no time for a line that no person wrote", () => {
    const long = (seed: number) => Array.from({ length: 20_000 }, (_, i) => `x${(i * seed) % 97}`).join(",")
    const start = performance.now()
    otherWords(long(3), long(5))
    expect(performance.now() - start).toBeLessThan(400)
  })
})
