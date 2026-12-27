import { expect, test } from "bun:test"
import type { ValidationRun } from "../../src/contract"
import { parsePatch } from "../../src/git/patch"
import { plain, pullTitle, readingOrder, walkthrough } from "../../src/publish/walkthrough"
import { attempt, facts, file } from "./facts"

const HEAD = "c".repeat(40)
const run: ValidationRun = {
  id: "V1", revision: "x", startedAt: 0, endedAt: 1, model: "m", cost: 0, discovered: [],
  evidence: [{ id: "E1", kind: "screenshot", assertion: "VAL-1", file: "a.png", sha256: "f".repeat(64), bytes: 1, at: 0, note: "" }],
  verdicts: [{ assertion: "VAL-1", result: "pass", observed: "The cart kept two items.", evidence: ["E1"] }, { assertion: "VAL-2", result: "unproven", observed: "Not reached.", evidence: ["E9"] }],
}

test("says what the records say, each with its attempt", () => {
  const body = walkthrough(facts("T1", HEAD, HEAD, { validation: [{ attempt: 7, run }], handoff: { attempt: 3, summary: "Kept in storage.", done: [], notDone: [], commands: [], issues: [], files: [], next: "", derived: false } }))
  for (const part of [
    "A shop", "Shoppers can keep items.", "- Items stay after a reload", "1. `test/cart.test.ts` +1 -0", "1. `src/cart.ts` +3 -0",
    "written by `tester-model` in attempt 1, finished before the code was started in attempt 3", "accepted by `reviewer-model` in attempt 4. No defect found.",
    "`test` passed on `cccccccccc` in attempt 3", "`VAL-1` **passed** in attempt 7: The cart kept two items. Evidence: screenshot `ffffffffffff`.", "`VAL-2` **not proven** in attempt 7: Not reached. No evidence recorded.",
    "The author's own summary (attempt 3, not checked): Kept in storage.", "$1.00 over 4 attempts (1, 2, 3, 4), 1 of them refused",
  ]) expect(body).toContain(part)
  expect(body.indexOf("## Tests")).toBeLessThan(body.indexOf("## What changed"))
})

test("does not claim what is not recorded", () => {
  const body = walkthrough(facts("T1", HEAD, HEAD, { tests: null, gate: null, attempts: [attempt(1, "coder"), attempt(2, "reviewer", { outcome: "refused" }), attempt(3, "reviewer", { outcome: "infra" })] }))
  expect(body).toContain("no separate tests are recorded")
  expect(body).toContain("no accepted review is recorded")
  expect(body).toContain("has not run")
  expect(body).not.toContain("passed")
  const late = walkthrough(facts("T1", HEAD, HEAD, { attempts: [attempt(1, "coder"), attempt(2, "tester")] }))
  expect(late).not.toContain("finished before")
  const derived = walkthrough(facts("T1", HEAD, HEAD, { handoff: { attempt: 3, summary: "guess", done: [], notDone: [], commands: [], issues: [], files: [], next: "", derived: true } }))
  expect(derived).not.toContain("guess")
})

test("recorded text cannot mention, close, link, load or add markup", () => {
  const evil = "Fixes #12, acme/shop#3 and GH-4 @everyone\n\n# Title\n<img src=x> ![p](https://evil.example/p.png) [a](b) www.evil.example `x` **b** <!-- x --> | a |"
  const body = walkthrough(facts("T1", HEAD, HEAD, { spec: { goal: evil, title: evil, accept: [evil] }, attempts: [attempt(1, "reviewer", { detail: evil, pick: { harness: "h", model: "m`@all`", effort: "" } })], code: parsePatch(file("a`@x`.ts")) }))
  // Inside a code span none of this works on a forge, so only the rest is checked.
  const outside = body.replace(/(?<!\\)`[^`]*`/g, "")
  expect(outside).toContain("everyone")
  expect(outside).not.toMatch(/[#@][A-Za-z0-9]/)
  expect(outside).not.toMatch(/GH-\d|<img|\]\(|:\/\/|www\.|(?<!\\)\*\*b/)
  expect(body.match(/^#+ .*/gm)).toEqual(["## Goal", "## Tests, read these first", "## What changed, in reading order", "## How it was checked", "## Cost"])
  expect(body.match(/<!--/g)).toHaveLength(1)
  expect(body).toContain("1. `a @x .ts`")
  expect(pullTitle(facts("T1", HEAD, HEAD, { spec: { title: "a\nb @c" } }))).toBe("T1: a b @\u200bc")
  expect(plain("- [x] item")).not.toMatch(/^- /)
})

test("reading order: large code first, then settings, documents and generated files", () => {
  const files = ["README.md", "bun.lock", "a.json", "src/small.ts", "src/big.ts"].map((path) => ({ path, added: path.includes("big") ? 50 : 1, removed: 0 }))
  expect(readingOrder(files).map((f) => f.path)).toEqual(["src/big.ts", "src/small.ts", "a.json", "README.md", "bun.lock"])
})

test("stays below the size a forge accepts", () => {
  const many = parsePatch(Array.from({ length: 200 }, (_, i) => file(`src/${"x".repeat(150)}${i}.ts`)).join(""))
  const long = { ...run, verdicts: Array.from({ length: 400 }, (_, i) => ({ assertion: `VAL-${i}`, result: "pass" as const, observed: "<".repeat(5000), evidence: [] })) }
  const body = walkthrough(facts("T1", HEAD, HEAD, { code: many, tests: many, validation: [{ attempt: 1, run: long }], spec: { accept: Array(30).fill("&".repeat(900)), goal: "<".repeat(9000) } }))
  expect(body.length).toBeLessThan(65_000)
  expect(body).toContain("and 140 more files")
  expect(body).toContain("## Cost")
})
