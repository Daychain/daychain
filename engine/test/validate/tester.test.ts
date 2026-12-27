// What any harness goes through as a tester: whether it can see, what it may
// decide when it cannot, how its session ends and what it is said to cost.

import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Assertion } from "../../src/computer/contract.ts"
import { type EvidenceIndex, verifyEvidence } from "../../src/validate/evidence.ts"
import { tryEyes } from "../../src/validate/eyes.ts"
import type { ToolList } from "../../src/validate/tool-server.ts"
import { costLine } from "../../src/validate/used.ts"
import { defaultLimits, run, type UserTestingOptions } from "../../src/validate/user-testing.ts"
import { browserReady, type Changes, hostedProduct, readLetters, type Script, scriptedTester, web } from "./support.ts"

setDefaultTimeout(60_000)

const root = mkdtempSync(join(tmpdir(), "daychain-tester-"))
afterAll(() => rmSync(root, { recursive: true, force: true }))

const page = () => hostedProduct(() => new Response("<!doctype html><title>Test</title><p>Tea</p>", { headers: { "content-type": "text/html" } }))
const http: Partial<Assertion> = { surface: "http", requires: ["http"] }

async function check(script: Script, about: Partial<Assertion> | Partial<Assertion>[], changes: Changes = {}, options: Partial<UserTestingOptions> = {}) {
  const { computer, stop } = page()
  const assertions = [about].flat().map((one, index) => web({ id: `VAL-TEST-00${index + 1}`, ...one }))
  try {
    const done = await run(assertions, computer, { tester: scriptedTester(script, changes), revision: "r", evidenceRoot: root, commands: {}, secrets: {}, limits: defaultLimits, ...options })
    const dir = join(root, done.id)
    return { ...done, verdict: done.verdicts[0]!, dir, index: JSON.parse(readFileSync(join(dir, "index.json"), "utf8")) as EvidenceIndex }
  } finally {
    stop()
  }
}

const asks: Script = async (use) => {
  for (const path of ["/", "/?again"]) await use("request", { method: "GET", path })
  await use("record_verdict", { result: "pass", observed: "Tea was in the answer." })
}

/** Uses the page, reports `result`, and gives in when the tools do not take it. */
const looks = (result: string, heard: string[] = []): Script => async (use) => {
  await use("go", { path: "/" })
  await use("screenshot", { shows: "Tea" })
  await use("go", { path: "/?again" })
  const picture = await use("screenshot", { shows: "Tea" })
  heard.push(`${picture.pictures.length} pictures. ${picture.text}`)
  const answer = await use("record_verdict", { result, observed: "I read Tea." })
  heard.push(answer.text)
  if (!answer.ok) await use("record_verdict", { result: "unproven", observed: "I read Tea." })
}

describe("whether a model can see", () => {
  type Say = (tools: ToolList) => Promise<unknown>
  /** Each session takes the next part. The last one is played again when there are more. */
  const eyes = (...parts: Say[]) => {
    let sessions = 0
    const found = tryEyes(async ({ tools, system, brief }) => {
      expect(system + brief + JSON.stringify(tools.tools)).not.toMatch(/\b[AEFHKLMNTXYZ]{5}\b/)
      await parts[Math.min(sessions++, parts.length - 1)]!(tools)
      return { why: "final", detail: "" }
    })
    return found.then((result) => ({ result, sessions }))
  }
  const see = async ({ call }: ToolList) => readLetters((await call("show_picture", {})).image!)

  test("is shown by letters that only the picture holds", async () => {
    const words: string[] = []
    for (let turn = 0; turn < 3; turn++) {
      const { result, sessions } = await eyes(async (tools) => {
        const word = await see(tools)
        words.push(word)
        expect((await tools.call("show_picture", {})).text).not.toContain(word)
        // Small letters and spaces are not a sign of bad eyes.
        await tools.call("tell_letters", { letters: ` ${[...word.toLowerCase()].join(" ")}.` })
      })
      expect([result, sessions]).toEqual([{ blind: null }, 1])
    }
    expect(new Set(words).size).toBe(3)
  })

  test("may take a second look, and no more", async () => {
    const wrong: Say = async (tools) => (await see(tools), tools.call("tell_letters", { letters: "HELLO" }))
    expect(await eyes(wrong, async (tools) => tools.call("tell_letters", { letters: await see(tools) }))).toEqual({ result: { blind: null }, sessions: 2 })
    expect(await eyes(wrong)).toEqual({ result: { blind: 'Asked to read random letters from a picture, it answered "HELLO".' }, sessions: 2 })
  })

  test("is not shown by letters that came before the picture, or by a second guess", async () => {
    const said: string[] = []
    const { result } = await eyes(async (tools) => {
      said.push((await tools.call("tell_letters", { letters: "HELLO" })).text)
      const word = await see(tools)
      await tools.call("tell_letters", { letters: "HELLO" })
      said.push((await tools.call("tell_letters", { letters: word })).text)
    })
    expect(said[0]).toBe("Call show_picture first.")
    expect(said[1]).toContain("This is over")
    expect(result).toHaveProperty("blind", expect.stringContaining("HELLO"))
  })

  test("is no when a picture ends the session of a model that does read words", async () => {
    const found = await tryEyes(async ({ tools }) => {
      await tools.call("show_picture", {})
      const { text } = await tools.call("show_letters", {})
      if (!text.startsWith("The letters are:")) return { why: "unavailable", detail: "No pictures, please." }
      await tools.call("tell_letters", { letters: text.slice(16) })
      return { why: "final", detail: "" }
    })
    expect(found).toEqual({ blind: "Shown a picture with letters on it, it gave no answer. No pictures, please." })
  })

  test("is unknown when it answers nothing at all, before a picture or right after one", async () => {
    for (const looksFirst of [true, false]) {
      const found = await tryEyes(async ({ tools }) => {
        if (looksFirst) await tools.call("show_picture", {})
        return { why: "unavailable", detail: "Try again later." }
      })
      expect(found).toEqual({ outage: "Try again later." })
    }
  })
})

describe.skipIf(!browserReady)("a tester that cannot see", () => {
  test("never passes what was to be proven with a picture, and says why", async () => {
    const heard: string[] = []
    const { verdict, evidence, index } = await check(looks("pass", heard), {}, { blind: true })
    expect(verdict.result).toBe("unproven")
    expect(verdict.observed).toBe('This was to be proven with a picture, and the tester cannot see pictures. Asked to read random letters from a picture, it answered "NONE". It said: I read Tea.')
    // It is told so, gets the page as text, and people still have the picture.
    expect(heard[0]).toMatch(/^0 pictures\. The picture is kept for people.*\n[^]*paragraph.*Tea[^]*\nProof code: \w+$/)
    expect(heard[1]).toContain("cannot end in a pass")
    expect(evidence.filter(({ kind }) => kind === "screenshot")).toHaveLength(2)
    expect(index.tester.pictures).toEqual({ seen: false, why: 'Asked to read random letters from a picture, it answered "NONE".' })
  })

  test("can still find a fault, and pass what needs no picture", async () => {
    const { verdicts, dir } = await check(async (use, brief) => looks(brief.includes("VAL-TEST-001") ? "fail" : "pass")(use, brief), [{}, { requires: ["network"] }], { blind: true })
    expect(verdicts.map(({ result }) => result)).toEqual(["fail", "pass"])
    expect(await verifyEvidence(dir)).toEqual([])
  })

  test("while one that can sees every picture, and passes on it", async () => {
    const heard: string[] = []
    const { verdict, tester, dir } = await check(looks("pass", heard), {})
    expect(heard[0]).toMatch(/^1 pictures\. The picture is kept\.\nProof code/)
    expect(verdict.result).toBe("pass")
    expect(tester.pictures?.seen).toBe(true)
    expect(await verifyEvidence(dir)).toEqual([])
  })
})

describe("a session of the tester", () => {
  test("is not asked about pictures when nothing shows any", async () => {
    const { verdict, tester } = await check(asks, http, { blind: true })
    expect(verdict.result).toBe("pass")
    expect(tester).toMatchObject({ harness: "scripted", model: "script", pictures: null, used: { sessions: 1 } })
  })

  test("that ends without a verdict gets one successor, which has to look for itself", async () => {
    let briefs: string[] = []
    const forgets: Script = async (use, brief) => {
      briefs.push(brief)
      await use("request", { method: "GET", path: "/" })
      await use("request", { method: "GET", path: "/" })
    }
    const { verdict, tester, index } = await check(forgets, http, { again: async (use, brief) => {
      briefs.push(brief)
      // It never saw the codes of the first session.
      expect((await use("record_verdict", { result: "pass", observed: "x" })).text).toContain("proof code")
      await asks(use, brief)
    } })
    expect(briefs).toHaveLength(2)
    expect(briefs[1]!.startsWith(briefs[0]!)).toBe(true)
    expect(verdict.result).toBe("pass")
    expect(tester.used.sessions).toBe(2)
    expect(index.ends).toEqual({ "VAL-TEST-001": { why: "final", detail: "" } })
    briefs = []
    const { verdict: none, tester: both } = await check(forgets, http, { again: forgets })
    expect(none).toMatchObject({ result: "unproven", observed: expect.stringContaining("without a verdict") })
    expect([briefs.length, both.used.sessions]).toEqual([2, 2])
  })

  test("that broke off gets no successor, and the record says so", async () => {
    const { index, tester } = await check(async () => {}, [http, http], { then: () => Promise.reject(new Error("Gone.")) })
    expect(tester.used.sessions).toBe(2)
    expect(index.ends).toMatchObject({ "VAL-TEST-001": { why: "crash", detail: "Gone." }, "VAL-TEST-002": { why: "crash" } })
  })

  test("never starts in a harness that cannot show that its own tools are off", async () => {
    for (const caps of [{ toolsOff: false }, { ok: false, reason: "It is not signed in." }]) {
      const { verdicts, tester } = await check(() => Promise.reject(new Error("must not run")), [http, http], { caps })
      for (const { result, observed } of verdicts) expect([result, observed]).toEqual(["unproven", expect.stringMatching(/^This was not checked\. scripted cannot be used\. (It does not show that its own tools are off|It is not signed in)\.$/)])
      expect(costLine(tester.used)).toBe("no model was asked")
    }
  })

  test("that used something of its own proves nothing, also when that shows after the verdict", async () => {
    const { provider, pick } = scriptedTester(asks)
    const { computer, stop } = page()
    const start: typeof provider.start = (spec) => {
      const { events, ...session } = provider.start(spec)
      const changed = (async function* () {
        for await (const event of events) yield event.type === "ended" ? { ...event, why: "unavailable" as const, detail: "It used a tool of its own." } : event
      })()
      return { ...session, events: changed }
    }
    const done = await run([web(http), web({ ...http, id: "VAL-TEST-002" })], computer, { tester: { pick, provider: { ...provider, start } }, revision: "r", evidenceRoot: root, commands: {}, secrets: {}, limits: defaultLimits })
    stop()
    expect(done.verdicts.map(({ result }) => result)).toEqual(["unproven", "unproven"])
    for (const { observed } of done.verdicts) expect(observed).toContain("a tool of its own")
  })

  test.each([
    ["turns", "11 turns it was allowed", { turns: 12, usd: 0 }],
    ["money", "$0.5 it was allowed", { turns: 1, usd: 1 }],
  ])("ends when it uses too much: %s", async (_what, words, { turns, usd }) => {
    const endless: Script = async (use) => {
      for (;;) await use("request", { method: "GET", path: "/" })
    }
    const { provider, pick } = scriptedTester(endless)
    const { computer, stop } = page()
    // The script reports nothing itself, so what it uses is put in between.
    const start: typeof provider.start = (spec) => {
      const session = provider.start(spec)
      const events = (async function* () {
        for (let turn = 0; turn < turns; turn++) yield { type: "usage" as const, fresh: 10, cached: 0, output: 1, cost: usd }
        yield* session.events
      })()
      return { ...session, events }
    }
    const { verdicts } = await run([web(http)], computer, { tester: { pick, provider: { ...provider, start } }, revision: "r", evidenceRoot: root, commands: {}, secrets: {}, limits: { ...defaultLimits, steps: 1 } })
    stop()
    expect(verdicts[0]).toMatchObject({ result: "unproven", observed: expect.stringContaining(words) })
  })

  test("keeps its verdict when it goes on afterwards, and is ended", async () => {
    let stopped = false
    const { verdict } = await check(asks, http, {
      // More than it may spend, and it does not end by itself either.
      then: ({ usage, signal }) => new Promise((_, reject) => (signal.addEventListener("abort", () => ((stopped = true), reject(new Error("aborted")))), usage({ output: 1, cost: 2 }))),
    })
    expect(verdict).toMatchObject({ result: "pass", observed: "Tea was in the answer." })
    expect(stopped).toBe(true)
  })
})

describe("what it cost", () => {
  const cost = async (use: { fresh?: number; output?: number; cost?: number }[], changes: Changes = {}) => {
    let turn = 0
    const { index, cost: total, tester } = await check(asks, use.map(() => http), { ...changes, then: ({ usage }) => void usage(use[turn++]!) })
    return { line: costLine(tester.used), kept: index.run.cost, total, used: index.tester.used }
  }

  test("is what was reported, together", async () => {
    expect(await cost([{ fresh: 900, output: 100, cost: 0.25 }, { fresh: 1000, cost: 0.125 }])).toMatchObject({ line: "$0.375, 2,000 tokens", kept: 0.375, total: 0.375 })
    expect((await cost([{ fresh: 1000, cost: 0.0004 }])).line).toBe("$0.000400, 1,000 tokens")
  })

  test("is not reported, and never nothing, when nobody said it", async () => {
    expect(await cost([{ fresh: 900, output: 100 }])).toMatchObject({ line: "cost not reported, 1,000 tokens", kept: null })
    expect(await cost([{}])).toMatchObject({ line: "cost not reported, tokens not reported", kept: null })
    expect(await cost([{ fresh: 10, cost: 0.25 }, {}])).toMatchObject({ line: "at least $0.250, 1 of 2 sessions did not say what they cost, 10 tokens", kept: 0.25, used: { unpriced: 1 } })
  })

  test("is marked when it is on a subscription", async () => {
    const plan = { caps: { metered: false } }
    expect(await cost([{ fresh: 1000 }], plan)).toMatchObject({ line: "on a subscription, cost not reported, 1,000 tokens", kept: null, used: { billing: "subscription" } })
    expect((await cost([{ fresh: 1000, cost: 0.25 }], plan)).line).toBe("on a subscription, $0.250 by the price list, 1,000 tokens")
    // A provider is paid for what is used, also when the program has a sign-in of its own.
    expect((await cost([{ fresh: 1000, cost: 0.25 }], { ...plan, from: "somewhere" })).line).toBe("$0.250, 1,000 tokens")
  })

  test("is told at once, while the work goes on", async () => {
    const heard: number[] = []
    let during = 0
    await check(asks, http, { then: async ({ usage }) => (usage({ fresh: 5, cost: 0.1 }), await Bun.sleep(20), void (during = heard.length)) }, { onUsage: (usage) => void heard.push(usage.cost) })
    expect([heard, during]).toEqual([[0.1], 1])
  })
})
