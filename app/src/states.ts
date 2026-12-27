// The states that things can be in, one list for the whole app: a task, an agent, a workstream, an attempt and a factory
// all say how they are with the same marks and the same words.

import type { Agent, AttemptOutcome, Task, TaskStatus, Workstream } from "@protocol"
import type { LiveStatus } from "./live"

export type State = TaskStatus | "working" | "waiting" | "stuck" | "wrong" | "unproven" | "watching" | "blocked" | "paused" | "away" | "out" | "idle" | "read"

export const STATES: Record<State, { word: string; means: string }> = {
  working: { word: "Working", means: "A colleague is at it right now." },
  waiting: { word: "Waits for you", means: "It goes on when you have answered." },
  stuck: { word: "Stuck", means: "The factory looks for another way by itself." },
  wrong: { word: "Not right", means: "It was tried and does not hold. Somebody repairs it." },
  unproven: { word: "Not all proven", means: "It is finished. Nothing was found to be wrong, but not every point could be tried." },
  in_progress: { word: "Being made", means: "Somebody has it." },
  in_review: { word: "Being tried", means: "It is made, and somebody else tries it." },
  done: { word: "Done", means: "Finished and proven." },
  watching: { word: "Watched", means: "It is proven, and the factory looks whether it comes back." },
  blocked: { word: "Waits its turn", means: "Other work has to be finished first." },
  todo: { word: "Not started", means: "Nobody has begun." },
  paused: { word: "Paused", means: "Nothing new starts until somebody goes on." },
  canceled: { word: "Put aside", means: "It will not be done." },
  away: { word: "Does not answer", means: "What you see is the last that was heard." },
  out: { word: "Not signed in", means: "Sign in to see what is there." },
  // Of an agent, and of something that was said to one.
  idle: { word: "Free", means: "Ready for the next work." },
  read: { word: "Read", means: "It has been read." },
}

/** How a task is by its own record, before anybody asks what holds it up. */
export function taskMark(task: Task): TaskStatus | "blocked" | "waiting" {
  if (task.status === "done" || task.status === "canceled") return task.status
  if (task.waiting) return "waiting"
  return task.stage === "blocked" ? "blocked" : task.status
}

/** A task that is held up by nothing it names is stuck. One that names other work only waits its turn. */
export function stateOfTask(task: Task): State {
  const mark = taskMark(task)
  return mark === "blocked" && !task.blockedBy.length ? "stuck" : mark
}

export const stateOfAgent = (agent: Pick<Agent, "state">): State => agent.state

export function stateOfWorkstream(ws: Pick<Workstream, "state" | "waiting" | "working">): State {
  if (ws.state === "unreachable") return "away"
  if (ws.waiting > 0) return "waiting"
  if (ws.state !== "running") return "paused"
  return ws.working > 0 ? "working" : "idle"
}

export const stateOfAttempt: Record<AttemptOutcome, State> = { running: "working", accepted: "done", rejected: "wrong", infra: "stuck" }

/** A factory as a whole, for the list of factories. */
export function stateOfFactory(signedIn: boolean, status: LiveStatus, workstreams: readonly Workstream[]): State {
  if (!signedIn) return "out"
  if (status === "down") return "away"
  if (workstreams.some((ws) => ws.waiting > 0)) return "waiting"
  if (workstreams.some((ws) => ws.state === "running" && ws.working > 0)) return "working"
  return workstreams.length && workstreams.every((ws) => ws.state === "paused" || ws.state === "stopped") ? "paused" : "idle"
}

// ── The catalogue: goals and their points ────────────────────────────────────

type Goal = { state: "draft" | "contract" | "planned" | "running" | "validating" | "done" | "done_with_exceptions" | "paused" | "canceled"; questions: number; /** How the points stood when the product was tried last. */ points?: { wrong: number } | null }

/** A goal that nobody works on any more: finished, or stopped. */
export const isOver = ({ state }: { state: string }): boolean => state === "done" || state === "done_with_exceptions" || state === "canceled"
const GOAL: Record<Goal["state"], State> = { draft: "todo", contract: "in_progress", planned: "blocked", running: "in_progress", validating: "in_review", done: "done", done_with_exceptions: "unproven", paused: "paused", canceled: "canceled" }

/**
 * How a goal is, the same at every place where it stands. One with an open question waits for you, also while others work
 * in it. The record of a goal does not say who works in it now, nor that it is stuck: `now` is what the caller knows of that.
 */
export function stateOfGoal(goal: Goal, now: { working?: boolean; stuck?: boolean } = {}): State {
  // Not proven is not wrong: red is only for a point that was tried and does not hold.
  const state = goal.state === "done_with_exceptions" && goal.points?.wrong ? "wrong" : GOAL[goal.state]
  if (["done", "canceled"].includes(state)) return state
  if (goal.questions > 0) return "waiting"
  if (["paused", "wrong", "unproven"].includes(state)) return state
  if (now.stuck) return "stuck"
  return now.working ? "working" : state
}

/** How one point of what was agreed stands after it was tried. One that nobody could see holding is never green. */
export const stateOfVerdict: Record<"pass" | "fail" | "unproven", State> = { pass: "done", fail: "wrong", unproven: "todo" }
