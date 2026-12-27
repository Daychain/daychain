import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, beforeEach, test } from "node:test"
import { fileURLToPath } from "node:url"
import { run } from "../src/todo.js"

const folder = mkdtempSync(join(tmpdir(), "todo-")), file = join(folder, "todo.json")
beforeEach(() => rmSync(file, { force: true }))
after(() => rmSync(folder, { recursive: true }))
const todo = (...words) => run(words, file)

test("things are added, ticked off and removed", () => {
  assert.equal(todo("add", "Water", "the plants").text, "Added: Water the plants")
  todo("add", "Buy bread")
  assert.equal(todo("done", "1").text, "Done: Water the plants")
  assert.equal(todo().text, "  1 [x] Water the plants\n  2 [ ] Buy bread")
  assert.equal(todo("clear").text, "Removed 1, 1 left.")
  assert.equal(todo("list").text, "  1 [ ] Buy bread")
})

test("a mistake is explained and changes nothing", () => {
  todo("add", "Buy bread")
  const before = readFileSync(file, "utf8")
  for (const words of [["add"], ["add", " "], ["done"], ["done", "0"], ["done", "2"], ["done", "x"], ["fly"]]) {
    const { code, text } = todo(...words)
    assert.equal(code, 1, words.join(" "))
    assert.ok(text)
  }
  assert.equal(readFileSync(file, "utf8"), before)
})

test("a broken file is not overwritten", () => {
  writeFileSync(file, "{ broken")
  assert.equal(todo("add", "Buy bread").code, 1)
  assert.equal(readFileSync(file, "utf8"), "{ broken")
})

test("it works as a program", () => {
  const program = fileURLToPath(new URL("../bin/todo.js", import.meta.url))
  const start = (...words) => spawnSync(process.execPath, [program, ...words], { encoding: "utf8", env: { ...process.env, TODO_FILE: file } })
  assert.equal(start("add", "Buy bread").status, 0)
  assert.equal(start().stdout, "  1 [ ] Buy bread\n")
  const wrong = start("fly")
  assert.equal(wrong.status, 1)
  assert.match(wrong.stderr, /There is no "fly"/)
})
