// The rules, as pure functions. Each returns plain sentences that say what is
// wrong, precise enough for a model to correct its answer. Input may be anything
// a model came up with, so nothing about its shape is assumed.

import type { Principal, Assertion, Contract, DecisionClass, Evidence, Id, ModelPick, Patch, Profile, Recipe, Ref, RefusalReason, Role, TaskSpec, ValidationRun, Told } from "../contract"
import type { Verdict } from "../computer/contract"
import { changedLines } from "../git/patch"
import { sha256 } from "../text"
import { guards, matches, overlaps, pathFault } from "./globs"
import type { Part } from "./store"

/** The only subjects a person is asked about. Everything else is settled by agents and reported. */
export const PERSON_CLASSES: readonly DecisionClass[] = ["spend_limit", "legal", "promise", "data_policy", "security_lowered", "release", "direction"]

/** Files whose change is a person's decision in every project. What only one project has is listed in its profile. */
const LEGAL = ["**/{LICENSE,LICENCE,COPYING,NOTICE}", "**/{LICENSE,LICENCE,COPYING,NOTICE}{.txt,.md,.rst,-MIT,-APACHE*,-BSD*,-GPL*,-MPL*}"]
/** What tools read to decide whether work is good: linters, test runners, compilers, builds and the hooks around them. */
const JUDGING = [
  "{.daychain,**/.daychain}/**",
  "**/{.eslintrc*,eslint.config.*,biome.json*,.prettierrc*,.stylelintrc*,jest.config.*,vitest.config.*,vite.config.*,playwright.config.*,.mocharc*,bunfig.toml,tsconfig*.json,deno.json*,.npmrc}",
  "**/{pytest.ini,tox.ini,noxfile.py,setup.cfg,conftest.py,ruff.toml,.ruff.toml,.flake8,mypy.ini,.golangci.*,clippy.toml,rustfmt.toml,.rubocop.yml,.pre-commit-config.yaml,lefthook.y*ml}",
  "**/{Makefile,GNUmakefile,makefile,*.mk,justfile,Justfile,Taskfile.y*ml,Rakefile,Dockerfile,*.dockerfile,Dockerfile.*}", "**/.husky/**",
  "**/{scripts,script,bin,tools,ci}/{gate,check,test,lint,verify,validate,ci}{,.*,-*}",
]
/** They hold both the dependencies, which are engineering, and how the project is checked and built, which is not. */
const MANIFESTS = ["**/{package.json,Cargo.toml,pyproject.toml}"]
/** A line that only names a dependency and its version, or opens and closes such a block. */
const DEPENDENCY = /^\s*(["']?[@\w./-]+["']?\s*[:=]\s*(\{\s*version\s*=\s*)?["'][\^~]?v?\d[\w.+-]*["']\s*\}?,?|["'][A-Za-z\d][\w.-]*(\[[\w,-]+\])?\s*[<>=~!]=?\s*[\d.*]+(\s*,\s*[<>=~!]=?\s*[\d.*]+)*["'],?|"(dev|peer|optional)?[dD]ependencies"\s*:\s*\{|[{}],?|)\s*$/
/** What every agent is told before it begins. Whoever changes it changes how all later work is done. */
export const HOUSE = ["**/{AGENTS,CLAUDE,GEMINI}{,.*}.md", "**/{.agents,.claude,.codex,.cursor}/**", "**/.cursorrules", "**/.github/copilot-instructions.md"]
const DEPLOYING = ["**/{.github,.circleci,.buildkite}/**", "**/.gitlab-ci.yml", "**/{fly,wrangler,netlify}.toml", "**/{vercel,railway}.json", "**/{docker-,}compose*.{yml,yaml}", "**/{deploy,k8s,helm,terraform}/**", "**/*.tf"]

type Guarded = Pick<Profile, "paths" | "recipe">
/** One thing a change does that only a person may decide, with every file that does it. */
export type Personal = { class: DecisionClass; paths: string[] }

/** Everything in these changes that the fixed rules give to a person, the most important first. A file with several reasons is named under each. */
export function personal(patches: (Patch | null | undefined)[], profile: Guarded): Personal[] {
  const given = patches.filter(patch => patch !== null && patch !== undefined), paths = [...new Set(given.flatMap(patch => patch.files.map(file => file.path)))]
  // When the lines cannot be read, the whole file counts as changed.
  const tuned = (path: string): boolean => given.filter(patch => patch.files.some(file => file.path === path)).some(patch => changedLines(patch, path)?.every(line => DEPENDENCY.test(line)) !== true)
  const rules: [DecisionClass, (path: string) => boolean][] = [
    ["legal", path => guards(LEGAL, path)],
    ["promise", path => guards(profile.paths.promises, path)],
    ["security_lowered", path => guards([...JUDGING, ...judged(profile.recipe)], path) || (guards(MANIFESTS, path) && tuned(path))],
    ["release", path => guards(DEPLOYING, path)],
    ["direction", path => guards(HOUSE, path)],
  ]
  return rules.map(([kind, holds]) => ({ class: kind, paths: paths.filter(holds) })).filter(item => item.paths.length > 0)
}

export type Subject = {
  /** Files the subject changes, if it is about a change. */
  paths: readonly string[]
  /** What the one who brought it up calls it. A model may write anything here. */
  label: unknown
}

/**
 * The only place that decides whose decision something is. Fixed rules about
 * files come first. After those a label can hand a subject to a person, never
 * take it away from one. What nobody can place goes to a person too.
 */
export function classify({ paths, label }: Subject, profile: Guarded): DecisionClass {
  const fixed = personal([{ text: "", digest: "", files: paths.map(path => ({ path, added: 0, removed: 0 })) }], profile)[0]
  if (fixed) return fixed.class
  if (isClass(label) && PERSON_CLASSES.includes(label)) return label
  if (paths.some(path => guards(profile.paths.sensitive, path))) return "sensitive_path"
  return isClass(label) ? label : "direction"
}
/** Everything that is not a person's class is settled by agents; a sensitive path by the signer among them. */
export const forPerson = (kind: DecisionClass): boolean => PERSON_CLASSES.includes(kind)

/**
 * Files of the project that a check runs or reads by name, for example scripts/gate or what `sh -c "tools/gate.sh && make"` calls.
 * Changing one changes how work is judged. Only a file that is a test by its own name is left to the tester.
 */
const judged = (recipe: Recipe): string[] =>
  Object.values(recipe.checks).flat().flatMap(part => part.split(/[\s;&|()<>"'`$=]+/)).map(word => word.replace(/^(\.\/)+/, ""))
    .filter(word => /^[\w.@-]+(\/[\w.@-]+)*$/.test(word) && !word.startsWith("-") && !/[._-](test|spec)\.\w+$|(^|\/)test_\w+\.py$/.test(word))
export const CLASSES: readonly DecisionClass[] = ["engineering", "sensitive_path", "scope", "dependency", "task_budget", "operations", ...PERSON_CLASSES]
/** How long a question to a person may be. The tool that asks and the kernel that accepts both go by these. */
export const QUESTION = { question: 1000, advice: 2000, options: 4, label: 120, leadsTo: 400 } as const
const isClass = (label: unknown): label is DecisionClass => CLASSES.includes(label as DecisionClass)

/** These refusals say that the task is wrong: it lacks a file, contradicts itself, is too big, or its tests are. A stronger model meets the same wall. */
export const isTaskFault = (reason: RefusalReason | null): boolean => reason !== null && ["scope", "blocked", "too_large", "tests"].includes(reason)
/** Two in a row are enough to look at the task instead of trying again. */
export const TASK_FAULT_LIMIT = 2

type Refused = { pick: ModelPick; reason: RefusalReason | null; /** Left out when nobody wrote down what was wrong. */ detail?: string }
/** Two reports of the same thing differ in times and counts. */
export const numberless = (text: string): string => text.replace(/\d+/g, "0")
/** Whether one model was refused twice in a row for the same thing. A third try of it would end like these. */
export function sameTwice(refused: Refused[]): boolean {
  const [first, second] = refused.slice(-2)
  if (!first?.detail || !second?.detail || first.reason !== second.reason || numberless(first.detail) !== numberless(second.detail)) return false
  return (["harness", "provider", "model", "effort"] as const).every(part => first.pick[part] === second.pick[part])
}

/** The list of improvements of the service, when it begins one without a person. It may do that and nothing else. */
export const IMPROVEMENTS: Principal = "service:improvements"
/** The factory, when it makes something for itself. */
export const GROWING: Principal = "service:grow"

/** An agent's seat is its role with a number, for example "agent:coder-2". */
export type Who = "person" | "program" | "system" | "improvements" | Role
/** An outside program with the person it works for. Before the engine knew programs they stood in the record as "person:<program>.for.<person>", and that is still read as one. */
const PROGRAM = /^(?:program|person):(\S+?)\.for\.(\S+)$/
export function whoIs(actor: Principal): Who | null {
  if (actor === "system") return "system"
  if (actor === IMPROVEMENTS) return "improvements"
  if (PROGRAM.test(actor)) return "program"
  if (/^person:\S+$/.test(actor)) return "person"
  const role = /^agent:([a-z_]+?)(-\d+)?$/.exec(actor)?.[1]
  return role && (ROLES as readonly string[]).includes(role) ? (role as Role) : null
}
/** Nobody else decides what is a person's. */
export const isPerson = (actor: Principal): boolean => whoIs(actor) === "person"
/** The program and the person behind an actor, or null for everybody who is no program. */
export const programOf = (actor: Principal): { program: string; person: string } | null => { const found = PROGRAM.exec(actor); return found && { program: found[1]!, person: found[2]! } }
export const programFor = (program: string, person: string): Principal => `program:${program}.for.${person}`
/** Also when one of the two was written down in the older form. */
export const sameActor = (a: Principal, b: Principal): boolean => { const [one, other] = [programOf(a), programOf(b)]; return one && other ? one.program === other.program && one.person === other.person : a === b }
/** How a person reads an actor: "ana", "desk for ana", "coder-2". */
export const nameOf = (actor: Principal): string => { const found = programOf(actor); return found ? `${found.program} for ${found.person}` : actor.replace(/^[a-z]+:/, "") }
export const ROLES = ["planner", "tester", "coder", "senior", "reviewer", "signer", "user_tester", "rescuer", "explorer", "orchestrator"] as const satisfies readonly Role[]

export const isText = (value: unknown, max: number): value is string => typeof value === "string" && value.trim().length > 0 && value.length <= max && !value.includes("\0")
export const isAmount = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value > 0
/** What is wrong with a pointer to where something came from, or null. */
export const refFault = (ref: Ref | null): string | null =>
  ref === null || (isObject(ref) && ["attempt", "commit", "event", "check", "validation", "memory", "signal", "file"].includes(ref.kind as string) && isText(ref.ref, 300)) ? null : "The origin must name a kind and what it points at."
const isTexts = (value: unknown, max: number): value is string[] => Array.isArray(value) && value.length <= 200 && value.every(item => isText(item, max))
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

const SURFACES = ["web", "http", "cli", "desktop", "check"], PROOFS = ["screenshot", "video", "trace", "network", "command", "http", "log", "mail"]

/** Only the shape. Whether the words make sense is for planning, which can still ask for others. */
const isGiven = (value: unknown): boolean => isObject(value) && Object.keys(value).every(key => ["now", "before", "visitors"].includes(key))
  && (value.now === undefined || isText(value.now, 20))
  && (value.before === undefined || (isTexts(value.before, 400) && value.before.length <= 5))
  && (value.visitors === undefined || (Array.isArray(value.visitors) && value.visitors.length <= 3 && value.visitors.every(one => isObject(one) && isText(one.name, 30) && ["phone", "computer"].includes(one.on as string))))

export function contractFaults(assertions: unknown): string[] {
  if (!Array.isArray(assertions) || !assertions.length) return ["The contract needs at least one behaviour that can be checked."]
  if (assertions.length > 200) return ["The contract has more than 200 behaviours. Split the goal."]
  const faults: string[] = [], seen = new Set<string>()
  for (const [index, item] of assertions.entries()) {
    const at = isObject(item) && isText(item.id, 60) ? item.id : `Behaviour ${index + 1}`
    if (!isObject(item)) { faults.push(`${at} is not readable.`); continue }
    if (typeof item.id !== "string" || !/^[A-Z][A-Z0-9-]{1,59}$/.test(item.id)) faults.push(`${at} needs an id such as VAL-LIST-001.`)
    else if (seen.has(item.id)) faults.push(`${at} is there twice.`)
    seen.add(at)
    if (!isText(item.title, 200)) faults.push(`${at} needs a title of at most 200 characters.`)
    if (!isText(item.behaviour, 2000)) faults.push(`${at} needs a description of what a person would see.`)
    if (!SURFACES.includes(item.surface as string)) faults.push(`${at} must say where it is seen: ${SURFACES.join(", ")}.`)
    if (!Array.isArray(item.requires) || !item.requires.length || !item.requires.every(kind => PROOFS.includes(kind as string))) faults.push(`${at} must name the proof it needs: ${PROOFS.join(", ")}.`)
    if (item.who !== undefined && !isText(item.who, 40)) faults.push(`${at} must say in a few words who does it.`)
    if (item.given !== undefined && !isGiven(item.given)) faults.push(`${at} does not say in the known form how the world is before it is tried.`)
  }
  return faults
}

/** Covers the goal, the version and every field, in id order, and what stands beside the list when anything does. Planning computes the same digest, so either side can tell that a stored contract was altered. */
export function contractDigest(contract: Pick<Contract, "goal" | "version" | "assertions"> & Told): string {
  const rows = [...contract.assertions].sort((a, b) => (a.id < b.id ? -1 : 1)).map(a => [a.id, a.title, a.behaviour, a.surface, [...a.requires].sort(), ...(a.who || a.given ? [a.who ?? null, a.given ?? null] : [])])
  const { says = "", assumed = [], absent = [], left = [] } = contract, more = absent.length + left.length > 0
  return sha256(JSON.stringify([contract.goal, contract.version, rows, ...(says || assumed.length || more ? [[says, assumed, ...(more ? [absent, left] : [])]] : [])]))
}

export function specFaults(spec: unknown, contract: Contract, exists: (id: Id) => boolean, profile: Profile): string[] {
  if (!isObject(spec)) return ["The task is not readable."]
  const faults: string[] = []
  if (!isText(spec.title, 200)) faults.push("The title is missing or longer than 200 characters.")
  if (!isText(spec.goal, 8000)) faults.push("The goal is missing or longer than 8000 characters.")
  if (!isTexts(spec.accept, 1000) || !spec.accept.length) faults.push("The task needs at least one acceptance point.")
  for (const name of ["paths", "testPaths", "read", "fulfils", "depends"] as const) if (!isTexts(spec[name], 300)) faults.push(`"${name}" must be a list of texts.`)
  if (!["feature", "fix", "chore"].includes(spec.kind as string)) faults.push('The kind must be "feature", "fix" or "chore".')
  if (![1, 2, 3].includes(spec.difficulty as number)) faults.push("The difficulty must be 1, 2 or 3.")
  if (spec.fixOf !== null && !isText(spec.fixOf, 60)) faults.push('"fixOf" must name a task or be null.')
  if (faults.length) return faults

  const task = spec as TaskSpec
  if (!task.paths.length) faults.push("The task must say which files may change.")
  for (const path of [...task.paths, ...task.testPaths, ...task.read]) { const fault = pathFault(path); if (fault) faults.push(`The path ${JSON.stringify(path)} ${fault}.`) }
  for (const path of [...task.paths, ...task.testPaths]) {
    const locked = profile.paths.locked.find(lock => overlaps(lock, path))
    if (locked) faults.push(`The path ${path} reaches ${locked}, which is locked. Name narrower paths.`)
  }
  const bare = needTests(task, profile.paths.untested)
  if (bare.length) faults.push(`It changes ${bare.join(", ")} without tests. ${withoutTests(profile.paths.untested!)}`)
  for (const path of task.testPaths) if (task.paths.includes(path)) faults.push(`${path} is listed as code and as test. A coder may not change the tests that judge it.`)
  if (!Object.hasOwn(profile.recipe.checks, task.check)) faults.push(`There is no check called ${JSON.stringify(task.check)}. Known checks: ${Object.keys(profile.recipe.checks).join(", ")}.`)
  // What makes an agreed behaviour true is judged by tests that somebody else wrote first, whatever kind the task calls itself.
  if (task.fulfils.length && !task.testPaths.length) faults.push(`It says it makes ${task.fulfils.join(", ")} true, so it needs "testPaths" for the tests that show it.`)
  if (task.kind !== "chore" && !task.fulfils.length) faults.push(`A ${task.kind} must make at least one agreed behaviour true. Name it under "fulfils".`)
  for (const id of task.fulfils) if (!contract.assertions.some(assertion => assertion.id === id)) faults.push(`${id} is not in the contract.`)
  for (const id of task.depends) if (!exists(id)) faults.push(`It waits for ${id}, which does not exist.`)
  if ((task.kind === "fix") !== (task.fixOf !== null)) faults.push('A fix must name the task it repairs under "fixOf", and only a fix may.')
  else if (task.fixOf !== null && !exists(task.fixOf)) faults.push(`It repairs ${task.fixOf}, which does not exist.`)
  return faults
}

/** The tasks of one dependency circle, or null. */
export function cycle(tasks: { id: Id; depends: Id[] }[]): Id[] | null {
  const waits = new Map(tasks.map(task => [task.id, task.depends.filter(id => tasks.some(other => other.id === id))]))
  for (let left = -1; left !== waits.size;) {
    left = waits.size
    for (const [id, depends] of waits) if (!depends.some(other => waits.has(other))) waits.delete(id)
  }
  // What is left waits for a circle or is in one. Following the waits from anywhere ends up inside it.
  const trail: Id[] = []
  for (let at = waits.keys().next().value; at !== undefined; at = waits.get(at)!.find(id => waits.has(id))) {
    if (trail.includes(at)) return trail.slice(trail.indexOf(at))
    trail.push(at)
  }
  return null
}

/** Agreed behaviours that none of these tasks makes true. */
export const uncovered = (contract: Contract, tasks: { spec: TaskSpec }[]): Assertion[] =>
  contract.assertions.filter(assertion => !tasks.some(task => task.spec.fulfils.includes(assertion.id)))

/** What a task names and may not change without tests. A pattern may reach more than it says, so that is judged by the files that really change. */
export const needTests = (spec: Pick<TaskSpec, "paths" | "testPaths">, untested: readonly string[] | undefined): string[] =>
  untested && !spec.testPaths.length ? spec.paths.filter(path => !/[*?[\]{}]/.test(path) && !guards(untested, path)) : []
const withoutTests = (untested: readonly string[]): string => (untested.length ? `Only these may change without tests that somebody else wrote first: ${untested.join(", ")}.` : "Nothing here may change without tests that somebody else wrote first.")

/** Checks what really changed against what the task allows, before anything else is spent on it. */
export function changeFault(spec: TaskSpec, part: Part, patch: Patch, profile: Profile): { reason: RefusalReason; detail: string } | null {
  const allowed = part === "tests" ? spec.testPaths : spec.paths, files = patch.files.map(file => file.path)
  if (!files.length) return { reason: "scope", detail: "Nothing was changed." }
  const locked = files.filter(file => guards(profile.paths.locked, file) || pathFault(file.replace(/[{}]/g, "")) !== null)
  if (locked.length) return { reason: "scope", detail: `No agent may change: ${locked.join(", ")}.` }
  const outside = files.filter(file => !matches(file, allowed) || (part === "code" && guards(spec.testPaths, file)))
  if (outside.length) return { reason: "scope", detail: `Changed outside the task: ${outside.join(", ")}. Allowed: ${allowed.join(", ")}.` }
  const { untested } = profile.paths, bare = untested && !spec.testPaths.length ? files.filter(file => !guards(untested, file)) : []
  if (bare.length) return { reason: "scope", detail: `This task has no tests, and it changed ${bare.join(", ")}. ${withoutTests(untested!)}` }
  const lines = patch.files.reduce((sum, file) => sum + file.added + file.removed, 0)
  return lines > profile.limits.diffLines ? { reason: "too_large", detail: `The change is ${lines} lines and the limit is ${profile.limits.diffLines}.` } : null
}

export const touches = (patches: (Patch | undefined)[], globs: string[]): string[] =>
  patches.flatMap(patch => patch?.files ?? []).map(file => file.path).filter(path => guards(globs, path))

/** What a validation run really shows. A pass without the agreed proof, and a behaviour nobody looked at, count as unproven. `cannot` says why nobody can try it here, `by` that the project's own tests show it instead. */
export function results(contract: Contract, run: ValidationRun): ({ assertion: Assertion; result: "pass" | "fail" | "unproven"; observed: string } & Pick<Verdict, "cannot" | "lack" | "by">)[] {
  return contract.assertions.map(assertion => {
    const [verdict, second] = run.verdicts.filter(item => item.assertion === assertion.id)
    if (second) return { assertion, result: "unproven", observed: "Reported more than once, so neither report counts." }
    if (!verdict) return { assertion, result: "unproven", observed: "Nobody checked this." }
    if (verdict.result !== "pass") return { assertion, result: verdict.result, observed: verdict.observed, ...(verdict.cannot && verdict.result === "unproven" ? { cannot: verdict.cannot } : {}), ...(verdict.lack ? { lack: verdict.lack } : {}) }
    const proof = verdict.evidence.map(id => run.evidence.find(item => item.id === id)).filter((item): item is Evidence => item !== undefined && item.assertion === assertion.id)
    // What the project's own tests show has their output as its proof, whatever was agreed for somebody who uses the product.
    const missing = (verdict.by === "tests" ? ["command" as const] : assertion.requires).filter(kind => !proof.some(item => item.kind === kind))
    return missing.length ? { assertion, result: "unproven", observed: `Reported as working, but without the agreed proof: ${missing.join(", ")}.` } : { assertion, result: "pass", observed: verdict.observed, ...(verdict.by ? { by: verdict.by } : {}), ...(verdict.lack ? { lack: verdict.lack } : {}) }
  })
}
