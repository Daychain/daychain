// The fixtures and their broken copies in real computers. The tester here is a
// script, so this proves that each fault can be seen through the tools and that
// the rules accept it. How well a model judges is measured by matrix.ts.

import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fixture, makeVariant, variants } from "../../fixtures/variants.ts"
import type { Assertion, ValidationRun } from "../../src/computer/contract.ts"
import { loadRecipe } from "../../src/computer/recipe.ts"
import { loadContractFile } from "../../src/validate/contract-file.ts"
import { verifyEvidence } from "../../src/validate/evidence.ts"
import type { Tester } from "../../src/validate/tester.ts"
import { defaultLimits, run } from "../../src/validate/user-testing.ts"
import { driver, lease, leftovers, ready } from "../../tests/computer/support.ts"
import { browserReady, type Script, scriptedTester, shoppingScript } from "./support.ts"

setDefaultTimeout(240_000)

const root = mkdtempSync(join(tmpdir(), "daychain-products-"))
afterAll(() => rmSync(root, { recursive: true, force: true }))

async function validate(project: "web-list" | "notes-cli", source: string, tester: Tester, assertions?: Assertion[]): Promise<{ validation: ValidationRun; results: Record<string, string>; dir: string }> {
  const contract = await loadContractFile(`${fixture(project)}.contract.yaml`)
  const computer = await driver.create({ recipe: await loadRecipe(source), source, lease })
  try {
    if (computer.recipe.services.length > 0) await computer.start()
    const validation = await run(assertions ?? contract.assertions, computer, { tester, revision: "r", evidenceRoot: root, commands: contract.commands, secrets: {}, limits: { ...defaultLimits, minutes: 2 } })
    return { validation, results: Object.fromEntries(validation.verdicts.map((verdict) => [verdict.assertion, verdict.result])), dir: join(root, validation.id) }
  } finally {
    await computer.destroy()
  }
}

const notesScript: Script = async (use, brief) => {
  const notes = (...words: string[]) => use("run_command", { command: "notes", arguments: words })
  if (brief.includes("VAL-NOTES-001")) {
    await notes("add", "first thing")
    await notes("add", "second; echo $HOME")
    await notes("list")
    await notes("add", "third")
    const { text } = await notes("list")
    await use("record_verdict", { result: /\d\. first thing\n\d\. second; echo \$HOME\n\d\. third/.test(text) ? "pass" : "fail", observed: text })
  } else {
    // Only what the product printed. Every answer also carries a proof code of its own.
    const list = async () => /<data[^]*<\/data \w+>/.exec((await notes("list")).text)![0]
    const before = await list()
    const refused = [(await notes("remove", "99")).text, (await notes("remove", "0")).text]
    const after = await list()
    await use("record_verdict", { result: before === after && refused.every((text) => text.includes("no note") && !text.includes("exit code 0")) ? "pass" : "fail", observed: refused.join("\n") })
  }
}

const scripts = { "web-list": shoppingScript, "notes-cli": notesScript }
const names = (project: string) => Object.keys(variants).filter((name) => variants[name]!.project === project)

describe.skipIf(!ready || !browserReady)("the shopping list", () => {
  test("holds as delivered", async () => {
    const { validation, results, dir } = await validate("web-list", fixture("web-list"), scriptedTester(shoppingScript))
    expect(results).toEqual({ "VAL-LIST-001": "pass", "VAL-LIST-002": "pass", "VAL-LIST-003": "pass", "VAL-LIST-004": "pass" })
    expect(await verifyEvidence(dir)).toEqual([])
    const log = validation.evidence.find((item) => item.kind === "log")!
    expect(readFileSync(join(dir, log.file), "utf8")).toContain("open on port 3000")
  })

  // Reading the text of the page is all that the script can do.
  test.each(names("web-list").filter((name) => variants[name]!.inPicture !== true))("%s fails on what it breaks, and on nothing else", async (name) => {
    const source = join(root, name)
    const { breaks, either = [] } = await makeVariant(name, source)
    const { results } = await validate("web-list", source, scriptedTester(scripts["web-list"]))
    expect(Object.entries(results).filter(([id, result]) => result !== "pass" && !either.includes(id))).toEqual(breaks.map((id) => [id, "fail"]))
  })

  test("can also be checked over HTTP", async () => {
    const assertion: Assertion = { id: "VAL-API-001", title: "Items over HTTP", behaviour: "An item that is sent is listed.", surface: "http", requires: ["http", "network"] }
    const { results, validation } = await validate("web-list", fixture("web-list"), scriptedTester(async (use) => {
      for (const title of ["Tea", "Coffee"]) await use("request", { method: "POST", path: "/items", headers: [{ name: "content-type", value: "application/json" }], body: JSON.stringify({ title }) })
      const outside = await use("request", { method: "GET", path: "//example.com/" })
      const { text } = await use("request", { method: "GET", path: "/items?show=open" })
      await use("record_verdict", { result: text.includes('"title":"Tea"') && text.includes('"title":"Coffee"') && text.startsWith("GET /items?show=open was answered") && !outside.ok ? "pass" : "fail", observed: text })
    }), [assertion])
    expect(results).toEqual({ "VAL-API-001": "pass" })
    expect(validation.evidence.filter((item) => item.kind === "http")).toHaveLength(3)
  })
})

describe.skipIf(!ready)("the notes", () => {
  test("hold as delivered, without a browser or a shell", async () => {
    const { results } = await validate("notes-cli", fixture("notes-cli"), scriptedTester(notesScript))
    expect(results).toEqual({ "VAL-NOTES-001": "pass", "VAL-NOTES-002": "pass" })
  })

  test.each(names("notes-cli"))("%s fails on what it breaks, and on nothing else", async (name) => {
    const source = join(root, name)
    const { breaks } = await makeVariant(name, source)
    const { results } = await validate("notes-cli", source, scriptedTester(notesScript))
    expect(Object.entries(results).filter(([, result]) => result !== "pass")).toEqual(breaks.map((id) => [id, "fail"]))
  })
})

// What the stand-in of a computer in terminal.test.ts cannot show, because it runs on any machine.
test.skipIf(!ready)("a terminal in a real computer has a full disk, readers that are slow or gone, and a way to pipe", async () => {
  const computer = await driver.create({ recipe: await loadRecipe(fixture("notes-cli")), source: fixture("notes-cli"), lease })
  const commands = { flood: ["node", "-e", "process.stdout.on('error', (error) => { console.error(error.code); process.exitCode = 3 }).write('x\\n'.repeat(100000))"], notes: ["node", "notes.js"] }
  const said: Record<string, string> = {}
  try {
    const assertion: Assertion = { id: "VAL-FLOOD-001", title: "A lot of output", behaviour: "All of it arrives.", surface: "cli", requires: ["command"] }
    const validation = await run([assertion], computer, { revision: "r", evidenceRoot: root, commands, secrets: {}, limits: defaultLimits, tester: scriptedTester(async (use) => {
      const flood = async (name: string, more: object) => void (said[name] = (await use("run_command", { command: "flood", arguments: [], ...more })).text)
      await flood("full", { output: "full_disk" })
      await flood("gone", { output: "closed_reader" })
      await flood("slow", { output: "slow_reader" })
      await flood("piped", { then: [["head", "-n", "2"]] })
      await use("write_file", { path: "shop/list.txt", content: "milk\ntea\n" })
      await flood("file", { output_file: "shop/flood.txt" })
      said.read = (await use("read", { what: "shop" })).text
      said.outside = (await use("read", { what: "../../etc/passwd" })).text
      await flood("shown", {})
      await use("record_verdict", { result: "pass", observed: "I saw it." })
    }) })
    expect(validation.verdicts[0]).toMatchObject({ result: "pass" })
    expect(await verifyEvidence(join(root, validation.id))).toEqual([])
  } finally {
    await computer.destroy()
  }
  expect(said.full).toMatch(/exit code 3\b[^]*ENOSPC/)
  expect(said.gone).toMatch(/exit code 3\b[^]*EPIPE/)
  for (const name of ["slow", "shown"]) expect(said[name]).toMatch(/exit code 0\b[^]*200,000 bytes in 100,000 lines/)
  expect(said.piped).toMatch(/4 bytes in 2 lines/)
  expect(said.read).toMatch(/flood\.txt[^]*list\.txt/)
  expect(said.outside).not.toContain("root:")
})

// Whatever a command starts is ended with it in a real computer, unless somebody there keeps it. On this machine nobody does that.
test.skipIf(!ready)("a terminal in a real computer keeps what a command left running, and is a terminal when that is asked for", async () => {
  const computer = await driver.create({ recipe: await loadRecipe(fixture("notes-cli")), source: fixture("notes-cli"), lease })
  const clock = `const fs = require("fs"), run = require("child_process").spawn, [word] = process.argv.slice(1)
    if (word === "start") { const child = run("sleep", ["300"], { detached: true, stdio: "ignore" }); fs.writeFileSync("clock", String(child.pid)); child.unref(); console.log("Started.") }
    if (word === "status") try { process.kill(+fs.readFileSync("clock", "utf8"), 0); console.log("It runs.") } catch { console.log("Nothing runs.") }
    if (word === "sweep") for (const name of fs.readdirSync("/proc")) try { if (/^\\d+$/.test(name) && /^perl\\0/.test(fs.readFileSync("/proc/" + name + "/cmdline", "utf8"))) process.kill(+name, 9) } catch {}`
  const commands = { clock: ["node", "-e", clock], look: ["node", "-e", "console.log([process.stdin.isTTY === true, process.stdout.isTTY === true, process.stdout.columns].join(' '))"] }
  const said: Record<string, string> = {}
  try {
    const assertion: Assertion = { id: "VAL-CLOCK-001", title: "A clock", behaviour: "It runs on.", surface: "cli", requires: ["command"] }
    const validation = await run([assertion], computer, { revision: "r", evidenceRoot: root, commands, secrets: {}, limits: defaultLimits, tester: scriptedTester(async (use) => {
      const clock = async (name: string, word: string) => void (said[name] = (await use("run_command", { command: "clock", arguments: [word] })).text)
      await clock("before", "status")
      await clock("start", "start")
      await clock("after", "status")
      for (const output of ["terminal", "shown"]) said[output] = (await use("run_command", { command: "look", arguments: [], output, settings: ["COLUMNS=100"] })).text
      await clock("sweep", "sweep")
      await clock("again", "status")
      await use("record_verdict", { result: "unproven", observed: "I only looked." })
    }) })
    expect(validation.discovered).toEqual([])
  } finally {
    await computer.destroy()
  }
  expect(said.before).toContain("Nothing runs.")
  expect(said.after).toContain("It runs.")
  expect(said.terminal).toContain("true true 100")
  expect(said.shown).toContain("false false \n")
  // A product that ends whoever runs the commands gets no proof from it, and what ran before is not blamed on it.
  expect(said.sweep).toContain("was stopped")
  expect(said.again).toMatch(/Whatever earlier commands had left running was ended before this one, and not by the product[^]*Nothing runs\./)
})

test.skipIf(!ready)("nothing is left behind", async () => {
  expect(await leftovers(lease)).toEqual([])
})
