import { expect, test } from "bun:test"
import { lostTests as found } from "../../src/git/lost"
import { parsePatch } from "../../src/git/patch"

const lostTests = (patches: Parameters<typeof found>[0]): string[] => found(patches).map(({ says }) => says)
const lines = (text: string): string[] => text.split("\n")
/** One file before and after, with every line replaced. Null: it was not or is no longer there. */
function change(path: string, before: string | null, after: string | null) {
  const was = before === null ? [] : lines(before), is = after === null || after === "" ? [] : lines(after)
  const head = before === null ? "new file mode 100644\nindex 000000..111111\n--- /dev/null\n" : after === null ? "deleted file mode 100644\nindex 111111..000000\n" + `--- a/${path}\n` : `index 111111..222222 100644\n--- a/${path}\n`
  return parsePatch(`diff --git a/${path} b/${path}\n${head}+++ ${after === null ? "/dev/null" : `b/${path}`}\n@@ -${was.length ? 1 : 0},${was.length} +${is.length ? 1 : 0},${is.length} @@\n${[...was.map(line => `-${line}`), ...is.map(line => `+${line}`)].join("\n")}\n`)
}
const old = 'test("an old promise", () => {\n  expect(1).toBe(2)\n  expect(2).toBe(3)\n})'

test("a test file that goes is named with what was in it", () => {
  expect(lostTests([change("test/old.test.js", old, null)])).toEqual(['test/old.test.js is deleted, with "an old promise"'])
  for (const path of ["tests/run.sh", "app/list.test", "list_test.lua", "app/list-test.js"]) expect(lostTests([null, change(path, "exit 1", null)])).toEqual([`${path} is deleted`])
  expect(lostTests([change("test/old.test.js", old, "")])).toEqual(['test/old.test.js is empty now, without "an old promise"'])
})

test("a test that goes, is skipped or checks less is named in every usual language", () => {
  const cases: [string, string, string, string][] = [
    ["src/list.spec.ts", old, "const x = 1", 'no longer has "an old promise"'],
    ["test/a.test.ts", 'it("adds", () => {', 'it.skip("adds", () => {', 'skips "adds"'],
    ["test/a.test.js", 'test("adds", () => {', 'test("adds", { skip: true }, () => {', 'skips "adds"'],
    ["test/a.test.ts", "  expect(a).toBe(1)\n  expect(b).toBe(2)", "  expect(a).toBe(1)", "has 1 check fewer"],
    ["tests/test_list.py", "def test_adds():\n    assert add(1) == 2", "x = 1", 'no longer has "test_adds"'],
    ["tests/test_list.py", "x = 1", '@pytest.mark.skip(reason="later")\nx = 1', "skips something that it ran before"],
    ["list_test.go", "func TestAdds(t *testing.T) {", "func helper() {", 'no longer has "TestAdds"'],
    ["src/lib.rs", "#[test]\nfn adds() {", "fn other() {", 'no longer has "adds"'],
    ["src/test/java/ListTest.java", "@Test\npublic void adds() {", "public void other() {", 'no longer has "adds"'],
    ["Tests/ListTests.swift", "func testAdds() {", "func other() {", 'no longer has "testAdds"'],
    ["spec/list_spec.rb", 'it "adds" do', "x = 1", 'no longer has "adds"'],
  ]
  for (const [path, before, after, says] of cases) expect(lostTests([change(path, before, after)])).toEqual([`${path} ${says}`])
})

test("new tests, moved tests, changed ones and other files are no loss", () => {
  for (const patches of [
    [change("test/new.test.ts", null, old)], [change("test/old.test.ts", old, null), change("test/new.test.ts", null, old)], [change("test/a.test.ts", old, old.replace("toBe(2)", "toBe(1)"))],
    [change("src/list.ts", "export const a = 1", null)], [change("test/fixtures/list.json", "{}", null)], [change("docs/open-spec.md", "x", null)], [change("app.spec.json", "{}", null)], [change("src/check.ts", "assertOpen(a)", "")], [{ text: "no patch", files: [], digest: "" }],
  ]) expect(lostTests(patches)).toEqual([])
})
