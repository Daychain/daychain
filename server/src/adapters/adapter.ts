// The engine boundary. An adapter reads one engine and offers it in these shapes.
// It never writes to the engine, except through act(), which a person starts.
// Everything an adapter returns is untrusted data: text to show, never to run.

import type { AttemptOutcome, Attention, DecisionClass, EngineState, Id, Millis, Spend } from "../protocol"

/** Task states as the engine knows them. "waiting" means its dependencies are not finished. "held" means set aside by hand. */
export type EngineTaskState = "ready" | "waiting" | "running" | "approval" | "stuck" | "done" | "cancelled" | "held"

export type EngineTask = {
  id: Id
  title: string
  state: EngineTaskState
  /**
   * The step inside the state: "spec", "tests", "code", "check", "review", "merge", "solve" while running;
   * "tests" or "code" (the next step) while it waits; "merge" in approval; "done" when finished.
   */
  phase: string
  /** Dependencies that are not finished yet. Empty unless something still blocks the task. */
  blocked: Id[]
  /** What the task has to achieve, as written in its task file. */
  goal: string
  /** The acceptance points from the task file. */
  accept: string[]
  /** Files the task may change. */
  paths: string[]
  /** True when the task file asks for a sign-off whatever its paths are. */
  approve: boolean
  /** The engine's latest refusal text for this task, or "". */
  lastFail: string
  /** The merge commit, or "" while not merged. */
  commit: string
  /** True when the engine holds a code change for this task. */
  hasPatch: boolean
  /** True when the engine holds accepted tests for this task. */
  hasTests: boolean
  /** When the engine last changed the task. For a task it never touched: when the task was written. */
  changed: Millis
  /** Total cost of all attempts on the task, in dollars. */
  cost: number
  /** Total tokens of all attempts on the task. */
  tokens: number
  /** Number of test and code attempts so far. */
  tries: number
}

/** A question the engine has open for the project owner, in the engine's own question form. */
export type EngineQuestion = {
  /** The task or plan item the question belongs to. Unique among open questions. */
  id: Id
  /** The task it holds up, when `id` is a task. Null for a plan-level decision. */
  task: Id | null
  /** The question in one everyday sentence. */
  question: string
  /** What it is about and why it matters. May be "". */
  background: string
  /** Of a call to a service outside. The app shows it in place of the background. */
  card?: Attention["card"]
  /** The choices, the engine's advice first. May be empty. */
  options: { answer: string; result: string }[]
  /** Who has to answer. "agent" is one agent asking another: it never waits on a person. */
  for: "owner" | "agent"
  /**
   * A mark of this asking, when the engine keeps one: it changes when the same question is asked again.
   * "" when the engine does not tell one asking from the next.
   */
  asked: string
  /** What kind of decision it is, when the engine itself says so. Without it the words of the question have to tell. */
  class?: DecisionClass
}

export type EngineSnapshot = {
  /** When the snapshot was taken. */
  at: Millis
  /**
   * Names the history this engine serves. When it changes, attempt and event ids no longer
   * continue the ones seen before, and sync clears its copy and reads everything again.
   */
  epoch: string
  state: EngineState
  /** One plain sentence about what the engine is doing or why it is not. */
  reason: string
  /** No process of the engine runs. An attempt that the record still calls running was cut off, and nobody works. */
  resting?: boolean
  /** Short name of the repository. */
  repo: string
  /** The branch finished work is merged into. "" when not known right now. */
  branch: string
  /** Dollars spent today and in total. `cap` is the daily limit, null when there is none or it is not known. */
  spend: { today: number; cap: number | null; total: number }
  /** The director's latest view of the whole plan: its text, when it was written, and whether a new review is asked for or running. */
  direction: { text: string; at: Millis; asked: boolean; running: boolean }
  /** Every task, in the engine's own order. */
  tasks: EngineTask[]
  /** Open questions. Only those with `for: "owner"` wait on a person. */
  questions: EngineQuestion[]
  /**
   * The engine's own line when it stopped itself and still waits for someone to look at it, or null.
   * Null for a pause a person made and for an engine that is not paused.
   */
  held: { id: number; at: Millis; text: string } | null
}

export type EngineAttempt = {
  /** Grows with every attempt the engine starts. */
  id: number
  /** A task id, a plan item id (for spec attempts) or "DIRECTION" (for plan reviews). */
  task: Id
  /** tests, code, review, sign, rescue, spec, solve or direct. Chat and benchmark attempts are never returned. */
  kind: string
  /** director, architect, lead, reviewer, senior or worker. */
  role: string
  model: string
  harness: string
  started: Millis
  /** Null while it runs. */
  ended: Millis | null
  outcome: AttemptOutcome
  /** The engine's own reason code, unchanged. "" when none. */
  reason: string
  /** The engine's own detail text, unchanged. "" when none. */
  detail: string
  /** Dollars, summed over the attempt's model requests so far. */
  cost: number
  /** Tokens in and out, summed over the attempt's model requests so far. */
  tokens: number
}

export type EngineEvent = {
  /** Grows with every line the engine logs. */
  id: number
  at: Millis
  /** The task or plan item the line is about, or null for engine-wide lines. */
  task: Id | null
  /** The line as the engine wrote it. */
  text: string
}

/** The only writes an adapter can make. Each is started by a person and written to the audit log by the caller. */
export type EngineAction =
  | { kind: "pause" }
  | { kind: "resume" }
  /** Queue an idea for the architect. At most 600 characters. */
  | { kind: "idea"; text: string }
  /** Ask the director to review the whole plan with this note. At most 4000 characters. */
  | { kind: "direct"; text: string }

export interface EngineAdapter {
  /** Which adapter this is, for example "host" or "fixture". Shown as Workstream.engine. */
  readonly kind: string
  /**
   * Tasks, engine state, spend, direction and open questions as they are now.
   * An engine that does not answer is not an error: the snapshot then has state "unreachable"
   * and whatever its records still show. Throws only when nothing can be read at all.
   */
  snapshot(): Promise<EngineSnapshot>
  /**
   * Attempts with an id above `after`, lowest first, at most `limit` of them,
   * plus the attempts listed in `also` again (the ones last seen running).
   */
  attempts(after: number, also: number[], limit: number): Promise<EngineAttempt[]>
  /** Events with an id above `after`, lowest first, at most `limit`. */
  events(after: number, limit: number): Promise<EngineEvent[]>
  /** The task's current code change and tests as unified diffs. "" for each one that does not exist. */
  patch(task: Id): Promise<{ patch: string; tests: string }>
  spend(): Promise<Spend>
  /**
   * Carries out one action for `actor` (a person's name, kept for engines that record it).
   * Never throws: `ok` says whether the engine accepted it and `note` says what happened in one plain sentence.
   */
  act(action: EngineAction, actor: string): Promise<{ ok: boolean; note: string }>
  /** Releases files and sockets. The adapter is not used afterwards. */
  close(): void
}
