// Wire contract between the Daychain control plane (daychaind) and every client:
// the desktop webview, the browser, a phone, and the Orchestrator's tool server.
// Types only, no dependencies, so the app can import this file directly.
//
// Shape follows the Workstream model: one Orchestrator you talk to, agents that
// each own a piece of work, tasks as the record of that work, and one queue of
// things that truly wait on a person.

export const PROTOCOL = 1

export type Id = string
/** Milliseconds since the Unix epoch. */
export type Millis = number

// ── People and access ────────────────────────────────────────────────────────

export type Role = "owner" | "member" | "viewer"

export type Me = {
  user: { id: Id; name: string; role: Role }
  token: { id: Id; label: string }
  protocol: number
  version: string
}

export type TokenInfo = {
  id: Id
  label: string
  role: Role
  user: string
  created: Millis
  used: Millis | null
  revoked: boolean
}

export type AuditEntry = {
  id: number
  at: Millis
  /** The name of the person, "orchestrator", "system" or "unknown". Several tokens can carry one name. */
  actor: string
  /** The token that acted, with its label and role at that time. Null when no token was used: the command line, the service itself, the Orchestrator, a wrong pairing code. */
  token: { id: Id; label: string; role: Role } | null
  /**
   * Where it came from. The service decides this itself, from the sign-in and the line: "desktop" is the app, "web" a browser, "cli" the program of the
   * service, "command" the command line, "agent" the tools of an outside agent, "call" any other program, "webhook" something that called in.
   */
  via: "desktop" | "web" | "cli" | "command" | "agent" | "call" | "webhook" | "orchestrator" | "system"
  /** The network address the request came from. "" when it did not come over the network. */
  from: string
  action: string
  target: string
  detail: string
  // Only there when they say something.
  /** The id of the person, for one who has a record in people/. */
  person?: Id
  /** The program that did it, and the name of the person it works for. */
  program?: Id
  for?: string
  /** The request that a person said yes to. */
  ask?: Id
  /** The number that the caller was given with the answer. */
  request?: string
  /** False: it was asked for and not done. Left out when it was. */
  ok?: false
}

// ── Workstreams ──────────────────────────────────────────────────────────────

export type EngineState = "running" | "paused" | "stopped" | "unreachable"

export type Workstream = {
  id: Id
  name: string
  /** Which adapter feeds it, for example "host" or "fixture". */
  engine: string
  repo: string
  branch: string
  state: EngineState
  /** One plain sentence about what the engine is doing or why it is not. */
  reason: string
  counts: Record<TaskStatus, number>
  /** Open items in the "Waiting on you" queue. */
  waiting: number
  working: number
  spend: { today: number; cap: number | null; total: number }
  synced: Millis
}

// ── Tasks ────────────────────────────────────────────────────────────────────

export type TaskStatus = "todo" | "in_progress" | "in_review" | "done" | "canceled"

export type Task = {
  workstream: Id
  id: Id
  title: string
  status: TaskStatus
  /** Finer step inside the status: "tests", "code", "review", "sign-off", "blocked". */
  stage: string
  /** True only when an open attention item points at this task. */
  waiting: boolean
  /** One line saying why it is where it is. */
  reason: string
  blockedBy: Id[]
  /** Agents that hold or last held the task, newest first. */
  agents: Id[]
  cost: number
  tokens: number
  tries: number
  updated: Millis
}

export type AttemptOutcome = "running" | "accepted" | "rejected" | "infra"

export type Attempt = {
  id: number
  task: Id
  /** tests, code, review, sign, rescue, spec, solve, direct. */
  kind: string
  role: string
  agent: Id
  model: string
  harness: string
  started: Millis
  ended: Millis | null
  outcome: AttemptOutcome
  /** The engine's own reason code and its text, unchanged. */
  reason: string
  detail: string
  cost: number
  tokens: number
}

export type TaskDetail = {
  task: Task
  goal: string
  accept: string[]
  paths: string[]
  attempts: Attempt[]
  commit: string
  hasPatch: boolean
  hasTests: boolean
}

// ── Agents ───────────────────────────────────────────────────────────────────

export type AgentState = "waiting" | "working" | "idle"

export type Agent = {
  workstream: Id
  /** Stable across restarts: role plus seat, for example "worker-3". */
  id: Id
  name: string
  role: string
  /** The model and harness of its current or latest attempt. */
  model: string
  harness: string
  state: AgentState
  /** Latest activity in one line, from real engine records. */
  activity: string
  task: Id | null
  since: Millis
  done: number
  refused: number
}

// ── Messages ─────────────────────────────────────────────────────────────────

export type MessageKind =
  | "kickoff"
  | "progress"
  | "handoff"
  | "finding"
  | "objection"
  | "decision"
  | "done"
  | "question"
  | "notice"

export type Evidence = { kind: "attempt" | "commit" | "event" | "check"; ref: string }

/**
 * One thing one agent said. The author is always the agent whose attempt
 * produced the content. A message with no real content behind it is never made.
 */
export type Message = {
  id: Id
  workstream: Id
  /** Task id for task threads; "general" for workstream-wide posts. */
  thread: Id
  kind: MessageKind
  /** Agent id, or "system" for notices. */
  author: Id
  to: Id[]
  body: string
  evidence: Evidence[]
  at: Millis
}

/** Saved views over messages, shown as channels. */
export type Channel = "all" | "reviews" | "decisions" | "merges" | "blockers"

// ── Decision rights ──────────────────────────────────────────────────────────

/** What a pending or settled decision is about. Drives who decides. */
export type DecisionClass =
  | "engineering"
  | "sensitive_path"
  | "scope"
  | "dependency"
  | "task_budget"
  | "spend_limit"
  | "legal"
  | "promise"
  | "data_policy"
  | "security_lowered"
  | "release"
  | "direction"
  | "operations"

/** A decision an agent made without asking. Reported, never queued. */
export type Decision = {
  id: Id
  workstream: Id
  task: Id | null
  class: DecisionClass
  by: Id
  summary: string
  why: string
  at: Millis
}

export type AttentionKind = "question" | "approval" | "limit" | "engine"

/** The only things that wait on a person. */
export type Attention = {
  id: Id
  workstream: Id
  kind: AttentionKind
  class: DecisionClass
  task: Id | null
  title: string
  /** Advice first, then the question, in plain language. */
  body: string
  options: { id: string; label: string; detail: string }[]
  opened: Millis
  resolved: Millis | null
  resolvedBy: string | null
  answer: string | null
  /** The lowest role that may answer, when whoever made the item knows that its kind asks too little: a change to what every agent is told, for example. */
  needs?: Role
  /** Of a call to a service outside: exactly what a yes sends, and to whom. `body` has the same as text. `strange` marks the words of somebody else. */
  card?: { title: string; says: string[]; shows: { label: string; text: string; strange: boolean }[]; mind: string[]; answers: { key: "yes" | "no" | "goal"; label: string }[]; needs: "owner" }
}

// ── Orchestrator chat ────────────────────────────────────────────────────────

export type ChatSession = {
  id: Id
  workstream: Id
  title: string
  created: Millis
  updated: Millis
}

export type ToolStep = { id: string; tool: string; input: string; done: boolean; error: boolean }

/** The first four are from before. Every other one is called like the operation of api/operations that a yes carries out. */
export type ProposalKind = "pause" | "resume" | "idea" | "direct" | (string & {})

/** An action the Orchestrator wants to take. Nothing happens until a person confirms. */
export type Proposal = {
  id: Id
  kind: ProposalKind
  /** What confirming does, in words of the service. Never the model's words. */
  title: string
  /** The Orchestrator's own sentence about it. A client shows it as the Orchestrator's words, apart from the action. */
  detail: string
  /** What else a yes does, or the exact text that is used, in words of the service. "" when the title says it all. */
  text: string
  state: "open" | "confirmed" | "dismissed" | "failed"
  note: string
}

export type ChatMessage = {
  id: Id
  session: Id
  role: "user" | "orchestrator"
  author: string
  body: string
  steps: ToolStep[]
  proposals: Proposal[]
  /** "streaming" while a turn is running. */
  state: "done" | "streaming" | "stopped" | "failed"
  error: string
  cost: number
  model: string
  at: Millis
}

// ── Live stream (Server-Sent Events on GET /api/events) ──────────────────────
// Every event has a growing numeric id. Send Last-Event-ID to resume.

export type Live =
  | { type: "hello"; protocol: number; at: Millis }
  | { type: "workstream"; workstream: Workstream }
  | { type: "tasks"; workstream: Id; tasks: Task[] }
  | { type: "agents"; workstream: Id; agents: Agent[] }
  | { type: "messages"; workstream: Id; messages: Message[] }
  | { type: "attention"; workstream: Id; items: Attention[] }
  | { type: "decisions"; workstream: Id; decisions: Decision[] }
  | { type: "chat"; session: Id; message: ChatMessage }
  | { type: "chat.delta"; session: Id; message: Id; text: string }

// ── HTTP routes ──────────────────────────────────────────────────────────────
// All under /api, JSON, "Authorization: Bearer <token>" except health and pair/claim.
//
// GET    /api/health                              → { ok: true, version, protocol }
// GET    /api/me                                  → Me
// GET    /api/events[?looks=0]                    → text/event-stream of Live. looks=0: nobody looks at this page, it only waits to call its person
// GET    /api/workstreams                         → Workstream[]
// GET    /api/workstreams/:ws                     → Overview
// GET    /api/workstreams/:ws/tasks               → Task[]
// GET    /api/workstreams/:ws/tasks/:task         → TaskDetail
// GET    /api/workstreams/:ws/tasks/:task/patch   → { patch: string, tests: string }
// GET    /api/workstreams/:ws/agents              → Agent[]
// GET    /api/workstreams/:ws/messages            → Page<Message>   ?thread= &channel= &agent= &before= &limit=
// GET    /api/workstreams/:ws/attention           → Attention[]     ?open=1
// POST   /api/attention/:id/resolve               → Attention       body: Resolve
// GET    /api/workstreams/:ws/decisions           → Decision[]      ?since=
// GET    /api/workstreams/:ws/spend               → Spend
// GET    /api/chat/sessions?workstream=           → ChatSession[]
// POST   /api/chat/sessions                       → ChatSession     body: { workstream }
// GET    /api/chat/sessions/:id/messages          → ChatMessage[]
// POST   /api/chat/sessions/:id/messages          → { user: ChatMessage, reply: ChatMessage }  body: { text }
// POST   /api/chat/sessions/:id/stop              → { ok: true }
// POST   /api/proposals/:id/confirm               → Proposal
// POST   /api/proposals/:id/dismiss               → Proposal
// GET    /api/tokens                              → TokenInfo[]     (owner)
// POST   /api/tokens                              → { token: string, info: TokenInfo }  body: NewToken (owner)
// DELETE /api/tokens/:id                          → { ok: true }    (owner)
// POST   /api/pair/start                          → { code: string, expires: Millis }   (owner)
// POST   /api/pair/claim                          → { token: string, info: TokenInfo }  body: { code, label }
// GET    /api/audit                               → AuditEntry[]    ?before= &limit=   (owner)
// Errors: { error: string } with a 4xx or 5xx status.

export type Page<T> = { items: T[]; more: boolean }

export type Overview = {
  workstream: Workstream
  agents: Agent[]
  attention: Attention[]
  /** Decisions agents settled without asking, newest first, last 7 days. */
  decided: Decision[]
  direction: string
}

export type Resolve = { option?: string; answer?: string }

export type NewToken = { label: string; role: Role; user?: string }

export type Spend = {
  today: number
  cap: number | null
  total: number
  days: { day: string; cost: number; merged: number }[]
  roles: { role: string; model: string; cost: number; tokens: number; attempts: number; accepted: number }[]
  /** Cost of attempts that were refused or lost to infrastructure. */
  wasted: number
}
