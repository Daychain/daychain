import { describe, expect, it } from "vitest"
import { parseDiff } from "../diff"
import type { File } from "./lines"
import { addressOf, isFolder } from "./editor"
import { aboutOf, readNotes, saidOf, type Draft } from "./notes"
import { beginsAt, findIn, isMade, patchOf, placesIn, sheetOf, spotOn } from "./sheets"
import { printOf } from "./since"

const TEXT = "diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,4 +1,4 @@\n one\n-two\n-three\n+TWO\n+three four\n five\n@@ -20,2 +20,1 @@\n-six\n seven\n"
const files = (text: string): File[] => parseDiff(text).map((file) => ({ ...file, part: "code", print: printOf(file) }))
const file = files(TEXT)[0]!
const one = sheetOf(file, { beside: false, space: true }, {}, null)
const two = sheetOf(file, { beside: true, space: true }, {}, null)
const note = (over: Partial<Draft>): Draft => ({ id: "1", file: "src/a.ts", from: 2, to: 2, old: false, near: 2, quote: "", text: "  Why?  ", open: false, ...over })

describe("a note on lines", () => {
  const at = (name: string) => one.rows.findIndex((row) => row.at === name)
  it("knows its line as it is now", () => {
    expect(spotOn(one, at("n2"), at("n2"))).toMatchObject({ file: "src/a.ts", from: 2, to: 2, old: false })
    expect(spotOn(one, at("n3"), at("n1"))).toMatchObject({ from: 1, to: 3, old: false })
  })
  it("on a line that was taken away knows the nearest one that is there", () => {
    expect(spotOn(one, at("o20"), at("o20"))).toMatchObject({ from: 20, to: 20, old: true, near: 20, quote: "six" })
    expect(spotOn(one, at("o2"), at("o3"))).toMatchObject({ from: 2, to: 3, old: true })
  })
  it("takes the side that was pressed when old and new stand beside each other", () => {
    const row = two.rows.findIndex((each) => each.at === "n2")
    expect(spotOn(two, row, row, "old")).toMatchObject({ to: 2, old: true, quote: "two" })
    expect(spotOn(two, row, row, "new")).toMatchObject({ to: 2, old: false })
    expect(spotOn(one, 99, 99)).toBeNull()
  })
  it("says in words what the service has no field for", () => {
    expect(saidOf(note({}))).toEqual({ file: "src/a.ts", line: 2, text: "Why?" })
    expect(saidOf(note({ from: 2, to: 4 }))).toEqual({ file: "src/a.ts", line: 4, text: "Lines 2 to 4: Why?" })
    expect(saidOf(note({ old: true, near: 7, quote: "six" }))).toEqual({ file: "src/a.ts", line: 7, text: "About a line that was taken away here (“six”): Why?" })
    expect(saidOf(note({ from: null, to: null }))).toEqual({ file: "src/a.ts", text: "Why?" })
    expect(saidOf(note({ file: null, from: null, to: null }))).toEqual({ text: "Why?" })
    expect(aboutOf(note({ from: 2, to: 4, old: true }))).toBe("Lines 2 to 4, which were taken away")
  })
  it("comes back from what was kept, and nothing else does", () => {
    expect(readNotes(JSON.stringify([note({}), { id: 1 }, null]))).toEqual([note({})])
    expect(readNotes("{")).toEqual([])
    expect(readNotes('{"a":1}')).toEqual([])
  })
})

describe("going through a change", () => {
  it("stops where something else begins", () => {
    expect(one.rows.flatMap((row, i) => (beginsAt(one, i) ? [row.at] : []))).toEqual(["o2", "o20"])
    expect(two.rows.flatMap((row, i) => (beginsAt(two, i) ? [row.at] : []))).toEqual(["n2", "o20"])
  })
  it("finds words in every line", () => {
    expect(findIn([one], "THREE").map(({ row }) => one.rows[row]!.at)).toEqual(["o3", "n3"])
    expect(placesIn("a three Three", "three")).toEqual([[2, 7], [8, 13]])
    expect(findIn([one], "")).toEqual([])
  })
  it("folds what a program wrote", () => {
    expect(["bun.lock", "app/package-lock.json", "dist/x.js", "a.min.js"].every(isMade)).toBe(true)
    expect(["src/lock.ts", "src/distance.ts"].some(isMade)).toBe(false)
  })
  it("is a text again that other programs can use", () => {
    expect(patchOf([file])).toBe(TEXT)
    expect(files(patchOf(files("diff --git a/a b/b\nsimilarity index 90%\nrename from a\nrename to b\n")))[0]).toMatchObject({ path: "b", from: "a", state: "renamed" })
  })
})

describe("the editor", () => {
  const desk = { editor: "vscode", folder: "/Users/anna/my shop/" } as const
  it("gets an address with nothing in it that a file name could change", () => {
    expect(addressOf(desk, "src/a b#c?.ts", 12)).toBe("vscode://file/Users/anna/my%20shop/src/a%20b%23c%3F.ts:12")
    expect(addressOf({ editor: "zed", folder: "C:\\shop" }, "src/a.ts", 3)).toBe("zed://file/C:/shop/src/a.ts:3")
    expect(addressOf({ editor: "idea", folder: "/a" }, "b&line=1.ts", 3)).toBe("idea://open?file=%2Fa%2Fb%26line%3D1.ts&line=3")
  })
  it("never opens what lies outside the project", () => {
    for (const path of ["../../etc/passwd", "/etc/passwd", "src/../../x", "C:\\x", "", "a\nb", "..\\x"]) expect(addressOf(desk, path, 1), path).toBeNull()
    expect(isFolder("shop")).toBe(false)
    expect(isFolder("/a/../b")).toBe(false)
  })
})
