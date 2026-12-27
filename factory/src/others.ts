// Automations, webhooks, scorers and benchmarks. Daychain reads them, checks every
// rule of the spec, and shows them. None of them runs yet.

import { cronFault } from "../../engine/src/loop/cron"
import type { ResolvedFactory, Shown } from "./contract"
import { valueDigest } from "./files"
import type { Asker, Found, Import, Library } from "./library"
import type { Fields, Shelf } from "./shelf"
import { check } from "./spec"
import { chainOf } from "./workers"

export type Around = {
  library: Library
  /** Notes that a part of the factory names this worker, and says whether it exists. */
  worker(ref: string, by: Asker): Found | null
  /** Null without a blueprint. */
  stages: ReadonlySet<string> | null
  repository(entry: Fields, by: Asker): void
  scorerModel: string | null
}

/** What a shared part and the files that build on it say together. `by` says who said each thing. */
type Merged = { top: Found; value: Fields; body: string; by: Record<string, Asker> }

function merge(library: Library, kind: "automations" | "scorers", top: Found, exclusive: string[]): Merged | null {
  const chain = chainOf(library, kind, top)
  if (!chain) return null
  let value: Fields = {}, body = ""
  const by: Record<string, Asker> = {}
  for (const { shelf, doc, key } of chain) {
    const { extends: _, ...own } = doc.value
    // One target takes the place of another.
    if (exclusive.some(field => field in own)) value = Object.fromEntries(Object.entries(value).filter(([field]) => !exclusive.includes(field)))
    value = { ...value, ...own }
    for (const field of Object.keys(own)) by[field] = { shelf, file: doc.file, line: doc.line(field), self: key }
    if (doc.body.trim()) body = doc.body.trim()
  }
  if (chain.length > 1) for (const fault of check(`${kind.slice(0, -1)}.schema.json`, value)) top.shelf.problem("error", top.doc.file, top.doc.line(...fault.at), `together with what it builds on, ${fault.at.join(".") || "this file"} ${fault.what}`, "Correct it here.", kind === "scorers" ? "5.7" : "5.4")
  return { top, value, body, by }
}

/** The parts of one kind that the factory has: its own files, and those of imports that nothing builds on. */
export function present(library: Library, kind: "workers" | "runners" | "automations" | "scorers", named: ReadonlySet<string>): Found[] {
  const { tree } = library
  const local = tree.names(kind).flatMap(name => { const doc = tree.doc(kind, name); return doc ? [{ shelf: tree, name, key: name, doc }] : [] })
  const below = new Set(local.flatMap(found => { const chain = "extends" in found.doc.value ? chainOf(library, kind, found) : null; return chain?.slice(0, -1).map(item => item.key) ?? [] }))
  const shared = [...library.imports.values()].flatMap(({ alias, shelf, selected }: Import) => [...selected[kind]].flatMap(name => {
    const key = `@${alias}/${name}`
    if (tree.has(kind, key) || (below.has(key) && !named.has(key))) return []
    const doc = shelf.doc(kind, name)
    return doc ? [{ shelf, name, key, doc }] : []
  }))
  return [...local, ...shared]
}

const asker = (shelf: Shelf, file: string, line: number | null): Asker => ({ shelf, file, line })
const no = (by: Asker, what: string, fix: string, section: string): void => by.shelf.problem("error", by.file, by.line, what, fix, section)

export function readOthers(around: Around): Pick<ResolvedFactory["shown"], "automations" | "webhooks" | "scorers" | "benchmarks"> {
  const { library } = around, { tree } = library
  const shown = (kind: string, name: string, description: string, content: unknown, shelf: Shelf, file: string, more = ""): Shown => {
    shelf.problem("shown", file, null, `the ${kind} "${name}"`, `Daychain reads and checks it, and does not run it yet.${more}`)
    return { name, description, digest: valueDigest(content), origin: shelf.origin(file, 1) }
  }
  const stage = (name: string, by: Asker, section: string): void => {
    if (!around.stages) no(by, `the stage "${name}"`, "A stage can only be named when factory.yaml has a blueprint.", section)
    else if (!around.stages.has(name)) no(by, `the stage "${name}"`, `The blueprint has no such stage. It has: ${[...around.stages].join(", ")}.`, section)
  }
  const runner = (value: Fields, by: Record<string, Asker>): void => { if (value["runner"]) library.find("runners", value["runner"], by["runner"]!) }

  const automations = present(library, "automations", new Set()).flatMap(top => {
    const merged = merge(library, "automations", top, ["worker", "stage"])
    if (!merged) return []
    const { value, by, body } = merged, here = by["triggers"] ?? asker(top.shelf, top.doc.file, null)
    if (value["stage"]) stage(value["stage"], by["stage"]!, "5.4")
    else if (value["worker"]) around.worker(value["worker"], by["worker"]!)
    runner(value, by)
    for (const entry of value["requiredRepos"] ?? []) around.repository(entry, by["requiredRepos"]!)
    const schedules = (value["triggers"] ?? []).flatMap((trigger: Fields) => (trigger["schedule"] ? [trigger["schedule"]] : [])), nameless = schedules.filter((item: Fields) => !item["name"])
    if (nameless.length > 1) no(here, "more than one schedule without a name", "Give each a name, so that they can be told apart.", "5.4")
    const later = schedules.map((item: Fields) => item["cron"].trim() as string).filter((cron: string) => !/^@(annually|yearly|monthly|weekly|daily|midnight|hourly)$/.test(cron) && cronFault(cron, "UTC") !== null)
    if (!body && !value["stage"]) no(asker(top.shelf, top.doc.file, null), `the automation "${top.key}" has no text`, "Write below the header what to do when it starts.", "5.4")
    return [shown("automation", top.key, value["displayName"] ?? "", { value, body }, top.shelf, top.doc.file, ` It stays off until a person switches it on.${later.length ? ` The schedule ${JSON.stringify(later[0])} has to be written in five numbers first.` : ""}`)]
  })

  const webhooks = tree.names("webhooks").flatMap(name => {
    const doc = tree.doc("webhooks", name)
    if (!doc) return []
    const header: string | undefined = doc.value["deliveryIdHeader"]
    if (header && (!/^[!#$%&'*+.^_`|~\w-]+$/.test(header) || CREDENTIALS.test(header))) no(asker(tree, doc.file, doc.line("deliveryIdHeader")), `deliveryIdHeader: ${JSON.stringify(header)}`, "Name the header that numbers the messages, for example X-Delivery-Id. It cannot be one that carries a password or a key.", "5.6")
    return [shown("webhook", name, "", doc.value, tree, doc.file)]
  })

  const names = new Map<string, string>()
  const scorers = present(library, "scorers", new Set()).flatMap(top => {
    const merged = merge(library, "scorers", top, ["workers", "stages", "scopeMode"])
    if (!merged) return []
    const { value, by, body } = merged, here = asker(top.shelf, top.doc.file, top.doc.line("name")), name: string = value["name"]
    if (names.has(name)) no(here, `two scorers are called "${name}"`, `The other one is in ${names.get(name)}. Give this one another name.`, "5.7")
    names.set(name, top.doc.file)
    if (!body) no(asker(top.shelf, top.doc.file, null), `the scorer "${name}" has no text`, "Write below the header how to judge the work.", "5.7")
    for (const ref of value["workers"] ?? []) around.worker(ref, by["workers"]!)
    for (const ref of value["stages"] ?? []) stage(ref, by["stages"]!, "5.7")
    runner(value, by)
    const labels: { value: string; score: number }[] = value["labels"] ?? [], pass: number = value["passingScore"] ?? 0, at = by["labels"] ?? here
    if (new Set(labels.map(label => label.value)).size !== labels.length) no(at, "two labels with the same value", "Every label needs a value of its own.", "5.7")
    if (labels.length && (!labels.some(label => label.score >= pass) || !labels.some(label => label.score < pass))) no(at, "the labels of this scorer", `At least one has to reach the passing score of ${pass}, and at least one has to stay below it.`, "5.7")
        return [shown("scorer", name, value["description"] ?? "", { value, body }, top.shelf, top.doc.file, value["model"] ?? around.scorerModel ? "" : " No model is chosen for it.")]
  })

  const suites = new Map<string, string>()
  const benchmarks = tree.names("suites").flatMap(slug => {
    const doc = tree.doc("suites", slug)
    if (!doc) return []
    const { value, file } = doc, by = (...path: (string | number)[]): Asker => asker(tree, file, doc.line(...path)), name: string = value["name"]
    if (suites.has(name)) no(by("name"), `two benchmarks are called "${name}"`, `The other one is in ${suites.get(name)}. Give this one another name.`, "5.8")
    suites.set(name, file)
    if (value["worker"]) around.worker(value["worker"], by("worker"))
    if (value["stage"]) stage(value["stage"], by("stage"), "5.8")
    if (value["correctnessScorer"]?.runner) library.find("runners", value["correctnessScorer"].runner, by("correctnessScorer", "runner"))
    const listed: string[] = value["tasks"] ?? [], there = tree.names("tasks").filter(task => task.startsWith(`${slug}/`)).map(task => task.slice(slug.length + 1))
    for (const task of listed) if (!there.includes(task)) no(by("tasks"), `the task "${task}"`, `There is no file benchmarks/${slug}/tasks/${task}.yaml.`, "5.8")
    for (const task of there) if (!listed.includes(task)) no(by("tasks"), `the task file "${task}" is not in the list`, "Add it under tasks, or remove the file.", "5.8")
    const variants: Fields[] = value["configurations"] ?? []
    if (new Set(variants.map(item => item["name"])).size !== variants.length) no(by("configurations"), "two configurations with the same name", "Every configuration needs a name of its own.", "5.8")
    variants.forEach((variant, index) => (variant["workers"] ?? []).forEach((item: Fields, place: number) => around.worker(item["worker"], by("configurations", index, "workers", place))))
    const tasks = there.map(task => tree.doc("tasks", `${slug}/${task}`)?.value ?? null)
    return [shown("benchmark", name, value["description"] ?? "", { value, tasks }, tree, file)]
  })
  for (const task of tree.names("tasks")) if (!tree.has("suites", task.split("/")[0]!)) no(asker(tree, tree.path("tasks", task)!, null), `the task "${task}" belongs to no benchmark`, `Add benchmarks/${task.split("/")[0]}/suite.yaml.`, "5.8")
  for (const router of tree.names("routers")) tree.problem("shown", tree.path("routers", router), null, `the router "${router}"`, "The spec does not say what is in a router, so Daychain only counts it. x-daychain: { ladder: [...] } of a worker does this work.", "4")
  return { automations, webhooks, scorers, benchmarks }
}

const CREDENTIALS = /^(authorization|proxy-authorization|cookie|set-cookie|www-authenticate|proxy-authenticate|x-api-key|x-auth-token|x-access-token|x-csrf-token)$/i
