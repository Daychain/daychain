// The real programs as testers, against a model endpoint of ours: the same road
// for each, chosen as the command does it. No sign-in and no cost. A program
// that is not installed is skipped by name; DAYCHAIN_TEST_PI can point at a pi
// that is not on the PATH.

import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chooseTester } from "../../src/validate/choose.ts"
import { defaultLimits, run } from "../../src/validate/user-testing.ts"
import { playedModel } from "./played-model.ts"
import { browserReady, hostedProduct, programs, refOf, type Script, web, withEyes } from "./support.ts"

setDefaultTimeout(90_000)

const root = mkdtempSync(join(tmpdir(), "daychain-programs-"))
afterAll(() => rmSync(root, { recursive: true, force: true }))

const page = `<!doctype html><title>List</title><button onclick="fetch('/add',{method:'POST'}).then(()=>location.reload())">Add tea</button>`
function shop() {
  let items = ""
  return hostedProduct((request) => {
    if (request.method === "POST") items += "<li>Tea</li>"
    return new Response(`${page}<ul>${items}</ul>`, { headers: { "content-type": "text/html" } })
  })
}

const shopper: Script = async (use, brief) => {
  if (brief.includes("VAL-API-001")) {
    await use("request", { method: "GET", path: "/" })
    const { text } = await use("request", { method: "GET", path: "/?again" })
    await use("record_verdict", { result: text.includes("Add tea") ? "pass" : "fail", observed: "The page was in the answer." })
    return
  }
  let after = (await use("go", { path: "/" })).text
  for (let turn = 0; turn < 2; turn++) {
    after = (await use("click", { ref: refOf(after, 'button "Add tea"') })).text
    await use("screenshot", { shows: "Tea" })
  }
  await use("record_verdict", { result: /listitem.*Tea/.test(after) ? "pass" : "fail", observed: "Tea was added." })
}

const api = web({ id: "VAL-API-001", surface: "http", requires: ["http"] })

for (const { harness, model, installed, env, harmless } of programs(root)) {
  describe.skipIf(!installed || !browserReady)(`${harness}${installed ? "" : " (not installed)"}`, () => {
    const validate = (url: string, assertions = [web(), api], signal?: AbortSignal) => {
      const { computer, stop } = shop()
      const tester = chooseTester({ harness, model, effort: "" }, { ...process.env, ...env, DAYCHAIN_MODEL_URL: url, DAYCHAIN_MODEL_KEY: "played" })
      return run(assertions, computer, { tester, revision: "r", evidenceRoot: root, commands: {}, secrets: {}, limits: { ...defaultLimits, minutes: 1 }, ...(signal === undefined ? {} : { signal }) }).finally(stop)
    }

    test("uses only our tools, sees the pictures and comes to a verdict", async () => {
      const played = playedModel(withEyes(shopper))
      const { verdicts, tester, evidence } = await validate(played.url).finally(played.stop)
      // Counted where the model is, so a program that leaves pictures out is found here.
      expect(played.pictures()).toBeGreaterThan(1)
      expect(tester.pictures!.seen).toBe(true)
      expect(verdicts.map(({ result }) => result)).toEqual(["pass", "pass"])
      expect(evidence.filter(({ kind }) => kind === "screenshot")).toHaveLength(2)
      expect(played.offered().filter((name) => !harmless.includes(name))).toEqual(["click", "come_back", "go", "look", "new_browser", "press", "record_verdict", "report_problem", "request", "restart_product", "screenshot", "select", "send_together", "show_picture", "tell_letters", "type", "wait_for"])
      expect(tester).toMatchObject({ harness, model, used: { billing: "metered", sessions: 3 } })
      expect(tester.used.fresh).toBeGreaterThan(0)
    })

    test("is stopped when nobody waits for it any more", async () => {
      const over = new AbortController()
      let at = 0
      const played = playedModel(async (use) => {
        await use("request", { method: "GET", path: "/" })
        at = Date.now()
        over.abort()
        await new Promise(() => {})
      })
      const { verdicts } = await validate(played.url, [api], over.signal).finally(played.stop)
      expect(verdicts[0]).toMatchObject({ result: "unproven", observed: expect.stringContaining("The run was stopped.") })
      expect(Date.now() - at).toBeLessThan(15_000)
      // Some programs rename themselves, so they are found as children of this process. The guard of the browser asks for the memory now and then,
      // and one of those that has just ended is shown in brackets: "(top)".
      const children = Bun.spawnSync(["ps", "-axo", "ppid=,args="]).stdout.toString().split("\n").filter((line) => line.trim().startsWith(`${process.pid} `) && !/^\s*\d+ (ps|top|\(ps\)|\(top\))(\s|$)/.test(line))
      expect(children).toEqual([])
    })

    test("proves nothing without a model that answers", async () => {
      const { verdicts } = await validate("http://127.0.0.1:9", [api, { ...api, id: "VAL-API-002" }])
      expect(verdicts.map(({ result }) => result)).toEqual(["unproven", "unproven"])
    })
  })
}

test("the command says in one sentence what to choose, and has no model of its own", () => {
  const choose = (options: { harness?: string; model?: string }, env = {}) => () => chooseTester({ effort: "", ...options }, env)
  for (const options of [{}, { harness: "pi" }, { model: "any" }]) expect(choose(options)).toThrow("Say who tries the product: give --harness with one of claude, codex, pi, and --model with the name of a model it can use.")
  expect(choose({ harness: "constructor", model: "x" })).toThrow('There is no harness called "constructor".')
  expect(choose({ harness: "codex", model: "x" })).toThrow("DAYCHAIN_CODEX_HOME")
  expect(choose({ harness: "pi", model: "x" })).toThrow("DAYCHAIN_MODEL_URL")
  for (const price of ["free", "1,2", "1,,2", "1,2,-3", "1,2,3,4"]) expect(choose({ harness: "claude", model: "x" }, { DAYCHAIN_MODEL_PRICE: price })).toThrow("needs three numbers")
  expect(choose({ harness: "claude", model: "some/name-nobody-knows" }, { DAYCHAIN_MODEL_PRICE: "0,0,0" })()).toMatchObject({ pick: { harness: "claude", model: "some/name-nobody-knows", effort: "" }, provider: { id: "claude" } })
})
