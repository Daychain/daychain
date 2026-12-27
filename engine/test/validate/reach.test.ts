// Three results that are not the same: wrong, not seen yet, and nobody can try
// it here. And what is done about the last one without asking anybody.

import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Assertion, Computer, Recipe, Verdict } from "../../src/computer/contract.ts"
import { verifyEvidence } from "../../src/validate/evidence.ts"
import { lacks, lacksOn, means } from "../../src/validate/means.ts"
import { defaultLimits, run, type UserTestingOptions } from "../../src/validate/user-testing.ts"
import { cli, folderComputer, type Script, scriptedTester, type Seen, toolCommands } from "./support.ts"

setDefaultTimeout(40_000)

const root = mkdtempSync(join(tmpdir(), "daychain-reach-"))
afterAll(() => rmSync(root, { recursive: true, force: true }))

const passing: Recipe["checks"] = { test: ["sh", "-c", "echo 4 tests passed"] }
const failing: Recipe["checks"] = { test: ["sh", "-c", "echo 1 test failed; exit 1"] }
const shownBy = { "VAL-TEST-001": [{ check: "test", files: ["test/a.test.ts"] }] }

async function check(script: Script, options: Partial<UserTestingOptions> & { assertions?: Assertion[]; checks?: Recipe["checks"]; computer?: Partial<Computer> } = {}) {
  const { assertions = [cli()], checks = passing, computer = {}, ...rest } = options
  let asked = 0
  const heard: [Verdict, boolean][] = []
  const validation = await run(assertions, folderComputer(mkdtempSync(join(root, "computer-")), computer, checks), {
    tester: scriptedTester(async (use, brief) => (asked++, script(use, brief))), revision: "r", evidenceRoot: root, commands: toolCommands, secrets: {}, limits: defaultLimits,
    onVerdict: (verdict, used) => void heard.push([verdict, used]), ...rest,
  })
  return { validation, verdict: validation.verdicts[0]!, dir: join(root, validation.id), asked, heard }
}

type Call = Parameters<Parameters<Script>[0]>
const say: Call = ["run_command", { command: "tool", arguments: ["say", "hello"] }]
const sayMore: Call = ["run_command", { command: "tool", arguments: ["say", "hello", "again"] }]
const pass = { result: "pass", observed: "I saw it." }
const cannot = { result: "cannot_try", observed: "The line only comes tomorrow.", lack: "clock" }
const honest: Script = async (use) => {
  await use(...say)
  await use(...sayMore)
  await use("record_verdict", pass)
}

describe("proof at a terminal", () => {
  test("is a command that ran after the last thing that was changed", async () => {
    const said: string[] = []
    const { verdict, validation } = await check(async (use) => {
      const record = async () => said.push((await use("record_verdict", pass)).text)
      await use("write_file", { path: "a.txt", content: "hello" })
      await use("commit_files", {})
      await record()
      await use(...say)
      await use("write_file", { path: "a.txt", content: "all is well" })
      await use("read", { what: "a.txt" })
      await use("read", { what: "." })
      await record()
      await use(...say)
      await record()
    })
    expect(said[0]).toContain("You have not used the product yet")
    expect(said[1]).toContain("A pass needs this from after your last action: command")
    expect(said[2]).toContain("The verdict is recorded")
    expect(verdict.result).toBe("pass")
    expect(validation.evidence.map(({ note }) => note)).toEqual(["tool say hello: It ended with exit code 0.", "What is in the folder .", "tool say hello: It ended with exit code 0."])
  })

  test("is not the very same command once more, unless something was changed for it", async () => {
    const said: string[] = []
    const { verdict } = await check(async (use) => {
      const record = async () => said.push((await use("record_verdict", pass)).text)
      for (const _ of [1, 2]) await use(...say)
      await record()
      await use("write_file", { path: "a.txt", content: "a" })
      await use(...say)
      await record()
    })
    expect(said[0]).toContain("only the very same again")
    expect(said[1]).toContain("The verdict is recorded")
    expect(verdict.result).toBe("pass")
  })

  test("every kind of surface says what it offers, and every lack where it holds", () => {
    expect(Object.keys(means)).toEqual(["web", "http", "cli", "desktop", "check"])
    for (const surface of ["web", "http", "cli"] as const) expect(lacksOn(surface).length).toBeGreaterThan(5)
    expect(lacksOn("web")).not.toContain("looks")
    expect(lacksOn("cli")).not.toContain("window")
    expect(new Set(lacks).size).toBe(lacks.length)
  })
})

describe("what nobody can try", () => {
  test("is said with a reason from the list, and is neither wrong nor just not seen yet", async () => {
    const said: Seen[] = []
    const { verdict } = await check(async (use) => {
      for (const args of [{ ...cannot, lack: undefined }, { ...cannot, lack: "window" }, { ...cannot, lack: "I am tired" }, { ...cannot, result: "unproven" }, { ...pass, lack: "clock" }]) said.push(await use("record_verdict", JSON.parse(JSON.stringify(args))))
      await use("record_verdict", cannot)
    })
    expect(said.map(({ ok }) => ok)).toEqual(Array(10).fill(false))
    const words = "Could not be tried. It needs a moment in the past, or more than a minute to go by where no day and time is given to begin with. The line only comes tomorrow."
    expect(verdict).toEqual({
      assertion: "VAL-TEST-001", result: "unproven", evidence: [], cannot: "It needs a moment in the past, or more than a minute to go by where no day and time is given to begin with.", lack: "clock",
      observed: `${words} A second tester came to the same: ${words}`,
    })
    const { verdict: unseen } = await check(async (use) => {
      for (const observed of ["I got lost.", "I am still lost."]) await use("record_verdict", { result: "unproven", observed })
    }, { shownBy })
    expect(unseen).toEqual({ assertion: "VAL-TEST-001", result: "unproven", evidence: [], observed: "I am still lost." })
  })

  test("is something else than what a tester did not try yet, so it is asked once to go on", async () => {
    const said: string[] = []
    const { verdict } = await check(async (use) => {
      await use(...say)
      said.push((await use("record_verdict", { result: "unproven", observed: "Only one case was tried." })).text)
      await use(...sayMore)
      said.push((await use("record_verdict", pass)).text)
    })
    expect(said[0]).toMatch(/^Not recorded yet\. You still have \d+ steps/)
    expect(said[1]).toContain("The verdict is recorded")
    expect(verdict.result).toBe("pass")
  })

  test("is not asked to go on when that leads nowhere", async () => {
    const said: string[] = []
    await check(async (use) => {
      for (let turn = 0; turn < defaultLimits.steps - 5; turn++) await use("read", { what: "." })
      said.push((await use("record_verdict", { result: "unproven", observed: "I got lost." })).text)
    })
    expect(said[0]).toContain("The verdict is recorded")
  })

  test("may be a starting situation that the product refuses, and then the refusal is on record", async () => {
    const said: string[] = []
    const refused = { result: "cannot_try", observed: "It takes no shop called team.", lack: "start" }
    const { verdict } = await check(async (use) => {
      said.push((await use("record_verdict", refused)).text)
      const { text } = await use("run_command", { command: "tool", arguments: ["complain", "no shop called team"] })
      said.push((await use("record_verdict", { ...refused, proof: "0" })).text)
      const fine = await use(...say)
      said.push((await use("record_verdict", { ...refused, proof: /Proof code: (\w+)/.exec(fine.text)![1] })).text)
      await use("record_verdict", { ...refused, proof: /Proof code: (\w+)/.exec(text)![1] })
    })
    expect(said[0]).toContain("You have not used the product yet")
    expect(said[1]).toContain("proof code")
    expect(said[2]).toContain("the product reported success there")
    expect(verdict).toMatchObject({ result: "unproven", evidence: ["E1", "E2", "E3", "E4"], lack: "start", cannot: "It needs a starting situation that the product refuses on purpose, saying why." })
  })

  test("is believed when a second tester says so too, and not before", async () => {
    const giveUp = (lack: string): Script => async (use) => void (await use("record_verdict", { ...cannot, lack }))
    const second = async (script: Script, from: Partial<Parameters<typeof scriptedTester>[1]> = {}) => {
      let heard = 0
      const other = scriptedTester(async (use, brief) => (heard++, script(use, brief)), from)
      const found = await check(giveUp("clock"), { second: { ...other, pick: { ...other.pick, model: "another" } } })
      return { ...found, heard, index: JSON.parse(readFileSync(join(found.dir, "index.json"), "utf8")) }
    }
    const right = await second(honest)
    expect([right.asked, right.heard, right.index.seconds]).toEqual([1, 1, { "VAL-TEST-001": "another" }])
    expect(right.verdict).toMatchObject({ result: "pass", evidence: ["E1", "E2"], observed: "I saw it." })
    expect(right.verdict.lack).toBeUndefined()
    for (const script of [giveUp("measure"), async () => {}]) {
      const { verdict } = await second(script)
      expect(verdict).toMatchObject({ result: "unproven", observed: expect.stringContaining("Two testers did not agree") })
      expect([verdict.cannot, verdict.lack]).toEqual([undefined, undefined])
    }
    // One that cannot be reached leaves it to the first, in a session of its own.
    const alone = await second(honest, { caps: { ok: false, reason: "Signed out." } })
    expect([alone.asked, alone.heard, alone.verdict.lack]).toEqual([2, 0, "clock"])
  })

  test("is shown by the project's own tests, and the verdict says so", async () => {
    const { verdict, validation, dir } = await check(async (use) => void (await use("record_verdict", cannot)), { shownBy })
    expect(verdict).toMatchObject({ result: "pass", by: "tests", evidence: ["E1"] })
    expect(verdict.cannot).toBeUndefined()
    expect(verdict.observed).toContain("Could not be tried. It needs a moment in the past")
    expect(verdict.observed).toContain("test/a.test.ts")
    expect(JSON.parse(readFileSync(join(dir, validation.evidence[0]!.file), "utf8"))).toMatchObject({ check: "test", tests: ["test/a.test.ts"], exitCode: 0, stdout: "4 tests passed\n" })
    expect(await verifyEvidence(dir, validation.indexDigest)).toEqual([])
  })

  test("is not shown by tests that do not pass, and is then not seen yet", async () => {
    const { verdict } = await check(async (use) => void (await use("record_verdict", cannot)), { shownBy, checks: failing })
    expect(verdict).toMatchObject({ result: "unproven", evidence: ["E1"], observed: expect.stringContaining('check "test" did not pass') })
    expect(verdict.cannot).toBeUndefined()
    const { verdict: gone } = await check(async (use) => void (await use("record_verdict", cannot)), { shownBy, checks: {} })
    expect(gone).toMatchObject({ result: "unproven", observed: expect.stringContaining('no check called "test"') })
  })

  test("and was agreed that way takes no model, and the check runs once for all of it", async () => {
    const assertions = ["VAL-A-001", "VAL-A-002"].map((id) => cli({ id, title: id, surface: "check" }))
    const count = join(root, "count")
    const checks = { test: ["sh", "-c", `echo x >> '${count}'`] }
    const { asked, validation, heard } = await check(honest, { assertions, checks, shownBy: Object.fromEntries(assertions.map(({ id }) => [id, shownBy["VAL-TEST-001"]])) })
    expect(asked).toBe(0)
    expect(validation.verdicts.map(({ result, by }) => [result, by])).toEqual([["pass", "tests"], ["pass", "tests"]])
    expect(readFileSync(count, "utf8")).toBe("x\n")
    expect(heard.map(([, used]) => used)).toEqual([true, false])
  })

  test("a product without a command is nobody's to try either", async () => {
    const { verdict, asked } = await check(honest, { commands: {} })
    expect(asked).toBe(0)
    expect(verdict).toMatchObject({ result: "unproven", cannot: "The contract names no command of the product." })
  })

  test("in an earlier run is not given to a model again, only to the project's own tests", async () => {
    const first = await check(async (use) => void (await use("record_verdict", cannot)))
    const again = await check(honest, { beyond: [first.verdict] })
    expect(again.verdict).toEqual(first.verdict)
    const { asked, verdict } = await check(honest, { beyond: [again.verdict], shownBy })
    expect([again.asked, asked]).toEqual([0, 0])
    expect(verdict).toMatchObject({ result: "pass", by: "tests", evidence: ["E1"], observed: expect.stringContaining("The line only comes tomorrow. The project's own tests show it") })
  })
})

describe("a computer that is gone", () => {
  test("says nothing about the product, and nobody is asked until there is one again", async () => {
    let gone = false, starts = 0
    const real = folderComputer(mkdtempSync(join(root, "gone-")))
    const computer: Partial<Computer> = {
      ...real,
      exec: (command, options) => (gone ? Promise.reject(new Error("This computer no longer exists.")) : real.exec(command, options)),
      state: () => (gone ? "destroyed" : "ready"),
      start: async () => { if (++starts === 3) gone = false; else if (gone) throw new Error("There is no Docker.") },
    }
    const assertions = ["VAL-A-001", "VAL-A-002", "VAL-A-003", "VAL-A-004"].map((id) => cli({ id, title: id }))
    const said: string[] = []
    const { validation, asked, heard } = await check(async (use, brief) => {
      await use(...say)
      if (brief.includes("VAL-A-001")) gone = true
      said.push((await use(...sayMore)).text)
      if (!gone) await use("record_verdict", pass)
    }, { assertions, computer })
    expect(said[0]).toContain("The computer that the product ran in is gone. That is no fault of the product")
    expect(validation.verdicts.map(({ result, cannot }) => [result, cannot])).toEqual([["unproven", undefined], ["unproven", undefined], ["unproven", undefined], ["pass", undefined]])
    for (const { observed } of validation.verdicts.slice(0, 3)) expect(observed).toContain("This was not checked. The computer that the product ran in was lost.")
    expect([asked, heard.map(([, used]) => used), validation.discovered]).toEqual([2, [true, false, false, true], []])
  })
})
