import { afterEach, describe, expect, test } from "bun:test"
import type { ModelFacts, ModelPick, Provider } from "../../src/contract"
import { createSources, factsIn } from "../../src/route/sources"
import { systemClock } from "../../src/tools/clock"
import { playedModel } from "../harness/model"
import { handClock } from "../tools/support"

const stops: (() => unknown)[] = []
afterEach(async () => { for (const stop of stops.splice(0)) await stop() })
const KEY = "sk-secret-value-of-the-key"
const pick = (provider: string | null, model = "some/model:7b"): ModelPick => ({ harness: "pi", model, effort: "", provider })

function serve(models: object[] | null, o: { key?: string; signs?: "bearer" | "x-api-key" } = {}) {
  const model = playedModel([], { models, ...o })
  stops.push(model.stop)
  return model
}
const make = (providers: Record<string, Provider>, o: { models?: Record<string, ModelFacts>; keys?: Record<string, string> } = {}) =>
  createSources({ providers, models: o.models ?? {}, key: name => o.keys?.[name] ?? null, clock: systemClock() })

describe("what a provider says about its models", () => {
  const rows: [string, object, ModelFacts][] = [
    ["a gateway with prices for a million tokens", { context_length: 262_144, max_output_tokens: 65_536, pricing: { currency: "USD", unit: "tokens", input_per_mtok: 0.5, output_per_mtok: 2 }, capabilities: { vision: true } }, { contextTokens: 262_144, outputTokens: 65_536, pictures: true, price: { fresh: 0.5, cached: 0.5, output: 2 } }],
    ["a market with prices for one token, in text", { context_length: 128_000, top_provider: { context_length: 64_000, max_completion_tokens: 8_000 }, architecture: { input_modalities: ["text"] }, pricing: { prompt: "0.000001", completion: "0.000004", input_cache_read: "0.0000001" } }, { contextTokens: 64_000, outputTokens: 8_000, pictures: false, price: { fresh: 1, cached: 0.1, output: 4 } }],
    ["a server on this machine", { max_model_len: 40_960 }, { contextTokens: 40_960 }],
    ["a maker with its own names", { max_input_tokens: 200_000, max_tokens: 64_000, capabilities: { image_input: { supported: true } } }, { contextTokens: 200_000, outputTokens: 64_000, pictures: true }],
    ["one that says nothing", { object: "model", owned_by: "library" }, {}],
    ["numbers that make no sense", { context_length: -1, max_output_tokens: "many", pricing: { input_per_mtok: -3, output_per_mtok: 2 } }, {}],
    ["a price without a unit", { pricing: { input: 3, output: 15 } }, {}],
    ["a price in another currency", { pricing: { currency: "EUR", input_per_mtok: 3, output_per_mtok: 15 } }, {}],
    ["half a price", { pricing: { input_per_mtok: 3 } }, {}],
  ]
  for (const [what, row, facts] of rows) test(what, () => {
    const found = factsIn(row)
    expect({ ...found, ...(found.price ? { price: Object.fromEntries(Object.entries(found.price).map(([part, amount]) => [part, Math.round(amount * 1e6) / 1e6])) } : {}) }).toEqual(facts as object)
  })
})

describe("facts about a model", () => {
  test("come from the provider, then from the settings, and are careful when nobody knows", async () => {
    const { url } = serve([{ id: "told", context_length: 100_000, max_output_tokens: 9_000, pricing: { input_per_mtok: 1, output_per_mtok: 5 } }, { id: "half", context_length: 50_000 }])
    const sources = make({ here: { speaks: "openai", url: `${url}/v1` } }, { models: { "here/half": { outputTokens: 2_000, price: { fresh: 3, cached: 1, output: 9 } }, "here/told": { contextTokens: 60_000, price: { fresh: 0, cached: 0, output: 0 } }, own: { price: { fresh: 7, cached: 7, output: 7 } } } })
    // Before anybody asked there is nothing but the settings.
    expect(sources.facts(pick("here", "told")).price).toEqual({ fresh: 0, cached: 0, output: 0 })
    await sources.look()
    // A person may want less than the provider can do. The price is the one the provider asks.
    expect(sources.facts(pick("here", "told"))).toEqual({ contextTokens: 60_000, outputTokens: 9_000, pictures: false, price: { fresh: 1, cached: 1, output: 5 } })
    expect(sources.facts(pick("here", "half"))).toEqual({ contextTokens: 50_000, outputTokens: 2_000, pictures: false, price: { fresh: 3, cached: 1, output: 9 } })
    expect(sources.facts(pick("here", "never-heard-of"))).toEqual({ contextTokens: 32_000, outputTokens: 4_000, pictures: false, price: null })
    expect(sources.facts(pick(null, "own"))).toEqual({ contextTokens: null, outputTokens: null, pictures: false, price: { fresh: 7, cached: 7, output: 7 } })
  })

  test("a model on hardware of the owner costs nothing, whatever its server says, unless the settings say that it does", async () => {
    const { url } = serve([{ id: "a", pricing: { input_per_mtok: 1, output_per_mtok: 5 } }]), local: Provider = { speaks: "openai", url: `${url}/v1`, local: true }
    const sources = make({ here: local, there: { ...local, slots: 3 } }, { models: { "there/a": { price: { fresh: 1, cached: 0, output: 1 } } } })
    await sources.look()
    expect(sources.facts(pick("here", "a")).price).toEqual({ fresh: 0, cached: 0, output: 0 })
    expect(sources.facts(pick("there", "a")).price).toEqual({ fresh: 1, cached: 0, output: 1 })
    expect([sources.slots(pick("here")), sources.slots(pick("there")), sources.slots(pick(null))]).toEqual([1, 3, Infinity])
    expect([sources.local(pick("here")), sources.local(pick(null))]).toEqual([true, false])
  })

  test("a provider that calls itself free has not named a price, and a price that somebody wrote down is the least that counts", async () => {
    const free = { input_per_mtok: 0, output_per_mtok: 0 }, { url } = serve([{ id: "free", pricing: free }, { id: "cheap", pricing: { input_per_mtok: 1, output_per_mtok: 20 } }, { id: "agreed", pricing: free }])
    const sources = make({ here: { speaks: "openai", url } }, { models: { "here/cheap": { price: { fresh: 3, cached: 0.5, output: 9 } }, "here/agreed": { price: { fresh: 0, cached: 0, output: 0 } } } })
    await sources.look()
    expect(sources.facts(pick("here", "free")).price).toBeNull()
    expect(sources.facts(pick("here", "cheap")).price).toEqual({ fresh: 3, cached: 1, output: 20 })
    // The owner may say so. Then its time counts, because no dollars can hold it.
    expect(sources.facts(pick("here", "agreed")).price).toEqual({ fresh: 0, cached: 0, output: 0 })
  })

  test("a window without room for any work is a reason to say so", async () => {
    const { url } = serve([{ id: "tiny", context_length: 4_096 }]), sources = make({ here: { speaks: "openai", url } })
    await sources.look()
    expect(sources.unfit(pick("here", "tiny"))).toBe("tiny from here takes in only 4096 tokens at once, and a session needs at least 12000. Give it more, or use another model.")
    expect(sources.unfit(pick("here", "other"))).toBeNull()
  })
})

describe("a key", () => {
  test("is found by its name, sent the way each kind of provider wants it, and in nobody else's hands", async () => {
    const open = serve([{ id: "a" }], { key: KEY, signs: "bearer" }), own = serve([{ id: "a", max_input_tokens: 200_000 }], { key: KEY, signs: "x-api-key" }), mixed = serve([{ id: "a", context_length: 90_000 }], { key: KEY, signs: "bearer" })
    const sources = make({ open: { speaks: "openai", url: `${open.url}/v1/`, key: "OPEN_KEY" }, own: { speaks: "anthropic", url: `${own.url}/v1`, key: "OWN_KEY" }, mixed: { speaks: "anthropic", url: mixed.url, key: "MIXED_KEY" } }, { keys: { OPEN_KEY: KEY, OWN_KEY: KEY, MIXED_KEY: KEY } })
    await sources.look()
    expect(await sources.connect(pick("open", "a"))).toMatchObject({ speaks: "openai", url: `${open.url}/v1`, key: KEY, signs: "bearer" })
    // Programs add /v1 to such an address themselves.
    expect(await sources.connect(pick("own", "a"))).toMatchObject({ speaks: "anthropic", url: own.url, key: KEY, signs: "x-api-key" })
    // A gateway that speaks like Anthropic and signs like the others is noticed.
    expect(await sources.connect(pick("mixed", "a"))).toMatchObject({ speaks: "anthropic", signs: "bearer", facts: { contextTokens: 90_000 } })
    expect(open.listed.map(sent => [sent.path, sent.auth, sent.key])).toEqual([["/v1/models", `Bearer ${KEY}`, ""]])
    expect(own.listed.map(sent => [sent.path, sent.auth, sent.key])).toEqual([["/v1/models", "", KEY]])
    expect(await sources.connect(pick(null))).toBeNull()
  })

  test("goes to a gateway that tells more to whoever asks in the usual way", async () => {
    const asked: string[] = [], gateway = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: request => {
      asked.push(`${request.headers.has("anthropic-version") ? "dated" : "plain"} ${request.headers.has("x-api-key") ? "x-api-key" : "bearer"}`)
      return Response.json({ data: [request.headers.has("anthropic-version") ? { type: "model", id: "a", display_name: "A" } : { id: "a", context_length: 90_000 }] })
    } })
    stops.push(() => gateway.stop(true))
    const sources = make({ here: { speaks: "anthropic", url: `http://127.0.0.1:${gateway.port}`, key: "K" } }, { keys: { K: KEY } })
    await sources.look()
    expect(asked).toEqual(["dated x-api-key", "dated bearer", "plain bearer"])
    // It is still asked for answers in the way that worked first.
    expect(await sources.connect(pick("here", "a"))).toMatchObject({ signs: "x-api-key", facts: { contextTokens: 90_000 } })
  })

  test("that is missing is named, that is wrong is not repeated", async () => {
    const model = serve([{ id: "a" }], { key: "another" }), sources = make({ here: { speaks: "openai", url: model.url, key: "HERE_KEY" }, wrong: { speaks: "openai", url: model.url, key: "WRONG_KEY" } }, { keys: { WRONG_KEY: KEY } })
    await sources.look()
    expect(sources.missing(pick("here"))).toBe("here needs the key HERE_KEY, and it is not there.")
    expect(sources.connect(pick("here"))).rejects.toThrow("here needs the key HERE_KEY, and it is not there.")
    // A provider without a list, or one that refuses to give it, is still used: the session says what is wrong.
    expect(sources.missing(pick("wrong"))).toBeNull()
    expect(sources.facts(pick("wrong"))).toMatchObject({ contextTokens: 32_000, price: null })
    expect(model.listed).toHaveLength(1)
  })

  test("that is added later is found without a new start", async () => {
    const model = serve([{ id: "a", context_length: 70_000 }], { key: KEY }), keys: Record<string, string> = {}, time = handClock()
    const sources = createSources({ providers: { here: { speaks: "openai", url: model.url, key: "HERE_KEY" } }, models: {}, key: async name => { if (!keys[name]) throw new Error(`no ${KEY}`); return keys[name]! }, clock: time.clock })
    await sources.look()
    keys["HERE_KEY"] = KEY
    await sources.look()
    expect(sources.missing(pick("here", "a"))).toContain("HERE_KEY")
    await time.advance(60_000)
    await sources.look()
    expect(sources.missing(pick("here", "a"))).toBeNull()
    expect(sources.facts(pick("here", "a")).contextTokens).toBe(70_000)
  })

  test("never follows its provider to another address", async () => {
    const other = serve([{ id: "a", context_length: 70_000 }]), moved = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => Response.redirect(`${other.url}/models`) })
    stops.push(() => moved.stop(true))
    const sources = make({ here: { speaks: "openai", url: `http://127.0.0.1:${moved.port}`, key: "K" } }, { keys: { K: KEY } })
    await sources.look()
    expect(other.listed).toEqual([])
    expect(sources.facts(pick("here", "a")).contextTokens).toBe(32_000)
  })
})

test("a provider that does not answer holds nothing up for long, and is asked again later", async () => {
  const time = handClock(), held: (() => void)[] = []
  let asked = 0
  const slow = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 60, fetch: async () => { if (++asked > 1) return Response.json({ data: [{ id: "a", context_length: 90_000 }] }); await new Promise<void>(resolve => held.push(resolve)); return new Response() } })
  stops.push(() => { for (const go of held) go(); return slow.stop(true) })
  const sources = createSources({ providers: { here: { speaks: "openai", url: `http://127.0.0.1:${slow.port}` } }, models: {}, key: () => null, clock: time.clock }), first = sources.look()
  while (!asked) await Bun.sleep(1)
  await time.advance(10_000)
  await first
  expect(sources.facts(pick("here", "a")).contextTokens).toBe(32_000)
  await time.advance(5 * 60_000)
  await sources.look()
  while (sources.facts(pick("here", "a")).contextTokens !== 90_000) await Bun.sleep(1)
  expect(asked).toBe(2)
})
