// How a goal and its parts are said. The record keeps ids, steps and sentences of the engine, and none of them is for a
// person. They are turned into words here and nowhere else.

import type { Item, Output } from "../calls"
import { stateOfTask, type State } from "../states"

export type GoalPicture = Output<"goals.get">
export type Goal = GoalPicture["goal"]
export type Task = GoalPicture["tasks"][number]
export type Question = GoalPicture["questions"][number]
export type Agreed = NonNullable<GoalPicture["contract"]>
export type Check = NonNullable<GoalPicture["validation"]>
export type Seen = Item<"proof.list">
export type Agent = Item<"agents.list">
export type Planned = Output<"plans.get">["tasks"][number]

/** How a task is. The states were made for the record of before, which calls the project a workstream. */
export const stateOf = (task: Task): State => stateOfTask({ ...task, workstream: task.project })

/** What stands behind an id: "point 4", "“Find plants by Latin name”". */
export type Names = ReadonlyMap<string, string>

/** Everything of this goal that the record calls by an id. */
export function namesOf({ contract, tasks }: { contract: GoalPicture["contract"]; tasks: readonly Pick<Task, "id" | "title">[] }): Names {
  const names = new Map<string, string>()
  contract?.assertions.forEach((each, i) => names.set(each.id, `point ${i + 1}`))
  for (const task of tasks) names.set(task.id, `“${task.title}”`)
  return names
}

const SAID = /^The engine says: "([\s\S]*)"$/
const ID = /[A-Za-z][A-Za-z0-9]*(?:[-_][A-Za-z0-9]+)*/g
const COMMIT = /\s*\b(?:(?:as|at|to|in)\s+)?(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b/g
/** "VAL-LIST-001 through VAL-LIST-004", "VAL-LIST-001..004". */
const RANGE = /\b(VAL-[A-Z0-9]+(?:-[A-Z0-9]+)*?-?)(\d+)(?:\s*(?:through|to|\.\.|–)\s*(?:\1)?)(\d+)\b/g
/** A colleague by its seat: "tester-1". */
const SEAT = /^(?:foreman|orchestrator|planner|coder|senior|tester|user_tester|reviewer|rescuer|explorer|integrator|learner)-\d+$/
/** What only the record calls things: a proof by its number, a try by its number, a fault by its code. */
const RECORD: readonly (readonly [RegExp, string])[] = [
  [/\s*\((?:proof|evidence)\s+[0-9a-f]{6,}\)/gi, ""],
  [/\b(?:proof|evidence)\s+[0-9a-f]{6,}\b/gi, "what was seen"],
  [/\battempts\s+\d+(?:\s*(?:,|and)\s*\d+)*/gi, "earlier tries"],
  [/\battempt\s+\d+\b/gi, "an earlier try"],
  [/(?<=\b(?:close|reproduce|finding|fault) )F\d+\b|\bF\d+(?='s\b| reporter\b)/g, "a fault"],
]

/**
 * A sentence of a colleague without what only the record calls things: a point by its number, a task by its title, and no
 * number of a proof or a try. Its words and its lines stay as they are.
 */
export function noIds(text: string, names: Names): string {
  const ranged = text.replace(RANGE, (_, head: string, from: string, to: string) => {
    const [a, b] = [names.get(`${head}${from}`), names.get(`${head}${to.padStart(from.length, "0")}`)]
    return a?.startsWith("point ") && b?.startsWith("point ") ? `points ${a.slice(6)} to ${b.slice(6)}` : "several points"
  })
  return RECORD.reduce((said, [what, word]) => said.replace(what, word), ranged).replace(ID, (word) => names.get(word) ?? (/^VAL-/.test(word) ? "a point" : SEAT.test(word) ? "a colleague" : word))
}

/**
 * A sentence of the record as a person would say it: a point by its number, a task by its title, and no commit. It is
 * only for text that nobody wrote for a person. What a colleague said to people keeps its form: see `noIds`.
 */
export function tidy(text: string, names: Names): string {
  const said = SAID.exec(text.trim())?.[1] ?? text
  const plain = noIds(said.replace(COMMIT, ""), names)
  // Only a mark that ends a word loses the space before it: "from ./help" keeps it.
  const clean = plain.replace(/[ \t]{2,}/g, " ").replace(/ +([.,:;])(?=\s|$)/g, "$1").trim()
  return clean.charAt(0).toUpperCase() + clean.slice(1)
}

/** A colleague writes a sentence for the owner, and under a line of dashes what other colleagues need to go on. */
export function forOwner(text: string): { says: string; more: string } {
  const at = text.indexOf("\n\n---\n\n")
  return at < 0 ? { says: text, more: "" } : { says: text.slice(0, at).trim(), more: text.slice(at + 7).trim() }
}

/** "point 4", "points 1 and 3", "points 1, 2 and 4". */
export function pointsSaid(numbers: readonly number[]): string {
  const all = [...numbers].sort((a, b) => a - b)
  if (all.length < 2) return `point ${all[0] ?? ""}`.trim()
  return `points ${all.slice(0, -1).join(", ")} and ${all.at(-1)}`
}

/** What a kind of colleague is there for. A kind that nobody knows yet has no words, and its own name says enough. */
const WORK: Record<string, string> = {
  planner: "makes the plan",
  tester: "writes the tests",
  coder: "makes things",
  senior: "makes what is hard",
  reviewer: "reads the work of others",
  user_tester: "tries things out",
  rescuer: "finds another way",
  explorer: "looks things up",
  orchestrator: "leads the work",
}
export const workOf = (role: string): string => WORK[role] ?? ""

const AT_IT: Record<string, (title: string) => string> = {
  planner: () => "Makes the plan",
  tester: (title) => `Writes down when ${title} is right`,
  coder: (title) => `Makes ${title}`,
  senior: (title) => `Makes ${title}`,
  reviewer: (title) => `Reads ${title}`,
  user_tester: () => "Tries every point, the way a customer would",
  rescuer: (title) => `Looks for another way for ${title}`,
}

/** What a colleague does now, as a sentence without its name. "" when nothing can be said. */
export function doing(agent: Pick<Agent, "role" | "state" | "task" | "activity">, names: Names): string {
  if (agent.state === "waiting") return "Waits for an answer"
  if (agent.state === "idle") return "Free now"
  const task = agent.task === null ? undefined : names.get(agent.task)
  const say = AT_IT[agent.role]
  // Without its task only what the record says is left.
  return say && (task || say.length === 0) ? say(task ?? "") : tidy(agent.activity, names)
}

/** What happens at a step: with the name of who does it, or while nobody does it yet. */
const STEP: Record<string, { by: (who: string) => string; open: string }> = {
  tests: { by: (who) => `${who} writes down when it is right`, open: "Next somebody writes down when it is right" },
  code: { by: (who) => `${who} makes it`, open: "Waits for somebody who makes it" },
  check: { by: () => "It is made. Its tests run", open: "It is made. Its tests come next" },
  review: { by: (who) => `${who} reads it`, open: "It is made. Somebody else reads it next" },
  merge: { by: () => "It goes into the project", open: "It goes into the project next" },
  rescue: { by: (who) => `${who} looks for another way`, open: "It did not work. Somebody looks for another way" },
}

export type Stands = { state: State; says: string }

/** How a task is, and the one sentence below its title. `who` is the name of the colleague that is at it. */
export function standsTask(task: Task, names: Names, who: string | null, going: boolean): Stands {
  const state = stateOf(task)
  const step = STEP[task.stage]
  switch (state) {
    case "done":
      return { state, says: "In the project" }
    case "canceled":
      return { state, says: "Put aside" }
    case "waiting":
      return { state, says: "Waits for your answer" }
    case "stuck":
      return { state, says: "It does not get on. Try it again, or leave it out" }
    case "blocked":
    case "todo": {
      const before = task.blockedBy.flatMap((id) => names.get(id) ?? [])
      if (before.length) return { state: "blocked", says: `After ${before.length > 1 ? `${before.slice(0, -1).join(", ")} and ${before.at(-1)}` : before[0]}` }
      return { state, says: who && step ? step.by(who) : going ? "Its turn comes next" : "Not started" }
    }
    default:
      // A mark says that somebody is at it only when somebody is.
      if (!step) return { state: who ? "working" : state, says: who ? `${who} is at it` : "" }
      return who ? { state: "working", says: step.by(who) } : { state, says: step.open }
  }
}

const SEEN: Record<Agreed["assertions"][number]["surface"], string> = { web: "Tried in a browser", http: "Tried over the network", cli: "Tried on the command line", desktop: "Tried in the app", check: "Shown by the tests of the project" }
/** How a point was seen, in a few words. */
export const seenHow = (surface: keyof typeof SEEN): string => SEEN[surface]

/** A size as people say it. */
export const sizeOf = (bytes: number): string => (bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1_000))} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`)

/** Files of proof by what they are to a person. */
const KEPT: Record<Seen["kind"], string> = { screenshot: "Picture", video: "Recording", trace: "Recording of every step", network: "What went over the network", command: "What the command printed", http: "What was asked and answered", log: "What was written down", mail: "The mail that arrived" }
export const keptAs = (kind: Seen["kind"]): string => KEPT[kind]

const TRY: Record<string, { now: string; did: string }> = {
  tester: { now: "writes down when it is right", did: "wrote down when it is right" },
  coder: { now: "makes it", did: "made it" },
  senior: { now: "makes it", did: "made it" },
  reviewer: { now: "reads it", did: "read it" },
  rescuer: { now: "looks for another way", did: "looked for another way" },
  user_tester: { now: "tries it like a customer", did: "tried it like a customer" },
}
type Try = Pick<Item<"attempts.list">, "step" | "outcome">
/** One try of a colleague at a task, after its name: "made it", "made it, and it was sent back". */
export function tried({ step, outcome }: Try): string {
  const { now, did } = TRY[step] ?? { now: "works on it", did: "worked on it" }
  if (outcome === "running") return now
  if (outcome === "rejected") return `${did}, and it was sent back`
  if (outcome === "infra") return "was interrupted, and not because of the work"
  if (outcome === "stopped") return "was stopped"
  return did
}

/** What stands with a try. Where one was stopped the record begins with the id of who did it, and does not always have a reason. */
export function toldOf({ outcome, detail }: Pick<Item<"attempts.list">, "outcome" | "detail">): string {
  if (outcome !== "stopped") return detail
  const why = detail.replace(/^[a-z]+:[^:\s]+: /, "")
  return why === "no reason given" ? "" : why
}
