import { describe, expect, it } from "vitest"
import { parseDiff } from "../diff"
import { rowsOf } from "./pairs"
import { keep, newsOf, onlyNew, printOf } from "./since"

const change = (one: string, two = "+same\n") => parseDiff(`diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n${one}diff --git a/b.ts b/b.ts\n--- a/b.ts\n+++ b/b.ts\n@@ -1,0 +1,1 @@\n${two}`)
const THEN = change("@@ -1,2 +1,3 @@\n a\n-b\n+c\n+c\n@@ -20,1 +21,1 @@\n-x\n+y\n")

describe("what is new since the notes", () => {
  it("is nothing when nothing changed, and the marks hold no code", () => {
    const kept = keep(THEN)
    expect(THEN.map((file) => newsOf(file, kept))).toEqual([null, null])
    expect(JSON.stringify(kept)).not.toContain("same")
  })
  it("is each line that was not there then, also a second one of the same", () => {
    const now = change("@@ -1,2 +1,4 @@\n a\n-b\n+c\n+c\n+c\n@@ -20,1 +22,1 @@\n-x\n+y\n")
    const news = newsOf(now[0]!, keep(THEN))!
    expect([...news.lines!].map((line) => line.new)).toEqual([4])
    expect(news.gone).toBe(0)
    // The other place in the file has nothing new.
    expect(onlyNew(now[0]!.lines, news.lines!).filter((line) => line.kind === "hunk")).toHaveLength(1)
  })
  it("is shown with a few lines around it, however long the file is", () => {
    const text = (other: string) => parseDiff(`diff --git a/a.ts b/a.ts\nnew file mode 100644\n--- /dev/null\n+++ b/a.ts\n@@ -0,0 +1,900 @@\n${Array.from({ length: 900 }, (_, i) => (i === 499 ? `+${other}` : `+line ${i}`)).join("\n")}\n`)
    const [now] = text("another")
    const lines = onlyNew(now!.lines, newsOf(now!, keep(text("one")))!.lines!)
    expect(lines.map((line) => line.new)).toEqual([null, 497, 498, 499, 500, 501, 502, 503])
    // The gap above it says how many lines are left out.
    expect(rowsOf(lines, { beside: false, space: true })[0]).toMatchObject({ is: "gap", hidden: 496 })
  })
  it("says how much of then is gone, and knows a new file", () => {
    const now = change("@@ -1,2 +1,2 @@\n a\n-b\n+c\n")
    expect(newsOf(now[0]!, keep(THEN))).toMatchObject({ gone: 3 })
    expect(newsOf({ ...now[1]!, path: "new.ts" }, keep(THEN))!.lines!.size).toBe(1)
  })
  it("remembers a huge file with one mark", () => {
    const big = parseDiff(`diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -0,0 +1,13000 @@\n${Array.from({ length: 13_000 }, (_, i) => `+line ${i}`).join("\n")}\n`)
    const kept = keep(big)
    expect(kept["a.ts"]!.length).toBeLessThan(20)
    expect(newsOf(big[0]!, kept)).toBeNull()
    expect(newsOf({ ...big[0]!, lines: big[0]!.lines.slice(0, 40) }, kept)).toEqual({ lines: null, gone: 0 })
  })
  it("has another print for a file as soon as one line is another", () => {
    expect(printOf(THEN[0]!)).not.toBe(printOf(change("@@ -1,2 +1,3 @@\n a\n-b\n+c\n+d\n@@ -20,1 +21,1 @@\n-x\n+y\n")[0]!))
  })
})
