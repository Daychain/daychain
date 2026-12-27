// The installed programs against stand-ins for whole providers, of both kinds:
// each has a list of models, wants its key and plays a model. Nothing here
// needs a sign-in or costs anything. A program that is not installed is skipped.

import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { HarnessProvider, ModelFacts, ModelPick, Provider, SessionEvent } from "../../src/contract.ts"
import { minimalEnv } from "../../src/harness/child.ts"
import { claudeProvider } from "../../src/harness/claude.ts"
import { codexProvider, withModel } from "../../src/harness/codex.ts"
import { piProvider } from "../../src/harness/pi.ts"
import type { ProgramOptions } from "../../src/harness/program.ts"
import { runSession } from "../../src/harness/run.ts"
import { tryModel } from "../../src/harness/trial.ts"
import { createSources } from "../../src/route/sources.ts"
import { systemClock } from "../../src/tools/clock.ts"
import { coder, factory, folderComputer } from "../tools/support.ts"
import { type Asked, playedModel, type Turn } from "./model.ts"

const clock = systemClock(), KEY = "sk-the-secret-of-the-provider"
let base = ""
beforeAll(() => { base = mkdtempSync(join(tmpdir(), "daychain-providers-")); mkdirSync(join(base, "codex")) })
afterAll(() => rmSync(base, { recursive: true, force: true }))
const cleanups: (() => Promise<unknown>)[] = []
afterEach(async () => { for (const cleanup of cleanups.splice(0)) await cleanup() })

type Program = { id: string; file: string | null; make(options: ProgramOptions): HarnessProvider }
const programs: Program[] = [
  { id: "claude", file: Bun.which("claude"), make: claudeProvider },
  { id: "codex", file: Bun.which("codex"), make: options => codexProvider({ ...options, home: join(base, "codex") }) },
  { id: "pi", file: process.env["DAYCHAIN_TEST_PI"] ?? Bun.which("pi"), make: piProvider },
]
const kinds: { program: string; speaks: Provider["speaks"]; signs: "bearer" | "x-api-key"; ends: string }[] = [
  { program: "claude", speaks: "anthropic", signs: "x-api-key", ends: "/v1/messages" },
  { program: "claude", speaks: "anthropic", signs: "bearer", ends: "/v1/messages" },
  { program: "codex", speaks: "openai", signs: "bearer", ends: "/v1/responses" },
  { program: "pi", speaks: "openai", signs: "bearer", ends: "/v1/chat/completions" },
  { program: "pi", speaks: "anthropic", signs: "x-api-key", ends: "/v1/messages" },
  { program: "pi", speaks: "anthropic", signs: "bearer", ends: "/v1/messages" },
]
/** No program and no part of the engine has ever heard of it. */
const UNHEARD = "house/quokka-9:33b-q4"
const row = { id: UNHEARD, context_length: 48_000, max_output_tokens: 6_000, pricing: { input_per_mtok: 1, output_per_mtok: 10 } }

async function setup(id: string, speaks: Provider["speaks"], turns: Parameters<typeof playedModel>[0], o: { key?: string; signs?: "bearer" | "x-api-key"; models?: object[] | null; written?: Record<string, ModelFacts>; provider?: Partial<Provider>; holds?: string } = {}) {
  const program = programs.find(one => one.id === id)!, model = playedModel(turns, { models: o.models === undefined ? [row] : o.models, ...(o.key ? { key: o.key } : {}), ...(o.signs ? { signs: o.signs } : {}) })
  const sources = createSources({ providers: { house: { speaks, url: `${model.url}/v1`, ...(o.key ? { key: "HOUSE_KEY" } : {}), ...o.provider } }, models: o.written ?? {}, key: name => (name === "HOUSE_KEY" ? o.holds ?? KEY : null), clock })
  const scratch = mkdtempSync(join(base, `${id}-`)), harness = program.make({ command: [program.file ?? id], env: minimalEnv(process.env), scratch, clock, sources })
  cleanups.push(model.stop)
  return { model, sources, harness, pick: { harness: id, provider: "house", model: UNHEARD, effort: "" } satisfies ModelPick }
}
async function session({ harness, pick }: { harness: HarnessProvider; pick: ModelPick }) {
  const box = folderComputer({ "src/a.ts": "a = 1\n" }, { "npm test": { stdout: "all good" } }), hub = factory(), events: SessionEvent[] = []
  await box.ready
  cleanups.push(hub.server.stop, box.computer.destroy)
  const result = await runSession({ provider: harness, server: hub.server, ledger: hub.ledger, clock, grant: coder(), computer: box.computer, pick, system: "SYSTEM-MARK", brief: "BRIEF-MARK", limits: { minutes: 1, turns: 30, usd: 1 }, onEvent: event => void events.push(event) }).done
  return { result, events, text: await box.text("src/a.ts") }
}
const handover = { status: "done", blockedBecause: "", handoff: { summary: "Changed a.", done: ["a"], notDone: [], issues: [], files: ["src/a.ts"], next: "" } }
const work: Turn[] = [{ call: "edit", args: { path: "src/a.ts", old: "1", new: "2" } }, { call: "finish", args: handover }]
const installed = (id: string): boolean => programs.find(one => one.id === id)!.file !== null

for (const { program, speaks, signs, ends } of kinds) test.skipIf(!installed(program))(`${program} works with a model nobody has heard of, from a provider that speaks ${speaks} and wants ${signs}`, async () => {
  const at = await setup(program, speaks, work, { key: KEY, signs }), { result, text, events } = await session(at)
  expect(result).toMatchObject({ end: "done" })
  expect(text).toBe("a = 2\n")
  const { asked } = at.model
  expect(asked.every(sent => sent.path === ends)).toBe(true)
  expect(new Set(asked.map(sent => sent.body.model))).toEqual(new Set([UNHEARD]))
  expect(JSON.stringify(asked[0]!.body)).toContain("BRIEF-MARK")
  // No effort was chosen, so none is asked for. Claude has one of its own that it always sends.
  if (program !== "claude") expect(asked[0]!.body.reasoning_effort ?? asked[0]!.body.reasoning?.effort ?? null).toBeNull()
  // It never asks for a longer answer than the model can give.
  const most = asked[0]!.body.max_tokens ?? asked[0]!.body.max_completion_tokens
  if (most !== undefined) expect(most).toBeLessThanOrEqual(6_000)
  // By the price the provider asks, whatever the program thinks.
  const { fresh, cached, output } = result.tokens
  expect(result.cost).toBeCloseTo((fresh + cached + output * 10) / 1e6, 9)
  expect(result.cost).toBeGreaterThan(0)
  expect(at.harness.prices!(at.pick)).toBe(true)
  expect(JSON.stringify([result, events])).not.toContain(KEY)
}, 60_000)

for (const { program, speaks } of kinds.filter((kind, at) => kinds.findIndex(other => other.program === kind.program && other.speaks === kind.speaks) === at)) describe.skipIf(!installed(program))(`${program} with a provider that speaks ${speaks}`, () => {
  test("without a key, without a list and without a price", async () => {
    const at = await setup(program, speaks, work, { models: null }), { result } = await session(at)
    expect(result).toMatchObject({ end: "done", cost: 0 })
    // Nobody knows the price, and it says so instead of calling it free.
    expect(at.harness.prices!(at.pick)).toBe(false)
    expect(at.sources.facts(at.pick).price).toBeNull()
  }, 60_000)

  test("a wrong key ends in plain words that do not repeat it", async () => {
    const wrong = "sk-another-secret-entirely", at = await setup(program, speaks, [], { key: KEY, holds: wrong }), { result, events } = await session(at)
    expect(["crashed", "unavailable", "no_finish"]).toContain(result.end)
    expect(result.detail.length).toBeGreaterThan(0)
    expect(JSON.stringify([result, events])).not.toContain(wrong)
  }, 90_000)

  test("a trial that goes well says so, and nothing on this machine is touched", async () => {
    const at = await setup(program, speaks, careful), trial = await tryModel({ harness: at.harness, pick: at.pick, clock })
    expect(trial).toMatchObject({ ok: true, tried: true, steps: { read: true, changed: true, checked: true, finished: true }, said: `${UNHEARD} read a file, changed it, ran the check and finished. It can work here.` })
    expect(trial.cost).toBeGreaterThan(0)
  }, 60_000)
})

/** Plays a model that does the trial by really reading what it is shown. */
function careful(asked: Asked, at: number): Turn {
  const code = /code: ([0-9a-f]{8})/.exec(JSON.stringify(asked.body))?.[1]
  return ([
    { call: "read", args: { path: "src/note.txt" } },
    { call: "edit", args: { path: "src/answer.txt", old: "answer: none", new: `answer: ${code}` } },
    { call: "run", args: { check: "test" } },
    { call: "finish", args: handover },
  ] as Turn[])[at] ?? { text: "Done." }
}

describe("a trial", () => {
  const using = programs.find(one => one.file !== null && one.id !== "claude"), speaks = "openai" as const
  const attempt = async (turns: Parameters<typeof playedModel>[0], o: Parameters<typeof setup>[3] = {}) => { const at = await setup(using!.id, speaks, turns, o); return tryModel({ harness: at.harness, pick: at.pick, clock }) }

  test.skipIf(!using)("of a model that only talks says honestly what is missing and leaves the choice", async () => {
    const trial = await attempt([{ text: "I have done it all." }, { text: "Really." }, { text: "Yes." }])
    expect(trial).toMatchObject({ ok: false, tried: true, steps: { read: false, changed: false, checked: false, finished: false } })
    expect(trial.said).toContain("did none of the four things")
    expect(trial.said).toContain("You may choose it anyway.")
  }, 60_000)

  test.skipIf(!using)("does not believe a guess", async () => {
    const trial = await attempt([{ call: "write", args: { path: "src/answer.txt", content: "answer: 12345678\n" } }, { call: "run", args: { check: "test" } }, { call: "finish", args: handover }])
    expect(trial).toMatchObject({ ok: false, steps: { read: false, changed: true, checked: false, finished: true } })
    expect(trial.said).toContain("changed a file and finished, but it did not read the file or get the check to pass.")
  }, 60_000)

  test.skipIf(!using)("that cannot begin says why, and nothing about the model", async () => {
    const trial = await attempt([], { key: KEY, holds: "" })
    expect(trial).toMatchObject({ ok: false, tried: false, said: `${UNHEARD} could not be tried: house needs the key HOUSE_KEY, and it is not there.` })
  }, 60_000)
})

describe("a pick that can never run", () => {
  const sources = createSources({ providers: { a: { speaks: "anthropic", url: "http://127.0.0.1:1" }, o: { speaks: "openai", url: "http://127.0.0.1:1" } }, models: { "o/priced": { price: { fresh: 1, cached: 1, output: 1 } }, listed: { price: { fresh: 1, cached: 1, output: 1 } } }, key: () => null, clock })
  const make = (id: string, with_ = true) => programs.find(one => one.id === id)!.make({ command: [id], env: {}, scratch: base || tmpdir(), clock, ...(with_ ? { sources } : {}) })
  const pick = (harness: string, provider: string | null, model = "m"): ModelPick => ({ harness, provider, model, effort: "" })

  test("is told in one sentence", () => {
    expect(make("claude").refuses!(pick("claude", "o"))).toBe("claude cannot use m from o: that provider understands the openai way of asking, and claude only the anthropic way. Use another program for it.")
    expect(make("codex").refuses!(pick("codex", "a"))).toContain("codex only the openai way")
    expect(make("pi").refuses!(pick("pi", null))).toBe("pi has no sign-in of its own, so m needs a provider.")
    expect(make("pi", false).refuses!(pick("pi", "o"))).toBe("pi was not told where to find the provider o.")
    for (const [id, provider] of [["claude", "a"], ["claude", null], ["codex", "o"], ["codex", null], ["pi", "a"], ["pi", "o"]] as const) expect(make(id).refuses!(pick(id, provider))).toBeNull()
  })

  test("and a price is only known where somebody said it", () => {
    expect(make("claude").prices!(pick("claude", null))).toBe(true)
    // This one never says what a session costs. On its own sign-in the price can be written down as well.
    expect(make("codex").prices!(pick("codex", null))).toBe(false)
    expect(make("codex").prices!(pick("codex", null, "listed"))).toBe(true)
    expect(make("pi").prices!(pick("pi", "o"))).toBe(false)
    expect(make("pi").prices!(pick("pi", "o", "priced"))).toBe(true)
  })
})

test("a model that codex does not know gets a place in its list, and one that it knows stays as it is", () => {
  const catalog = JSON.stringify({ models: [{ slug: "known", context_window: 1, tool_mode: "direct" }], more: 1 })
  expect(withModel(catalog, "known", null)).toBe(catalog)
  const { models, more } = JSON.parse(withModel(catalog, "new", { contextTokens: 50_000, outputTokens: 1, pictures: true, price: null }))
  expect(more).toBe(1)
  expect(models[1]).toMatchObject({ slug: "new", context_window: 50_000, tool_mode: "direct", input_modalities: ["text", "image"] })
})
