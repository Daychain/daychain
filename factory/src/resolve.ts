// Puts a factory together from files that were read once. It reads nothing else,
// writes nothing and calls nobody, so the same files always give the same factory.

import { collision } from "../../engine/src/git/names"
import { parseProfile, ProfileError } from "../../engine/src/core/profile"
import { choiceFaults } from "../../engine/src/judges"
import { oneLine } from "../../engine/src/text"
import { type About, aboutOf, later } from "./about"
import { box, version } from "./box"
import { checkGraph, checkRuns, expand, type Expanded, flat, gated, type Graph, resolved, FIXED } from "./blueprint"
import type { Choice, Enforced, JudgeRole, Lock, LockedSource, MachineModels, Origin, Paths, Places, Policy, Problem, Profile, ProtectionKey, Provider, Publishing, ResolvedFactory, ResolvedProject, ResolvedWorker, Role, Seat, Setting, SourcedPick, Step, Value } from "./contract"
import { canonical, type Files, plain, same, valueDigest } from "./files"
import { readLogo } from "./logo"
import { type Guarded, protections, strictest, weaker } from "./guard"
import { type Entry, Ledger } from "./ledger"
import type { ConnectorEntry } from "../../extend/contract"
import { readServers } from "../../extend/src/connect/servers"
import { type Asker, type Found, hostOf, isBox, Library, readLock, refOf } from "./library"
import { type Choice as Choosing, combine, ladderChoice, pickOf } from "./models"
import { present, readOthers } from "./others"
import { requestsIn } from "./requests"
import { JUDGES } from "./roles"
import { readRunner, recipeOf, type Runner } from "./runners"
import { talkOf, voicesOf } from "./talk"
import { type AllPaths, type Block, blocksOf, enforcedBy, joinPaths, lay, pathsOf, program } from "./settings"
import { type Fields, type Kind, LOCK, type ReadSkill, Shelf, type SkillFolder } from "./shelf"
import { readWorker, type Said, template, type Worker, written } from "./workers"

/** What this machine adds. None of it comes from a repository. */
export type Machine = {
  /** Null when there is none. "broken" when it cannot be read. */
  policy: Policy | null | "broken"
  models: MachineModels
  places: Places
  choices: Choice[]
  copy(entry: LockedSource): Files | null
}
/** Where the tree is. */
export type Site = {
  kind: "inside" | "separate"
  /** Folder of the repository the tree is in. */
  root: string
  /** Address of that repository, for example "github.com:acme/todo". Null when it has none. */
  address: string | null
}

export type Draft = {
  factory: ResolvedFactory | null
  settings: (Omit<Setting, "waits"> & { about: About[] })[]
  guarded: Guarded[]
  /** What the files alone say about the values that a machine can change. */
  base: Base | null
  problems: Problem[]
  library: Library | null
  lock: Lock | null
}
/** The values before the owner's choices and the ceilings of this machine. */
export type Base = {
  dayUsd: number; extendUsd: number; extend: "ask" | "auto"; slots: number; engines: number; autonomy: Profile["autonomy"]; computers: { memoryMb: number; cpus: number }[]
  /** What an organization does not let the owner set lower either. */
  rules: { key: ProtectionKey; value: Value }[]
}

const ROLE_STEPS: Record<Role, Step> = { explorer: "understand", orchestrator: "agree", planner: "plan", tester: "test", coder: "build", senior: "take_over", reviewer: "review", signer: "sign", rescuer: "rescue", user_tester: "try" }
const ROLES = Object.keys(ROLE_STEPS) as Role[]
/** Names of the workers of the box that do a step when nobody else is named for it. */
const BOX_WORKER = (role: Role): string => (role === "orchestrator" ? "foreman" : role)
/** Who gets the words and skills of the factory. The engine tries the product with words of its own, and has nobody who explores. */
const TOLD = ROLES.filter(role => role !== "user_tester" && role !== "explorer")
/** What a judge reads of the description of a skill. It is part of what was agreed to, so it does not become longer with a new version. */
const JUDGE_READS = 300
/** Those who write in a computer share the one of their repository. */
const IN_COMPUTER: Role[] = ["tester", "coder", "senior", "user_tester"]
const NO_HOOKS = "Daychain runs no hooks, and the spec does not allow leaving them out in silence. Remove them. The engine blocks commands and paths itself: see x-daychain: { paths: { locked: [...] } }."

export function resolveFiles(files: Files, site: Site, machine: Machine): Draft {
  const problems: Problem[] = [], seen = new Set<string>()
  // Several projects can meet the same fault. It is said once.
  const report = (problem: Problem): void => { const key = canonical(problem); if (!seen.has(key)) { seen.add(key); problems.push(problem) } }
  const tree = new Shelf(files, { layer: "factory", alias: null, from: "", digest: null }, report), nothing: Draft = { factory: null, settings: [], guarded: [], base: null, problems, library: null, lock: null }
  const say = (level: Problem["level"], origin: Origin | null, what: string, fix: string, spec: string | null = null): void => report({ level, file: origin?.file ?? null, line: origin?.line ?? null, what: origin?.alias ? `${what} (in the import "${origin.alias}")` : what, fix, spec })

  const clash = collision(files.keys())
  if (clash) report({ level: "error", file: null, line: null, what: clash, fix: "Rename one of them.", spec: "2" })
  if (!files.has("factory.yaml")) { report({ level: "error", file: "factory.yaml", line: null, what: "there is no factory here", fix: "Run daychain init to make one.", spec: "2" }); return nothing }
  const main = tree.doc("factory", "factory")
  if (!main) return nothing
  for (const kind of ["imports", "workers", "runners", "automations", "scorers", "webhooks", "suites", "tasks", "routers"] as Kind[]) for (const name of tree.names(kind)) tree.doc(kind, name)
  for (const skill of tree.skills) tree.skill(skill)

  const { value } = main, here = (...path: (string | number)[]): Asker => ({ shelf: tree, file: main.file, line: main.line(...path) }), origin = (...path: (string | number)[]): Origin => tree.origin(main.file, main.line(...path))
  const forges: string[] = value["codeForges"] ?? [], lock = readLock(tree), library = new Library(tree, lock, forges, machine.copy)
  // Without its shared parts everything else would look wrong as well.
  if (library.missing.length) return { ...nothing, library, lock }
  const blocks = blocksOf(library, value["extends"], { shelf: tree, doc: main })
  const { ledger, defaults } = lay([...blocks, { shelf: tree, doc: main }])
  const Daychain = program.origin(null)

  // ── Projects ───────────────────────────────────────────────────────────────

  type Repository = { id: string; address: string; entry: Fields; index: number }
  const repositories: Repository[] = (value["repositories"] as Fields[]).map((entry, index) => {
    const forge: string | undefined = entry["codeForge"] ?? (forges.length === 1 ? forges[0] : undefined), name = `${entry["owner"]}/${entry["name"]}`
    if (forges.length > 1 && !entry["codeForge"]) say("error", origin("repositories", index), `the repository ${name} does not say where it is`, `This factory uses ${forges.join(" and ")}. Add codeForge.`, "5.1")
    if (forges.length && entry["codeForge"] && !forges.includes(entry["codeForge"])) say("error", origin("repositories", index, "codeForge"), `codeForge: ${entry["codeForge"]}`, `Add it under codeForges, or use one of: ${forges.join(", ")}.`, "5.1")
    return { id: forges.length > 1 ? `${forge}:${name}` : name, address: `${hostOf(forge ?? "github")}:${name}`, entry, index }
  })
  for (const { id, index } of repositories) if (repositories.findIndex(item => item.id === id) < index) say("error", origin("repositories", index), `the repository ${id} twice`, "Take one of them out.", "5.1")
  const attached = ({ owner, name, codeForge }: Fields, by: Asker): void => {
    const hits = repositories.filter(item => item.entry["owner"] === owner && item.entry["name"] === name && (!codeForge || (item.entry["codeForge"] ?? forges[0] ?? codeForge) === codeForge))
    if (hits.length !== 1) by.shelf.problem("error", by.file, by.line, `the repository ${owner}/${name}`, hits.length ? "It is on more than one code forge. Add codeForge." : `It is not among the repositories in factory.yaml: ${repositories.map(item => item.id).join(", ") || "none"}.`, "5.1")
  }
  const holds = (item: Repository): boolean => site.kind === "separate" && (machine.places.repositories[item.id] === site.root || (site.address !== null && item.address.toLowerCase() === site.address.toLowerCase()))
  const active = repositories.filter(item => !holds(item))
  for (const item of repositories.filter(holds)) say("shown", origin("repositories", item.index), `the repository ${item.id} holds this factory`, "No work starts in it, because agents must not write in their own factory.", "5.1")
  if (!repositories.length) say("refused", origin("repositories"), "no repositories", "There is nothing to work on. Add the project: repositories: [{ owner: ..., name: ... }].", "5.1")
  else if (!active.length) say("refused", origin("repositories"), "the only repository is the one that holds this factory", "Move the factory into the folder .daychain of that project. Agents cannot write there.", "5.1")
  if (site.kind === "inside") {
    if (active.length > 1) say("refused", origin("repositories"), `${active.length} repositories in a factory inside a project`, "In .daychain/ there is one: the project itself. A factory for several gets a repository of its own.", "5.1")
    else if (active[0] && site.address && active[0].address.toLowerCase() !== site.address.toLowerCase()) say("warning", origin("repositories", 0), `this project is ${site.address}, and factory.yaml says ${active[0].address}`, "That is right for a copy of another project. Otherwise correct it.", "5.1")
  }

  // ── Workers and steps ──────────────────────────────────────────────────────

  const workers = new Map<string, Worker>(), named = new Set<string>()
  const worker = (found: Found | null): Worker | null => {
    if (!found) return null
    const known = workers.get(found.key) ?? readWorker(library, found)
    if (known) workers.set(found.key, known)
    return known
  }
  const boxImport = [...library.imports.values()].find(item => isBox(item.entry)), boxShelf = boxImport?.shelf ?? program
  /** Written by Daychain and by nobody else. */
  const ofDaychain = (at: Origin): boolean => at.layer === "daychain" || (at.layer === "import" && at.alias === boxImport?.alias)
  const inBox = (kind: "workers" | "blueprints", name: string): Found => library.find(kind, name, { shelf: boxShelf, file: "", line: null }) as Found
  const wayFound = inBox("blueprints", "way"), wayWhen: string | null = wayFound.doc.value["stages"].land.gates[FIXED.land].when
  const way = expand(library, wayFound.doc.value, wayFound.doc, wayFound.shelf, [], wayWhen)!

  let own: Expanded | null = null
  const prompts = new Set<string>()
  if (value["blueprint"]) {
    own = expand(library, value["blueprint"], main, tree, ["blueprint"], wayWhen)
    for (const file of own?.files ?? []) prompts.add(file)
  }
  const plan = own ?? (value["blueprint"] ? null : way), graph: Graph | null = plan?.graph ?? null
  if (own) for (const item of [own.graph as { worker: Found | null }, ...flat(own.graph), ...flat(own.graph).flatMap(stage => (stage.scope ? [stage.scope] : []))]) if (item.worker) { named.add(item.worker.key); worker(item.worker) }
  const stages = own ? new Set(flat(own.graph).map(stage => stage.name)) : null
  const others = readOthers({
    library, stages, repository: attached, scorerModel: ledger.value<Fields>("scorerDefaults")?.["model"] ?? null,
    worker: (ref, by) => { const found = library.find("workers", ref, by); if (found) { named.add(found.key); worker(found) } return found },
  })
  for (const found of present(library, "workers", named)) worker(found)
  if (!own) for (const role of ROLES) if (!library.imports.size) break; else worker(inBox("workers", BOX_WORKER(role)))

  const foremen = [...workers.values()].filter(item => item.role === "foreman")
  const top = (item: Worker): Asker => { const last = item.chain.at(-1)!; return { shelf: last.shelf, file: last.doc.file, line: null } }
  if (!workers.size) say("error", null, "this factory has no workers", `Take over those of Daychain with daychain import:add daychain daychain/daychain@${box.ref} --path ${box.path} --bundle standard, or make one with daychain make:worker.`, "5.2")
  else if (!foremen.length) say("error", null, "no worker is the foreman", "One worker leads the others. Write workerRole: foreman in its file.", "5.2")
  else if (foremen.length > 1) say("error", top(foremen[1]!).shelf.origin(top(foremen[1]!).file, null), `${foremen.length} foremen: ${foremen.map(item => item.key).join(", ")}`, "There can be one. Exclude the shared one in its import, or change it in its own place instead of beside it: workers/@<alias>/<name>/worker.md.", "5.2")
  if (own) checkGraph(own.graph, foremen.length === 1 ? foremen[0]!.key : null)
  const locals = [...workers.values()].filter(item => !item.key.startsWith("@"))
  if (own) checkRuns(own.graph, way.graph)
  else if (!value["blueprint"] && locals.length) say("refused", top(locals[0]!).shelf.origin(top(locals[0]!).file, null), `workers without a place in the work: ${locals.map(item => item.key).join(", ")}`, `This factory has no blueprint, so Daychain's own team would do the work and leave them out. Write in factory.yaml, for example: blueprint: { extends: daychain/way, staffing: { build: ${locals[0]!.key} } }.`, "5.2")
  for (const item of workers.values()) {
    const { spawnableBy, requiredRepos, hooks } = item.says, may = spawnableBy.at(-1)
    if (may && own) may.by.shelf.problem("error", may.by.file, may.by.line, "spawnableBy together with a blueprint", "Take it out. The blueprint says who works for whom.", "5.2")
    else for (const name of may?.value ?? []) if (!workers.has(name)) may!.by.shelf.problem("error", may!.by.file, may!.by.line, `spawnableBy: ${name}`, "There is no such worker.", "5.2")
    if (requiredRepos.length) for (const entry of requiredRepos.at(-1)!.value) attached(entry, requiredRepos.at(-1)!.by)
    for (const hook of hooks.at(-1)?.value ?? []) if (hook["repository"]) attached(hook["repository"], hooks.at(-1)!.by)
  }

  const stageOf = (step: Step) => (graph ? flat(graph).find(stage => stage.step === step) : undefined)
  const crewOf = {} as Record<Role, Worker | null>
  for (const role of ROLES) crewOf[role] = worker(stageOf(ROLE_STEPS[role])?.worker ?? inBox("workers", BOX_WORKER(role)))
  const roles = ROLES.filter(role => crewOf[role] !== null && (role !== "senior" || stageOf("take_over")))
  const used = new Set(roles.map(role => crewOf[role]!))
  for (const step of ["check", "land", "report"] as const) {
    const stage = stageOf(step)
    if (stage?.worker && stage.worker.key !== crewOf.orchestrator?.key && own) say("shown", stage.origin, `"${stage.worker.key}" at the step "${stage.name}"`, step === "report" ? "The one who agrees on the goal also reports on it, so this worker is not used here." : "The engine does this step itself. No model is asked, so this worker is not used here.", "5.3")
  }
  if (own) for (const item of workers.values()) if (!used.has(item) && !named.has(item.key) && !item.key.startsWith("@")) top(item).shelf.problem("shown", top(item).file, null, `nobody uses the worker "${item.key}"`, "Give it a step with staffing in the blueprint, or remove it.", "5.2")

  // Colleagues are told apart by their first names.
  const people = new Map<string, Worker>()
  for (const item of used) for (const name of item.says.names.at(-1)?.value ?? []) {
    const other = people.get(name), said = item.says.names.at(-1)!
    if (other && other !== item) said.by.shelf.problem("error", said.by.file, said.by.line, `the name ${JSON.stringify(name)} is given twice`, `Somebody in "${other.key}" has it already. Give one of the two another name.`)
    people.set(name, item)
  }
  const voices = new Map([...workers.values()].map(item => [item, voicesOf(item, (path, own) => { if (own) prompts.add(path) })]))

  // ── Models ─────────────────────────────────────────────────────────────────

  const declared = Object.fromEntries(ledger.under("providers.").map(name => [name, ledger.value<Provider>(`providers.${name}`)!])), sources = { providers: declared, machine: machine.models }
  const common = ledger.value<Fields>("workerDefaults") ?? {}
  const byDefault = <T>(key: string): Said<T>[] => (defaults && common[key] !== undefined && common[key] !== null ? [{ value: common[key], origin: { ...ledger.last("workerDefaults")!.origin, line: defaults.doc.line("workerDefaults" in defaults.doc.value ? "workerDefaults" : "agentDefaults", key) }, by: { shelf: defaults.shelf, file: defaults.doc.file, line: defaults.doc.line("workerDefaults" in defaults.doc.value ? "workerDefaults" : "agentDefaults", key) } }] : [])
  const model = [...byDefault<string>("model").map(said => ({ ...said, value: { model: said.value } as Fields })), ...byDefault<Fields>("harness").map(said => ({ ...said, value: { harness: said.value } as Fields }))]
  const picks = new Map<Worker, SourcedPick[]>(), modelOrigin = new Map<Worker, Origin>()
  for (const item of workers.values()) {
    const says = [...model, ...item.says.model], first = combine(says), from = says.at(-1)
    if (from) modelOrigin.set(item, from.origin)
    const read = (choice: Choosing, by: Asker): SourcedPick[] => {
      const pick = pickOf(choice, sources)
      if (!("what" in pick)) return [pick]
      // Only a worker that has a part in the work can hold it up.
      if (used.has(item)) by.shelf.problem("refused", by.file, by.line, by.self ? `${pick.what} (worker "${item.key}")` : pick.what, pick.fix, "4")
      return []
    }
    const ladder = item.says.ladder.at(-1)
    picks.set(item, [...(first ? read(first, from!.by) : []), ...(ladder?.value ?? []).flatMap(step => read(ladderChoice(step), ladder!.by))])
    if (!says.length && used.has(item)) say("error", tree.origin(main.file, null), `the worker "${item.key}" has no model`, "Write one model for everybody under workerDefaults in factory.yaml, or one in the file of this worker.", "4")
    const hooks = item.says.hooks.at(-1)
    if (hooks?.value.length && used.has(item)) say("refused", hooks.origin, `hooks for the worker "${item.key}"`, NO_HOOKS, "5.2")
  }
  for (const { value: hooks, origin } of [ledger.last("hooks"), byDefault<Fields[]>("hooks")[0]].filter(item => item !== undefined && item !== null)) if ((hooks as Fields[]).length) say("refused", origin, "hooks", NO_HOOKS, "5.1")
  const picksOf = (role: Role): SourcedPick[] => (crewOf[role] ? picks.get(crewOf[role]!)! : []), inUse = roles.flatMap(picksOf)

  const talk = talkOf(ledger, sources, inUse, say)

  // Each project's paths: those of the factory, with its own. Whether any of them is sensitive decides whether a signer is needed.
  const pathsIn = new Map(active.map(({ id, entry, index }) => {
    const paths = new Ledger(), own: Paths | undefined = entry["x-daychain"]?.paths, at = (list: string): Origin => origin("repositories", index, "x-daychain", "paths", list)
    for (const list of ["sensitive", "locked", "promises", "shared", "untested"]) for (const item of ledger.trails.get(`paths.${list}`) ?? []) paths.set(`paths.${list}`, item.value, item.origin)
    if (own) joinPaths(paths, own, at, stray => say("warning", at("off"), `off: ${JSON.stringify(stray)}`, "No earlier layer has this path, so there is nothing to take out."))
    return [id, paths] as const
  }))

  const chosenJudges = ledger.value<"other-model" | "same-model">("judges")!
  let judges = chosenJudges
  if (roles.every(role => picksOf(role).length)) {
    // The engine's own rule, so that what is fine here also starts there.
    const faults = choiceFaults({ judges: chosenJudges, roles: Object.fromEntries(ROLES.map(role => [role, roles.includes(role) ? picksOf(role) : []])), paths: { sensitive: [...pathsIn.values()].flatMap(paths => pathsOf(paths).sensitive) } } as unknown as Profile)
    // Nobody but Daychain asked for another model, and there is none: then the same one judges, once the owner agrees.
    if (faults.length && chosenJudges === "other-model" && ofDaychain(ledger.last("judges")!.origin)) judges = "same-model"
    else for (const fault of faults) { const [, role, what, fix] = /^roles\.(\w+): (.+?)\. (.+)$/s.exec(fault)!, who = crewOf[role as Role]!; say("refused", modelOrigin.get(who) ?? null, `the worker "${who.key}": ${what}`, fix!) }
  }
  const providersInUse = [...new Set(inUse.map(pick => pick.provider).filter(name => name !== null))].sort(), allProviders = { ...machine.models.providers, ...declared }
  const providerOrigin = (name: string): Origin => ledger.last(`providers.${name}`)?.origin ?? { layer: "machine", alias: null, file: "models.yaml", line: null, chosen: null }
  const minutes = ledger.value<number | null>("budgets.dayMinutes") ?? null
  for (const name of providersInUse) {
    const { url, local } = allProviders[name]!, at = providerOrigin(name)
    if (url.startsWith("http:") && !local) say("warning", at, `the provider "${name}" is not encrypted`, "Others on the way can read your source code. Use an address that begins with https, or write local: true when it runs next to this machine.")
    if (!local) for (const pick of inUse) if (pick.provider === name && !ledger.value<Fields>(`models.${name}/${pick.model}`)?.["price"]) say("warning", at, `the price of ${name}/${pick.model} is unknown`, `The limit in dollars holds only when the service itself names a price. Otherwise ${minutes === null ? "nothing limits this model, because budgets.dayMinutes is empty" : `this model stops after ${minutes} minutes in a day`}. Write its price under x-daychain: { models: ... } if you know it.`)
  }

  // ── Computers ──────────────────────────────────────────────────────────────

  const runners = new Map<string, Runner | null>()
  const runnerFor = (ref: string, by: Asker): Runner | null => { const found = library.find("runners", ref, by); if (!found) return null; if (!runners.has(found.key)) runners.set(found.key, readRunner(library, found)); return runners.get(found.key)! }
  for (const found of present(library, "runners", new Set())) if (!runners.has(found.key)) runners.set(found.key, readRunner(library, found))
  const inside = IN_COMPUTER.filter(role => roles.includes(role)), commonRunner = byDefault<string>("runner")[0]
  /** A worker in a computer whose own file names something else than the others have. */
  const theirs = [...new Set(inside.map(role => crewOf[role]!))]
  const policies = theirs.map(item => item.says.network.at(-1) ?? null), general: Entry | null = ledger.last("networkPolicy")
  const network: { value: Fields; origin: Origin } = policies[0] && policies.every(item => item && same(item.value, policies[0]!.value)) ? policies[0] : { value: general!.value as Fields, origin: general!.origin }
  for (const item of used) { const said = item.says.network.at(-1); if (said && !same(hostsOf(said.value).open, hostsOf(network.value).open)) say("refused", said.origin, `networkPolicy of the worker "${item.key}"`, theirs.includes(item) ? "Those who write and try the product share one computer for each repository, so they reach the same addresses. Write it in factory.yaml for all of them." : "This worker reads what others made, outside of the computers, so Daychain cannot hold it to addresses of its own. Take it out, or write it in factory.yaml for all of them.", "5.2") }
  if ((ledger.trails.get("networkPolicy")?.length ?? 0) < 2 && network.origin.layer === "daychain") say("warning", null, "nothing is said about the network", "Daychain takes that as closed. To open an address, write networkPolicy: { allowedHosts: [...] }.", "5.1")
  const { open: hosts, numbers } = hostsOf(network.value)
  if (numbers.length) say("shown", network.origin, `the addresses ${numbers.join(", ")}`, "They stay closed. Only names can be opened, such as registry.npmjs.org.", "5.1")
  if (!network.value["allowedHosts"]?.length && network.value["deniedHosts"]?.length) say("warning", network.origin, "deniedHosts alone", "Daychain takes that as closed: nothing is open unless it stands under allowedHosts.", "5.1")
  const commonSecrets = byDefault<string[]>("secrets")[0], secrets = crewOf.user_tester?.says.secrets.at(-1) ?? commonSecrets ?? null
  const listed = new Set([...workers.values()].flatMap(item => item.says.secrets.at(-1)?.value ?? commonSecrets?.value ?? []))
  for (const name of ledger.value<string[]>("secrets") ?? []) if (!listed.has(name)) say("warning", ledger.last("secrets")!.origin, `the secret ${name} reaches nobody`, "Add it to workerDefaults, or to the worker who tries the product.", "5.1")
  for (const role of roles) { const said = crewOf[role]!.says.secrets.at(-1); if (said?.value.length && role !== "user_tester") say("shown", said.origin, `secrets of the worker "${crewOf[role]!.key}"`, "Only the computer in which the product is tried gets secrets. Whoever writes or checks code never does.", "5.2") }

  // ── What the machine decides ───────────────────────────────────────────────

  const autonomy: Record<string, Entry[]> = { intake: [...ledger.trails.get("autonomy.intake")!], lesson: [...ledger.trails.get("autonomy.lesson")!], change: [{ value: "auto", origin: program.origin(null) }], plan: [...(plan?.asks.plan ?? [])], merge: [...(plan?.asks.merge ?? [])] }
  for (const [key, trail] of Object.entries(autonomy)) if (!ledger.trails.has(`autonomy.${key}`)) for (const { value, origin } of trail) ledger.set(`autonomy.${key}`, value, origin)
  for (const step of ["agree", "land"] as const) { const gate = own ? gated(own.graph, step, wayWhen) : null; if (gate?.when) say("warning", gate.origin, `the gate "${gate.name}" asks every time`, "The engine cannot judge its condition yet, so it asks you whenever work gets there. That is stricter than what is written.", "5.3") }
  const policy = machine.policy === "broken" ? null : machine.policy, ceilings = policy?.ceilings ?? {}
  if (machine.policy === "broken") say("refused", null, "the rules of this machine cannot be read", "No new work starts until policy.yaml in the state folder is right again. Whoever manages this machine can do that.")
  const required = policy?.required ?? null, trusted = new Set<string>(required?.digests ?? [])
  const fromRequired = (at: Origin): boolean => at.layer === "import" && at.alias !== null && trusted.has(library.imports.get(at.alias)?.entry.digest ?? "")
  /** Everybody who had a part in a value, the last one at the end. It counts as asked for only when nobody but Daychain and the required import had one. */
  const askedFor = (from: Origin[]): Pick<Guarded, "origin" | "settled"> => ({ origin: from.at(-1) ?? Daychain, settled: from.some(fromRequired) && from.every(at => fromRequired(at) || ofDaychain(at)) ? "import" : null })
  const requiredImport = required ? [...library.imports.values()].find(item => item.entry.source === required.source && item.entry.path === required.path && trusted.has(item.entry.digest)) ?? null : null
  if (required && !requiredImport) say("refused", null, `this machine only runs factories that import ${required.source}${required.path ? ` (${required.path})` : ""}`, "Import it in one of the versions that the rules of this machine accept.")
  const rules = requiredImport ? rulesOf(library, requiredImport.shelf, wayWhen, say) : []
  if (!requiredImport) for (const block of [...blocks, { shelf: tree, doc: main }]) if (enforcedBy(block)) say("warning", block.shelf.origin(block.doc.file, block.doc.line("x-daychain", "enforced")), "enforced", "These rules bind only on a machine whose own rules require this import. Here they are ordinary values.")

  const choose = (key: Choice["key"]): void => {
    const choice = machine.choices.find(item => item.key === key)
    if (choice) ledger.set(key, choice.value, { layer: "machine", alias: null, file: null, line: null, chosen: { by: choice.by, at: choice.at } })
  }
  const base: Base = { dayUsd: ledger.value<number>("budgets.dayUsd")!, extendUsd: ledger.value<number>("budgets.extendUsd")!, extend: ledger.value<"ask" | "auto">("autonomy.extend")!, engines: Math.max(1, active.length), slots: ledger.value<number>("limits.slots")!, computers: [], rules: rules.map(({ key, value }) => ({ key, value })), autonomy: { intake: "ask", plan: "ask", change: "auto", merge: "ask", publish: "ask", lesson: "ask" } }
  for (const key of ["intake", "plan", "change", "merge", "lesson"] as const) { base.autonomy[key] = ledger.value(`autonomy.${key}`) ?? "ask"; choose(`autonomy.${key}`) }
  for (const key of ["budgets.dayUsd", "budgets.extendUsd", "autonomy.extend"] as const) choose(key)
  const ceiling = (key: string, most: number | undefined, unit: string): void => {
    const now = ledger.value<number>(key)
    if (most === undefined || now === undefined || now <= most) return
    ledger.set(key, most, { layer: "machine", alias: null, file: "policy.yaml", line: null, chosen: null })
    say("warning", null, `${key} is ${unit}${most} and not ${unit}${now}`, "This machine does not allow more.")
  }
  ceiling("budgets.dayUsd", ceilings.dayUsd, "$")
  ceiling("limits.slots", ceilings.slots, "")

  // An organization's own value cuts what the owner set in the app, and refuses what a file says.
  for (const { key, value: least, from } of rules) {
    const now = ledger.value<Value>(key as string)
    if (now === undefined || !weaker(protections[key].stricter, now, least).length) continue
    const last = ledger.last(key)!
    if (last.origin.layer === "machine") ledger.set(key, least, from)
  }

  // ── One profile for each project ───────────────────────────────────────────

  const projects: ResolvedProject[] = [], projectLedger = new Ledger(), pathGuards: Guarded[] = [], computers: Guarded[] = [], branches: Record<string, string> = {}
  const factoryName: string = value["name"]
  for (const { id, entry, index } of active) {
    const extra: Fields = entry["x-daychain"] ?? {}, at = (...path: string[]): Origin => origin("repositories", index, "x-daychain", ...path), set = (key: string, item: unknown, from: Origin): void => projectLedger.set(`${id}/${key}`, item, from)
    // Its computer: its own, or the one that everybody who works in it names, or the common one.
    const asked = theirs.map(item => item.says.runner.at(-1) ?? commonRunner ?? null)
    const all = [...new Set(asked.map(said => (said ? runnerFor(said.value, said.by)?.key ?? "" : "")))]
    const said = extra["runner"] ? { value: extra["runner"] as string, by: here("repositories", index, "x-daychain", "runner"), origin: at("runner") } : all.length === 1 && asked[0] ? asked[0] : commonRunner
    if (!said) { say("refused", origin("repositories", index), `no computer for ${id}`, "Write runner under workerDefaults, for example runner: daychain/node, or make one with daychain make:runner.", "5.2"); continue }
    const runner = runnerFor(said.value, said.by)
    if (!runner) continue
    for (const item of theirs) { const wants = item.says.runner.at(-1), other = wants ? runnerFor(wants.value, wants.by) : null; if (other && other.key !== runner.key) say("refused", wants!.origin, `the worker "${item.key}" wants the computer "${refOf(other.key)}", and ${id} has "${refOf(runner.key)}"`, "Those who write and try the product share one computer for each repository. Take the runner out of the worker.", "5.2") }
    set("runner", refOf(runner.key), said.origin)

    const paths = pathsIn.get(id)!
    for (const [key, trail] of paths.trails) if (extra["paths"]) for (const item of trail) set(key, item.value, item.origin)
    const joined = pathsOf(paths), branch: string = extra["branch"] ?? ledger.value<string>("branch")!
    branches[id] = branch
    if (extra["branch"]) set("branch", branch, at("branch"))

    const publishing: Publishing = extra["publishing"] ?? "draft"
    set("publishing", publishing, extra["publishing"] ? at("publishing") : Daychain)

    const made = recipeOf(runner, { id, hosts, secrets: secrets?.value ?? [], from: { hosts: network.origin, secrets: secrets?.origin ?? null } })
    if (!made) continue
    const { recipe, gate } = made
    base.computers.push({ memoryMb: recipe.limits.memoryMb, cpus: recipe.limits.cpus })
    const from = (key: string): Origin => runner.ledger.last(key)?.origin ?? Daychain
    for (const [key, item, field] of [["image", recipe.image, "linux"], ["setup", recipe.setup, "setupCommands"], ["gate", gate, runner.ledger.last("gate") ? "gate" : "checks"], ["services", recipe.services, "services"], ["workdir", recipe.workdir, "workdir"], ["env", recipe.env, "env"]] as const) set(key, item, from(field))
    for (const [name, most] of Object.entries(recipe.limits)) set(`limits.${name}`, most, name === "cpus" || name === "memoryMb" ? from("instanceShape") : runner.ledger.trails.get("limits")?.findLast(item => Object.hasOwn(item.value as Fields, name))?.origin ?? Daychain)
    for (const [name, command] of Object.entries(recipe.checks)) set(`checks/${name}`, command, from("checks"))
    set("hosts", recipe.allowHosts, network.origin)
    set("secrets", recipe.secrets, secrets?.origin ?? Daychain)
    if (ceilings.memoryGb !== undefined && recipe.limits.memoryMb > ceilings.memoryGb * 1024) { recipe.limits.memoryMb = ceilings.memoryGb * 1024; say("warning", null, `the computer of ${id} gets ${ceilings.memoryGb} GB of memory`, "This machine does not allow more.") }
    if (ceilings.vcpus !== undefined && recipe.limits.cpus > ceilings.vcpus) { recipe.limits.cpus = ceilings.vcpus; say("warning", null, `the computer of ${id} gets ${ceilings.vcpus} processors`, "This machine does not allow more.") }

    const day = ledger.value<number>("budgets.dayUsd")!, pick = (key: string) => ledger.value<number>(key)
    const text = JSON.stringify({
      name: oneLine(repositories.length > 1 ? entry["name"] : factoryName, 80), branch, gate,
      paths: { sensitive: joined.sensitive, locked: joined.locked, shared: joined.shared, promises: joined.promises },
      roles: Object.fromEntries(roles.map(role => [role, picksOf(role)])),
      judges, providers: Object.fromEntries(providersInUse.map(name => [name, allProviders[name]])), models: Object.fromEntries(ledger.under("models.").map(name => [name, ledger.value(`models.${name}`)])),
      budgets: { dayUsd: share(day, active.length), ...Object.fromEntries(["taskUsd", "attemptMinutes", "attemptTurns", "dayMinutes"].map(key => [key, pick(`budgets.${key}`)])) },
      limits: Object.fromEntries(["slots", "attemptsPerModel", "fixRounds", "rescueRounds", "scopeGrowth", "diffLines"].map(key => [key, pick(`limits.${key}`)])),
      routing: Object.fromEntries(["threshold", "minSamples", "explore"].map(key => [key, pick(`routing.${key}`)])),
      autonomy: { ...Object.fromEntries(Object.keys(base.autonomy).map(key => [key, ledger.value(`autonomy.${key}`) ?? base.autonomy[key as "plan"]])), publish: "ask" },
    })
    try {
      const path = site.kind === "inside" ? site.root : machine.places.repositories[id] ?? null
      if (path === null) say("warning", origin("repositories", index), `nobody has said where ${id} is on this machine`, `No work starts in it. Say it in the app, or with daychain place ${id} <folder>.`)
      projects.push({ id, path, deferred: entry["deferred"] === true, runner: refOf(runner.key), profile: parseProfile(text, path ?? "", recipe), untested: joined.untested, publishing })
    } catch (error) {
      if (!(error instanceof ProfileError)) throw error
      for (const problem of error.problems) {
        const [, key = "", rest = problem] = /^(\S+?):? (.+)$/s.exec(problem) ?? [], role = /^roles\.(\w+)/.exec(key)?.[1] as Role | undefined
        // An empty list of models has been explained already.
        if (role ? picksOf(role).length === 0 : key === "roles") continue
        say("error", (role && crewOf[role] ? modelOrigin.get(crewOf[role]!) : (paths.last(key) ?? ledger.last(key) ?? ledger.last(key.replace(/\.[^.]+$/, "")))?.origin) ?? null, key || "the settings", `It ${rest}`)
      }
    }
    if (entry["deferred"]) say("shown", origin("repositories", index, "deferred"), `${id} waits until there is work`, "Its engine is started only then. The service that does so is not built yet.", "5.1")

    const guard = (key: ProtectionKey, item: unknown, from: Origin | Origin[], below: Value[] = []): Guarded => ({ key, project: id, value: plain(item), floor: below.length ? strictest(protections[key].stricter, below) : plain(item), ...askedFor([from].flat()) })
    for (const list of ["locked", "sensitive", "promises", "untested"] as const) { const trail = paths.trails.get(`paths.${list}`) ?? []; pathGuards.push(guard(`paths.${list}`, joined[list], trail.map(item => item.origin), trail.slice(0, -1).map(item => item.value))) }
    const below = (key: string): Value[] => runner.ledger.trails.get(key)?.slice(0, -1).map(item => item.value) ?? []
    // A request that waits for a person is what every factory does, so there is nothing to agree to.
    if (publishing !== "draft") computers.push(guard("publishing", publishing, at("publishing"), ["draft"]))
    computers.push(
      guard("computer.gate", gate, from(runner.ledger.last("gate") ? "gate" : "checks")), guard("computer.checks", recipe.checks, from("checks"), below("checks")), guard("computer.image", recipe.image, from("linux")),
      guard("computer.workdir", recipe.workdir, from("workdir")), guard("computer.setup", (runner.value["setupCommands"] ?? []).filter((item: unknown) => item !== null), from("setupCommands")), guard("computer.services", recipe.services, from("services")), guard("computer.env", recipe.env, from("env")),
      guard("computer.secrets", [...recipe.secrets].sort(), secrets?.origin ?? Daychain), guard("computer.hosts", [...recipe.allowHosts].sort(), network.origin, (ledger.trails.get("networkPolicy") ?? []).slice(0, -1).map(item => hostsOf(item.value as Fields).open)),
    )
  }

  // ── What each role is told ─────────────────────────────────────────────────

  const switchedOff = new Set(ledger.value<string[]>("skills.off") ?? [])
  const isOff = (alias: string | null, path: string): boolean => [path, path.split("/").at(-1)!].some(name => switchedOff.has(name) || (alias !== null && switchedOff.has(`@${alias}/${name}`)))
  /** Whom the factory gives a skill to, also a shared one, in the place of those whom the skill names itself. */
  const given = Object.entries(ledger.value<Record<string, string[]>>("skills.roles") ?? {})
  const givenTo = (alias: string | null, path: string): string[] | undefined => given.findLast(([name]) => [path, path.split("/").at(-1)!].some(own => name === own || (alias !== null && name === `@${alias}/${own}`)))?.[1]
  /** "earlier": by the rule of earlier versions, where a skill that names nobody also went to tester, reviewer and signer. "on": as if none were switched off. */
  const skillsFor = (role: Role, rule: "now" | "earlier" | "on" = "now"): ReadSkill[] => {
    const item = crewOf[role]!, all = new Map<string, ReadSkill>(), add = (shelf: Shelf, at: SkillFolder, ownFolder: boolean): void => {
      const read = shelf.skill(at), skill = read && { ...read, roles: givenTo(shelf.at.alias, at.path) ?? read.roles }
      if (!skill || (skill.roles.length && !skill.roles.includes(role))) return
      // Their word decides whether work is good, and the user tester never sees the source. So one of these gets only what names them, or lies in their own folder.
      // One that takes the place of a shared skill goes to whoever had that one.
      const nobodys = !ownFolder && !skill.roles.length, judge = (JUDGES as Role[]).includes(role)
      if (nobodys && judge && (role === "user_tester" || !(rule === "earlier" || all.has(skill.name)))) return
      if (rule !== "on" && isOff(shelf.at.alias, at.path) && !(nobodys && rule === "earlier")) return
      all.set(skill.name, judge ? { ...skill, description: oneLine(skill.description, JUDGE_READS) } : skill)
    }
    // Later ones win: shared skills, then the factory's, then the worker's own.
    for (const { shelf, skills } of library.imports.values()) for (const skill of skills) add(shelf, skill, false)
    for (const skill of tree.skills) if (skill.worker === null) add(tree, skill, false)
    for (const { shelf, name } of item.chain) for (const skill of shelf.skills) if (skill.worker === name) add(shelf, skill, true)
    return [...all.values()].sort((a, b) => (a.name < b.name ? -1 : 1))
  }
  const seatOf = (role: Role, rule: "now" | "earlier" = "now"): Seat => ({ worker: crewOf[role]!.key, instructions: written(crewOf[role]!.text), skills: skillsFor(role, rule).map(({ roles: _, ...skill }) => skill) })
  const crew = {} as Record<Role, Seat>
  for (const role of ROLES) if (crewOf[role]) crew[role] = seatOf(role)
  for (const role of roles) for (const slot of openSlots(crewOf[role]!)) say("refused", top(crewOf[role]!).shelf.origin(top(crewOf[role]!).file, null), `the shared worker "${crewOf[role]!.key}" needs ${slot}`, `Its text has an open place for it. Write params: { ${slot}: ... } in a file that builds on it.`, "5.2")

  // ── Look ───────────────────────────────────────────────────────────────────

  const look: Fields = ledger.value<Fields>("brand") ?? {}, lookOrigin = ledger.last("brand")?.origin ?? null
  const logoShelf = lookOrigin?.alias ? library.imports.get(lookOrigin.alias)?.shelf : tree, logo = look["logo"] ? readLogo(look["logo"], logoShelf?.files.get(look["logo"].replace(/^(\.\/)+/, "")) ?? null) : null
  if (typeof logo === "string") say("error", lookOrigin, `the logo ${JSON.stringify(look["logo"])}`, logo)
  if (look["logo"]) prompts.add(look["logo"].replace(/^(\.\/)+/, ""))

  // ── What is read and not followed yet ──────────────────────────────────────

  /** Texts that the engine follows, and those that say word for word what Daychain says: a copy changes nothing. */
  const settled = new Set<string>(), told = TOLD.filter(role => roles.includes(role))
  for (const role of told) settled.add(`workers/${crewOf[role]!.key}/instructions`)
  // Entries with our own words are connectors. Any other is read, shown and not followed.
  const every: Fields = value["mcpServers"] ?? {}, ours = Object.fromEntries(Object.entries(every).filter(([, entry]) => entry && Object.hasOwn(entry, "x-daychain")))
  const reached = readServers(ours as Record<string, ConnectorEntry>, lock?.connectors ?? [], path => main.line("mcpServers", ...path) ?? main.line("mcpServers") ?? 1)
  for (const item of reached.problems) tree.problem(item.level, item.file, item.line, item.what, item.fix, "5.1")
  for (const { key, value: said, line } of reached.settings) ledger.set(key, said, line === null ? Daychain : tree.origin(main.file, line))
  // Only the names of all others: an entry of another program can hold what nobody should read here.
  const foreign = namesOf(ledger.value("mcpServers")).filter(name => !Object.hasOwn(ours, name)), servers = byDefault<Fields>("mcpServers")[0]
  ledger.trails.get("mcpServers")?.forEach(item => { item.value = namesOf(item.value) })
  if (Object.keys(ours).length && !foreign.length) settled.add("mcpServers")
  if (servers) ledger.set("workerDefaults.mcpServers", namesOf(servers.value), servers.origin)
  for (const item of workers.values()) {
    const set = (key: string, said: { value: unknown; origin: Origin } | undefined | null): void => { if (said) ledger.set(`workers/${item.key}/${key}`, said.value, said.origin) }, own = item.says.runner.at(-1)
    for (const said of [...model, ...item.says.model]) set("model", { value: modelText(said.value), origin: said.origin })
    set("ladder", item.says.ladder.at(-1))
    if (item.origins.length) set("instructions", { value: written(item.text), origin: item.origins.findLast(at => !ofDaychain(at)) ?? item.origins.at(-1)! })
    const [, alias, name = ""] = /^@([^/]+)\/(.+)$/.exec(item.key) ?? []
    if (alias && alias === boxImport?.alias && program.has("workers", name) && ownText(name) === written(item.text)) settled.add(`workers/${item.key}/instructions`)
    if (used.has(item)) set(theirs.includes(item) || !own ? "runner" : "ownRunner", own ?? commonRunner)
    for (const field of ["names", "requiredRepos", "spawnableBy"] as const) set(field, item.says[field].at(-1))
    if (item.says.voices.length) set("voices", { value: voices.get(item)!, origin: item.says.voices.at(-1)!.origin })
    for (const { value, origin } of item.says.mcpServers.slice(-1)) set("mcpServers", { value: namesOf(value), origin })
  }
  for (const stage of graph ? flat(graph) : []) {
    const shipped = flat(way.graph).find(item => item.step !== null && item.step === stage.step), words = (item: typeof stage): string => canonical([written(item.prompt), item.inputs, item.outputs])
    if (stage.worker) ledger.set(`blueprint/${stage.name}/worker`, stage.worker.key, stage.origin)
    if (!shipped || words(shipped) !== words(stage)) ledger.set(`blueprint/${stage.name}/prompt`, written(stage.prompt), stage.words)
    for (const gate of stage.gates.values()) {
      const key = `blueprint/${stage.name}/gates/${gate.name}`, own = shipped?.gates.get(gate.name)
      ledger.set(key, { when: gate.when, prompt: gate.prompt, outputs: gate.outputs }, gate.origin)
      if (own && [own.when === gate.when, own.prompt === gate.prompt, own.outputs === gate.outputs].every(Boolean)) settled.add(key)
    }
  }
  for (const [from, { shelf, skills }] of [["", { shelf: tree, skills: tree.skills }] as const, ...library.imports]) for (const skill of skills) {
    const read = shelf.skill(skill), key = `skills/${from && `@${from}/`}${skill.path}`, own = program.skills.find(item => item.path === skill.path), off = isOff(from || null, skill.path)
    if (!read) continue
    ledger.set(key, read.description, read.origin)
    ledger.set(`${key}/on`, !off, off ? ledger.last("skills.off")!.origin : Daychain)
    const to = givenTo(from || null, skill.path)
    // Those that get it, or would if it were on.
    const get = roles.filter(role => skillsFor(role, "on").some(({ origin: at }) => at.alias === read.origin.alias && at.file === read.origin.file)), judge = get.find(role => (JUDGES as Role[]).includes(role))
    if (judge && !off && read.description.length > JUDGE_READS) say("warning", read.origin, `the description of the skill "${read.name}" has ${read.description.length} letters, and whoever judges reads the first ${JUDGE_READS}`, `Say at the beginning when to use it. The ${judge.replace("_", " ")} gets it.`)
    ledger.set(`${key}/roles`, get, to ? ledger.last("skills.roles")!.origin : read.roles.length || skill.worker ? read.origin : Daychain)
    const strange = (to ?? read.roles).filter(name => !(ROLES as readonly string[]).includes(name))
    if (strange.length) say("warning", to ? ledger.last("skills.roles")!.origin : read.origin, `the skill "${read.name}" is for ${strange.map(name => JSON.stringify(name)).join(", ")}`, `Nobody has this work here, so it reaches nobody that way. There are: ${ROLES.join(", ")}.`)
    if (off || (own && same(teaching(program.skill(own)!), teaching(read))) || told.some(role => crew[role].skills.some(({ origin: { alias, file } }) => alias === read.origin.alias && file === read.origin.file))) settled.add(key)
  }
  const allSkills = [["", { skills: tree.skills }] as const, ...library.imports].flatMap(([from, { skills }]) => skills.map(({ path }) => ({ from, path })))
  const isThere = (name: string): boolean => allSkills.some(({ from, path }) => [path, path.split("/").at(-1)!].some(own => name === own || (from && name === `@${from}/${own}`)))
  const there = `There are: ${[...new Set(allSkills.map(({ path }) => path.split("/").at(-1)!))].sort().join(", ") || "none"}.`
  for (const name of switchedOff) if (!isThere(name)) say("warning", ledger.last("skills.off")!.origin, `skills.off: ${JSON.stringify(name)}`, `There is no such skill, so nothing is switched off. ${there}`)
  for (const [name] of given) if (!isThere(name)) say("warning", ledger.last("skills.roles")!.origin, `skills.roles: ${JSON.stringify(name)}`, `There is no such skill, so nobody is given it. ${there}`)
  for (const { trails } of [ledger, projectLedger]) for (const [key, trail] of trails) {
    const note = later(key), { value, origin: at } = trail.at(-1)!, worker = /^workers\/(.+)\/\w+$/.exec(key)?.[1]
    if (note && !settled.has(key) && !ofDaychain(at) && at.layer !== "machine" && !["{}", "[]"].includes(canonical(value)) && (!worker || used.has(workers.get(worker)!))) say("shown", at, note.what, note.fix, note.spec)
  }
  requestsIn(tree)
  for (const path of tree.strays(prompts)) tree.problem("warning", path, null, "a file or folder that has no meaning here", "The spec has no place for it, so nothing reads it. Check the name, or take it out of the factory.", "2")

  // ── What needs the owner's yes ─────────────────────────────────────────────

  const guarded: Guarded[] = [], guard = (key: ProtectionKey, item: unknown, from: Origin[], below: Value[] = [], shipped?: unknown, earlier?: unknown): void => void guarded.push({ key, project: null, value: plain(item), floor: below.length ? strictest(protections[key].stricter, below) : plain(item), ...askedFor(from), ...(shipped === undefined ? {} : { shipped: plain(shipped) }), ...(earlier === undefined || same(plain(earlier), plain(item)) ? {} : { earlier: plain(earlier) }) })
  const locked = [...library.used].sort((a, b) => (canonical(a) < canonical(b) ? -1 : 1))
  const mine = locked.filter(entry => !trusted.has(entry.digest))
  const importLine = (entry: LockedSource): Origin => (entry.alias && tree.path("imports", entry.alias) ? tree.origin(tree.path("imports", entry.alias), 1) : tree.origin(LOCK, null))
  if (mine.length || !requiredImport) guard("sources", mine.map(({ source, path, commit, digest }) => ({ source, path, commit, digest })), mine.map(importLine))
  const addresses = active.map(item => item.address.toLowerCase()).sort(), folder = site.address?.toLowerCase() ?? null
  guard("repositories", [...addresses, ...(folder !== null && addresses.includes(folder) ? [] : [{ folder }])], [origin("repositories")])
  guard("branch", new Set(Object.values(branches)).size === 1 ? Object.values(branches)[0] : branches, [ledger.last("branch")!.origin, ...active.filter(item => item.entry["x-daychain"]?.branch).map(item => origin("repositories", item.index, "x-daychain", "branch"))])
  // What this Daychain itself brings along, also when the factory still uses the box of an earlier one.
  const ownWay = program.doc("blueprints", "way")!, shipped = expand(library, ownWay.value, ownWay, program, [], ownWay.value["stages"].land.gates[FIXED.land].when)!.graph
  if (plan) {
    guard("blueprint", drawing(plan.graph), plan.origins, [], drawing(shipped))
    guard("gates", questions(plan.graph), plan.origins, [], questions(shipped))
  }
  const judging = JUDGES.filter(role => crewOf[role]), manner = ledger.last("manner")
  const teachers = [...(plan?.origins ?? []), ...judging.flatMap(role => [...crewOf[role]!.origins, ...crew[role].skills.map(skill => skill.origin)]), ...(manner ? [manner.origin] : [])]
  const toldBy = (seat: (role: Role) => Seat): unknown => ({ ...Object.fromEntries(judging.map(role => [role, telling(seat(role))])), manner: manner?.value ?? "" })
  guard("judging", toldBy(role => crew[role]), teachers, [], { ...Object.fromEntries(JUDGES.map(role => [role, telling(ownSeat(role, inBox("workers", role).key))])), manner: "" }, toldBy(role => seatOf(role, "earlier")))
  /** Everybody who said something about the models of a role. */
  const choosing = (role: Role): Origin[] => { const { model: own, ladder } = crewOf[role]!.says; return [...model, ...own, ...ladder].map(said => said.origin) }
  guard("judges.models", Object.fromEntries(judging.map(role => [role, picksOf(role)])), [...(plan?.origins ?? []), ...judging.flatMap(choosing)])
  const judgesTrail = ledger.trails.get("judges")!
  guarded.push({ key: "judges", project: null, value: judges, floor: strictest("other", judgesTrail.slice(0, judges === chosenJudges ? -1 : undefined).map(item => item.value).concat(judges === chosenJudges && judgesTrail.length < 2 ? [judges] : [])), ...askedFor(judges === chosenJudges ? [judgesTrail.at(-1)!.origin] : []), origin: judgesTrail.at(-1)!.origin })
  for (const key of ["budgets.dayUsd", "budgets.dayMinutes", "budgets.extendUsd", "limits.diffLines", "limits.scopeGrowth", "autonomy.intake", "autonomy.plan", "autonomy.change", "autonomy.merge", "autonomy.lesson", "autonomy.extend"] as const) {
    const trail = ledger.trails.get(key), last = trail?.at(-1)
    if (!trail || !last) continue
    guard(key, last.value, [last.origin], trail.slice(0, -1).map(item => item.value))
    const mineNow = guarded.at(-1)!, choice = machine.choices.find(item => item.key === key)
    if (last.origin.layer !== "machine") continue
    // The owner said so in the app. It is asked again only when an earlier layer became stricter than it was then.
    mineNow.settled = choice && weaker(protections[key].stricter, mineNow.floor, choice.floor).length === 0 && weaker(protections[key].stricter, choice.floor, mineNow.floor).length > 0 && weaker(protections[key].stricter, mineNow.value, mineNow.floor).length > 0 ? null : "owner"
  }
  guard("harnesses", [...new Set(inUse.map(pick => pick.harness))].sort(), roles.flatMap(choosing))
  guard("providers", providersInUse.map(name => serves(name, allProviders[name]!)), providersInUse.map(providerOrigin))
  const priced = ledger.under("models.").filter(name => ledger.value<Fields>(`models.${name}`)!["price"]).sort()
  guard("prices", Object.fromEntries(priced.map(name => [name, ledger.value<Fields>(`models.${name}`)!["price"]])), priced.map(name => ledger.last(`models.${name}`)!.origin))
  // Without any there is nothing to agree to, so a factory that never had one is not asked.
  if (reached.connectors.length) guard("connectors", reached.value, [origin("mcpServers")])
  guarded.push(...pathGuards, ...computers)

  if (requiredImport) enforce(rules, guarded, listsOf(library, requiredImport.shelf), say)

  // ── The result ─────────────────────────────────────────────────────────────

  const team: ResolvedWorker[] = [...workers.values()].sort((a, b) => (a.key < b.key ? -1 : 1)).map(item => ({ name: item.key, role: item.role, description: item.description, picks: picks.get(item) ?? [], names: item.says.names.at(-1)?.value ?? [], voices: voices.get(item)!, instructions: written(item.text), origins: item.origins }))
  ledger.set("name", factoryName, origin("name"))
  ledger.set("repositories", active.map(item => item.address), origin("repositories"))
  ledger.set("sources", locked.map(({ source, path, commit, digest }) => `${source}${path ? ` (${path})` : ""} ${commit ?? digest}`), tree.origin(LOCK, null))
  ledger.set("judges", judges, judges === chosenJudges ? judgesTrail.at(-1)!.origin : { layer: "factory", alias: null, file: main.file, line: main.line("workerDefaults"), chosen: null })
  if (judges === chosenJudges) ledger.trails.get("judges")!.pop()
  const known = { protections: new Set(Object.keys(protections)), step: (name: string) => (graph && flat(graph).find(stage => stage.name === name)?.step) ?? null, judges: (name: string) => judging.filter(role => crewOf[role]!.key === name), taught: (path: string) => judging.filter(role => crew[role].skills.some(skill => skill.name === path.split("/").at(-1))), meant: (path: string) => { const [, from = "", at = path] = /^@([^/]+)\/(.+)$/.exec(path) ?? [], shelf = from ? library.imports.get(from)?.shelf : tree, found = shelf?.skills.find(item => item.path === at), read = found && shelf!.skill(found); return read ? judging.filter(role => read.roles.includes(role) || skillsFor(role, "on").some(({ origin: { alias, file } }) => alias === read.origin.alias && file === read.origin.file)) : [] } }
  const settings = [...ledger.settings().map(item => ({ ...item, project: null as string | null, about: aboutOf(item.key, false, known) })), ...projectLedger.settings().map(item => { const { id } = active.find(({ id }) => item.key.startsWith(`${id}/`))!; return { ...item, project: id, about: aboutOf(item.key.slice(id.length + 1), true, known) } })]
    .filter(item => !["workerDefaults", "skills.off", "skills.roles"].includes(item.key)).map(item => ({ ...item, followed: settled.has(item.key) || later(item.key) === null })).sort((a, b) => (a.key < b.key ? -1 : 1))

  if (problems.some(problem => problem.level === "error") || !graph) return { ...nothing, settings: [], library, lock }
  const inFactory: Omit<ResolvedFactory, "digest"> = {
    daychain: version, name: factoryName, description: ledger.value<string>("description") ?? "", tree: site.kind, projects, workers: team, blueprint: resolved(graph, own ? origin("blueprint") : null), crew, judges,
    budgets: { goalUsd: ledger.value<number>("budgets.goalUsd")!, extendUsd: ledger.value<number>("budgets.extendUsd")!, dayMinutes: ledger.value<number | null>("budgets.dayMinutes") ?? null }, autonomy: { extend: ledger.value<"ask" | "auto">("autonomy.extend")! }, skills: { off: [...switchedOff].sort() },
    providers: Object.fromEntries([...new Set([...Object.keys(declared), ...providersInUse])].sort().map(name => [name, { ...allProviders[name]!, origin: providerOrigin(name) }])),
    models: Object.fromEntries(ledger.under("models.").sort().map(name => [name, ledger.value(`models.${name}`)!])),
    manner: ledger.value<string>("manner") ?? "", language: ledger.value<string>("language") ?? null, talk, brand: { name: look["name"] ?? factoryName, logo: typeof logo === "string" ? null : logo, accent: look["accent"] ?? null }, panels: ledger.value<ResolvedFactory["panels"]>("panels") ?? [],
    connectors: reached.connectors,
    shown: { ...others, integrations: (ledger.value<Fields[]>("integrations") ?? []).map(item => item["type"]), mcpServers: [...new Set([...foreign, ...Object.keys(byDefault<Fields>("mcpServers")[0]?.value ?? {}), ...[...workers.values()].flatMap(item => Object.keys(item.says.mcpServers.at(-1)?.value ?? {}))])].sort() },
    sources: locked,
  }
  return { factory: sealed(inFactory), settings, guarded, base, problems, library, lock }
}

export const sealed = (factory: Omit<ResolvedFactory, "digest"> & { digest?: unknown }): ResolvedFactory => { const { digest: _, ...rest } = factory, clean = JSON.parse(JSON.stringify(rest)) as Omit<ResolvedFactory, "digest">; return { digest: valueDigest(clean), ...clean } }
/** An equal part for each engine, in whole cents, never more than the whole. */
export const share = (dayUsd: number, engines: number): number => (engines > 1 ? Math.floor((dayUsd * 100) / engines) / 100 : dayUsd)

const ASKING = ["agree", "land"]
/** The steps, without the gates at the two where a gate more is only stricter. */
const drawing = (graph: Graph): unknown => { const { start, stages } = resolved(graph, null); return { start, stages: Object.fromEntries(stages.map(({ name, label: _, gates, ...stage }) => [name, { ...stage, gates: ASKING.includes(stage.step ?? "") ? {} : Object.fromEntries(gates.map(({ name, origin: _, ...gate }) => [name, gate])) }])) } }
/** Those gates, each with its words. */
const questions = (graph: Graph): unknown => Object.fromEntries(flat(graph).filter(stage => ASKING.includes(stage.step ?? "")).flatMap(stage => [...stage.gates.values()].map(({ name, when, prompt, outputs }) => [`${stage.name}/${name}`, { when, prompt, outputs }])))
const teaching = ({ description, body, files }: Seat["skills"][number]): Value => plain({ description, body, files })
const telling = ({ worker, instructions, skills }: Seat): unknown => ({ worker, instructions, skills: Object.fromEntries(skills.map(skill => [skill.name, teaching(skill)])) })
/** What Daychain itself tells a worker. */
const ownText = (name: string): string => written(template(program.doc("workers", name)!.body.trim(), true))
/** A judge exactly as Daychain brings it along. */
const ownSeat = (role: JudgeRole, worker: string): Seat => ({ worker, instructions: ownText(role), skills: program.skills.map(skill => program.skill(skill)!).filter(skill => skill.roles.includes(role)) })

const NUMBERS = /^\[?[\d.]+\]?$|:/
/** What a network policy opens. What is denied stays closed, also when it is allowed as well. */
function hostsOf(policy: Fields): { open: string[]; numbers: string[] } {
  const clean = (list: string[] | undefined): string[] => [...new Set((list ?? []).map(host => host.trim().toLowerCase()))], denied = new Set(clean(policy["deniedHosts"])), allowed = clean(policy["allowedHosts"]).filter(host => !denied.has(host))
  return { open: allowed.filter(host => !NUMBERS.test(host)), numbers: allowed.filter(host => NUMBERS.test(host)) }
}
const openSlots = (worker: Worker): string[] => worker.text.flatMap(part => (typeof part === "string" || part.slot === "additional_instructions" ? [] : [part.slot]))
const namesOf = (value: unknown): string[] => Object.keys((value ?? {}) as Fields).sort()
const modelText = (value: Fields): Value => (value["model"] ? value["model"] : plain(value["harness"]))

// ── Rules of an organization ─────────────────────────────────────────────────

/** What the required import itself says about a value it wants kept. */
type Rule = { key: ProtectionKey; value: Value; from: Origin }
type Say = (level: Problem["level"], origin: Origin | null, what: string, fix: string, spec?: string | null) => void

const enforcing = (shelf: Shelf): { block: Block; says: Enforced }[] => shelf.names("settings").flatMap(name => { const doc = shelf.doc("settings", name), says = doc ? enforcedBy({ shelf, doc }) : null; return says ? [{ block: { shelf, doc: doc! }, says }] : [] })
type Lists = Enforced & { from: Origin; /** What the source itself says about the providers it allows. */ known: Record<string, Provider> }
/** They count whether or not the factory builds on these settings. Otherwise leaving out one line would be a way around them. */
const listsOf = (library: Library, shelf: Shelf): Lists[] => enforcing(shelf).map(({ block, says }) => {
  const { ledger } = lay([...blocksOf(library, block.doc.value["extends"], block), block])
  return { ...says, from: shelf.origin(block.doc.file, block.doc.line("x-daychain", "enforced")), known: Object.fromEntries(ledger.under("providers.").map(name => [name, ledger.value<Provider>(`providers.${name}`)!])) }
})
/** A provider is its address and its key as well, not only its name. */
const serves = (name: string, { url, key, local }: Provider): Value => ({ name, url, key: key ?? null, local: local ?? false })

function rulesOf(library: Library, shelf: Shelf, wayWhen: string | null, say: Say): Rule[] {
  return enforcing(shelf).flatMap(({ block, says }) => {
    const { ledger } = lay([...blocksOf(library, block.doc.value["extends"], block), block]), from = shelf.origin(block.doc.file, block.doc.line("x-daychain", "enforced"))
    const plans = shelf.names("blueprints"), doc = plans.length === 1 ? shelf.doc("blueprints", plans[0]!) : null, plan = doc ? expand(library, doc.value, doc, shelf, [], wayWhen) : null
    return (says.keep ?? []).flatMap((key): Rule[] => {
      const value: unknown = key === "autonomy.plan" ? plan?.asks.plan.at(-1)?.value
        : key === "autonomy.merge" ? plan?.asks.merge.at(-1)?.value
        : key === "computer.hosts" ? hostsOf(ledger.value<Fields>("networkPolicy") ?? {}).open
        : key === "computer.secrets" ? ledger.value<Fields>("workerDefaults")?.["secrets"] ?? []
        : key === "prices" ? Object.fromEntries(ledger.under("models.").flatMap(name => { const price = ledger.value<Fields>(`models.${name}`)?.["price"]; return price ? [[name, price]] : [] }))
        : key.startsWith("paths.") ? pathsOf(ledger)[key.slice(6) as keyof AllPaths]
        : ["branch", "judges", "budgets.dayUsd", "budgets.dayMinutes", "budgets.extendUsd", "limits.diffLines", "limits.scopeGrowth", "autonomy.intake", "autonomy.lesson", "autonomy.extend"].includes(key) ? ledger.value<Value>(key) ?? null
        : undefined
      if (value === undefined) { say("refused", from, `enforced: ${key}`, key.startsWith("autonomy.") ? "This source has no blueprint of its own, or more than one, so it does not say what should be kept." : "Shared settings cannot hold this value, so nothing would be kept. The rule has to be taken out of the shared source."); return [] }
      return [{ key, value: plain(value), from }]
    })
  })
}

function enforce(rules: Rule[], guarded: readonly Guarded[], lists: Lists[], say: Say): void {
  for (const { key, value, from } of rules) for (const item of guarded) {
    if (item.key !== key || item.origin === from) continue
    const worse = weaker(protections[key].stricter, item.value, value)
    if (worse.length) say("refused", item.origin, `${key}${item.project ? ` of ${item.project}` : ""} is weaker than the rule of your organization`, `It has to be ${typeof value === "object" ? `at least as strict as ${JSON.stringify(value)}` : `${JSON.stringify(value)} or stricter`}. An owner's yes does not change this.`)
  }
  /** `name` is null for an entry that this list says nothing about. */
  const only = (what: string, key: ProtectionKey, allowed: (says: Enforced) => string[] | undefined, name: (item: Value) => string | null, fits = (item: string, list: string[]): boolean => list.includes(item)): void => {
    for (const says of lists) for (const item of guarded) {
      const list = allowed(says)
      if (!list || item.key !== key) continue
      for (const entry of new Set([item.value].flat().map(name))) if (entry !== null && !fits(entry, list)) say("refused", item.origin, `the ${what} ${JSON.stringify(entry)}`, `Your organization allows: ${list.join(", ") || "none"}.`)
    }
  }
  only("program", "harnesses", says => says.harnesses?.map(name => (name === "claude-code" ? "claude" : name)), item => String(item))
  only("provider", "providers", says => says.providers, item => String((item as Fields)["name"]))
  for (const { providers, known, from } of lists) for (const name of providers ?? []) {
    if (!known[name]) { say("refused", from, `enforced: the provider ${JSON.stringify(name)}`, "This source does not say where that provider is, so any address could take the name. It has to be under providers in the same shared settings."); continue }
    for (const item of guarded) if (item.key === "providers") for (const entry of item.value as Fields[]) if (entry["name"] === name && !same(entry as Value, serves(name, known[name]))) say("refused", item.origin, `the provider ${JSON.stringify(name)} is another one than that of your organization`, `Your organization means ${known[name].url}${known[name].key ? ` with the key ${known[name].key}` : " without a key"}. Take your own entry out, or give it another name.`)
  }
  only("address", "computer.hosts", says => says.hosts, item => String(item))
  const field = (item: Value, name: string): string | null => { const value = (item as Fields)[name]; return typeof value === "string" ? value : null }
  only("connected service at", "connectors", says => says.connectors?.map(name => name.toLowerCase()), item => { const at = field(item, "reaches"); return at === null ? null : at.includes("://") ? new URL(at).hostname : at })
  only("shared source", "sources", says => says.sources, item => (isBox(item as LockedSource) ? null : field(item, "source")), under)
  only("system of a computer", "computer.image", says => says.images, item => registered(String(item)), under)
  only("program of a connected service", "connectors", says => says.images, item => { const image = field(item, "runs"); return image === null ? null : registered(image) }, under)
}
/** "ghcr.io/acme" allows ghcr.io/acme/web and not ghcr.io/acme-other. */
const under = (item: string, list: string[]): boolean => list.some(from => item === from || ["/", ":", "@"].some(end => item.startsWith(`${from}${end}`)))
/** An image with the registry that a short name leaves out: "node:26" is docker.io/library/node:26. */
const registered = (image: string): string => { const [first = "", ...rest] = image.split("/"); return rest.length && /[.:]|^localhost$/.test(first) ? image : `docker.io/${rest.length ? "" : "library/"}${image}` }
