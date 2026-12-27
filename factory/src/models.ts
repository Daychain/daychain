// Which model a worker begins with, from everything that was said about it, and
// where that model comes from. No name of a model is known here.

import type { HarnessChoice, MachineModels, ModelChoice, Provider, SourcedPick } from "./contract"
import type { Fields } from "./shelf"
import type { Said } from "./workers"

/** The names of the spec, and what the engine calls them. */
const HARNESSES: Readonly<Record<string, string>> = { "claude-code": "claude", codex: "codex", pi: "pi" }
/** A choice as the files write it, whole: with an empty effort said as well, so that nothing of a layer below stays in it. */
export const spelled = ({ harness, provider, model, effort }: ModelChoice): HarnessChoice => ({ type: Object.entries(HARNESSES).find(([, own]) => own === harness)?.[0] ?? harness, model, reasoningLevel: effort || null, ...(provider ? { "x-daychain": { provider } } : {}) })
/** For the short form with a provider: the program that can talk to any address. */
const ANY_PROVIDER = "pi"

export type Choice = { /** The short form, `model: name`. */ short: string } | { type: string; model: string; level: string; auth: Fields | null; provider: string | null }

const whole = (harness: Fields): Choice => ({ type: harness["type"], model: harness["model"] ?? "", level: harness["reasoningLevel"] ?? "", auth: harness["auth"] ?? null, provider: harness["x-daychain"]?.provider ?? null })

/** Follows the spec: `model` and `harness` replace each other, `harness` is put together field by field, and another `type` drops the rest. */
export function combine(says: readonly Said<Fields>[]): Choice | null {
  let now: Choice | null = null
  for (const { value, by } of says) {
    if (value["model"]) { now = { short: value["model"] }; continue }
    const next = value["harness"] as Fields
    if (next["type"] && (now === null || "short" in now || now.type !== next["type"])) { now = whole(next); continue }
    if (now === null || "short" in now) {
      by.shelf.problem("error", by.file, by.line, "harness without a type", now ? `Before this, the model was given as "${now.short}", and it is not clear whether that should stay. Write type and model here as well.` : "Write type and model here, for example: harness: { type: claude-code, model: sonnet }.", "5.2")
      return null
    }
    now = {
      ...now,
      ...(typeof next["model"] === "string" ? { model: next["model"] } : {}),
      ...("reasoningLevel" in next ? { level: next["reasoningLevel"] ?? "" } : {}),
      ...("auth" in next ? { auth: next["auth"] } : {}),
      ...(next["x-daychain"]?.provider ? { provider: next["x-daychain"].provider } : {}),
    }
  }
  return now
}

export const ladderChoice = (step: string | HarnessChoice): Choice => (typeof step === "string" ? { short: step } : whole(step))

export type Sources = { /** From files, by name. */ providers: Record<string, Provider>; machine: MachineModels }

/** The pick, or what is wrong and how to put it right. */
export function pickOf(choice: Choice, { providers, machine }: Sources): SourcedPick | { what: string; fix: string } {
  const known = { ...machine.providers, ...providers }
  if ("short" in choice) {
    const name = choice.short, slash = name.indexOf("/"), provider = name.slice(0, slash)
    if (name.startsWith("router:")) return { what: `the model "${name}"`, fix: "The spec does not say what is in a router, so Daychain cannot follow one. Name a model, and stronger ones under x-daychain: { ladder: [...] }." }
    if (slash > 0 && Object.hasOwn(known, provider)) return { harness: ANY_PROVIDER, model: name.slice(slash + 1), effort: "", provider }
    const named = Object.hasOwn(machine.names, name) ? machine.names[name]! : null
    if (named) return pickOf({ type: named.harness, model: named.model, level: named.effort, auth: null, provider: named.provider }, { providers, machine })
    return { what: `where the model "${name}" comes from`, fix: `Nobody has said it. Write the program with it, for example harness: { type: claude-code, model: "${name}" }, or put a provider in front, as in model: my-provider/${name}.${Object.keys(known).length ? ` Providers here: ${Object.keys(known).join(", ")}.` : ""}` }
  }
  const harness = HARNESSES[choice.type] ?? (Object.values(HARNESSES).includes(choice.type) ? choice.type : null)
  if (!harness) return { what: `the program "${choice.type}"`, fix: `Daychain can start ${Object.keys(HARNESSES).join(", ")}. Any other model runs with type: pi and a provider.` }
  if (choice.auth?.["source"] === "secret") return { what: "harness.auth with a secret", fix: "Declare a provider with the name of its key under x-daychain: { providers: ... } and name that provider." }
  if (choice.provider !== null && !Object.hasOwn(known, choice.provider)) return { what: `the provider "${choice.provider}"`, fix: Object.keys(known).length ? `There is: ${Object.keys(known).join(", ")}.` : "Add it under x-daychain: { providers: ... } in factory.yaml." }
  if (!choice.model && choice.provider !== null) return { what: "an empty model", fix: "Only a program with a sign-in of its own can choose one itself. Name a model of this provider." }
  return { harness, model: choice.model, effort: choice.level, provider: choice.provider }
}
