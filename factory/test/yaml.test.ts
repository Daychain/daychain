import { expect, test } from "bun:test"
import { lineAt, readYaml, YamlFault } from "../src/yaml"

const fault = (text: string): string => { try { readYaml(text); return "read" } catch (error) { if (!(error instanceof YamlFault)) throw error; return `${error.line}: ${error.message}` } }

test("the usual ways to write YAML are read, with the line of every part", () => {
  const { value, place } = readYaml('name: Todo # a comment\nlist:\n  - { a: 1, "b": [x, y] }\n  - c: "two # words"\n    d: >-\n      folded\n      text\n\n    e: |\n      kept\n      lines\nlast: null\n')
  expect(value).toEqual({ name: "Todo", list: [{ a: 1, b: ["x", "y"] }, { c: "two # words", d: "folded text", e: "kept\nlines\n" }], last: null })
  expect([["name"], ["list", 0, "b", 1], ["list", 1, "c"], ["list", 1, "e"], ["last"]].map(path => lineAt(place, path))).toEqual([1, 3, 4, 9, 12])
})

test("what could be read in two ways is refused, with its line", () => {
  for (const [text, line, what] of [
    ["a: 1\nb: 2\na: 3\n", 3, "twice"], ["a: { b: 1, b: 2 }\n", 1, "twice"], ['a: 1\n"a": 2\n', 2, "twice"],
    ["a: &x 1\nb: *x\n", 1, "&"], ["a: !!js/function x\n", 1, "!"], ["a: 1\n---\nb: 2\n", 2, ""], ["a:\n\tb: 1\n", 2, "tab"], ["__proto__: { x: 1 }\n", 1, ""],
  ] as const) {
    const said = fault(text)
    expect(said, text).toStartWith(`${line}: `)
    expect(said, text).toContain(what)
  }
})

test("a file made to use up the machine is stopped quickly", () => {
  const start = performance.now()
  for (const text of ["[".repeat(30_000), "{a: ".repeat(15_000), `${"- ".repeat(20_000)}x`, `a: ${"'".repeat(60_001)}`]) expect(fault(text)).not.toBe("read")
  expect(performance.now() - start).toBeLessThan(2_000)
})
