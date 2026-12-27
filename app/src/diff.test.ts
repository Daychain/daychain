import { describe, expect, it } from "vitest"
import { hunkOf, parseDiff } from "./diff"

const GIT = `diff --git a/src/pay.ts b/src/pay.ts
index 3f2a91c..b7d04e2 100644
--- a/src/pay.ts
+++ b/src/pay.ts
@@ -1,4 +1,5 @@
 import { post } from "./journal"
-import { amountOf } from "./amounts"
+import { Money } from "./money"
+import { check } from "./rules"
 
 export const pay = 1
@@ -20,3 +21,3 @@ export function refund() {
   const left = 1
-  return left
+  return left - 1
 }
`

describe("parseDiff", () => {
  it("reads files, counts and line numbers on both sides", () => {
    const [file, ...rest] = parseDiff(GIT)
    expect(rest).toEqual([])
    expect(file).toMatchObject({ path: "src/pay.ts", from: null, state: "changed", binary: false, added: 3, removed: 2 })
    expect(file!.lines.map((line) => [line.kind, line.old, line.new])).toEqual([
      ["hunk", null, null],
      ["ctx", 1, 1],
      ["del", 2, null],
      ["add", null, 2],
      ["add", null, 3],
      ["ctx", 3, 4],
      ["ctx", 4, 5],
      ["hunk", null, null],
      ["ctx", 20, 21],
      ["del", 21, null],
      ["add", null, 22],
      ["ctx", 22, 23],
    ])
    expect(file!.lines[2]!.text).toBe('import { amountOf } from "./amounts"')
    expect(file!.lines[7]!.text).toBe("@@ -20,3 +21,3 @@ export function refund() {")
  })

  it("keeps a removed or added line that looks like a file header as content", () => {
    const text = ["diff --git a/notes.md b/notes.md", "--- a/notes.md", "+++ b/notes.md", "@@ -1,3 +1,3 @@", " title", "--- old rule", "+++ new rule", " end", "diff --git a/b.ts b/b.ts", "--- a/b.ts", "+++ b/b.ts", "@@ -1 +1 @@", "-a", "+b"].join("\n")
    const files = parseDiff(text)
    expect(files.map((file) => file.path)).toEqual(["notes.md", "b.ts"])
    expect(files[0]!.lines.slice(1).map((line) => [line.kind, line.text])).toEqual([
      ["ctx", "title"],
      ["del", "-- old rule"],
      ["add", "++ new rule"],
      ["ctx", "end"],
    ])
    // "@@ -1 +1 @@" leaves the counts out: one line on each side.
    expect(files[1]).toMatchObject({ added: 1, removed: 1 })
  })

  it("tells added, deleted, renamed and binary files apart", () => {
    const text = [
      "diff --git a/new.ts b/new.ts",
      "new file mode 100644",
      "--- /dev/null",
      "+++ b/new.ts",
      "@@ -0,0 +1,2 @@",
      "+one",
      "+two",
      "diff --git a/old.ts b/old.ts",
      "deleted file mode 100644",
      "--- a/old.ts",
      "+++ /dev/null",
      "@@ -1,1 +0,0 @@",
      "-gone",
      "diff --git a/src/amounts.ts b/src/money.ts",
      "similarity index 91%",
      "rename from src/amounts.ts",
      "rename to src/money.ts",
      "diff --git a/flow.png b/flow.png",
      "Binary files a/flow.png and b/flow.png differ",
    ].join("\n")
    const files = parseDiff(text)
    expect(files.map((file) => [file.path, file.state, file.from, file.binary])).toEqual([
      ["new.ts", "added", null, false],
      ["old.ts", "deleted", null, false],
      ["src/money.ts", "renamed", "src/amounts.ts", false],
      ["flow.png", "changed", null, true],
    ])
    expect(files[0]!.lines.slice(1).map((line) => line.new)).toEqual([1, 2])
    expect(files[1]!.lines[1]).toMatchObject({ kind: "del", old: 1, new: null })
  })

  it("reads a plain diff without git headers, with dates after the paths", () => {
    const text = "--- a/one.txt\t2026-01-01 10:00:00\n+++ b/one.txt\t2026-01-02 10:00:00\n@@ -1,2 +1,2 @@\n same\n-old\n+new\n--- a/two.txt\n+++ b/two.txt\n@@ -5 +5 @@\n-x\n+y\n"
    const files = parseDiff(text)
    expect(files.map((file) => [file.path, file.added, file.removed])).toEqual([
      ["one.txt", 1, 1],
      ["two.txt", 1, 1],
    ])
    expect(files[1]!.lines[1]).toMatchObject({ kind: "del", old: 5 })
  })

  it("keeps the no-newline note, drops line endings from Windows and keeps an empty context line", () => {
    const text = "diff --git a/a.txt b/a.txt\r\n--- a/a.txt\r\n+++ b/a.txt\r\n@@ -1,3 +1,3 @@\r\n first\r\n\r\n-last\r\n\\ No newline at end of file\r\n+last!\r\n"
    const [file] = parseDiff(text)
    expect(file!.lines.map((line) => [line.kind, line.text])).toEqual([
      ["hunk", "@@ -1,3 +1,3 @@"],
      ["ctx", "first"],
      ["ctx", ""],
      ["del", "last"],
      ["note", "No newline at end of file"],
      ["add", "last!"],
    ])
  })

  it("keeps markup as text and never reads a path out of a content line", () => {
    const text = "diff --git a/x.html b/x.html\n--- a/x.html\n+++ b/x.html\n@@ -1 +1,2 @@\n-<b>old</b>\n+<script>alert(1)</script>\n+diff --git a/../../etc/passwd b/../../etc/passwd\n"
    const files = parseDiff(text)
    expect(files).toHaveLength(1)
    expect(files[0]!.lines.map((line) => line.text)).toEqual(["@@ -1 +1,2 @@", "<b>old</b>", "<script>alert(1)</script>", "diff --git a/../../etc/passwd b/../../etc/passwd"])
  })

  it("answers nothing for an empty patch and for text that is not a diff", () => {
    expect(parseDiff("")).toEqual([])
    expect(parseDiff("The change is ready.\nNothing else to say.")).toEqual([])
  })

  it("reads a long diff quickly", () => {
    const hunk = ["@@ -1,2000 +1,2000 @@", ...Array.from({ length: 2000 }, (_, i) => (i % 3 === 0 ? `-old ${i}\n+new ${i}` : ` same ${i}`))]
    const text = `diff --git a/big.ts b/big.ts\n--- a/big.ts\n+++ b/big.ts\n${hunk.join("\n")}\n`
    const started = performance.now()
    const [file] = parseDiff(text)
    expect(performance.now() - started).toBeLessThan(200)
    expect(file!.added).toBe(667)
    expect(file!.removed).toBe(667)
  })
})

describe("what git writes in its own way", () => {
  it("reads a path with letters of other languages and with quotes", () => {
    const [file] = parseDiff('diff --git "a/src/\\303\\251t\\303\\251.ts" "b/src/\\303\\251t\\303\\251.ts"\n--- "a/src/\\303\\251t\\303\\251.ts"\n+++ "b/src/\\303\\251t\\303\\251.ts"\n@@ -1 +1 @@\n-a\n+b\n')
    expect(file!.path).toBe("src/\u00e9t\u00e9.ts")
    expect(parseDiff('--- "a/say \\"hi\\".md"\n+++ "b/say \\"hi\\".md"\n@@ -1 +1 @@\n-a\n+b\n')[0]!.path).toBe('say "hi".md')
  })
  it("reads where a place begins, how long it is and what it belongs to", () => {
    expect(hunkOf("@@ -20,3 +21 @@ export function refund() {")).toEqual({ old: 20, oldCount: 3, new: 21, newCount: 1, says: "export function refund() {" })
    expect(hunkOf("@@ nothing @@")).toBeNull()
  })
})
