// Puts a worker together from its own file and the shared ones below it.

import type { HarnessChoice, Origin, ResolvedWorker, VoiceExtras } from "./contract"
import { TEXT_BYTES } from "./files"
import type { Asker, Found, Library } from "./library"
import type { Fields } from "./shelf"

/** A value with where it was written. The last one of a list counts. */
export type Said<T> = { value: T; origin: Origin; by: Asker }

/** A text with open places in it. Only texts of shared parts have those: in a tree "{{name}}" is ordinary text. */
export type Template = (string | { slot: string })[]
export const slots = (template: Template): Set<string> => new Set(template.flatMap(part => (typeof part === "string" ? [] : [part.slot])))
export const template = (text: string, shared: boolean): Template =>
  shared ? text.split(/(\{\{\s*[A-Za-z_][\w-]*\s*\}\})/).filter(Boolean).map(part => { const slot = /^\{\{\s*([\w-]+)\s*\}\}$/.exec(part)?.[1]; return slot ? { slot } : part }) : [text]
/** Null when the text would be longer than any text of a factory may be. A few small shared files could otherwise fill the memory. */
export function fill(into: Template, values: ReadonlyMap<string, Template>): Template | null {
  const size = (text: Template): number => text.reduce((sum, part) => sum + (typeof part === "string" ? part.length : part.slot.length + 4), 0)
  const sizes = new Map([...values].map(([slot, text]) => [slot, size(text)])), long = into.reduce((sum, part) => sum + (typeof part === "string" ? part.length : sizes.get(part.slot) ?? 0), 0)
  return long > TEXT_BYTES ? null : into.flatMap(part => (typeof part === "string" ? [part] : (values.get(part.slot) ?? [part])))
}
/** Places that nobody filled go. */
export const written = (from: Template): string => from.map(part => (typeof part === "string" ? part : "")).join("").trim()
/** The place for a project's own words. The spec names it and does not say how it is written. */
const OWN_WORDS = "additional_instructions"

export type Worker = {
  key: string
  /** The shared parts first, its own file last. */
  chain: Found[]
  role: ResolvedWorker["role"]
  description: string
  text: Template
  origins: Origin[]
  /** What the files of the worker say, without `workerDefaults`. */
  says: { model: Said<Fields>[]; runner: Said<string>[]; network: Said<Fields>[]; secrets: Said<string[]>[]; mcpServers: Said<Fields>[]; hooks: Said<Fields[]>[]; names: Said<string[]>[]; voices: Said<Record<string, VoiceExtras>>[]; ladder: Said<(string | HarnessChoice)[]>[]; requiredRepos: Said<Fields[]>[]; spawnableBy: Said<string[]>[] }
}

export function readWorker(library: Library, top: Found): Worker | null {
  const chain = chainOf(library, "workers", top)
  if (!chain) return null
  const worker: Worker = { key: top.key, chain, role: "custom", description: "", text: [], origins: [], says: { model: [], runner: [], network: [], secrets: [], mcpServers: [], hooks: [], names: [], voices: [], ladder: [], requiredRepos: [], spawnableBy: [] } }
  for (const { shelf, doc, key } of chain) {
    const { value, file } = doc, extra: Fields = value["x-daychain"] ?? {}
    const says = <T>(list: Said<T>[], item: T | null | undefined, ...at: string[]): void => { if (item !== undefined && item !== null) list.push({ value: item, origin: shelf.origin(file, doc.line(...at)), by: { shelf, file, line: doc.line(...at), self: key } }) }
    if ("workerRole" in value) worker.role = value["workerRole"] ?? "custom"
    if (typeof value["description"] === "string") worker.description = value["description"]
    if (typeof value["model"] === "string") says(worker.says.model, { model: value["model"] }, "model")
    if (value["harness"]) says(worker.says.model, { harness: value["harness"] }, "harness")
    says(worker.says.runner, value["runner"], "runner")
    says(worker.says.network, value["networkPolicy"], "networkPolicy")
    for (const field of ["secrets", "mcpServers", "hooks", "requiredRepos", "spawnableBy"] as const) says(worker.says[field] as Said<unknown>[], value[field], field)
    for (const field of ["names", "voices", "ladder"] as const) says(worker.says[field] as Said<unknown>[], extra[field], "x-daychain", field)

    // The text: a file without `extends` brings its own, the others fill the places of the one below.
    const words = template(doc.body.trim(), !shelf.tree), ours = doc.body.trim() !== ""
    if (!("extends" in value)) { worker.text = words; if (ours) worker.origins = [shelf.origin(file, doc.bodyLine)]; continue }
    const open = slots(worker.text), values = new Map<string, Template>()
    for (const [name, given] of Object.entries<string | { text: string }>(value["params"] ?? {})) {
      if (open.has(name)) values.set(name, template(typeof given === "string" ? given : given.text, !shelf.tree))
      else shelf.problem("error", file, doc.line("params", name), `params.${name}`, open.size ? `The shared worker has no such place in its text. It has: ${[...open].join(", ")}.` : "The shared worker has no places to fill.", "5.2")
    }
    if (ours && !open.has(OWN_WORDS)) shelf.problem("error", file, doc.bodyLine, "the text of this worker", "The shared worker leaves no place for more instructions, so these words would be lost. Take out `extends` and write the whole text, or take out the text.", "5.2")
    else if (ours) values.set(OWN_WORDS, words)
    if (!values.size) continue
    const whole = fill(worker.text, values)
    if (!whole) { shelf.problem("error", file, doc.line("params"), "the text of this worker is longer than 64 KB with everything filled in", "Make the parts shorter.", "5.2"); return null }
    worker.text = whole
    worker.origins.push(shelf.origin(file, ours ? doc.bodyLine : doc.line("params")))
  }
  return worker
}

/** A part and everything below it, the lowest first. */
export function chainOf(library: Library, kind: "workers" | "runners" | "automations" | "scorers", top: Found): Found[] | null {
  const chain = [top]
  for (;;) {
    const { shelf, doc, key } = chain[0]!, line = doc.line("extends")
    if (!("extends" in doc.value)) return chain
    const below = library.find(kind, doc.value["extends"], { shelf, file: doc.file, line, self: key })
    if (!below) return null
    if (chain.some(item => item.doc === below.doc)) { shelf.problem("error", doc.file, line, "extends goes round in a circle", `${chain.map(item => item.key).reverse().join(", ")} build on each other. One of them has to stand by itself.`, "4.1"); return null }
    chain.unshift(below)
  }
}
