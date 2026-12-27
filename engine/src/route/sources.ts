// Where models come from: the providers of the profile, each with an address, a
// key and a language of its own, and what is known about each model. A key is
// looked up when it is needed, handed to one program, and kept nowhere.

import type { ModelFacts, ModelPick, Price, Provider } from "../contract"
import type { Clock } from "../tools/clock"

/** What work is fitted to. A size is null when only the program knows it, a price when nobody does. */
export type Facts = { contextTokens: number | null; outputTokens: number | null; pictures: boolean; price: Price | null }

/** Everything a program needs to reach a model. */
export type Connection = { speaks: Provider["speaks"]; /** For "anthropic" without the /v1 that programs add themselves. */ url: string; key: string | null; signs: "bearer" | "x-api-key"; facts: Facts }

export type Sources = {
  /** Fetches what providers say about their models, and sees whether every key is there. Waits only the first time. */
  look(): Promise<void>
  /** Names the key that this pick's provider needs and nobody gave, or null. */
  missing(pick: ModelPick): string | null
  /** Why this model cannot do any work here, also with a key, or null. */
  unfit(pick: ModelPick): string | null
  /** Null for a program's own sign-in. Rejects in plain words, and never with the key. */
  connect(pick: ModelPick): Promise<Connection | null>
  facts(pick: ModelPick): Facts
  speaks(pick: ModelPick): Provider["speaks"] | null
  /** Sessions that may run at this pick's provider at the same time. */
  slots(pick: ModelPick): number
  /** Runs on hardware of the owner. */
  local(pick: ModelPick): boolean
}

export type SourcesOptions = {
  providers: Record<string, Provider>
  models: Record<string, ModelFacts>
  /** The value of a key by its name, or null when it is not there. */
  key(name: string): string | null | Promise<string | null>
  clock: Clock
}

const NOTHING: Price = { fresh: 0, cached: 0, output: 0 }
/** With less than this there is no room for the instructions, the work and an answer. */
const LEAST_CONTEXT = 12_000
/** For a model at a provider that nobody described. Small enough for most models that people run themselves. */
const CAREFUL = { contextTokens: 32_000, outputTokens: 4_000 }
/** A longer answer is never needed, and some providers set money aside for the longest one that is possible. */
const LONGEST_ANSWER = 32_000
const WAIT_MS = 10_000
/** How an address that speaks like Anthropic may want to be asked for its list, the likeliest first. */
const WAYS = [{ signs: "x-api-key", dated: true }, { signs: "bearer", dated: true }, { signs: "bearer", dated: false }] as const
const FRESH_MS = 60 * 60_000, AGAIN_MS = 5 * 60_000, KEY_AGAIN_MS = 60_000
const MOST_BYTES = 16_000_000

type State = { rows: Map<string, ModelFacts>; /** When it last answered or failed to. */ asked: number | null; ok: boolean; asking: Promise<void> | null; signs: Connection["signs"]; keyMissing: boolean; keyLooked: number | null }

export function createSources({ providers, models, key, clock }: SourcesOptions): Sources {
  const states = new Map(Object.entries(providers).map(([name, { speaks }]) => [name, { rows: new Map(), asked: null, ok: false, asking: null, signs: speaks === "anthropic" ? "x-api-key" : "bearer", keyMissing: false, keyLooked: null } as State]))
  const of = ({ provider }: ModelPick): { name: string; provider: Provider; state: State } | null => {
    if (!provider) return null
    if (!Object.hasOwn(providers, provider)) throw new Error(`There is no provider called ${provider}.`)
    return { name: provider, provider: providers[provider]!, state: states.get(provider)! }
  }

  async function keyOf(name: string): Promise<string | null> {
    const wanted = providers[name]!.key, state = states.get(name)!
    // The reason stays out: whatever keeps the keys may repeat what it was asked for.
    const found = wanted ? await Promise.resolve().then(() => key(wanted)).catch(() => null) : null
    state.keyMissing = Boolean(wanted) && !found
    state.keyLooked = clock.now()
    return found || null
  }
  const missing = (name: string): string => `${name} needs the key ${providers[name]!.key}, and it is not there.`

  /** Its list of models. Many give one, few say the same in it, and none has to. */
  async function ask(name: string): Promise<void> {
    const provider = providers[name]!, state = states.get(name)!, secret = await keyOf(name), stop = new AbortController(), cancel = clock.after(WAIT_MS, () => stop.abort())
    const url = provider.speaks === "anthropic" ? `${baseOf(provider)}/v1/models?limit=1000` : `${baseOf(provider)}/models`
    try {
      if (state.keyMissing) return
      let signed: Connection["signs"] | null = null
      state.ok = false
      for (const { signs, dated } of provider.speaks === "openai" ? [{ signs: "bearer" as const, dated: false }] : WAYS) {
        const headers: Record<string, string> = { accept: "application/json", ...(dated ? { "anthropic-version": "2023-06-01" } : {}), ...(secret === null ? {} : signs === "bearer" ? { authorization: `Bearer ${secret}` } : { "x-api-key": secret }) }
        // Another address than the one that was chosen never gets the key.
        const answer = await fetch(url, { headers, redirect: "error", signal: stop.signal })
        if (!answer.ok) { await answer.body?.cancel(); continue }
        const rows = rowsIn(JSON.parse(await textOf(answer)))
        signed ??= signs
        state.signs = signed
        state.ok = true
        if (rows.size) state.rows = rows
        // Some gateways give only names to whoever asks in the way of Anthropic, and everything to whoever asks in the usual way.
        if ([...rows.values()].some(facts => Object.keys(facts).length)) return
      }
    } catch {
      // What was known stays. A provider without a list is an ordinary thing, and one that is down shows it in the next session.
      state.ok = false
    } finally { cancel(); state.asked = clock.now() }
  }
  const asking = (name: string): Promise<void> => { const state = states.get(name)!; return (state.asking ??= ask(name).finally(() => { state.asking = null })) }

  function facts(pick: ModelPick): Facts {
    const at = of(pick), written = models[at ? `${at.name}/${pick.model}` : pick.model] ?? {}, said = at?.state.rows.get(pick.model) ?? {}
    // The provider knows what it can do; a person may still want less.
    const least = (a: number | undefined, b: number | undefined): number | null => (a === undefined && b === undefined ? null : Math.min(a ?? Infinity, b ?? Infinity))
    const context = least(said.contextTokens, written.contextTokens) ?? (at ? CAREFUL.contextTokens : null), output = least(said.outputTokens, written.outputTokens) ?? (at ? CAREFUL.outputTokens : null)
    return {
      contextTokens: context, outputTokens: output === null ? null : Math.max(1, Math.min(output, LONGEST_ANSWER, context === null ? Infinity : Math.floor(context / 4))),
      pictures: said.pictures ?? written.pictures ?? false,
      // Hardware of the owner costs no dollars, unless somebody wrote down that it does. Elsewhere a price is what a limit in dollars
      // rests on, so the higher one of two counts, and a provider that calls itself free has not named one.
      price: at?.provider.local ? written.price ?? NOTHING : written.price ? higher(said.price, written.price) : said.price && isPaid(said.price) ? said.price : null,
    }
  }

  return {
    facts,
    async look() {
      await Promise.all([...states].map(async ([name, state]) => {
        // Somebody may have added the key in the meantime, and then the list is worth asking for as well.
        if (state.keyMissing) return clock.now() - state.keyLooked! >= KEY_AGAIN_MS ? asking(name) : undefined
        if (state.asked === null) return asking(name)
        if (clock.now() - state.asked >= (state.ok ? FRESH_MS : AGAIN_MS)) void asking(name)
      }))
    },
    missing(pick) { const at = of(pick); return at?.state.keyMissing ? missing(at.name) : null },
    unfit(pick) {
      if (!pick.provider) return null
      const { contextTokens } = facts(pick)
      return contextTokens !== null && contextTokens < LEAST_CONTEXT ? `${pick.model} from ${pick.provider} takes in only ${contextTokens} tokens at once, and a session needs at least ${LEAST_CONTEXT}. Give it more, or use another model.` : null
    },
    async connect(pick) {
      const at = of(pick)
      if (at === null) return null
      if (at.state.asked === null) await asking(at.name)
      const secret = await keyOf(at.name)
      if (at.state.keyMissing) throw new Error(missing(at.name))
      return { speaks: at.provider.speaks, url: baseOf(at.provider), key: secret, signs: at.state.signs, facts: facts(pick) }
    },
    speaks: pick => of(pick)?.provider.speaks ?? null,
    slots(pick) { const at = of(pick); return at ? at.provider.slots ?? (at.provider.local ? 1 : Infinity) : Infinity },
    local: pick => of(pick)?.provider.local ?? false,
  }
}

export const isPaid = ({ fresh, cached, output }: Price): boolean => fresh + cached + output > 0
const higher = (said: Price | undefined, written: Price): Price => (said ? { fresh: Math.max(said.fresh, written.fresh), cached: Math.max(said.cached, written.cached), output: Math.max(said.output, written.output) } : written)

const baseOf = ({ url, speaks }: Provider): string => { const base = url.replace(/\/+$/, ""); return speaks === "anthropic" ? base.replace(/\/v1$/, "") : base }

async function textOf(answer: Response): Promise<string> {
  const parts: Uint8Array[] = []
  let size = 0
  for await (const part of answer.body ?? []) {
    size += part.length
    if (size > MOST_BYTES) throw new Error("The list is too long.")
    parts.push(part)
  }
  return Buffer.concat(parts).toString("utf8")
}

type Row = Record<string, any>
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value)

function rowsIn(body: unknown): Map<string, ModelFacts> {
  const list = Array.isArray(body) ? body : isRow(body) ? body["data"] ?? body["models"] : []
  return new Map((Array.isArray(list) ? list : []).filter(isRow).filter(row => typeof row["id"] === "string").map(row => [row["id"] as string, factsIn(row)]))
}

/** The names that providers in use give to the same facts. What is missing or makes no sense is left out, never guessed. */
export function factsIn(row: Record<string, any>): ModelFacts {
  const best = isRow(row["top_provider"]) ? row["top_provider"] : {}, can = row["capabilities"], meta = isRow(row["meta"]) ? row["meta"] : {}
  const size = (least: number, ...values: unknown[]): number | undefined => values.find((value): value is number => Number.isInteger(value) && (value as number) >= least && (value as number) <= 1e9)
  const contextTokens = size(1_000, best["context_length"], row["context_length"], row["context_window"], row["max_model_len"], row["max_input_tokens"], row["max_context_length"], meta["n_ctx"])
  const outputTokens = size(1, best["max_completion_tokens"], row["max_output_tokens"], row["max_completion_tokens"], row["max_tokens"])
  const takes = (isRow(row["architecture"]) ? row["architecture"]["input_modalities"] : undefined) ?? row["input_modalities"] ?? (Array.isArray(can) ? can : undefined)
  const sees = Array.isArray(takes) ? takes.includes("image") || takes.includes("vision") : isRow(can) ? can["vision"] ?? (isRow(can["image_input"]) ? can["image_input"]["supported"] : undefined) : undefined
  const price = priceIn(row)
  return { ...(contextTokens === undefined ? {} : { contextTokens }), ...(outputTokens === undefined ? {} : { outputTokens }), ...(typeof sees === "boolean" ? { pictures: sees } : {}), ...(price === null ? {} : { price }) }
}

/** Only from fields whose name says the unit. A number that could mean anything is no price. */
function priceIn(row: Row): Price | null {
  const list = isRow(row["pricing"]) ? row["pricing"] : {}
  if ((list["currency"] ?? "USD") !== "USD" || (list["unit"] ?? "tokens") !== "tokens") return null
  const dollars = (value: unknown, scale: number): number | null => { const amount = typeof value === "string" && value.trim() !== "" ? Number(value) : value; return typeof amount === "number" && amount >= 0 && amount * scale <= 1e6 ? amount * scale : null }
  const ways: [fresh: unknown, cached: unknown, output: unknown, scale: number][] = [
    [list["input_per_mtok"], list["cache_read_per_mtok"], list["output_per_mtok"], 1],
    [list["prompt"], list["input_cache_read"], list["completion"], 1e6],
    [row["input_cost_per_token"], row["cache_read_input_token_cost"], row["output_cost_per_token"], 1e6],
  ]
  for (const [input, read, written, scale] of ways) {
    const fresh = dollars(input, scale), output = dollars(written, scale)
    // Without a price of its own, what was read before counts like everything else.
    if (fresh !== null && output !== null) return { fresh, cached: dollars(read, scale) ?? fresh, output }
  }
  return null
}
