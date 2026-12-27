// What stands on Home, in which order, and in which words. No view and no call: only what follows from what was read.

import type { Item, Output } from "../calls"
import type { Factory } from "../factory"
import { clock, dayLabel } from "../format"
import { isOver, type State, stateOfGoal } from "../states"
import type { Who } from "../ui/Faces"
import { inWords } from "../words"

export type Goal = Item<"goals.list">
export type Task = Item<"tasks.list">
export type Agent = Item<"agents.list">
export type GoalPicture = Output<"goals.get">
export type Project = Output<"factory.status">["projects"][number]

/** Where something is: which project, at which factory. */
export type Place = { factory: Factory; project: Pick<Project, "id" | "name"> }
/**
 * A goal with what is known of the work in it. `picture` is what was agreed and proven. It comes a moment later. `others`:
 * what it asks is for somebody else to answer, so nothing here may say that it waits for you.
 */
export type Work = Place & { goal: Goal; tasks: readonly Task[]; agents: readonly Agent[]; picture: GoalPicture | null; others?: boolean }

export const keyOf = ({ factory, project }: Place, id: string): string => `${factory.id}/${project.id}/${id}`

const DAY = 86_400_000

// ── What waits for you ───────────────────────────────────────────────────────

/** The first sentence of Home. `unknown`: at how many places it could not be found out what waits. Then nobody is told that nothing does. */
export function headOf(waits: number, unknown: number): string {
  if (waits) return `${inWords(waits)} ${waits === 1 ? "thing waits" : "things wait"} for you`
  return unknown ? "We do not know yet what waits for you" : "Nothing waits for you"
}

// ── What is new ──────────────────────────────────────────────────────────────

const small = (count: number): string => inWords(count).toLowerCase()
const some = (count: number, one: string, many: string): string => `${small(count)} ${count === 1 ? one : many}`

export type News = { finished: number; proven: number; broke: number }

/** What was finished and what was tried since then. `pictures` are the goals that were looked at more closely. */
export function newsOf(goals: readonly Goal[], pictures: readonly GoalPicture[], since: number): News {
  const checks = pictures.flatMap(({ validation }) => (validation?.ended && validation.ended >= since ? validation.verdicts : []))
  return {
    finished: goals.filter(({ state, updated }) => state === "done" && updated >= since).length,
    proven: checks.filter(({ result, proof }) => result === "pass" && proof.length).length,
    broke: checks.filter(({ result }) => result === "fail").length,
  }
}

/** At most two facts. What went wrong is never the one that is left out. */
export function factsOf({ finished, proven, broke }: News): string[] {
  return [
    finished ? some(finished, "goal was finished", "goals were finished") : "",
    broke ? some(broke, "promise did not hold when it was tried", "promises did not hold when they were tried") : "",
    proven ? (broke ? some(proven, "was proven", "were proven") : some(proven, "promise was proven", "promises were proven")) : "",
  ].filter(Boolean).slice(0, 2)
}

/** "yesterday, 18:20", inside a sentence. */
function moment(at: number, now: number): string {
  const day = dayLabel(at, now)
  return day === "Today" ? clock(at) : `${day === "Yesterday" ? "yesterday" : day}, ${clock(at)}`
}

/** What happened since you last looked. `at` is null for who looks for the first time: then it is about the last day. `whole` is false when not everything could be read. */
export function sinceOf(at: number | null, now: number, news: News, whole = true): string {
  const facts = factsOf(news).join(" and ")
  if (at === null) return facts ? `In the last day ${facts}.` : ""
  return facts ? `Since ${moment(at, now)}: ${facts}.` : whole ? `Nothing new since ${moment(at, now)}.` : ""
}
/** From when on something is new. */
export const newFrom = (at: number | null, now: number): number => at ?? now - DAY

// ── What is on its way ───────────────────────────────────────────────────────

const workingIn = ({ agents, tasks }: Work): Agent[] => agents.filter(({ state, task }) => state === "working" && tasks.some(({ id }) => id === task))
export const facesOf = (work: Work): Who[] => workingIn(work).map(({ id, name }) => ({ id, name }))
/** Held up by nothing that it names, and not by a question either. The same rule as `stateOfTask`. */
const stuckTask = ({ tasks }: Work): Task | undefined => tasks.find(({ stage, waiting, blockedBy }) => stage === "blocked" && !waiting && !blockedBy.length)

export const markOf = (work: Work): State => stateOfGoal(work.others ? { ...work.goal, questions: 0 } : work.goal, { working: workingIn(work).length > 0, stuck: !!stuckTask(work) })

/** How many points of a goal are proven, of those that were agreed. Null: nothing was agreed yet, or it is not known. */
export function provenIn({ goal, picture }: Pick<Work, "goal" | "picture">): { proven: number; wrong: number; all: number } | null {
  // A list that nobody agreed with yet is no promise.
  if (!picture?.contract || ["draft", "contract", "planned"].includes(goal.state)) return null
  const points = new Set(picture.contract.assertions.map(({ id }) => id))
  const said = picture.validation?.verdicts.filter((each) => points.has(each.assertion)) ?? []
  // Somebody says that it holds. Without something to look at that is no proof, here as on the page of the goal.
  return { proven: said.filter(({ result, proof }) => result === "pass" && proof.length).length, wrong: said.filter(({ result }) => result === "fail").length, all: points.size }
}

const names = (all: readonly string[]): string => (all.length < 2 ? (all[0] ?? "") : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`)

/** What happens in a goal now, in one sentence or two. The service says it in its own words, which are not for here. */
export function saysOf(work: Work): string {
  const { goal } = work
  if (goal.state === "draft" || goal.state === "contract") return "Quin reads it, and writes down what done means."
  if (goal.state === "paused") return "Paused. Nothing new starts in it until somebody goes on."
  if (goal.state === "planned") return goal.questions ? (work.others ? "Work starts when a member or an owner agrees." : "Work starts when you agree.") : "It is planned. Nobody has begun."
  const held = stuckTask(work)
  if (held) return `“${held.title}” does not get on. Open it to see what holds it up.`

  const busy = workingIn(work)
  const wrong = provenIn(work)?.wrong ?? 0
  const who = names(busy.map(({ name }) => name))
  if (wrong) return `${wrong === 1 ? "One promise" : `${inWords(wrong)} promises`} did not hold when ${wrong === 1 ? "it was" : "they were"} tried. ${who ? `${who} ${busy.length === 1 ? "repairs" : "repair"} it.` : "It is being repaired."}`
  if (goal.state === "validating") return "Everything is made. Now it is tried from start to end."
  const [one] = busy
  if (busy.length === 1 && one) {
    const task = work.tasks.find(({ id }) => id === one.task)
    if (task) return `${one.name} ${{ review: "reads", check: "tries" }[task.stage] ?? "works on"} “${task.title}”.`
  }
  if (who) return `${who} work on it.`
  const { all, done } = goal.tasks
  if (!all) return "The plan is being made."
  return done === all ? "Everything is made. Next it is tried from start to end." : `${done} of ${all} ${all === 1 ? "piece" : "pieces"} ${done === 1 || all === 1 ? "is" : "are"} made. The next one starts by itself.`
}

const WAITING = ["planned", "paused"]
/** Those that move, the newest first, then those that only wait their turn. What does not get on is told further down. */
export function onItsWay(all: readonly Work[]): { moves: Work[]; turn: Work[]; stuck: Work[] } {
  const live = [...all].filter(({ goal }) => !isOver(goal)).sort((a, b) => b.goal.created - a.goal.created || a.goal.id.localeCompare(b.goal.id))
  const stuck = live.filter((work) => markOf(work) === "stuck")
  const rest = live.filter((work) => !stuck.includes(work))
  // A list to agree with stands among what waits for you, and once is enough.
  const told = rest.filter(({ goal, others }) => goal.state !== "planned" || !goal.questions || others)
  return { moves: told.filter(({ goal }) => !WAITING.includes(goal.state)), turn: told.filter(({ goal }) => WAITING.includes(goal.state)), stuck }
}

// ── What does not go well ────────────────────────────────────────────────────

type Hold = Project["holds"][number]
/** Why nothing new starts, in words for who does not know the machine. The amounts and names behind it are not for here. */
const HOLDS: Record<Hold["reason"], string> = {
  person: "Somebody paused it. It goes on when an owner says so.",
  limit: "What may be used today is used up. It goes on by itself when there is room again, or when an owner allows more.",
  credentials: "A sign-in that the work needs is missing or has ended.",
  integrity: "Something in its record does not fit. An owner has to look at it before it goes on.",
  environment: "Something that the work needs is missing on its computer.",
  update: "It is being updated, and goes on by itself.",
  restored: "It was put back from a copy. An owner has to look at it before it goes on.",
  moved: "It moved to another computer, and works there.",
}
export const whyOnHold = ({ holds }: Pick<Project, "holds">): string => holds.map(({ reason }) => HOLDS[reason] ?? "Nothing new starts there.").join(" ")
