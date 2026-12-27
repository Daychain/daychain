// The sentences of "For you": how far an answer is, and what became of what you said. No view and no call.

import type { Output } from "../../../api/operations"
import type { Item } from "../calls"
import type { Goal } from "../home/order"
import type { State } from "../states"

type Who = { kind: string; id: string; name: string; for?: string | null }
export type Me = { id: string; name: string }

/** Whether you did this yourself, or a program did it for you. */
export const isMine = (by: Who, me: Me): boolean => (by.kind === "person" ? by.id === me.id : by.kind === "program" && by.for === me.name)

/** The first line of what somebody wrote, so that a long text is one line in a list. */
export function lineOf(text: string, most = 200): string {
  const line = text.trim().split("\n", 1)[0]!.replace(/\s+/g, " ").trim()
  return line.length > most ? `${line.slice(0, most - 1).trimEnd()}…` : line
}
export const joined = (...parts: readonly (string | null | undefined | false)[]): string => parts.filter(Boolean).join(" · ")

// ── What you answered ────────────────────────────────────────────────────────

export type Question = Item<"questions.list">
export type Answer = {
  id: string
  title: string
  words: string
  by: string
  mine: boolean
  at: number
  /** Null: the decisions do not say how far it is. */
  state: "saved" | "received" | "continued" | null
  about: { kind: string; id: string } | null
  /** The question with what can be chosen, for who wants to change the answer. Null: only a decision tells of it. */
  question: Question | null
}

export function answersOf(questions: readonly Question[], me: Me): Answer[] {
  return questions.flatMap((question): Answer[] => {
    const { answered } = question
    if (!answered) return []
    return [{ id: question.id, title: question.title, words: answered.words, by: answered.by.name, mine: isMine(answered.by, me), at: answered.at, state: answered.state, about: question.about, question }]
  })
}

/** What stands there when somebody gave no reason. It is not theirs, so it is not told as their words. */
const NOT_THEIRS = ["No remarks.", "Every agreed behaviour has a task.", "No reason given."]
/**
 * The same out of the decisions. An engine tells only its open questions, but it writes down as a decision whatever a
 * person answered: the question, the words, and who it was.
 */
export function answersIn(decisions: readonly Decision[], me: Me): Answer[] {
  return decisions.filter(byPerson).map((each) => ({
    id: each.id, title: each.summary, words: NOT_THEIRS.includes(each.why) ? "" : each.why, by: each.by.name, mine: isMine(each.by, me), at: each.at, state: null, about: each.task ? { kind: "task", id: each.task } : goalNamedIn(each.summary), question: null,
  }))
}

export type Decision = Item<"decisions.list">
/** Somebody said it themselves, or a program did in their name. Everything else the team decided alone. */
export const byPerson = ({ by }: Decision): boolean => by.kind === "person" || (by.kind === "program" && !!by.for)
/** A decision has no field for its goal. Its sentence names it. */
export function goalNamedIn(text: string): { kind: "goal"; id: string } | null {
  const id = /\bG\d+\b/.exec(text)?.[0]
  return id ? { kind: "goal", id } : null
}

const FAR = { saved: "On its way to the team", received: "The team has it", continued: "Work goes on with it" } as const
/** How far an answer got. `goal`: the one it is about, when it is known. */
export const farOf = ({ state }: Pick<Answer, "state">, goal: Pick<Goal, "state"> | undefined): string =>
  goal && isOver(goal) ? (goal.state === "canceled" ? "Its goal was stopped" : "Its goal is done") : state ? FAR[state] : ""

const OVER = ["done", "done_with_exceptions", "canceled"]
export const isOver = ({ state }: Pick<Goal, "state">): boolean => OVER.includes(state)

// ── What you said ────────────────────────────────────────────────────────────

/** What became of a wish that is over. One that is not is told as Home tells it. */
export function endOf({ state }: Pick<Goal, "state">): string {
  if (state === "done") return "It is in the project, and every point was proven"
  if (state === "done_with_exceptions") return "It is in the project, but not every point could be proven"
  return "It was stopped. Nothing more is made for it"
}

/** What becomes of a remark on a change. */
export function remarkIs({ settled, told }: Pick<Item<"comments.list">, "settled" | "told">): { state: State; says: string } {
  if (settled) return { state: "done", says: "It is dealt with" }
  return told ? { state: "working", says: "Whoever works on it heard of it at once" } : { state: "todo", says: "Whoever works on it next reads it first" }
}

type Improvement = Output<"improvements.list">["items"][number]
const REPORTS: Record<Improvement["state"], { state: State; says: string }> = {
  new: { state: "todo", says: "Nobody looked at it yet" },
  ready: { state: "todo", says: "It stands in the order of what gets better" },
  working: { state: "in_progress", says: "It is being made" },
  watching: { state: "watching", says: "It is repaired, and is watched to see whether it comes back" },
  better: { state: "done", says: "It got better" },
  declined: { state: "canceled", says: "It was put aside" },
  quiet: { state: "canceled", says: "It was not seen again for a long time" },
  joined: { state: "todo", says: "It belongs to another one that says the same" },
}
/** What became of something that you reported. Undefined: it is not known, and nothing is said of it. */
export function reportIs(of: Pick<Improvement, "state" | "reason"> | undefined): { state: State; says: string } {
  if (!of) return { state: "read", says: "" }
  const { state, says } = REPORTS[of.state]
  return { state, says: of.state === "declined" && of.reason ? `${says}: ${lineOf(of.reason, 200)}` : says }
}
export const REPORTED = { fault: "Something that is not right", wish: "Something you wished for", upkeep: "Something to look after" } as const
