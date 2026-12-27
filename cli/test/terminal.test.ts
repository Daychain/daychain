// The questions in a real pseudo-terminal: what a person sees and types.

import { expect, test } from "bun:test"
import { chmodSync, existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { at as command, folder, homeWith, quietPath } from "./help"
import { keys, open, type Screen } from "./screen"

const program = join(import.meta.dir, "../src/main.ts"), path = quietPath()
type Setting = { args?: string[]; columns?: number; rows?: number; env?: Record<string, string>; programs?: string[]; models?: string[]; files?: Record<string, string> }
function start({ args = ["init"], columns, rows, env, programs = ["claude", "codex"], models = [] }: Setting = {}): Screen & { project: string; home: string; written(): any } {
  const home = homeWith(programs, models), project = folder({ ".git/config": "", "README.md": "# Todo\n\nA todo list for families that share a house.\n", "package.json": '{"scripts":{"test":"x","dev":"vite"},"devDependencies":{"vite":"7"}}' })
  const screen = open(["bun", program, ...args], { cwd: project, env: { HOME: home, PATH: path, ...env }, ...(columns ? { columns } : {}), ...(rows ? { rows } : {}) })
  return { ...screen, project, home, written: () => Bun.YAML.parse(readFileSync(join(project, ".daychain/factory.yaml"), "utf8")) }
}
const codeIn = (text: string): string => /Type (\d{4})/.exec(text)![1]!

test("Enter all the way takes the recommended answers", async () => {
  const at = start()
  expect(await at.see("What are you building?")).toContain("> A todo list for families that share a house.")
  at.type(keys.enter)
  expect(await at.see("Which model does the work?")).toContain("> Claude Code, sonnet")
  at.type(keys.enter)
  expect(await at.see("Which model judges the work?")).toContain("> Claude Code, opus")
  at.type(keys.enter)
  expect(await at.see("How much should the factory do")).toContain("> Balanced")
  at.type(keys.enter)
  expect(await at.see("spend in a day")).toContain("> 20")
  at.type(keys.enter)
  expect(await at.see(/Write \d+ files\?/)).toMatch(/new +\.daychain\/factory\.yaml/)
  expect(existsSync(join(at.project, ".daychain"))).toBe(false)
  at.type(keys.enter)
  const asked = await at.see("Do you agree?")
  expect(asked).toContain("What it may spend in a day")
  expect((await command(at.project, at.home)("trust", "--json")).data.approval).toBeNull()
  at.type(codeIn(asked) + keys.enter)
  expect(await at.exit).toBe(0)
  expect(at.text()).toContain("Recorded.")
  expect((await command(at.project, at.home)("trust", "--json")).data).toMatchObject({ state: "ready", approval: { via: "terminal", by: expect.stringMatching(/^person:[\w.@-]+$/) } })
  expect(at.written()).toMatchObject({ name: at.project.split("/").at(-1), description: "A todo list for families that share a house.", workerDefaults: { harness: { type: "claude-code", model: "sonnet" } } })
  expect(at.written()["x-daychain"]).toBeUndefined()
  expect(readFileSync(join(at.project, ".daychain/workers/@daychain/reviewer/worker.md"), "utf8")).toContain("model: opus")
  expect(readFileSync(join(at.project, ".daychain/AGENTS.md"), "utf8")).toContain("How to change this factory")
  // Setting up only looks at the names of programs.
  expect(existsSync(join(at.home, "started"))).toBe(false)
  // The cursor and the way of pasting are as they were.
  expect(at.raw().lastIndexOf("\x1b[?25h")).toBeGreaterThan(at.raw().lastIndexOf("\x1b[?25l"))
  expect(at.raw().lastIndexOf("\x1b[?2004l")).toBeGreaterThan(at.raw().lastIndexOf("\x1b[?2004h"))
})

test("Esc goes back to the answer that was given, and does not leave a trace of it", async () => {
  const at = start()
  await at.see("What are you building?")
  at.type(`${keys.clearLine}Shop for bikes${keys.enter}`)
  await at.see("Which model does the work?")
  at.type(keys.down + keys.enter)
  await at.see("Which model judges the work?")
  at.type(keys.escape)
  const again = await at.see("Which model does the work?")
  expect(again).toContain("> Claude Code, opus")
  expect(again).not.toContain("Does the work  Claude Code")
  at.type(keys.escape)
  expect(await at.see("What are you building?")).toContain("> Shop for bikes")
  at.type(keys.escape)
  expect(await at.exit).toBe(130)
  expect(at.text()).toContain("Nothing was changed")
  expect(existsSync(join(at.project, ".daychain"))).toBe(false)
})

test("Ctrl+C at any question leaves nothing behind", async () => {
  for (const enters of [0, 2, 5]) {
    const at = start()
    await at.see("What are you building?")
    for (const title of ["does the work", "judges the work", "How much should", "spend in a day", /Write \d+ files\?/].slice(0, enters)) { at.type(keys.enter); await at.see(title) }
    at.type(keys.interrupt)
    expect(await at.exit).toBe(130)
    expect(at.text()).toContain("Stopped. Nothing was changed.")
    expect(existsSync(join(at.project, ".daychain"))).toBe(false)
    expect(at.raw()).toEndWith("Stopped. Nothing was changed.\r\n")
  }
})

test("Ctrl+C at the owner's yes keeps the files and says so", async () => {
  const at = start({ args: ["init", "--about", "x", "--model", "codex/some-model", "--judge", "same", "--preset", "careful", "--day", "5"] })
  await at.see(/Write \d+ files\?/)
  at.type(keys.enter)
  await at.see("Do you agree?")
  at.type(`1${keys.enter}`)
  await at.see("That is not the code.")
  at.type(keys.interrupt)
  expect(await at.exit).toBe(130)
  expect(at.text()).toContain("Stopped. The files are written, and your yes is still open: daychain trust.")
  expect(at.written()).toMatchObject({ description: "x", workerDefaults: { harness: { type: "codex", model: "some-model" } }, blueprint: { gateOverrides: { land: {} } }, "x-daychain": { judges: "same-model", budgets: { dayUsd: 5 } } })
})

test("Ctrl+C with plain questions leaves nothing behind either", async () => {
  for (const enters of [0, 3]) {
    const at = start({ args: ["init", "--plain"] })
    await at.see('Type "back" to go back:')
    for (const title of ["does the work", "judges the work", "How much should"].slice(0, enters)) { at.type("\n"); await at.see(title) }
    at.interrupt()
    expect(await Promise.race([at.exit, Bun.sleep(3000).then(() => "still running")])).toBe(130)
    expect(at.text()).toContain("Stopped. Nothing was changed.")
    expect(existsSync(join(at.project, ".daychain"))).toBe(false)
  }
})

test("a git that does not start is said before the first question", async () => {
  const home = homeWith(["claude"]), project = folder({ "package.json": "{}" }), bin = folder({ git: '#!/bin/sh\necho "You have not agreed to the licence." >&2\nexit 69\n' })
  chmodSync(join(bin, "git"), 0o755)
  const at = open(["bun", program, "init"], { cwd: project, env: { HOME: home, PATH: `${bin}:${path}` } })
  expect(await Promise.race([at.exit, Bun.sleep(5000).then(() => "still asking")])).toBe(1)
  expect(at.text().replace(/\s+/g, " ")).toContain("Git is installed and does not start. It says: You have not agreed to the licence. Do what it says, or install it again.")
  expect(at.text()).not.toContain("What are you building?")
})

test("a narrow window keeps a value and where it comes from apart", async () => {
  const made = start({ args: ["init", "--yes"], columns: 60 })
  expect(await made.exit).toBe(0)
  expect(made.text()).toMatch(/new +\.daychain\/factory\.yaml/)
  expect(made.text()).not.toMatch(/^\s*\d+ lines?$/m)
  const at = open(["bun", program, "config:show", "blueprint"], { cwd: made.project, env: { HOME: made.home, PATH: path }, columns: 60 })
  expect(await at.exit).toBe(0)
  expect(at.text()).toMatch(/^ {2}blueprint\/build\/worker {2}@daychain\/coder\n {6}daychain, blueprints\/way\.yaml:\d+ {2}waits for your yes$/m)
})

test("a window that is closed ends the command", async () => {
  for (const args of [["init"], ["init", "--plain"]]) {
    const at = start({ args })
    await at.see("What are you building?")
    at.hangUp()
    expect(await Promise.race([at.exit, Bun.sleep(3000).then(() => "still running")])).toBeNumber()
    expect(existsSync(join(at.project, ".daychain"))).toBe(false)
  }
})

test("any model from any service can be typed", async () => {
  const at = start({ programs: [], args: ["init", "--about", "x", "--preset", "balanced", "--day", "5"] })
  expect(await at.see("Which model does the work?")).toContain("Nothing was found on this machine")
  at.type(keys.up + keys.enter)
  await at.see("At which address?")
  at.type(`models.acme.example${keys.enter}`)
  await at.see("Type an address that starts with")
  at.type(`${keys.clearLine}https://models.acme.example/v1${keys.enter}`)
  expect(await at.see("Which language does it speak?")).toContain("> OpenAI")
  at.type(keys.enter)
  await at.see("What is its key called?")
  at.type(`sk-ant-api03-${"a1B2".repeat(20)}${keys.enter}`)
  await at.see("That looks like the key itself.")
  at.type(`${keys.clearLine}ACME_MODELS${keys.enter}`)
  await at.see("Which model?")
  at.type(`nobody-has-heard-of-this:7b${keys.enter}`)
  expect(await at.see("Which model judges the work?")).toContain("> The same model")
  at.type(keys.enter)
  await at.see(/Write \d+ files\?/)
  at.type(keys.enter)
  await at.see("Do you agree?")
  at.type(keys.enter)
  expect(await at.exit).toBe(0)
  expect(at.text()).toContain("Left open.")
  expect(at.written()).toMatchObject({ workerDefaults: { model: "acme/nobody-has-heard-of-this:7b" }, "x-daychain": { judges: "same-model", providers: { acme: { speaks: "openai", url: "https://models.acme.example/v1", key: "ACME_MODELS" } } } })
})

test("a narrow and low window shows the whole question", async () => {
  const at = start({ columns: 36, rows: 14, models: ["one:1b", "two:2b", "three:3b", "four:4b", "five:5b"], programs: ["claude", "ollama"] })
  await at.see("What are you building?")
  at.type(keys.enter)
  await at.see("> Claude Code, sonnet")
  for (let step = 0; step < 6; step++) at.type(keys.down)
  const text = await at.see(/> (one|two|three|four|five):\db/)
  expect(text).toMatch(/Which model does the work\?\n +\d more above/)
  for (const line of text.split("\n")) expect(Bun.stringWidth(line)).toBeLessThanOrEqual(36)
  at.resize(100, 40)
  await at.see("Up and Down to move, Enter to choose, Esc to go back")
  at.type(keys.interrupt)
  expect(await at.exit).toBe(130)
})

test("typing, moving and pasting in a line", async () => {
  const at = start({ columns: 40 })
  await at.see("What are you building?")
  at.type(`${keys.clearLine}caf\u00e9 \u{1F469}\u200d\u{1F373}x${keys.backspace}${keys.lineStart}Een \x1b[200~lang\nstuk tekst dat niet op een regel past \x1b[201~${keys.enter}`)
  await at.see("Which model does the work?")
  expect(at.text().replace(/\s+/g, " ")).toContain("Een lang stuk tekst dat niet op een regel past café \u{1F469}\u200d\u{1F373}")
  at.type(keys.interrupt)
  await at.exit
})

test("plain questions are ordinary lines with numbers", async () => {
  const at = start({ args: ["init", "--plain"] })
  await at.see('press Enter for "A todo list')
  at.type("\n")
  expect(await at.see("Type a number, or press Enter for 1")).toContain("1. Claude Code, sonnet (needs your own sign-in). Recommended.")
  at.type("9\n")
  await at.see('There is no "9" in this list.')
  at.type("2\n")
  await at.see("Which model judges the work?")
  at.type("back\n")
  await at.see(/does the work\?[\s\S]*does the work\?[\s\S]*Type a number/)
  for (const answer of ["", "", "", ""]) { at.type(`${answer}\n`); await Bun.sleep(30) }
  await at.see(/Write \d+ files\?/)
  at.type("1\n")
  const asked = await at.see("Do you agree?")
  at.type(`${codeIn(asked)}\n`)
  expect(await at.exit).toBe(0)
  expect(at.raw()).not.toContain("\x1b")
  expect(at.written()).toMatchObject({ workerDefaults: { harness: { model: "opus" } } })
})

test("without colour the choice is still visible", async () => {
  const at = start({ env: { NO_COLOR: "1" } })
  await at.see("What are you building?")
  at.type(keys.enter)
  await at.see("> Claude Code, sonnet")
  at.type(keys.interrupt)
  await at.exit
  expect(at.raw()).not.toMatch(/\x1b\[[\d;]*m/)
})

test("a command that writes shows the file first", async () => {
  const made = start({ args: ["init", "--yes"] })
  expect(await made.exit).toBe(0)
  const at = open(["bun", program, "make:worker", "designer"], { cwd: made.project, env: { HOME: made.home, PATH: path } })
  await at.see("Write 1 file?")
  at.type(keys.down + keys.enter)
  await at.see("You are a colleague in this team.")
  at.type(keys.up + keys.enter)
  expect(await at.exit).toBe(130)
  expect(existsSync(join(made.project, ".daychain/workers/designer"))).toBe(false)
})
