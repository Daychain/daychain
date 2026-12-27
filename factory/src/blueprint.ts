// Fills in shared blueprints, checks the graph against the spec, and says whether
// Daychain can work by it. The graph is never judged by a model here.

import type { Edge, Origin, ResolvedBlueprint, Step } from "./contract"
import type { Asker, Found, Library } from "./library"
import type { Doc, Fields, Shelf } from "./shelf"
import { MOST } from "./settings"
import { chainOf, fill, type Said, slots, template, type Template, written } from "./workers"

type Gate = { name: string; when: string | null; prompt: string; outputs: string; origin: Origin; at: Asker }
type Stage = {
  name: string; label: string; description: string
  /** Null for a wrapper around an imported scope, which has the worker of that scope. */
  worker: Found | null
  step: Step | null
  inputs: string; outputs: string
  prompt: Template
  gates: Map<string, Gate>
  to: Edge[]
  scope: Graph | null
  at: Asker; origin: Origin
  /** Who wrote the prompt. */
  words: Origin
}
export type Graph = { worker: Found | null; start: Edge[]; stages: Map<string, Stage>; at: Asker }
/** The graph, at each level from the lowest what the gates of `agree` and `land` came to, and every place that has a part in it. */
export type Expanded = { graph: Graph; asks: Record<"plan" | "merge", Said<"ask" | "auto">[]>; files: Set<string>; origins: Origin[] }

export const flat = (graph: Graph): Stage[] => [...graph.stages.values()].flatMap(stage => [stage, ...(stage.scope ? flat(stage.scope) : [])])
const edges = (to: string | Fields[]): Edge[] => (typeof to === "string" ? [{ stage: to, when: null }] : to.map(edge => ({ stage: edge["stage"], when: edge["when"] })))
export const gated = (graph: Graph, step: Step, wayWhen: string | null): Gate | null => {
  const stage = flat(graph).find(stage => stage.step === step)
  // The box's own gate on land is one of the engine's fixed rules, as long as it says the same.
  return [...(stage?.gates.values() ?? [])].find(gate => !(step === "land" && gate.name === FIXED.land && gate.when === wayWhen)) ?? null
}
/** Gates that the engine keeps by itself. */
export const FIXED = { land: "yours_to_decide", report: "go_live" } as const

export function expand(library: Library, value: Fields, doc: Doc, shelf: Shelf, path: (string | number)[], wayWhen: string | null, above: Doc[] = [], count = { stages: 0 }): Expanded | null {
  const at = (...more: (string | number)[]): Asker => ({ shelf, file: doc.file, line: doc.line(...path, ...more) })
  const origin = (...more: (string | number)[]): Origin => shelf.origin(doc.file, doc.line(...path, ...more))
  const wrong = (more: (string | number)[], what: string, fix: string): void => shelf.problem("error", doc.file, doc.line(...path, ...more), what, fix, "5.3")
  const worker = (name: string, ...more: (string | number)[]): Found | null => library.find("workers", name, at(...more))
  const files = new Set<string>(), nested: Origin[] = []

  if ("extends" in value) {
    const found = library.find("blueprints", value["extends"], at("extends"))
    if (!found) return null
    if (above.includes(found.doc)) { wrong(["extends"], "extends goes round in a circle", "One of these blueprints has to have stages of its own."); return null }
    const below = expand(library, found.doc.value, found.doc, found.shelf, [], wayWhen, [...above, found.doc], count)
    if (!below) return null
    for (const field of ["params", "staffing", "workers", "gateOverrides"]) for (const name of Object.keys(value[field] ?? {})) below.origins.push(origin(field, name))
    const { graph } = below, stages = new Map(flat(graph).map(stage => [stage.name, stage]))
    const stage = (field: string, name: string): Stage | null => {
      const known = stages.get(name)
      if (!known) wrong([field, name], `${field}.${name}`, `The shared blueprint has no such stage. It has: ${[...stages.keys()].join(", ")}.`)
      return known ?? null
    }
    for (const [name, given] of Object.entries<Fields>(value["params"] ?? {})) {
      const target = stage("params", name)
      if (!target) continue
      const open = slots(target.prompt), values = new Map<string, Template>()
      for (const [param, text] of Object.entries<string | { text: string }>(given)) {
        if (open.has(param)) values.set(param, template(typeof text === "string" ? text : text.text, !shelf.tree))
        else wrong(["params", name, param], `params.${name}.${param}`, open.size ? `The prompt has no such place. It has: ${[...open].join(", ")}.` : "The prompt of that stage has no places to fill.")
      }
      if (!values.size) continue
      const whole = fill(target.prompt, values)
      if (!whole) { wrong(["params", name], `params.${name}`, "With these filled in, the prompt has more than 64 KB. Make them shorter."); continue }
      target.prompt = whole
      target.words = origin("params", name)
    }
    for (const [name, ref] of Object.entries<string>(value["staffing"] ?? {})) {
      const who = worker(ref, "staffing", name)
      if (name === "foreman") { graph.worker = who; continue }
      const target = stage("staffing", name)
      if (target && who) { target.worker = who; target.origin = origin("staffing", name) }
    }
    for (const [name, ref] of Object.entries<string>(value["workers"] ?? {})) {
      const who = worker(ref, "workers", name)
      if (!who) continue
      const all = [graph as { worker: Found | null }, ...stages.values(), ...[...stages.values()].flatMap(item => (item.scope ? [item.scope] : []))]
      const places = all.filter(item => item.worker?.key.startsWith("@") && item.worker.key.endsWith(`/${name}`))
      if (!places.length) { wrong(["workers", name], `workers.${name}`, "The shared blueprint gives no stage to a shared worker of that name."); continue }
      const chain = chainOf(library, "workers", who)
      if (!chain) continue
      if (!chain.some(item => item.key === places[0]!.worker!.key)) { wrong(["workers", name], `workers.${name}: ${ref}`, `A replacement has to build on the worker it replaces. Write extends: ${places[0]!.worker!.key.slice(1)} in it, or give single stages to it with staffing.`); continue }
      for (const item of places) item.worker = who
    }
    for (const [name, gates] of Object.entries<Record<string, Fields | null>>(value["gateOverrides"] ?? {})) {
      const target = stage("gateOverrides", name)
      if (target) for (const [gate, patch] of Object.entries(gates)) {
        const known = target.gates.get(gate), here = ["gateOverrides", name, gate]
        if (patch === null) { if (!target.gates.delete(gate)) wrong(here, `gateOverrides.${name}.${gate}`, `That stage has no such gate to remove. It has: ${[...target.gates.keys()].join(", ") || "none"}.`); continue }
        if (!known && !(patch["prompt"] && patch["outputs"])) { wrong(here, `gateOverrides.${name}.${gate}`, "A new gate needs both prompt and outputs."); continue }
        target.gates.set(gate, { name: gate, when: "when" in patch ? patch["when"].trim() || null : known?.when ?? null, prompt: patch["prompt"] ?? known!.prompt, outputs: patch["outputs"] ?? known!.outputs, origin: origin(...here), at: at(...here) })
      }
    }
    // What this level makes of the two gates that the engine knows, for the owner to see who changed it.
    for (const [key, step] of [["plan", "agree"], ["merge", "land"]] as const) {
      const gate = gated(graph, step, wayWhen), stageName = flat(graph).find(item => item.step === step)?.name
      if (stageName && value["gateOverrides"]?.[stageName]) below.asks[key].push({ value: gate ? "ask" : "auto", origin: origin("gateOverrides", stageName), by: at("gateOverrides", stageName) })
    }
    graph.at = at("extends")
    return below
  }

  function scope(from: Fields, inside: (string | number)[]): Graph {
    const stages = new Map<string, Stage>()
    for (const [name, item] of Object.entries<Fields>(from["stages"])) {
      const here = [...inside, "stages", name], file = typeof item["prompt"] === "object" ? item["prompt"]["file"].trim().replace(/^(\.\/)+/, "") : null
      if (++count.stages > MOST) { if (count.stages === MOST + 1) wrong(here, `more than ${MOST} steps`, "This blueprint, or one that it takes over, has far too many. Take over fewer parts."); break }
      const stage: Stage = {
        name, label: item["displayName"] ?? name, description: item["description"] ?? "", worker: null, step: item["x-daychain"]?.step ?? null,
        inputs: item["inputs"] ?? "", outputs: item["outputs"] ?? "", prompt: [], gates: new Map(), to: edges(item["to"]), scope: null, at: at(...here), origin: origin(...here),
        words: file === null ? origin(...here, "prompt") : shelf.origin(file, 1),
      }
      for (const [gate, { when, prompt, outputs }] of Object.entries<Fields>(item["gates"] ?? {})) stage.gates.set(gate, { name: gate, when: when ?? null, prompt, outputs, origin: origin(...here, "gates", gate), at: at(...here, "gates", gate) })
      if ("extends" in item) {
        const part = expand(library, item, doc, shelf, [...path, ...here], wayWhen, above, count)
        stage.scope = part?.graph ?? null
        nested.push(...(part?.origins ?? []))
      }
      else {
        stage.worker = worker(item["worker"], ...here, "worker")
        if ("stages" in item) stage.scope = scope(item, here)
        else stage.prompt = template(file === null ? item["prompt"] : fromFile(file, [...here, "prompt"]), !shelf.tree)
      }
      stages.set(name, stage)
    }
    return { worker: worker(from["worker"], ...inside, "worker"), start: edges(from["start"]["to"]), stages, at: at(...inside) }
  }
  function fromFile(file: string, here: (string | number)[]): string {
    const text = shelf.text(file)
    files.add(file)
    if (text === null && !shelf.files.has(file)) wrong(here, `the prompt file ${JSON.stringify(file)}`, "There is no such file in this folder. The path begins at the folder with factory.yaml, for example stages/review.md.")
    return text ?? ""
  }

  const graph = scope(value, []), asks: Expanded["asks"] = { plan: [], merge: [] }
  for (const [key, step] of [["plan", "agree"], ["merge", "land"]] as const) {
    const stage = flat(graph).find(item => item.step === step), gate = gated(graph, step, wayWhen)
    if (stage) asks[key].push({ value: gate ? "ask" : "auto", origin: gate?.origin ?? stage.origin, by: stage.at })
  }
  return { graph, asks, files, origins: [origin(), ...nested] }
}

/** The rules of section 5.3 that need the whole graph. */
export function checkGraph(graph: Graph, foreman: string | null): void {
  const wrong = (at: Asker, what: string, fix: string): void => at.shelf.problem("error", at.file, at.line, what, fix, "5.3")
  if (graph.worker && foreman !== null && graph.worker.key !== foreman) wrong(graph.at, `the blueprint is led by "${graph.worker.key}"`, `It has to be led by the foreman, "${foreman}".`)
  const seen = new Map<string, Stage>()
  for (const stage of flat(graph)) {
    if (seen.has(stage.name)) wrong(stage.at, `the stage "${stage.name}"`, "Another stage has this name already, perhaps in an imported part. Every stage needs a name of its own.")
    seen.set(stage.name, stage)
  }
  const walk = (scope: Graph, leaders: string[], name: string): void => {
    const go = (to: Edge[]): string[] => to.map(edge => edge.stage)
    for (const target of go(scope.start)) if (!scope.stages.has(target)) wrong(scope.at, `${name} begins with "${target}"`, target === "end" ? "Work has to begin with a stage and not with the end." : `There is no such stage here. There is: ${[...scope.stages.keys()].join(", ")}.`)
    for (const stage of scope.stages.values()) for (const target of go(stage.to)) if (target !== "end" && !scope.stages.has(target)) wrong(stage.at, `the stage "${stage.name}" leads to "${target}"`, `There is no such stage in the same part. There is: ${[...scope.stages.keys()].join(", ")}, end.`)
    const reached = new Set(go(scope.start))
    for (const target of reached) for (const next of go(scope.stages.get(target)?.to ?? [])) reached.add(next)
    if (!reached.has("end")) wrong(scope.at, `${name} never ends`, 'Let at least one stage that work can reach lead to "end".')
    for (const stage of scope.stages.values()) {
      if (!stage.scope) { if (leaders.length > 1 && stage.worker?.key === leaders[0]) wrong(stage.at, `the foreman in "${stage.name}"`, "The foreman leads the whole blueprint and cannot work inside a nested part."); continue }
      const leader = (stage.scope.worker ?? stage.worker)?.key
      if (leader !== undefined && leaders.includes(leader)) wrong(stage.at, `"${leader}" leads "${stage.name}" and the part around it`, "A worker cannot contain itself. Give one of the two to somebody else.")
      walk(stage.scope, [...leaders, leader ?? ""], `the part "${stage.name}"`)
    }
  }
  walk(graph, [graph.worker?.key ?? ""], "the blueprint")
}

const OPTIONAL = new Set<Step>(["understand", "take_over", "report"])

/**
 * Whether the engine works the way this graph says. It has one set of steps and
 * decides on facts, so it would not notice another step or another condition.
 * Half following a blueprint would be worse than not starting it.
 */
export function checkRuns(graph: Graph, way: Graph): void {
  const no = (at: Asker, what: string, fix: string): void => at.shelf.problem("refused", at.file, at.line, what, fix, "5.3")
  const wayOut = "Daychain draws this blueprint and cannot work by it yet. To start now, use blueprint: { extends: daychain/way } and change who does what with staffing."
  const reached = new Map<string, Stage>(), queue = graph.start.map(edge => edge.stage)
  for (const name of queue) { const stage = graph.stages.get(name); if (stage && !reached.has(name)) { reached.set(name, stage); queue.push(...stage.to.map(edge => edge.stage)) } }
  const nested = [...reached.values()].find(stage => stage.scope)
  if (nested) return no(nested.at, `the nested part "${nested.name}"`, wayOut)
  const unmarked = [...reached.values()].filter(stage => stage.step === null)
  if (unmarked.length) return no(graph.at, `steps of its own: ${unmarked.map(stage => stage.name).join(", ")}`, wayOut)
  const byStep = new Map<Step, Stage>()
  for (const stage of reached.values()) {
    if (byStep.has(stage.step!)) no(stage.at, `the step "${stage.step}" twice`, `"${byStep.get(stage.step!)!.name}" and "${stage.name}" are the same step of Daychain. Keep one of them.`)
    byStep.set(stage.step!, stage)
  }
  const ways = flat(way), missing = ways.filter(stage => !byStep.has(stage.step!) && !OPTIONAL.has(stage.step!))
  if (missing.length) no(graph.at, `a blueprint without ${missing.map(stage => stage.step).join(", ")}`, wayOut)
  const stepOf = (scope: Graph, name: string): string => (name === "end" ? "end" : scope.stages.get(name)?.step ?? "")
  const moves = (scope: Graph, from: string, to: Edge[]): string[] => to.map(edge => `${from} > ${stepOf(scope, edge.stage)}: ${edge.when ?? ""}`)
  const known = new Set([...moves(way, "start", way.start), ...ways.flatMap(stage => moves(way, stage.step!, stage.to))])
  const own = [{ at: graph.at, name: "start", to: graph.start }, ...[...reached.values()].map(stage => ({ at: stage.at, name: stage.step!, to: stage.to }))]
  const present = new Set(own.flatMap(({ name, to }) => moves(graph, name, to)))
  for (const { at, name, to } of own) for (const edge of to) if (!known.has(moves(graph, name, [edge])[0]!)) no(at, `the way from "${name}" to "${edge.stage}"${edge.when ? ` when ${JSON.stringify(edge.when)}` : ""}`, "Daychain's engine decides this by facts and in its own words, so it would not notice another condition. Keep the transitions as they are in daychain/way.")
  const left = [...known].filter(move => !present.has(move) && move.split(/ > |: /).slice(0, 2).every(step => step === "start" || step === "end" || byStep.has(step as Step)))
  if (left.length) graph.at.shelf.problem("shown", graph.at.file, graph.at.line, `${left.length === 1 ? "a transition" : `${left.length} transitions`} of Daychain that this blueprint leaves out`, `The engine still takes ${left.length === 1 ? "it" : "them"} when the facts say so: ${left.map(move => move.split(": ")[0]).join(", ")}.`, "5.3")
  for (const [step, name] of Object.entries(FIXED)) {
    const stage = byStep.get(step as Step)
    if (stage && !stage.gates.has(name)) graph.at.shelf.problem("shown", graph.at.file, graph.at.line, `"${stage.name}" without the gate "${name}"`, "Daychain asks a person here anyway. The law, promises, a weaker protection and going live are never decided without one.", "5.3")
  }
  for (const [step, stage] of byStep) for (const gate of stage.gates.values()) {
    const fixed = step === "report" && gate.name === FIXED.report && gate.when === (ways.find(item => item.step === "report")!.gates.get(FIXED.report)?.when ?? null)
    if (step !== "agree" && step !== "land" && !fixed) no(gate.at, `the gate "${gate.name}" on "${stage.name}"`, 'The engine asks a person at "agree" and at "land", and always before something goes live. A gate anywhere else would be passed without asking. Move it to one of those two.')
  }
}

export function resolved(graph: Graph, from: Origin | null): ResolvedBlueprint {
  const draw = (scope: Graph, within: string[]): ResolvedBlueprint["stages"] => [...scope.stages.values()].flatMap(stage => [
    { name: stage.name, label: stage.label, within, worker: (stage.worker ?? stage.scope?.worker)?.key ?? "", step: stage.step, inputs: stage.inputs, outputs: stage.outputs, prompt: written(stage.prompt), gates: [...stage.gates.values()].map(({ at: _, ...gate }) => gate), to: stage.to },
    ...(stage.scope ? draw(stage.scope, [...within, stage.name]) : []),
  ])
  return { from, stages: draw(graph, []), start: graph.start }
}
