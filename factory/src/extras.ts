// The form of everything under "x-daychain", and of Daychain's own files, written
// as a schema so that one check reads both. The types are in contract.ts, and the
// type check compares the names. Ranges that the engine checks itself are left to
// the engine.

import type { AutomationExtras, Budgets, Enforced, FactoryExtras, HarnessChoice, Lock, LockedSource, MachineModels, ModelChoice, Panel, Paths, Places, Policy, Provider, RepositoryExtras, RunnerExtras, Skills, StageExtras, TalkExtras, VoiceExtras, WorkerExtras } from "./contract"
import { protections } from "./guard"

const text = { type: "string", pattern: "\\S" }
const texts = { type: "array", items: text }
const amount = { type: "number", minimum: 0 }
const amounts = (...names: string[]) => map(Object.fromEntries(names.map(name => [name, amount])))
const oneOf = (...values: string[]) => ({ type: "string", enum: values })
function map<T extends object = Record<string, unknown>>(properties: { [K in keyof Required<T>]: unknown }, ...required: (keyof T)[]) { return { type: "object", properties, additionalProperties: false, required } }
const named = (item: unknown, pattern: string) => ({ type: "object", propertyNames: { type: "string", pattern }, additionalProperties: item })

const names = "^[a-z0-9][a-z0-9-]{0,63}$"
const digest = { type: "string", pattern: "^sha256:[0-9a-f]{64}$" }
const paths = map<Paths>({ sensitive: texts, locked: texts, shared: texts, promises: texts, untested: texts, off: texts })
/** Plain letters only: another alphabet has letters that look the same and lead somewhere else. */
export const ADDRESS = "^https?://[A-Za-z0-9._:\\[\\]-]+(?:/[!-?A-~]*)?$"
const provider = map<Provider>({
  speaks: oneOf("openai", "anthropic"), url: { type: "string", pattern: ADDRESS },
  key: { type: ["string", "null"], pattern: "^[A-Za-z_][A-Za-z0-9_]{0,127}$" }, local: { type: "boolean" }, slots: { type: "integer", minimum: 1, maximum: 64 },
}, "speaks", "url")
const choice = map<ModelChoice>({ harness: text, provider: { type: ["string", "null"] }, model: { type: "string" }, effort: { type: "string" } }, "harness", "provider", "model", "effort")
const harness = map({ provider: text })
const onOff = { enum: [true, false, "on", "off"] }
/** Short, because every one of these words goes into each session that speaks for this colleague. */
const said = (most: number) => ({ type: "string", pattern: "\\S", maxLength: most })
const voice = map<VoiceExtras>({ is: said(300), sounds: { type: "array", maxItems: 2, items: said(200) }, more: { type: "string", pattern: "\\.(?:md|txt)$" } }, "is")


export const extras = {
  $defs: {
    factory: map<FactoryExtras>({
      branch: text, judges: oneOf("other-model", "same-model"),
      budgets: map<Budgets>({ dayUsd: amount, goalUsd: amount, taskUsd: amount, attemptMinutes: amount, attemptTurns: amount, extendUsd: amount, dayMinutes: { type: ["number", "null"], minimum: 0 } }),
      limits: amounts("slots", "attemptsPerModel", "fixRounds", "rescueRounds", "scopeGrowth", "diffLines"),
      routing: amounts("threshold", "minSamples", "explore"),
      autonomy: map<NonNullable<FactoryExtras["autonomy"]>>({ intake: oneOf("ask", "auto"), lesson: oneOf("ask", "auto"), extend: oneOf("ask", "auto") }),
      skills: map<Skills>({ off: texts, roles: named({ ...texts, minItems: 1 }, "\\S") }),
      paths, providers: named(provider, names),
      models: named(map({ contextTokens: { type: "integer", minimum: 1 }, outputTokens: { type: "integer", minimum: 1 }, pictures: { type: "boolean" }, price: map({ fresh: amount, cached: amount, output: amount }, "fresh", "cached", "output") }), "\\S"),
      manner: text, language: { type: "string", pattern: "^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$" },
      talk: map<TalkExtras>({ between: onOff, names: oneOf("people", "roles"), voices: onOff, model: { type: ["string", "null"], pattern: "\\S" }, usdPerDay: amount, usdForQuin: amount }),
      brand: map<NonNullable<FactoryExtras["brand"]>>({ name: text, logo: { type: "string", pattern: "\\.(svg|png)$" }, accent: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" } }),
      panels: { type: "array", items: map<Panel>({ name: { type: "string", pattern: names }, title: text, ask: oneOf("goals", "tasks", "agents", "changes", "decisions", "spend"), where: named({ type: "string" }, "\\S"), show: oneOf("list", "board", "table", "number", "chart") }, "name", "title", "ask", "show") },
      enforced: map<Enforced>({ keep: { type: "array", items: oneOf(...Object.keys(protections)) }, harnesses: texts, providers: texts, hosts: texts, connectors: texts, sources: texts, images: texts }),
    }),
    repository: map<RepositoryExtras>({ runner: text, branch: text, paths, publishing: oneOf("draft", "approval", "auto") }),
    runner: map<RunnerExtras>({
      checks: named({ type: "array", minItems: 1, items: { type: "string" } }, "\\S"), gate: text,
      services: { type: "array", items: map({ name: text, command: { type: "array", minItems: 1, items: { type: "string" } }, port: { type: ["integer", "null"] }, ready: { type: ["string", "null"] }, readySeconds: { type: "integer" } }, "name", "command") },
      workdir: text, env: { type: "object", additionalProperties: { type: ["string", "number", "boolean"] } }, limits: amounts("pids", "minutes", "diskMb"),
    }),
    worker: map<WorkerExtras>({ names: { type: "array", minItems: 1, items: text }, voices: named(voice, "\\S"), ladder: { type: "array", items: { anyOf: [text, { $ref: "#/$defs/ladder" }] } } }),
    ladder: map<HarnessChoice>({ type: text, model: { type: "string" }, reasoningLevel: { type: ["string", "null"] }, "x-daychain": harness }, "type", "model"),
    harness,
    // readEntry() of extend/ checks it whole and says what is wrong. Here only its place is known.
    connector: { type: "object" },
    stage: map<StageExtras>({ step: oneOf("understand", "agree", "plan", "test", "build", "take_over", "check", "review", "sign", "land", "rescue", "try", "report") }),
    automation: map<AutomationExtras>({ limits: map({ usdPerRun: amount, runsPerDay: { type: "integer", minimum: 0 } }, "usdPerRun", "runsPerDay") }),

    lock: map<Lock>({
      version: { const: 1 }, daychain: { type: "string", pattern: "^\\d+\\.\\d+\\.\\d+$" },
      sources: { type: "array", items: map<LockedSource>({ alias: { type: ["string", "null"] }, source: text, path: { type: "string" }, ref: { type: ["string", "null"] }, commit: { type: ["string", "null"], pattern: "^[0-9a-f]{40}([0-9a-f]{24})?$" }, digest }, "alias", "source", "path", "ref", "commit", "digest") },
      ejected: { type: "array", items: map({ file: text, source: text, from: digest, original: digest }, "file", "source", "from", "original") },
      // Written by addConnector() of extend/, and checked there.
      connectors: { type: "array", items: { type: "object" } },
    }, "version", "daychain", "sources", "ejected"),
    policy: map<Policy>({
      version: { const: 1 },
      required: { anyOf: [{ type: "null" }, map({ source: text, path: { type: "string" }, digests: { type: "array", minItems: 1, items: digest } }, "source", "path", "digests")] },
      ceilings: amounts("dayUsd", "slots", "memoryGb", "vcpus"),
    }, "version", "required", "ceilings"),
    places: map<Places>({ version: { const: 1 }, repositories: { type: "object", additionalProperties: { type: "string", pattern: "^/" } } }, "version", "repositories"),
    models: map<MachineModels>({ version: { const: 1 }, providers: named(provider, names), names: { type: "object", additionalProperties: choice } }, "version", "providers", "names"),
  },
}

type Group = { properties: Record<string, { properties?: Record<string, unknown> }> }
/** For a setting that stands in the wrong place: where it belongs. The first place that knows the name counts. */
const PLACES: ReadonlyMap<string, string> = (() => {
  const { factory, repository, runner, worker } = extras.$defs as unknown as Record<"factory" | "repository" | "runner" | "worker", Group>, found = new Map<string, string>()
  const put = (key: string, place: string): void => { if (!found.has(key)) found.set(key, place) }
  for (const key of Object.keys(factory.properties)) put(key, `in factory.yaml like this: x-daychain: { ${key}: ... }`)
  for (const [group, { properties = {} }] of Object.entries(factory.properties)) if (group !== "brand" && group !== "enforced" && group !== "talk") for (const key of Object.keys(properties)) put(key, `in factory.yaml like this: x-daychain: { ${group}: { ${key}: ... } }`)
  for (const key of Object.keys(repository.properties)) put(key, `in factory.yaml, with the project it is for: repositories: [{ owner: ..., name: ..., x-daychain: { ${key}: ... } }]`)
  for (const key of Object.keys(runner.properties)) put(key, `in the file of the computer, in runners/, like this: x-daychain: { ${key}: ... }`)
  for (const key of Object.keys(worker.properties)) put(key, `in the file of the worker, in workers/, like this: x-daychain: { ${key}: ... }`)
  return found
})()
export const placeOf = (key: string): string | null => PLACES.get(key) ?? null
