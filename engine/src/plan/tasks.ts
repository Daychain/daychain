// A frozen contract becomes tasks. Fixed rules make sure every assertion has a
// task, tasks that run side by side cannot collide, and a coder never owns the
// tests that judge it. When a task turns out impossible the plan changes, never
// the contract.

import type { ActionResult, Principal, Contract, Id, Kernel, Millis, ModelPick, Profile, Task, TaskSpec } from "../contract"
import type { NewDecision } from "../core/flow"
import { guards } from "../core/globs"
import { HOUSE, needTests } from "../core/rules"
import { intact, type GoalText } from "./contract"
import { aside, askFor, bullets, fencedTo, leaving, list, newTrail, oneOf, pickAt, shape, shareOf, text, type Decode, type Models, type Trail } from "./parse"
import { filesIn, forTests, overlapAny, pathFault } from "./paths"
import { DATA_RULE, isOrder, once, readings, TO_OWNER, vagueWords, words } from "./text"

/** Proof that needs eyes. Narrow on purpose: a product may well be about videos, reviewers and browsers. */
const ASKS_TO_LOOK = /\breview runner\b|\bthe reviewer (?:must|has to|should|needs to) (?:run|open|record|capture|watch|look|try)\b|\b(?:video|screenshot|picture|recording|browser|visual)s? (?:evidence|proof)\b|\b(?:evidence|proof) (?:from|in|of|by) (?:a |the )?(?:\w+ )?(?:video|screenshot|picture|recording|browser)s?\b/i
const MAX_TASKS = 40, MAX_FILES = 8, MAX_FULFILS = 12, FIX_ROUNDS = 3

/** A task as planning sees it. A drafted task uses its key, such as T1, as id until the engine gives it a real one. */
export type PlanTask = Pick<Task, "id" | "spec" | "status"> & { /** What the one who made it tells whoever picks it up. Only on new tasks. */ kickoff?: string }

export type PlanRules = {
  contract: Contract
  profile: Pick<Profile, "recipe" | "paths" | "limits">
  /** Files in the repository today. */
  files: string[]
}

/** The profile and recipe say what agents may do, so agents never write there. */

export function lintPlan(plan: PlanTask[], rules: PlanRules): string[] {
  const { contract, profile, files } = rules
  const faults: string[] = []
  const live = plan.filter(task => task.status !== "canceled"), byId = new Map(live.map(task => [task.id, task]))
  if (byId.size !== live.length) return ["two tasks have the same id"]
  if (live.length > MAX_TASKS) faults.push(`${live.length} tasks; at most ${MAX_TASKS}`)

  const agreed = new Set(contract.assertions.map(a => a.id)), covered = new Set(live.flatMap(task => task.spec.fulfils))
  for (const id of agreed) if (!covered.has(id)) faults.push(`${id} is not fulfilled by any task`)

  const before = ancestors(live), tests = live.flatMap(task => task.spec.testPaths), known = [...files, ...tests]
  const titles = new Map<string, Id>()
  // Merged work can no longer collide or change, so only its coverage counts.
  for (const { id, spec } of live.filter(task => task.status !== "done")) {
    const add = (what: string): void => { faults.push(`${id}: ${what}`) }
    const titleKey = words(spec.title).join(" "), first = titles.get(titleKey)
    if (first) add(`has the same title as ${first}`)
    titles.set(titleKey, id)

    if (!Object.hasOwn(profile.recipe.checks, spec.check)) add(`check "${spec.check}" does not exist; choose from ${Object.keys(profile.recipe.checks).join(", ")}`)
    for (const point of spec.accept) for (const word of vagueWords(point)) add(`"${word}" in an acceptance point cannot be checked`)
    const look = spec.accept.map(point => ASKS_TO_LOOK.exec(point)?.[0]).find(Boolean)
    if (look) add(`"${look}" in an acceptance point asks for something that nobody who writes or reviews a change can bring; how it looks and works in a browser is tried after the merge. Say what the code or a check has to show`)

    for (const assertion of spec.fulfils) if (!agreed.has(assertion)) add(`${assertion} is not in the contract`)
    if (new Set(spec.fulfils).size !== spec.fulfils.length) add("lists an assertion twice")
    if (spec.fulfils.length > MAX_FULFILS) add(`fulfils ${spec.fulfils.length} assertions; split it so that each task has at most ${MAX_FULFILS}`)
    if (spec.kind !== "chore" && !spec.fulfils.length) add(`a ${spec.kind} must fulfil at least one assertion`)
    if (spec.kind === "chore" && !spec.fulfils.length && !live.some(task => task.spec.depends.includes(id))) add("is a chore that nothing depends on and that fulfils nothing; leave it out")
    if (spec.kind === "fix" && (!spec.fixOf || !byId.has(spec.fixOf))) add("a fix must name the task it repairs")
    if (spec.kind !== "fix" && spec.fixOf) add("only a fix may name a task it repairs")

    if (!spec.paths.length) add("has no paths to write")
    if ((spec.kind !== "chore" || spec.fulfils.length) && !spec.testPaths.length) add("needs testPaths, because its tests are written first by another agent")
    const bare = needTests(spec, profile.paths.untested)
    if (bare.length) add(`changes ${bare.join(", ")} without testPaths. ${profile.paths.untested!.length ? `Only ${profile.paths.untested!.join(", ")} may change without them` : "Nothing may change without them"}`)
    if (spec.paths.length > MAX_FILES || spec.testPaths.length > MAX_FILES) add(`names more than ${MAX_FILES} paths; split it`)
    for (const path of [...spec.paths, ...spec.testPaths]) {
      const fault = pathFault(path)
      if (fault) { add(`path "${path}" ${fault}`); continue }
      if (overlapAny([path], profile.paths.locked)) add(`path "${path}" is locked; no agent may change it`)
      if (overlapAny([path], profile.paths.promises)) add(`path "${path}" holds promises to customers; only a person may change it`)
      // A wide pattern may reach them too. Then the change itself goes to a person.
      if (guards(HOUSE, path)) add(`path "${path}" holds the instructions every agent follows; only a person may change it`)
    }
    const own = overlapAny(spec.testPaths, spec.paths)
    if (own) add(`"${own}" is both test and code; the coder may not write the tests that judge it`)
    // The tests are written first, so whatever a coder makes comes too late for them.
    for (const path of spec.testPaths.length ? spec.paths.filter(path => !overlapAny([path], tests) && forTests(path, known)) : []) add(`path "${path}" belongs to the tests, and they are written before the coder begins. Put it under testPaths, helpers and samples too, and name under paths the files of the product that the task may have to change`)

    for (const parent of spec.depends) if (!byId.has(parent)) add(`depends on ${parent}, which is not in the plan`)
    if (before.cyclic.has(id)) add("waits for itself through its dependencies")
    const made = [id, ...(before.of.get(id) ?? [])].flatMap(task => { const s = byId.get(task)?.spec; return s ? [...s.paths, ...s.testPaths] : [] })
    for (const path of filesIn([spec.goal, ...spec.accept].join("\n")).filter(path => forTests(path, known) && !spec.read.includes(path))) {
      if (!overlapAny([path], files) && !overlapAny([path], made)) add(`names "${path}", which its tests need, which does not exist and which no earlier task makes; put it under testPaths`)
    }
    for (const path of spec.read) {
      const fault = pathFault(path)
      if (fault) { add(`read "${path}" ${fault}`); continue }
      if (!overlapAny([path], files) && !overlapAny([path], made)) add(`reads "${path}", which does not exist and is not made by a task it depends on`)
    }
  }

  const open = live.filter(task => task.status !== "done")
  open.forEach((a, index) => {
    for (const b of open.slice(index + 1)) {
      // Even in order, one task's coder must not reach the tests that judge another.
      const testsOfB = overlapAny(b.spec.testPaths, a.spec.paths), testsOfA = overlapAny(a.spec.testPaths, b.spec.paths)
      if (testsOfB) faults.push(`${a.id}: may write "${testsOfB}", which are the tests of ${b.id}`)
      if (testsOfA) faults.push(`${b.id}: may write "${testsOfA}", which are the tests of ${a.id}`)
      if (before.of.get(a.id)?.has(b.id) || before.of.get(b.id)?.has(a.id)) continue
      const both = overlapAny(writes(a).filter(path => !overlapAny([path], profile.paths.shared)), writes(b))
      if (both) faults.push(`${a.id} and ${b.id} both write "${both}" at the same time; give them separate files or make one depend on the other`)
    }
  })
  return faults
}

const writes = (task: PlanTask): string[] => [...task.spec.paths, ...task.spec.testPaths].filter(path => !pathFault(path))

function ancestors(plan: PlanTask[]): { of: Map<Id, Set<Id>>; cyclic: Set<Id> } {
  const parents = new Map(plan.map(task => [task.id, task.spec.depends])), of = new Map<Id, Set<Id>>(), cyclic = new Set<Id>()
  for (const { id } of plan) {
    const seen = new Set<Id>(), queue = [...(parents.get(id) ?? [])]
    for (let next = queue.pop(); next !== undefined; next = queue.pop()) if (!seen.has(next)) { seen.add(next); queue.push(...(parents.get(next) ?? [])) }
    if (seen.has(id)) cyclic.add(id)
    of.set(id, seen)
  }
  return { of, cyclic }
}

// ── Planning ─────────────────────────────────────────────────────────────────

const kinds = oneOf(["feature", "fix", "chore"]), sizes = oneOf([1, 2, 3])
/** The fields a model may write. Which task a fix repairs is known to the engine. */
export type TaskDraft = Omit<TaskSpec, "fixOf"> & { key: string; kickoff: string }
export const draftFields = {
  title: text(5, 100), says: aside(300), goal: text(40, 5000), accept: list(text(10, 1000), 1, 20),
  paths: list(text(1, 200), 0, 20), testPaths: list(text(1, 200), 0, 20), read: list(text(1, 200), 0, 20),
  check: text(1, 60), fulfils: list(text(1, 40), 0, 40), depends: list(text(1, 60), 0, 20), kind: kinds, difficulty: sizes,
}
export const taskDraft: Decode<TaskDraft> = leaving<TaskDraft>({ says: "" }, shape<TaskDraft>({ key: text(1, 60), kickoff: text(20, 1200), ...draftFields }))

const toPlan = ({ key, kickoff, says, ...spec }: TaskDraft): PlanTask => ({ id: key, status: "todo", spec: { ...spec, ...(says ? { says } : {}), fixOf: null }, kickoff })

export const TASK_FORM = `A task: {"key":"T1","title":"...","says":"...","goal":"...","accept":["..."],"paths":["src/x.ts"],"testPaths":["test/x.test.ts"],"read":[],"check":"test","fulfils":["VAL-LIST-001"],"depends":[],"kind":"feature","difficulty":1,"kickoff":"what you say to them"}`

export function taskRules(rules: PlanRules): string {
  const { recipe, paths, limits } = rules.profile
  return `- One idea per task and at most about ${limits.diffLines} changed lines, tests included. The fewest tasks that work, because each one has its own tester, coder, checks, reviewer and merge. When everything together stays well below that size, make it one task. A helper belongs to the task that uses it. Split what is larger, and what can really be built side by side.
- "title" and "says" are for the owner of the product, who does not program. "title" is what is true for somebody once the task is done, such as "Customers can book a free half-hour", and never an order to whoever builds it, such as "Add the booking form". "says" tells in one or two sentences what somebody can do or sees then and could not before; for groundwork, what it makes possible. ${TO_OWNER} Everything else in a task is for the colleagues who build it.
- Text in the product's own documents that tells people how to use what changes, such as a list of commands in the README, belongs to the task that changes it: name the file in "paths" and say it in "accept".
- "given" in an assertion is how the world is when somebody tries the finished product. A machine makes it so, with nothing but the README: for each sentence under "before" the README has to name the command, the setting or the request that does it, spelled out so that it can be typed. The task that fulfils the assertion builds that way where it does not exist yet, as something its people have a use for, and has README.md under "paths". Say in "accept" what the README then tells: how its people do such a thing with values of their own. It never repeats a sentence, a name or a password from an assertion, and says nothing about a trial. Where the product sends mail, it does so over SMTP to the server that the setting SMTP_URL names.
- The product gets nothing only so that it can be tried or tested: no sample or demo data, no test mode, no page that shows mail or signs somebody in, no setting for the clock. Tests bring what they need themselves.
- "goal" holds all judgement: exact names, signatures, messages, limits, error cases and order of steps. The worker sees only its own task and the assertions it fulfils. State the public interface, so that tests written first by another agent fit the code.
- "accept" lists points a program or reviewer can check. Whoever works on the task gets the assertions it fulfils word for word, so do not repeat them here: say what comes on top of them. Whoever writes or reviews a change has the files, the checks and a command line, and no browser, phone or person beside it. How the finished product looks and works in a browser is tried after the merge by somebody else, against the assertions. So never ask here or in "goal" for a picture, a recording, proof from a browser or somebody's look. No words such as "correctly", "properly" or "appropriate".
- "paths" are files or globs the coder writes, "testPaths" are those of the test author. They never overlap, in no pair of tasks. Everything the tests need besides the product, such as helpers, samples and stand-ins, goes under "testPaths": the tests are written first, so a coder makes it too late. A feature always has testPaths, and so does every other task that fulfils an assertion. At most ${MAX_FILES} of each.
- "read" names existing files, or files made by a task this one depends on.
- Tasks run at the same time. Two tasks that write the same file must be ordered with "depends". Otherwise keep them independent and never chain tasks just to have an order.${paths.shared.length ? ` Only these may be written by several at once: ${paths.shared.join(", ")}.` : ""}
- "check" is the name of one of these checks: ${Object.keys(recipe.checks).join(", ")}.
- "fulfils" lists assertion ids, at most ${MAX_FULFILS}. Every assertion is fulfilled by at least one task. One with the surface "check" is tried by nobody: only the tests in the "testPaths" of its tasks show it, so say in "goal" what they have to show. A feature fulfils at least one. A chore is groundwork that other tasks depend on.
${paths.untested ? `- A task without testPaths may change ${paths.untested.length ? `only these: ${paths.untested.join(", ")}` : "nothing"}. Put groundwork into the first task that needs it, where tests show that it works.\n` : ""}- "difficulty" is 1 for routine work, 2 for several interacting parts, 3 for hard design or subtle failure cases.
- "kickoff" is your message to the colleagues who pick the task up: why it matters, what to watch for, and where to start. Write it to them in the first person, in a few plain sentences. It adds no rules that are missing from the task.
- Never write to: ${[...paths.locked, ...paths.promises, ...HOUSE].join(", ")}.`
}

const plannerSystem = (rules: PlanRules): string => `You turn a frozen validation contract into tasks for coding agents that cannot ask questions. The assertions are agreed and cannot change.
Rules, checked by a program:
${taskRules(rules)}
${DATA_RULE}`

export type PlanResult =
  | { ok: true; tasks: PlanTask[]; rounds: number; lintFaults: string[]; trail: Trail }
  | { ok: false; why: "infra" | "unusable" | "not_frozen"; detail: string; rounds: number; lintFaults: string[]; trail: Trail }

export async function planTasks(deps: { models: Models }, input: { goal: GoalText; rules: PlanRules; planners: ModelPick[] }): Promise<PlanResult> {
  const { goal, rules } = input, trail = newTrail(), lintFaults: string[] = []
  let rounds = 0
  const fail = (why: "infra" | "unusable" | "not_frozen", detail: string): PlanResult => ({ ok: false, why, detail, rounds, lintFaults, trail })
  if (!intact(rules.contract) || rules.contract.goal !== goal.id) return fail("not_frozen", "Tasks can only be planned from this goal's own frozen contract, and the stored one does not match its digest.")

  const { recipe } = rules.profile, cut = fencedTo(shareOf(deps.models.room, input.planners))
  const brief = `# Goal ${goal.id}\n${cut("goal", `${goal.title}\n\n${goal.body}`, 20_000)}\n\n# Frozen assertions\n${JSON.stringify(rules.contract.assertions.map(({ requires: _, ...a }) => a))}\n\n${rules.contract.assumed?.length ? `${readings(rules.contract.assumed)}\n\n` : ""}# Checks\n${JSON.stringify(recipe.checks)}\nThe product runs as: ${JSON.stringify(recipe.services.map(s => ({ name: s.name, command: s.command, port: s.port })))}\n\n# Files today\n${rules.files.length ? cut("files", rules.files.join("\n"), 40_000) : "None. The first task creates the project."}`
  const ask = async <T>(prompt: string, decode: Decode<T>, check: (value: T) => string[]) =>
    askFor(deps.models, { role: "planner", goal: goal.id, task: null, pick: pickAt(input.planners, Math.max(0, rounds - 1)), system: plannerSystem(rules), prompt }, decode, check, trail)

  const titles = once((drafts: TaskDraft[]) => drafts.filter(({ title }) => isOrder(title)).map(({ key, title }) => `the title of ${key}, "${title}", is an order to whoever builds it; say what is true for somebody once it is done`))
  const first = await ask(`${brief}\n\n# Answer\nOne JSON object only: {"tasks":[...]}\n${TASK_FORM}`, shape({ tasks: list(taskDraft, 1, 60) }), value => [...doubled(value.tasks.map(t => t.key)), ...titles(value.tasks)])
  if (!first.ok) return fail(first.why, first.detail)
  let tasks = first.value.tasks

  for (;;) {
    rounds++
    const faults = lintPlan(tasks.map(toPlan), rules)
    if (!faults.length) return { ok: true, tasks: inOrder(tasks.map(toPlan)), rounds, lintFaults, trail }
    lintFaults.push(...faults)
    if (rounds > FIX_ROUNDS) return fail("unusable", `The plan still breaks the fixed rules: ${faults.join("; ").slice(0, 600)}`)
    const known = new Set(tasks.map(t => t.key))
    const fixed = await ask(
      `${brief}\n\n# Plan so far\n${JSON.stringify(tasks)}\n\n# What to correct\n${bullets(faults)}\n\n# Answer\nOne JSON object only: {"tasks":[only changed or new tasks, complete],"remove":["keys to leave out"]}\nKeep the key of a task you change. Do not send back unchanged ones.\n${TASK_FORM}`,
      shape({ tasks: list(taskDraft, 0, 60), remove: list(text(1, 60), 0, 60) }),
      value => [...doubled(value.tasks.map(t => t.key)), ...value.remove.filter(key => !known.has(key)).map(key => `${key} is not in the plan, so it cannot be removed`)])
    if (!fixed.ok) return fail(fixed.why, fixed.detail)
    const changed = new Map(fixed.value.tasks.map(t => [t.key, t]))
    tasks = [...tasks.map(t => changed.get(t.key) ?? t), ...fixed.value.tasks.filter(t => !known.has(t.key))].filter(t => !fixed.value.remove.includes(t.key))
  }
}

const doubled = (keys: string[]): string[] => [...new Set(keys.filter((key, index) => keys.indexOf(key) !== index))].map(key => `the key ${key} is used twice`)

/** Parents before children, otherwise in the order given. Expects a plan without cycles. */
export function inOrder(plan: PlanTask[]): PlanTask[] {
  const placed = new Set<Id>(), byId = new Map(plan.map(task => [task.id, task])), ordered: PlanTask[] = []
  const place = (task: PlanTask): void => {
    if (placed.has(task.id)) return
    placed.add(task.id)
    for (const parent of task.spec.depends) { const found = byId.get(parent); if (found) place(found) }
    ordered.push(task)
  }
  plan.forEach(place)
  return ordered
}

/** Hands a drafted plan to the kernel, which gives each task its real id. Stops at the first refusal and says which task it was. */
export async function createTasks(kernel: Kernel, goal: Id, plan: PlanTask[], actor: Principal): Promise<{ ok: boolean; note: string; ids: Record<string, Id> }> {
  const ids: Record<string, Id> = {}
  for (const task of inOrder(plan)) {
    const spec = { ...task.spec, depends: task.spec.depends.map(key => ids[key] ?? key) }
    const result = await kernel.run({ kind: "task.create", goal, spec }, actor)
    if (!result.ok || !result.id) return { ok: false, note: `${task.id} was not created: ${result.note}`, ids }
    ids[task.id] = result.id
  }
  return { ok: true, note: "", ids }
}

// ── Changing the plan ────────────────────────────────────────────────────────

export type PlanChange =
  | { way: "repair"; task: Id; spec: Partial<Omit<TaskSpec, "fixOf">>; why: string }
  | { way: "split"; task: Id; into: TaskDraft[]; why: string }
  | { way: "drop"; task: Id; why: string }

export interface PlanStore {
  /** Every task of the goal, whatever its status. */
  plan(goal: Id): PlanTask[]
  /**
   * In one transaction: writes the changed specs, adds the new tasks as ready,
   * cancels the others and records the decision. Says why when it cannot, for
   * example because a task is being worked on. Then nothing has changed.
   */
  change(goal: Id, change: { update: PlanTask[]; add: PlanTask[]; cancel: Id[] }, decision: NewDecision): Pick<ActionResult, "ok" | "note">
}

export type Changed = { ok: true; update: PlanTask[]; add: PlanTask[]; cancel: Id[]; decision: NewDecision } | { ok: false; faults: string[] }

/**
 * Works out a changed plan and checks it as a whole. The contract is only read:
 * a change that would leave an assertion without a task is refused.
 */
export function changePlan(plan: PlanTask[], change: PlanChange, rules: PlanRules, o: { newId: () => Id; actor: Principal; now: Millis }): Changed {
  const old = plan.find(task => task.id === change.task)
  if (!old || old.status === "canceled") return { ok: false, faults: [`${change.task} is not in the plan`] }
  if (old.status === "done") return { ok: false, faults: [`${change.task} is already merged; repair it with a new task`] }
  const update: PlanTask[] = [], add: PlanTask[] = [], cancel: Id[] = []
  const behind = plan.filter(task => task.status === "todo" && task.spec.depends.includes(old.id))
  let summary: string

  if (change.way === "repair") {
    const spec = { ...old.spec, ...change.spec }
    if (JSON.stringify(spec) === JSON.stringify(old.spec)) return { ok: false, faults: ["the repaired task is the same as the old one"] }
    update.push({ ...old, spec })
    summary = `Changed ${old.id}: ${Object.keys(change.spec).join(", ")}`
  } else if (change.way === "split") {
    if (change.into.length < 2) return { ok: false, faults: ["a split needs at least two tasks"] }
    const twice = doubled(change.into.map(t => t.key))
    if (twice.length) return { ok: false, faults: twice }
    const ids = new Map(change.into.map(part => [part.key, o.newId()]))
    for (const part of change.into) {
      const { id, spec, kickoff } = toPlan(part)
      // The parts take over the place of the old task, so they wait for nothing that waits for it.
      add.push({ id: ids.get(id) ?? id, status: "todo", spec: { ...spec, kind: old.spec.kind, fixOf: old.spec.fixOf, depends: spec.depends.map(key => ids.get(key) ?? key) }, ...(kickoff ? { kickoff } : {}) })
    }
    cancel.push(old.id)
    for (const task of behind) update.push({ ...task, spec: { ...task.spec, depends: [...task.spec.depends.filter(id => id !== old.id), ...ids.values()] } })
    summary = `Split ${old.id} into ${[...ids.values()].join(", ")}`
  } else {
    cancel.push(old.id)
    for (const task of behind) update.push({ ...task, spec: { ...task.spec, depends: [...new Set([...task.spec.depends.filter(id => id !== old.id), ...old.spec.depends])] } })
    summary = `Dropped ${old.id}: ${old.spec.title}`
  }

  const updated = new Map(update.map(task => [task.id, task]))
  const next = [...plan.map(task => updated.get(task.id) ?? (cancel.includes(task.id) ? { ...task, status: "canceled" as const } : task)), ...add]
  // Whether a goal may grow is the kernel's to decide, which can ask a person.
  // A plan that was made under older rules may break a newer one in a task that this change leaves alone. That is no reason to refuse the change.
  const known = new Set(lintPlan(plan, rules)), touched = [...update, ...add].map(task => `${task.id}:`), faults = lintPlan(next, rules).filter(fault => !known.has(fault) || touched.some(id => fault.startsWith(id)))
  if (faults.length) return { ok: false, faults }
  return { ok: true, update, add, cancel, decision: { class: "scope", by: o.actor, summary, why: change.why, task: old.id } }
}
