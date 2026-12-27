// When a task has used up its tries, a stronger model looks for the cause in
// what was recorded and changes something: the approach, the task or its size.
// Failing that the task is parked with a plain reason and other work goes on.
// There is no way out of here that asks a person.

import type { ActionResult, Assertion, Principal, Attempt, Finding, Handoff, Id, Millis, ModelPick, Patch, Profile, Question } from "../contract"
import type { PastRescue } from "../core/store"
import type { NewDecision } from "../core/flow"
import { readable } from "../git/patch"
import { independent } from "../judges"
import { aside, askFor, bool, fencedTo, integer, leaving, list, newTrail, oneOf, pickAt, shape, shareOf, text, type Decode, type Models, type Trail } from "./parse"
import { changePlan, draftFields, taskDraft, taskRules, TASK_FORM, type PlanChange, type PlanRules, type PlanStore, type TaskDraft } from "./tasks"
import { faultLine, lintContract, surfacesOf } from "./contract"
import { givenFaults } from "./given"
import { DATA_RULE, decisions, readings, similarity, TO_OWNER } from "./text"

/** How the decision begins that puts right what was agreed. */
export const CORRECTED = "Corrected what was agreed, because it could not all be true: "

export type RescueInput = {
  goal: Id
  task: Id
  /** Refused and accepted attempts on this task, oldest first. */
  attempts: Attempt[]
  handoffs: Handoff[]
  findings: Finding[]
  /** Output of the last failing check or gate. */
  output: string
  tests: Patch | null
  change: Patch | null
  past: PastRescue[]
  /** What a person decided about the task or its goal. */
  answers: Question[]
  rules: PlanRules
  /** From cheapest to strongest. Each further rescue of a task uses a stronger one. */
  rescuers: ModelPick[]
  /** Who may confirm that what was agreed contradicts itself, in the order they are asked. Without anybody it stays as it is. */
  checkers: ModelPick[]
  /** With "other-model" the one that answered must not be the one that proposed it. */
  judges?: Profile["judges"]
}

/** Puts right how an agreed behaviour was written down. Says why when it may not. Then nothing has changed. */
export type Correct = (goal: Id, changed: Corrected[], decision: NewDecision) => Pick<ActionResult, "ok" | "note">
export type Corrected = Pick<Assertion, "id" | "behaviour">

export type Rescued =
  /** Try the same task again, with this at the top of the next brief. `newTests` when the tests must be written again first. */
  | { result: "new_approach"; /** For the owner, or "". */ says: string; instruction: string; newTests: boolean; rescue: PastRescue; decision: NewDecision; trail: Trail }
  /** The plan was changed in the store, or what was agreed was put right. */
  | { result: "repair" | "split" | "drop" | "correct"; says: string; rescue: PastRescue; decision: NewDecision; trail: Trail }
  /** A good change was found, but the plan was not open for it just now, for the reason given. Nothing changed. */
  | { result: "not_applied"; detail: string; /** What was tried, for the next rescuer. */ rescue: PastRescue; trail: Trail }
  /** Other work continues. `reason` is shown to people as it is. `own` when the rescuer wrote it, and not this code. */
  | { result: "parked"; reason: string; own: boolean; decision: NewDecision; trail: Trail }
  | { result: "infra"; detail: string; trail: Trail }

type Repair = Extract<PlanChange, { way: "repair" }>["spec"]
type Answer = {
  says: string; cause: string; evidence: number[]; way: "new_approach" | "repair" | "split" | "drop" | "correct" | "park"
  instruction: string; newTests: boolean; changes: Repair; into: TaskDraft[]; corrected: Corrected[]
}

/** Only the fields that change are sent. */
const repairShape: Decode<Repair> = (value, at, faults) => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) { faults.push(`${at} must be an object with the fields that change`); return {} }
  const result: Record<string, unknown> = {}
  for (const [key, given] of Object.entries(value)) {
    if (!Object.hasOwn(draftFields, key)) faults.push(`${at} has a field "${key}" that a task does not have`)
    else result[key] = draftFields[key as keyof typeof draftFields](given, `${at}.${key}`, faults)
  }
  return result as Repair
}
const answerShape = leaving<Answer>({ says: "" }, shape<Answer>({
  says: aside(400), cause: text(15, 600), evidence: list(integer, 1, 20), way: oneOf(["new_approach", "repair", "split", "drop", "correct", "park"]),
  instruction: text(0, 6000), newTests: bool,
  changes: repairShape, into: list(taskDraft, 0, 8),
  corrected: list(shape<Corrected>({ id: text(1, 40), behaviour: text(20, 2000) }), 0, 5),
}))

const system = (rules: PlanRules): string => `One task of a larger plan keeps failing. Find out why from the recorded attempts, then change something. Another try at the same thing is a waste.
Very often the task itself is wrong: a file is needed that it may not write, the tests or the check ask for something else than the goal, two instructions contradict each other, or it is too big. Then change the task. If the task is right and the attempts all went wrong the same way, give a different approach.
Choose one "way":
- "new_approach": the task is right. "instruction" tells the next author exactly what to do differently, with signatures or steps. Set "newTests" to true when the tests themselves are wrong and must be written again.
- "repair": "changes" holds only the fields of the task that change, complete.
- "split": "into" holds 2 to 8 complete tasks that replace it. In "depends" use their keys, or ids of tasks in the plan.
- "drop": only when the rest of the plan already does everything this task was for.
- "correct": only when the assertions cannot all be true in one product: two of them contradict each other, or one contradicts itself, its own title or what a person decided. "corrected" holds the id and the whole new "behaviour" of each one that is wrong, changed no further than needed. "instruction" says which two statements cannot both be true. When the text of the task repeats the mistake, "changes" holds the fields of it that change. Somebody else checks it before it counts. That an assertion is hard to meet is no reason.
- "park": only when nothing above can work with the files, checks and models there are. "instruction" then says in plain words, for somebody who does not program, what is missing and what stays undone. Do not ask anything.
Leave what does not belong to your choice empty: "instruction" "", "newTests" false, "changes" {}, "into" [], "corrected" [].
The assertions are agreed and cannot be weakened, and neither can a check that is right.
"evidence" lists the numbers of the attempts that show the cause.
"says" tells the owner of the product in one or two sentences why this part takes longer and what happens now. ${TO_OWNER}
Rules for every changed or new task, checked by a program:
${taskRules(rules)}
${DATA_RULE}
Answer with one JSON object only: {"says":"...","cause":"the real cause in one sentence","evidence":[12],"way":"repair","instruction":"","newTests":false,"changes":{"paths":["src/x.ts"]},"into":[],"corrected":[]}
${TASK_FORM}`

const CONFIRM = `People agreed on a list of behaviours, and somebody says that no product can show all of them. They propose to write one or more in another way. You did not write any of it. Decide both, from the text alone:
- "contradiction": work out by hand what the product shows after each step, for each behaviour named. True only when the old text cannot be true together with another behaviour, with its own title or with what a person decided. That it is hard, slow or odd is no contradiction.
- "faithful": true only when the new text fits its title, asks for everything else that the old one asked for just as exactly, and contradicts none of the others.
${DATA_RULE}
Answer with one JSON object only: {"contradiction":true,"faithful":true,"why":"in one to three plain sentences"}`
const confirmShape = shape<{ contradiction: boolean; faithful: boolean; why: string }>({ contradiction: bool, faithful: bool, why: text(15, 900) })

export async function rescueTask(deps: { models: Models; store: PlanStore; correct: Correct; newId: () => Id; now: () => Millis; actor: Principal }, input: RescueInput): Promise<Rescued> {
  const { goal, task, rules, past } = input, trail = newTrail()
  const decided = (summary: string, why: string): NewDecision => ({ class: "engineering", by: deps.actor, summary, why, task })
  const park = (reason: string, own: boolean): Rescued => ({ result: "parked", reason, own, decision: { ...decided(`Parked ${task}`, reason), ...(own ? {} : { by: "system" as const }) }, trail })
  const plan = deps.store.plan(goal), current = plan.find(t => t.id === task)
  if (!current) throw new Error(`Task ${task} is not in the plan of ${goal}.`)

  const known = new Set(input.attempts.map(a => a.id)), handoffs = new Map(input.handoffs.map(h => [h.attempt, h]))
  const history = input.attempts.slice(-8).map(a => {
    const left = handoffs.get(a.id)
    return { attempt: a.id, role: a.role, model: a.pick.model, outcome: a.outcome, reason: a.reason, detail: a.detail.slice(0, 1800), ...(left ? { author: { summary: left.summary, notDone: left.notDone, commands: left.commands.slice(-6) } } : {}) }
  })
  const agreed = rules.contract.assertions.filter(a => current.spec.fulfils.includes(a.id))
  const share = shareOf(deps.models.room, input.rescuers), cut = fencedTo(share)
  const prompt = [
    `# Files today\n${cut("files", rules.files.join("\n") || "none", 30_000)}`,
    `# Plan\n${cut("plan", JSON.stringify(plan.filter(t => t.status !== "canceled").map(({ id, status, spec }) => ({ id, status, title: spec.title, paths: spec.paths, testPaths: spec.testPaths, fulfils: spec.fulfils, depends: spec.depends }))), 40_000)}`,
    `# The task that fails: ${task}\n${cut("task", JSON.stringify(current.spec, null, 1), 30_000)}`,
    `# Assertions it must make true\n${JSON.stringify(agreed.map(({ requires: _, ...a }) => a))}`,
    readings(input.rules.contract.assumed),
    decisions(input.answers, Math.floor(20_000 * share)),
    past.length ? `# Already tried by you and not enough\n${cut("past", JSON.stringify(past), 10_000)}\nChoose something clearly different.` : "",
    `# Attempts, oldest first\n${cut("attempts", JSON.stringify(history, null, 1), 30_000)}`,
    input.findings.some(f => f.state === "open") ? `# Open findings\n${cut("findings", JSON.stringify(input.findings.filter(f => f.state === "open").map(({ where, what, example }) => ({ where, what, example }))), 20_000)}` : "",
    input.tests ? `# Tests now\n${cut("tests", readable(input.tests), 30_000)}` : "",
    input.change ? `# Last change\n${cut("change", readable(input.change), 30_000)}` : "",
    `# Last failing output\n${cut("output", input.output || "none", 12_000)}`,
  ].filter(Boolean).join("\n\n")

  const now = deps.now()
  // The ids given out while checking are kept, so what is checked is exactly what is stored.
  const apply = (answer: Answer) => {
    const change = changeOf(answer, task)
    return change && changePlan(plan, change, rules, { newId: deps.newId, actor: deps.actor, now })
  }
  let changed: ReturnType<typeof apply> = null
  const check = (answer: Answer): string[] => {
    const faults = answer.evidence.filter(id => !known.has(id)).map(id => `${id} is not one of the recorded attempts`)
    const uses: string[] = { new_approach: ["instruction"], repair: ["changes"], split: ["into"], drop: [], correct: ["instruction", "corrected"], park: ["instruction"] }[answer.way]
    const filled = { instruction: answer.instruction !== "", changes: Object.keys(answer.changes).length > 0, into: answer.into.length > 0, corrected: answer.corrected.length > 0 }
    for (const [field, isFilled] of Object.entries(filled)) {
      if (uses.includes(field) && !isFilled) faults.push(`"${field}" is empty, but "${answer.way}" needs it`)
      if (!uses.includes(field) && isFilled && !(answer.way === "correct" && field === "changes")) faults.push(`"${field}" does not belong to "${answer.way}"; leave it empty`)
    }
    if (answer.way === "correct") faults.push(...correctionFaults(answer.corrected))
    if (["new_approach", "correct", "park"].includes(answer.way)) {
      if (answer.instruction.length < 30) faults.push(`"instruction" is too short to act on`)
      if (past.some(p => p.way === answer.way && similarity(p.instruction, answer.instruction) >= 0.7)) faults.push("this was tried before and did not help; choose something clearly different")
    }
    if (answer.newTests && answer.way !== "new_approach") faults.push(`"newTests" only belongs to "new_approach"`)
    if (answer.way === "park" && answer.instruction.includes("?")) faults.push("do not ask anything; say what is missing and what stays undone")
    if (faults.length) return faults
    changed = apply(answer)
    return changed && !changed.ok ? changed.faults : []
  }

  const correctionFaults = (corrected: Corrected[]): string[] => {
    if (!input.checkers.length) return ["nobody is set who could check a correction, so choose another way"]
    const all = rules.contract.assertions, next = all.map(a => ({ ...a, ...corrected.find(c => c.id === a.id) }))
    return [
      ...corrected.filter(c => !agreed.some(a => a.id === c.id)).map(c => `${c.id} is not one of the assertions of this task`),
      ...corrected.filter((c, index) => corrected.findIndex(other => other.id === c.id) < index).map(c => `${c.id} is there twice`),
      ...corrected.filter(c => all.some(a => a.id === c.id && a.behaviour === c.behaviour)).map(c => `${c.id} still says the same`),
      // Its titles and what it speaks of were agreed already, so only the new words are looked at.
      ...lintContract(next, [...new Set([...surfacesOf(rules.profile.recipe, true), ...all.map(a => a.surface)])], JSON.stringify(all), new Set(all.map(a => a.id))).filter(fault => corrected.some(c => c.id === fault.id)).map(faultLine),
      ...next.filter(a => corrected.some(c => c.id === a.id)).flatMap(a => givenFaults(a).map(what => `${a.id}: ${what}`)),
    ]
  }

  const answer = await askFor(deps.models, { role: "rescuer", goal, task, pick: pickAt(input.rescuers, past.length), system: system(rules), prompt }, answerShape, check, trail)
  if (!answer.ok && answer.why === "infra") return { result: "infra", detail: answer.detail, trail }
  if (!answer.ok) {
    const last = input.attempts.filter(a => a.outcome === "refused").at(-1)
    return park(`Nobody found a repair that holds.${last ? ` It was last refused for: ${sentence(last.detail.slice(0, 300) || String(last.reason))}` : ""} Other work continues.`, false)
  }
  const { says, way, cause, instruction, newTests, evidence } = answer.value
  const why = `${sentence(cause)} Seen in ${evidence.length === 1 ? "attempt" : "attempts"} ${evidence.join(", ")}.`
  if (way === "park") return park(instruction, true)
  if (way === "new_approach") return { result: way, says, instruction, newTests, rescue: { way, cause, instruction }, decision: decided(`New approach for ${task}`, why), trail }
  if (way === "correct") {
    const { corrected } = answer.value, all = rules.contract.assertions, about = decided(`${CORRECTED}${corrected.map(c => c.id).join(", ")}`, why), rescue: PastRescue = { way, cause, instruction }
    const old = corrected.map(({ id, behaviour }) => { const { title, behaviour: before } = all.find(a => a.id === id)!; return { id, title, before, after: behaviour } })
    const judged = await askFor(deps.models, {
      role: "reviewer", goal, task, pick: input.checkers[0]!, system: CONFIRM,
      prompt: [`# Everything that was agreed\n${cut("agreed", JSON.stringify(all), 60_000)}`, readings(input.rules.contract.assumed), decisions(input.answers, Math.floor(20_000 * share)), `# What is said to be impossible\n${cut("claim", instruction, 6000)}`, `# How it would be written instead\n${cut("proposal", JSON.stringify(old, null, 1), 20_000)}`].filter(Boolean).join("\n\n"),
    }, confirmShape, () => [], trail)
    if (!judged.ok && judged.why === "infra") return { result: "infra", detail: judged.detail, trail }
    // Its provider gave the question to the model that proposed the correction. That one cannot confirm it.
    if (judged.ok && input.judges === "other-model" && !independent([{ ...input.checkers[0]!, model: judged.model }], [{ ...pickAt(input.rescuers, past.length), model: answer.model }]).length) return { result: "not_applied", detail: `Nobody else could check the correction of what was agreed: ${judged.model} answered, which also proposed it.`, rescue, trail }
    if (!judged.ok || !judged.value.contradiction || !judged.value.faithful) return { result: "not_applied", detail: judged.ok ? `Whoever checked the correction of what was agreed did not follow it: ${judged.value.why}` : judged.detail, rescue, trail }
    const decision = { ...about, class: "scope" as const, why: `${why} ${old.map(({ id, before, after }) => `${id} said: ${before} It now says: ${after}`).join(" ")}` }
    const stored = deps.correct(goal, corrected, decision)
    if (!stored.ok) return { result: "not_applied", detail: stored.note, rescue, trail }
    const text = changed as ReturnType<typeof apply>
    if (text?.ok) deps.store.change(goal, { update: text.update, add: text.add, cancel: text.cancel }, { ...text.decision, why })
    return { result: way, says, rescue, decision, trail }
  }
  const done = changed as ReturnType<typeof apply>
  if (!done?.ok) throw new Error("A plan change was accepted without being checked.")
  const decision = { ...done.decision, why }
  const stored = deps.store.change(goal, { update: done.update, add: done.add, cancel: done.cancel }, decision)
  if (!stored.ok) return { result: "not_applied", detail: stored.note, rescue: { way, cause, instruction: `${decision.summary}. This was not carried out: ${stored.note}` }, trail }
  return { result: way, says, rescue: { way, cause, instruction: decision.summary }, decision, trail }
}

const sentence = (text: string): string => (/[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`)

function changeOf(answer: Answer, task: Id): PlanChange | null {
  if (answer.way === "repair" || (answer.way === "correct" && Object.keys(answer.changes).length)) return { way: "repair", task, spec: answer.changes, why: answer.cause }
  if (answer.way === "split") return { way: "split", task, into: answer.into, why: answer.cause }
  if (answer.way === "drop") return { way: "drop", task, why: answer.cause }
  return null
}
