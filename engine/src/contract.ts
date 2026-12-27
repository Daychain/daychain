// The engine's shared definitions. One definition per concept; every module
// builds against this file and none redefines what is here. Types only.
//
// The rule that shapes the rest: a model process has no tools of its own. It
// cannot touch this machine. Every read, edit and command goes through the
// factory tool server, which checks the session's grant and acts inside a
// Computer. The same tools therefore work the same way under every harness.

import type { Card } from "../../extend/contract"
import type { DecisionClass, MessageKind, TaskStatus } from "../../server/src/protocol"
import type { Assertion, Computer, ComputerDriver, Evidence, Millis, Recipe, ValidationRun } from "./computer/contract"
import type { Can, Delivery, Hold, TalkRules, Voices } from "./talk/types"

export type { Assertion, Computer, ComputerDriver, DecisionClass, Evidence, MessageKind, Millis, Recipe, TaskStatus, ValidationRun }

export type Id = string
/** Who did something. Resolved by the engine from a token or a lease, never claimed in text. */
export type Principal =
  | `person:${string}`
  /** An outside program with the person it works for, "program:desk.for.ana". It may ask for much and decides nothing that is a person's. */
  | `program:${string}`
  /** A seat: a role and a number, for example "agent:coder-2". */
  | `agent:${string}`
  /** Automation inside Daychain, for example "service:learning". */
  | `service:${string}`
  | `machine:${string}`
  /** An outside account whose text was imported. It can never act. */
  | `forge:${string}`
  | "system"

/** Points at a record that shows something. */
export type Ref = { kind: "attempt" | "commit" | "event" | "check" | "validation" | "memory" | "signal" | "file"; ref: string }

// ── Project profile: everything project-specific, from the approved factory ───

export type Role = "planner" | "tester" | "coder" | "senior" | "reviewer" | "signer" | "user_tester" | "rescuer" | "explorer" | "orchestrator"

export type ModelPick = {
  /** The program that runs the model. */
  harness: string
  /** By the name its provider knows it by. Empty leaves the choice to the program. */
  model: string
  /** How hard it thinks, in the words of the program. Empty leaves it to the model. */
  effort: string
  /** Name of the provider in the profile. Null or left out: the program's own sign-in. */
  provider?: string | null
}

/** An address that serves models. */
export type Provider = {
  speaks: "openai" | "anthropic"
  url: string
  /** Name of the key, never the key. Null when none is needed. */
  key?: string | null
  /** Runs on this machine or next to it: one session at a time unless `slots` says otherwise, and no price. */
  local?: boolean
  slots?: number
}

/** Dollars per million tokens. */
export type Price = { fresh: number; cached: number; output: number }

/** Everything may be left out. An unknown model gets careful values, and its price stays unknown. */
export type ModelFacts = {
  /** What it can take in at once, its own answer included. */
  contextTokens?: number
  outputTokens?: number
  pictures?: boolean
  price?: Price
}

export type Profile = {
  name: string
  /** Absolute path of the repository on this machine. */
  repo: string
  /** Branch the engine merges into. Never the repository's default branch unless stated. */
  branch: string
  recipe: Recipe
  /** Name of the check in `recipe.checks` that a merge must pass. */
  gate: string
  paths: {
    /** Changes here need the signer. */
    sensitive: string[]
    /** No agent may change these. `.daychain/` is always locked. */
    locked: string[]
    /** Files several tasks may edit at once because edits merge cleanly. */
    shared: string[]
    /** Documents that hold promises to customers. Changing one is a person's decision. */
    promises: string[]
    /** The only files a task without tests may change. Left out: no such rule. */
    untested?: string[]
  }
  /** For each role, models from cheapest to strongest. */
  roles: Record<Role, ModelPick[]>
  /**
   * Who may review, sign and check. "other-model": never a model that worked on the same thing. "same-model": it may be, in a new
   * session that knows nothing of the first one. Another model is still preferred, and the record says when there was none.
   */
  judges: "other-model" | "same-model"
  providers: Record<string, Provider>
  /** What a provider does not say about its models, by "provider/model". For a program's own sign-in by the model alone. */
  models: Record<string, ModelFacts>
  budgets: {
    dayUsd: number; taskUsd: number; attemptMinutes: number; attemptTurns: number
    /** Minutes of model time a day for models without a known price, which no limit in dollars can hold. Null means no limit. */
    dayMinutes: number | null
    /** For a goal that names no budget of its own. Left out: every goal has to name one. */
    goalUsd?: number
  }
  limits: { slots: number; attemptsPerModel: number; fixRounds: number; rescueRounds: number; scopeGrowth: number; diffLines: number }
  autonomy: Record<Checkpoint, "ask" | "auto">
  routing: { threshold: number; minSamples: number; explore: number }
}

/** "intake" belongs to the control plane, which owns incoming reports. The engine keeps the other five. */
export type Checkpoint = "intake" | "plan" | "change" | "merge" | "publish" | "lesson"

// ── What each role is told, from the approved factory ────────────────────────

/** `files` can be opened as `skill:<name>/<path>`. */
export type SeatSkill = { name: string; description: string; body: string; files: { path: string; text: string }[] }
/** `worker` is who fills the role. The engine puts its own protections around `instructions`, whatever they say. */
export type Seat = { worker: string; instructions: string; skills: SeatSkill[] }
/** `manner` is how everybody speaks, in the owner's words. "" when nothing was said about it. */
export type Crew = {
  seats: Record<Role, Seat>
  manner: string
  /** First names in seat order, as the files say them. Who really has which name is in `names.set`, from the service. */
  names?: Partial<Record<Role, string[]>>
  /** How each of them sounds. It never reaches a session that judges, signs or tries the product. */
  voices?: Voices
  /** What colleagues write to each other in, "de". Null or left out: the language of the first wish. */
  language?: string | null
  talk?: TalkRules
}

// ── Work ─────────────────────────────────────────────────────────────────────

export type GoalState = "draft" | "contract" | "planned" | "running" | "validating" | "done" | "done_with_exceptions" | "paused" | "canceled"

export type Goal = { id: Id; title: string; body: string; state: GoalState; reason: string; budgetUsd: number; by: Principal; /** What it came from, for example a report. */ origin: Ref | null; created: Millis
  /** Its place among the goals, the lowest first. Work of an earlier goal goes before that of a later one. */
  position: number
  /** Somebody holds this one goal. Whoever reads it from outside sees the state "paused" meanwhile. */
  paused: { by: Principal; why: string; at: Millis } | null
}

/** Assertions are frozen before the first task exists. A change is a new version plus a recorded decision. */
export type Contract = { goal: Id; version: number; frozenAt: Millis; digest: string; assertions: Assertion[]
  /** What changes for people, in a few plain sentences. */
  says?: string
  /** How what the goal left open was read. It stood beside the list when that was agreed, so it binds everybody as much. */
  assumed?: string[]
  /** What somebody could expect and will not get. */
  absent?: string[]
  /** What the goal asks for and nobody could write down so that it can be shown. */
  left?: { title: string; why: string }[]
}
/** What a person reads beside the points when they agree to them. */
export type Told = Pick<Contract, "says" | "assumed" | "absent" | "left">

export type TaskSpec = {
  title: string
  /** For the owner: what somebody can do or sees once it is done. "goal" is for whoever builds it. An older one has none. */
  says?: string
  goal: string
  accept: string[]
  /** Globs the coder may write. */
  paths: string[]
  /** Globs the tester may write. The coder may not touch these. */
  testPaths: string[]
  read: string[]
  /** Name of a check in the recipe. */
  check: string
  /** Assertion ids this task makes true. */
  fulfils: Id[]
  depends: Id[]
  kind: "feature" | "fix" | "chore"
  difficulty: 1 | 2 | 3
  /** The task whose failed assertion this one repairs. */
  fixOf: Id | null
}

export type Stage = "ready" | "tests" | "code" | "check" | "review" | "sign" | "merge" | "rescue" | "merged"

export type Task = {
  id: Id
  goal: Id
  spec: TaskSpec
  status: TaskStatus
  stage: Stage
  reason: string
  /** Set when a job failed for reasons outside the task. Clears itself at `retryAt`. */
  held: { why: string; retryAt: Millis; tries: number } | null
  position: number
  commit: string | null
  updated: Millis
  /** Out of tries. It waits until somebody has it tried again; other work goes on. */
  parked: boolean
  /** The model that a person or program chose for writing its code. Null: the engine chooses. */
  pick: ModelPick | null
}

export type Outcome = "running" | "accepted" | "refused" | "infra" | "stopped"

export type RefusalReason = "review" | "check" | "gate" | "scope" | "blocked" | "no_handoff" | "too_large" | "budget" | "sign" | "user_test"
  /** Two models could not turn a wish into a single point that can be shown. Only whoever wished it can help with that. */
  | "nothing_agreed"
  /** The tests that judge the task are wrong, not the code. */
  | "tests"

export type Attempt = {
  id: number
  goal: Id
  task: Id | null
  role: Role
  seat: Id
  pick: ModelPick
  /** The model that answered, as its provider names it. Null when nobody said. */
  answered?: string | null
  route: Route
  outcome: Outcome
  reason: RefusalReason | null
  detail: string
  started: Millis
  ended: Millis | null
  /** Null until the first usage arrives. */
  billing: Billing | null
  /** Dollars that are really charged. Zero on a subscription, which does not mean it was free: see `shadow`. */
  cost: number
  /** What a subscription run would have cost by the price list. Null when no price is known: shown as unpriced, never ranked as cheap. */
  shadow: number | null
  tokens: { fresh: number; cached: number; output: number }
  /** True when it used something that has no known price. Then `cost` and `shadow` say nothing, and what counts is its time. */
  unpriced: boolean
  /** Digest of the approved factory it ran under. Null when the engine was started without one. */
  factory?: string | null
}

export type Billing = "metered" | "subscription"
/** What one attempt used on one day. */
export type Usage = { attempt: number; at: Millis; model: string; /** Null for a program's own sign-in. */ provider: string | null; billing: Billing; fresh: number; cached: number; output: number; cost: number; shadow: number | null; unpriced: boolean }

/** What an agent leaves for the next one. The engine fills `commands` from what it saw, not from what was claimed. */
export type Handoff = {
  attempt: number
  summary: string
  /** For whoever owns the product and does not program: what somebody can do now, or what is missing. One sentence without names of files or codes. */
  says?: string
  done: string[]
  notDone: string[]
  commands: { command: string[]; exitCode: number | null; ms: number }[]
  issues: { severity: "high" | "medium" | "low"; what: string; suggestion: string }[]
  files: string[]
  next: string
  /** True when the agent never called `finish` and the engine wrote this from the session. */
  derived: boolean
}

/** Written by the agent itself through `say`. The app shows it as that agent's message. */
export type AgentMessage = {
  id: number; from: Principal; to: Principal[]; task: Id | null; kind: MessageKind; body: string; at: Millis
  /** The service's id of a message that came from it, so that nobody copies it back. */
  origin?: Id | null
  /** The turn it answers, or the exchange it belongs to, and the line of that exchange for people. */
  turn?: Id | null; exchange?: Id | null; about?: string | null
}

export type Finding = {
  id: Id
  task: Id | null
  assertion: Id | null
  by: number
  severity: "blocker" | "major" | "minor"
  where: string
  what: string
  example: string
  state: "open" | "fixed" | "rejected"
}

export type EngineDecision = { id: number; class: DecisionClass; by: Principal; summary: string; why: string; task: Id | null; at: Millis }

/** Only decisions that belong to a person. `advice` is always given and comes first. */
export type Question = {
  id: Id
  class: DecisionClass
  task: Id | null
  goal: Id | null
  question: string
  advice: string
  options: { key: string; label: string; leadsTo: string }[]
  /** For a call that changes something outside: exactly what is sent, and to whom. */
  card?: Card | null
  state: "open" | "answered" | "withdrawn"
  answer: string | null
  at: Millis
}

// ── Commands: the only way anything changes ──────────────────────────────────

export type EngineAction =
  | { kind: "pause" }
  /** `lifts` names every hold a person may lift, as they saw them. Left out: the only one there is. */
  | { kind: "resume"; lifts?: HoldReason[] }
  /** Without a budget of its own the goal gets `budgets.goalUsd`. `base` is work that somebody began already: the makers go on from it. */
  | { kind: "goal.create"; title: string; body: string; budgetUsd?: number | null; origin: Ref | null; base?: Base | null }
  /** What is left out stays. After the behaviours were agreed, only a person changes the words, and the list stays what counts. */
  | { kind: "goal.change"; goal: Id; title?: string; body?: string; budgetUsd?: number }
  /** `position` is its place among the goals that are not over, 1 is first. */
  | { kind: "goal.move"; goal: Id; position: number }
  /** Holds this one goal. Steps that are running finish, nothing new starts. */
  | { kind: "goal.pause"; goal: Id; note: string }
  | { kind: "goal.resume"; goal: Id }
  /** Accepts what is there. What is missing is named. Questions that were asked before this had a note carry none. */
  | { kind: "goal.finish"; goal: Id; note?: string }
  /** The whole list as it should be. It counts once a person agreed to it with `contract.agree`. */
  | { kind: "contract.propose"; goal: Id; assertions: Assertion[]; note: string }
  /** `digest` is that of the list the person saw: the one in force, or the one that was proposed. */
  | { kind: "contract.agree"; goal: Id; digest: string }
  | { kind: "task.change"; task: Id; spec: TaskSpec }
  /** The parts take its place: what waited for it waits for all of them. A part may name an earlier one under `depends` as "#1". */
  | { kind: "task.split"; task: Id; into: TaskSpec[] }
  | { kind: "task.depend"; task: Id; on: Id[] }
  | { kind: "task.assign"; task: Id; pick: ModelPick | null }
  /** Sends a finished change back to whoever makes it, also while it is being judged. `digest` is that of the change somebody looked at. */
  | { kind: "change.refuse"; task: Id; digest?: string; note: string; remarks?: Remark[] }
  /** Takes a merged change out again, with a goal and a change of its own. */
  | { kind: "change.undo"; task: Id; note: string }
  /** A person or their program does it themselves until then. No agent begins on it meanwhile. */
  | { kind: "work.take"; piece: Id; until: Millis; note?: string }
  /** `base` holds what was made. Left out: the branch that `work.take` made is looked at. */
  | { kind: "work.return"; piece: Id; base?: Base | null; note: string }
  | { kind: "goal.cancel"; goal: Id; note: string }
  | { kind: "plan.approve" | "plan.reject"; goal: Id; note: string }
  | { kind: "task.create"; goal: Id; spec: TaskSpec }
  | { kind: "task.move"; task: Id; position: number }
  | { kind: "task.retry" | "task.cancel" | "change.approve" | "merge.approve"; task: Id; note: string }
  | { kind: "agent.message"; attempt: number; text: string }
  | { kind: "agent.stop"; attempt: number; note: string }
  | { kind: "question.answer"; question: Id; option: string | null; text: string }
  /** Another answer than the one that was given, as long as nobody began anything with that one. */
  | { kind: "question.correct"; question: Id; option: string | null; text: string }
  /** Nobody needs the answer any more. Whoever asked decides it. */
  | { kind: "question.withdraw"; question: Id; note: string }
  /** Runs one check of the project by itself: on the branch, or on the change of a task that is not merged yet. The answer names the run: see GET /checks/:id. */
  | { kind: "check.run"; name: string; task?: Id | null }
  /** What a judge found is dealt with, or it is no fault. The change is still judged as a whole. */
  | { kind: "finding.settle"; finding: Id; state: "fixed" | "rejected"; note: string }
  | { kind: "cap.set"; dayUsd: number }
  /** The most that all goals of one person together may cost in a day. Null: only the daily limit holds them. */
  | { kind: "budget.person"; person: Principal; dayUsd: number | null }
  /** Tries a model again that is left alone after faults. `name` is one of GET /breakers. */
  | { kind: "breaker.reset"; name: string }
  | { kind: "autonomy.set"; checkpoint: Checkpoint; mode: "ask" | "auto" }
  /** Checks the agreed behaviours of a finished goal again, in the product as it is now. */
  | { kind: "validation.run"; goal: Id }
  | { kind: "memory.write"; doc: MemoryWrite }
  | { kind: "memory.retire"; id: Id; note: string }
  /** Takes a draft over: from then on it counts. */
  | { kind: "memory.adopt"; id: Id }
  /** Says that a note is wrong. One that a person wrote or accepted stays in force until a person decides. */
  | { kind: "memory.dispute"; id: Id; why: string }
  /** Brings an earlier version back. `version` is one of GET /memory/:id, null the last one that counted. */
  | { kind: "memory.restore"; id: Id; version: string | null }
  /** Writes down what went wrong again and again, or looks whether what the agents are told since then helped. */
  | { kind: "lesson.propose" | "lesson.measure" }
  /** From then on it stands in the briefs. */
  | { kind: "lesson.adopt"; id: Id }
  | TalkAction

/** Work that was begun outside: a patch with the commit it was made on, or a branch of the project's own repository. */
export type Base = { patch: string; /** Left out: it has to fit the branch as it is now. */ commit?: string } | { branch: string }
/** What somebody says about one line of a change. */
export type Remark = { file: string; line: number; text: string }

/** For persons whom the service names. Only sent to an engine whose snapshot says that it can: "turn", "exchange" or "hold". talk/types.ts. */
export type TalkAction =
  | ({ kind: "turn.deliver" } & Delivery)
  /** A message was deleted or changed before it was read. `item` null: the whole turn. A changed one is delivered again with its new words. */
  | { kind: "turn.drop"; turn: Id; item: Id | null }
  /** Who has which name: "coder-1": "Mara". All of them each time, whenever one changes and after each start. */
  | { kind: "names.set"; names: Record<Id, string> }
  /** `words` are the person's own, for the colleague. "" for a button. */
  | { kind: "work.hold" | "work.release"; attempt: number; words: string }
  /** Ends an exchange at once. Nobody may begin again about it until it is allowed. */
  | { kind: "exchange.stop" | "exchange.allow"; exchange: Id }
  /** Removes the text of a message everywhere the engine has it. It answers ok as well when there is nothing left of it. */
  | { kind: "message.forget"; origin: Id }

/** `id` is what the action made or was about. With `needsPerson` it is the question that is open, or null when nobody was asked yet. `ids` when it made several. */
export type ActionResult = { ok: boolean; note: string; needsPerson: boolean; id: Id | null; ids?: Id[] }

/** Deterministic. Validates, records and executes; never calls a model. */
export interface Kernel {
  run(action: EngineAction, actor: Principal): Promise<ActionResult>
}

// ── Models ───────────────────────────────────────────────────────────────────

export type Features = { role: Role; kind: TaskSpec["kind"]; difficulty: 1 | 2 | 3; files: number; sensitive: boolean; priorRefusals: number; lastRefusal: RefusalReason | null }

export type Route = {
  pick: ModelPick
  /** Chance of landing the task within `attemptsPerModel` tries. */
  p: number
  n: number
  source: "measured" | "prior" | "explore" | "only"
  why: string
}

export type HarnessCaps = { ok: boolean; reason: string; version: string; steer: boolean; metered: boolean; /** Shown by a test run: the program offers its model no tool of its own. Without this it is not used. */ toolsOff: boolean }

export type SessionSpec = {
  attempt: number
  pick: ModelPick
  system: string
  brief: string
  /** Address and single-session token of the factory tool server. */
  tools: { url: string; token: string }
  limits: { minutes: number; turns: number; usd: number }
}

export type SessionEvent =
  | { type: "started" }
  | { type: "text"; delta: string }
  /** Which model answers, in the words of its provider. Only from programs that say so. */
  | { type: "model"; name: string }
  | { type: "tool"; name: string; ok: boolean; ms: number }
  | { type: "usage"; fresh: number; cached: number; output: number; cost: number }
  | { type: "ended"; why: "final" | "stopped" | "limit" | "crash" | "unavailable"; detail: string }

export interface Session {
  events: AsyncIterable<SessionEvent>
  /** Delivered at the next turn. Rejects when the harness cannot steer. */
  send(text: string): Promise<void>
  stop(why: string): Promise<void>
}

/** Starts a model process with its own tools switched off, in an empty directory, with a minimal environment. */
export interface HarnessProvider {
  readonly id: string
  probe(): Promise<HarnessCaps>
  /** Why it can never run this one, for example because its provider speaks another language. Null when it can. Left out: it runs anything. */
  refuses?(pick: ModelPick): string | null
  /** Whether it can say what this one costs. Left out: it can. */
  prices?(pick: ModelPick): boolean
  start(spec: SessionSpec): Session
}

// ── Factory tools ────────────────────────────────────────────────────────────

/** Always declared and always the same, so the prompt cache stays warm. Everything else is found on demand. */
export type CoreTool = "task_get" | "read" | "search" | "edit" | "write" | "run" | "say" | "ask" | "finish" | "tool_search" | "tool_call"

/** What one session may do. Built by the engine from role and task; enforced by the tool server on every call. */
export type Grant = {
  attempt: number
  actor: Principal
  role: Role
  task: Id | null
  tools: string[]
  /** Globs. Empty means read-only. */
  write: string[]
  deny: string[]
  /** False for the user tester, which may never see source. */
  source: boolean
  run: "none" | "checks" | "any"
  sayTo: "none" | "task" | "all"
  memory: "none" | "read" | "propose"
}

export type ToolResult = { ok: boolean; text: string; /** Where to read the rest when the text was cut. */ more: string | null }

export type ToolDef = {
  name: string
  hint: string
  schema: Record<string, unknown>
  effect: "read" | "write"
  /** For a tool of a service outside: the connector it belongs to and the host it talks to, for the record. */
  outside?: { connector: string; host: string }
  run(ctx: ToolContext, args: Record<string, unknown>): Promise<ToolResult>
}

/** `signal` ends when nobody waits for the answer any more: the session is over, or the tool took too long. */
export type ToolContext = { grant: Grant; computer: Computer | null; signal: AbortSignal }

export type ToolCall = {
  id: number; attempt: number; tool: string; ok: boolean; denied: boolean; bytes: number; ms: number; at: Millis; /** What it was about, or why it was refused. */ note: string
  /** What the tool does. Null when there is no such tool, and for calls from before this was kept. */
  effect: ToolDef["effect"] | null
  /** Where a call went that left the factory. Null for the engine's own tools. */
  connector: string | null; host: string | null
}

/**
 * Something the product does already, so a test of it cannot fail first. `find` in the file `path` of the product, replaced by `put`,
 * takes it away. The machine does that itself and sees whether the new tests notice.
 */
export type Held = { /** The agreed behaviour by its id, or an acceptance point. */ what: string; path: string; find: string; put: string }

/** The answer that ends a session. Validated by the server; one retry carries the fault back. */
/** `blockedOn` says whether the task itself or the tests that judge it are at fault. Left out means the task. */
export type Finish = { status: "done" | "blocked"; blockedBecause: string; blockedOn?: "task" | "tests"; /** Only from whoever writes tests. */ holds?: Held[]; handoff: Omit<Handoff, "attempt" | "commands" | "derived"> }

// ── Context and memory ───────────────────────────────────────────────────────

export type RefKind = "file" | "symbol" | "doc" | "memory" | "skill" | "handoff" | "contract" | "answer"
export type Hit = { ref: string; kind: RefKind; hint: string; bytes: number }

export type Brief = { system: string; text: string; receipt: { bytes: number; included: string[]; offered: string[] } }

export type MemoryKind = "plan" | "decision" | "finding" | "lesson" | "note" | "skill"
export type MemoryStatus = "draft" | "current" | "superseded" | "retired" | "disputed"

/** One Markdown file with frontmatter in a git repository. The search index can always be rebuilt from the files. */
export type MemoryDoc = {
  id: Id
  kind: MemoryKind
  title: string
  status: MemoryStatus
  /** Path globs or tags it applies to. */
  scope: string[]
  by: Principal
  /** How it got here. */
  via: "tool" | "person" | "import" | "learning"
  at: Millis
  evidence: string[]
  supersedes: Id | null
  reviewBy: Millis | null
  path: string
  body: string
}

export type MemoryWrite = Pick<MemoryDoc, "kind" | "title" | "scope" | "evidence" | "supersedes" | "body">
export type MemoryRefusal = "secret" | "too_large" | "no_evidence" | "duplicate" | "person_owned" | "invalid"

export interface Memory {
  search(text: string, options: { scope: string[]; limit: number }): MemoryDoc[]
  read(id: Id): MemoryDoc | null
  /** At most five one-line notes for a brief. Current records only. */
  recall(task: TaskSpec): { lines: string[]; ids: Id[] }
  write(doc: MemoryWrite, actor: Principal): Promise<{ ok: true; doc: MemoryDoc } | { ok: false; reason: MemoryRefusal; detail: string }>
  retire(id: Id, why: string, actor: Principal): Promise<void>
}

// ── Git ──────────────────────────────────────────────────────────────────────

export type Patch = { text: string; files: { path: string; added: number; removed: number }[]; digest: string }

export type MergeResult = { ok: true; commit: string } | { ok: false; reason: "conflict" | "gate" | "moved"; detail: string }

/** Reads and writes the repository on the host. Runs no product code and no repository hooks. */
export interface Repository {
  head(): Promise<string>
  /** A clean copy of one revision, without history, for a Computer to be created from. */
  checkout(revision: string, patches: Patch[], into: string): Promise<void>
  /** Compares a tree brought back from a Computer with a revision. Refuses links and anything outside the tree. */
  diff(revision: string, tree: string): Promise<Patch>
  /** Commits tests and code separately and moves the branch only if it still points at `expected`. `judge` says who judged the change. */
  land(o: { task: Id; attempt: number; title: string; model: string; judge?: string; expected: string; tests: Patch | null; code: Patch }): Promise<MergeResult>
}

// ── Reading the engine (what the control plane's adapter uses) ───────────────

export type EngineEvent = { id: number; at: Millis; type: "goal" | "task" | "attempt" | "message" | "decision" | "question" | "finding" | "validation" | "engine" | "turn" | "exchange"; ref: string; text: string }

/** Why nothing new starts. Lifting one never lifts another. */
export type HoldReason = "person" | "limit" | "credentials" | "integrity" | "environment" | "update" | "restored" | "moved"
/** Who ends it. "itself": the engine, once the cause is gone. */
export type Lifter = "owner" | "itself" | "server:update" | "nobody"
/** `since` is null when nobody wrote it down. */
export type EngineHold = { reason: HoldReason; why: string; since: Millis | null; lifts: Lifter }

/**
 * One check of the project that somebody had run by itself. `revision`: the commit it ran on. `change`: the digest of the task's change that lay on
 * top of it. "broken": it could not be started or gave no result, which says nothing about the work.
 */
export type CheckRun = {
  id: Id; name: string; task: Id | null; by: Principal; at: Millis; state: "waiting" | "running" | "passed" | "failed" | "broken"
  revision: string | null; change: string | null; started: Millis | null; ended: Millis | null
  /** The end of what it said. */
  output: string
}

/** A piece of work that no agent begins on until then. `commit` is the one it was taken at. */
export type Taken = { piece: Id; by: Principal; note: string; at: Millis; until: Millis; branch: string; commit: string }

export type EngineSnapshot = {
  name: string
  state: "running" | "paused" | "stopped"
  reason: string
  /** Everything that keeps new work from starting, the most important first. Steps that run finish. */
  holds: EngineHold[]
  /** Steps that run now. With a hold and none running, nothing can happen until the hold is gone. */
  working: number
  spend: {
    today: number; cap: number; total: number
    /** What models without a known price did today. It is not in the dollars above, because nobody knows what it costs. */
    unpriced: { sessions: number; minutes: number; cap: number | null }
    /** Those with a limit of their own, and what their goals used of it today. Left out by an older engine. */
    people?: { person: Principal; usd: number; used: number }[]
  }
  /** The branch on which finished work lands. */
  branch: string
  /** What a goal may cost that names no budget of its own. Null: every goal has to name one. */
  goalUsd: number | null
  goals: Goal[]
  tasks: Task[]
  questions: Question[]
  /** Work that somebody has taken and not brought back yet. */
  taken: Taken[]
  /** Other lists of what a goal does, which count once a person agrees. `what`: how it differs from the one in force, "1 new, 2 changed". */
  proposed: { goal: Id; digest: string; by: Principal; note: string; at: Millis; what: string }[]
  cursor: number
  /** What it can do beyond the first protocol. Left out by an older engine: nothing of it. "programs": it knows programs as actors of their own, `once` and `try`. "settle": the actions that settle what others left open, from question.correct to memory.restore. */
  can?: Can[]
  /** Attempts that a person holds. */
  held?: Hold[]
}
