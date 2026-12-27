import { describe, expect, it } from "vitest"
import { parseDiff } from "../diff"
import { paintOf, piecesOf, speechOf } from "./paint"

const file = (path: string, lines: string) => parseDiff(`diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1,99 +1,99 @@\n${lines}`)[0]!
const inks = (path: string, lines: string) => {
  const { lines: all } = file(path, lines)
  const paint = paintOf(path, all)
  return all.filter((line) => line.kind !== "hunk").map((line) => (paint.get(line) ?? []).map(([from, to, ink]) => `${ink[0]}:${line.text.slice(from, to)}`))
}

describe("the colours of code", () => {
  it("know a remark, a text, a word and a number", () => {
    expect(inks("a.ts", '+const a = "b // c" + 12 // why\n')).toEqual([["w:const", 't:"b // c"', "n:12", "r:// why"]])
    expect(inks("a.py", "+def a(): return 'x' # because\n+url = 'http://a#b'\n")).toEqual([["w:def", "w:return", "t:'x'", "r:# because"], ["t:'http://a#b'"]])
  })
  it("go on over several lines, and each side by itself", () => {
    expect(inks("a.ts", " /* one\n-   old */ const\n+   new\n+ still */ let\n")).toEqual([["r:/* one"], ["r:   old */", "w:const"], ["r:   new"], ["r: still */", "w:let"]])
    expect(inks("a.ts", "+a(`one\n+two`)\n")).toEqual([["t:`one"], ["t:two`"]])
  })
  it("are not led astray by an apostrophe or a sign that is escaped", () => {
    expect(inks("a.html", "+<p>It's fine</p>\n")).toEqual([[]])
    expect(inks("a.ts", '+a("x\\"y", 1)\n')).toEqual([['t:"x\\"y"', "n:1"]])
  })
  it("leave alone what they do not know", () => {
    expect(speechOf("README.md")).toBeNull()
    expect(speechOf("constructor")).toBeNull()
    expect(speechOf("src/deep/Dockerfile")).not.toBeNull()
  })
})

describe("the pieces of a line", () => {
  it("are the line again when they are put together", () => {
    const text = 'const a = "b" // c'
    const pieces = piecesOf(text, [[0, 5, "word"], [10, 13, "text"], [14, 18, "remark"]], [[6, 12]], [[11, 16]])
    expect(pieces.map((piece) => piece.text).join("")).toBe(text)
    expect(pieces.filter((piece) => piece.other).map((piece) => piece.text).join("")).toBe('a = "b')
    expect(pieces.filter((piece) => piece.found).map((piece) => piece.text).join("")).toBe('b" //')
    expect(piecesOf("")).toEqual([])
  })
  it("name a sign that nobody sees, also in a line without colours", () => {
    expect(piecesOf("a\u202Eb").map((piece) => piece.unseen ?? piece.text)).toEqual(["a", "U+202E", "b"])
    expect(piecesOf("plain")).toEqual([{ text: "plain", ink: null, other: false, found: false }])
  })
})
