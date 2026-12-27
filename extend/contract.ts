// How a factory gets something new: connectors to other services, plugins and
// skills from elsewhere, and what a factory makes for itself. The engine, the
// service, the command and the app build against this file. Types only, and it
// runs nothing. docs/extend.md says why. The settings have a file of their own:
// extend/settings.ts.
//
// The rule that shapes the rest: whatever comes from outside is data. It is read,
// translated into the files of a factory, shown in plain words, fixed to an exact
// version, and used only after a yes. If it changes later, it stops until the next yes.

import type { Duplex } from "node:stream"
import type { Attempt, DecisionClass, Finding, Grant, Id, Millis, Principal, Recipe, Role, ToolDef, ToolResult } from "../engine/src/contract"
import type { Approval, Ask, Change, Choice, ChoiceKey, Digest, LockedSource, Problem, Resolution, ResolvedFactory, Result, Value, Where } from "../factory/src/contract"
import type { Door, NewSecret, Put, SecretName, SignInStart, SignInWay, Use, Vault } from "../vault/contract"
import type { Setting } from "./settings"

export type { Ask, Change, Digest, Grant, Id, LockedSource, Millis, Principal, Problem, Resolution, ResolvedFactory, Result, Role, ToolResult, Use, Value, Where }

// ═══ 1. Connectors ═══════════════════════════════════════════════════════════

// ── In the files of a factory ────────────────────────────────────────────────

/**
 * Under "x-daychain" in an entry of the spec's own `mcpServers`, in factory.yaml. The spec keeps `url`, `headers`, `command`, `args` and `env`.
 * Daychain takes `url`. It refuses `command`, because that would run on this machine; `image` is the way for a program.
 * The spec wants a `url` or a `command` in every entry. So with `image`, and for an entry of ours that has functions of its own,
 * `url` is the address of the service that the program or the functions talk to, and not of a server that speaks MCP.
 * A header or `env` whose value looks like a secret is an error that names `key` instead.
 *
 *   mcpServers:
 *     linear:
 *       url: https://mcp.linear.app/mcp
 *       x-daychain:
 *         from: linear
 *         key: { secret: LINEAR, put: { header: authorization, before: "Bearer " } }
 *         tools: { list_issues: read, get_issue: read, save_comment: { rule: ask, roles: [planner] } }
 *
 * It counts for the whole factory, and `roles` says who may use it. Under workerDefaults, in a worker or in a shared part an entry
 * with `x-daychain` is an error today, although the spec has places for it there.
 */
export type ConnectorEntry = { url?: string; headers?: Record<string, string>; "x-daychain"?: ConnectorExtras }

export type ConnectorExtras = {
  /** The entry of Daychain's list it was made from. Only for its texts and for updates: everything that counts is written here. */
  from?: string
  key?: { secret: SecretName; put?: Put; /** Left out: "door". */ how?: "door" | "handed"; /** Left out: "factory". */ as?: "factory" | "person" } | null
  /** Only the tools named here exist for agents. With `roles`, only for these: fewer than those of the connector, never more. */
  tools?: Record<string, ToolRule | { rule: ToolRule; roles: Role[] }>
  /** Left out: explorer, planner, coder, senior and rescuer. */
  roles?: Role[]
  /** Besides the host of `url`. Exact names. */
  hosts?: string[]
  /** A program of others, in a sealed container of its own. With its digest: "ghcr.io/owner/name@sha256:…". */
  image?: { name: string; command: string[]; /** The setting with which the program is told to call the door, and what it stands for. */ base?: { env: string; url: string } }
  limits?: Partial<ConnectorLimits>
}

/**
 * - read: the owner has agreed that this only reads. No question.
 * - ask: it changes something outside. Each call is a question with the exact content.
 * - goal: it changes something small. One question for each goal.
 * - auto: it changes something small, without a question.
 * For a tool that Daychain's list calls heavy, only `ask` is accepted.
 */
export type ToolRule = "read" | "ask" | "goal" | "auto"

/** The values Daychain starts with are in extend/settings.ts. They are proposals and not yet measured. */
export type ConnectorLimits = { callsPerSession: number; callsPerDay: number; seconds: number; resultBytes: number; /** Dollars, for services that cost money per call. */ dayUsd: number }

// ── In daychain.lock.json ────────────────────────────────────────────────────

/** `connectors` in the lock. Written with the approval, never by hand. The full texts are in the state folder by digest, like the copies of imports. */
export type ConnectorPin = {
  name: string
  /** The address, or the image with its digest. */
  at: string
  /** What the other side said about itself. Only shown. */
  version: string | null
  /** Every tool it had, those that are off too. So a new one can be told from one that was refused. */
  tools: Record<string, Digest>
}

/**
 * What the owner approves about connectors: the entries of the new protection "connectors", which gets stricter with
 * "fewer". A tool that may more has more entries, so taking away never asks and adding always does. A changed
 * description is another `text`, so it asks as well.
 */
export type Allowed =
  /** The whole address of the server, because "/mcp" and "/mcp/readonly" are two things, with its headers. Otherwise a host. */
  | { connector: string; reaches: string; headers?: Record<string, string> }
  | { connector: string; runs: string }
  | { connector: string; secret: SecretName; how: "door" | "handed"; as: "factory" | "person" }
  | { connector: string; tool: string; role: Role }
  | { connector: string; tool: string; may: "read" | "change" | "change in a goal" | "change always"; text: Digest }

/** What the resolver makes of an entry: files, lock and defaults together. In ResolvedFactory as `connectors`, and part of its digest. */
export type ResolvedConnector = {
  name: string
  from: string | null
  /** With `image`, and for functions of our own, the address of the service itself. */
  url: string | null
  /** Plain ones that the service asks for, for example to be able to read only. Never a key. */
  headers: Record<string, string>
  image: NonNullable<ConnectorExtras["image"]> | null
  key: { secret: SecretName; put: Put | null; how: "door" | "handed"; as: "factory" | "person" } | null
  /** Every tool that is on, with the roles that find it. Connector, tool and the workers' own maps are worked in. */
  tools: Record<string, { rule: ToolRule; roles: Role[] }>
  /** With the host of `url`. */
  hosts: string[]
  limits: ConnectorLimits
  /** Null until it was tried and approved once. Then it has no tools. */
  pin: ConnectorPin | null
}

// ── Daychain's own list ──────────────────────────────────────────────────────

/** One JSON file in extend/src/catalogue/. Part of the program, so it changes only with a release. Everything in it was tried by hand. */
export type Entry = {
  /** Small letters, digits, dashes. The name in the tree unless the owner says otherwise. */
  name: string
  title: string
  /** For people: what a factory can do with it, what it reads and what it can change. One sentence each. */
  use: string
  reads: string
  changes: string
  /** Words to find it by. */
  words: string[]
  /**
   * - remote: a server of the service itself.
   * - image: a program in a sealed container.
   * - own: a few functions of ours over a plain web interface. For where a server of others is worse or does not exist.
   */
  kind: "remote" | "image" | "own"
  /** What is put under `mcpServers`. The address may have parts in braces, for example "https://{host}/api/mcp". They are asked for. */
  start: { url?: string; image?: ConnectorExtras["image"]; hosts?: string[]; headers?: Record<string, string> }
  asks: { name: string; label: string; example: string }[]
  signIn: EntrySignIn
  tools: Record<string, EntryTool>
  /** Its answers can hold text by people outside the project. Then it is never given to a judge. */
  strangers: boolean
  /** Of the program in `image`, or of the server's published source. Null when only the service has it. */
  licence: string | null
  /** Limits and rules of the service that an owner should know, in plain words. */
  mind: string[]
  /** Where all this was read. */
  sources: string[]
  tried: { at: string; version: string | null; what: "listed" | "called" } | null
}

export type EntrySignIn =
  | { kind: "none" }
  /** `steps`: how to make a key that can do the least, one line each. `check`: the smallest request that shows that it works. */
  | { kind: "key"; suggest: SecretName; put: Put; url: string; steps: string[]; check: { method: "GET" | "POST"; url: string; body?: string } }
  | { kind: "sign_in"; ways: SignInWay[]; scopes: string[] | null; /** Which kinds of client the service was seen to take. */ clients: ("own" | "described" | "registered")[] }

export type EntryTool = {
  /** For people, in our words. */
  does: string
  effect: "read" | "change"
  /**
   * Heavy: it reaches people outside, costs money, makes a promise, gives data away, puts something live, or cannot be
   * undone. Then it asks every time, whatever a file says.
   */
  heavy: boolean
  /** Which kind of decision the question is. */
  about: DecisionClass
  /** Whether it is on when nothing else is chosen. Only tools that read. */
  on: boolean
  /** What the service takes for one call, in dollars. Left out: nothing. It counts for `dayUsd`. */
  usd?: number
}

// ── Looking and trying, before anything is added ─────────────────────────────

/** One tool as the other side describes it now. */
export type LiveTool = {
  name: string
  /** Its own words. Hidden characters are removed, links stay text, cut at 1,024 characters. */
  says: string
  /** Its schema, translated to the words that the engine checks. What the engine cannot check is in `unchecked`. */
  schema: Record<string, unknown>
  unchecked: string[]
  /** Over name, title, description, both schemas and hints, as canonical JSON: names in order, without spaces. */
  digest: Digest
  /** What it says about itself. Shown as "It says that it only reads", and never believed. When it says that it destroys, it asks every time. */
  hints: { reads: boolean | null; destroys: boolean | null }
  /** All of it exactly as it came, as canonical JSON: what the digest is over, what is kept, and what a difference is made from. Never for an agent. */
  whole: string
  /** Why this tool cannot be used here. Only this one is left out. */
  fault: string | null
}

export type Tried = {
  ok: boolean
  /** What happened and what to do, for people. */
  says: string[]
  version: string | null
  /** "2026-07-28" or an older form. */
  speaks: string | null
  tools: LiveTool[]
  /** Set when it wants to know who asks. `at` is the host where one signs in, shown before anybody does. No ways: it takes only a key. */
  signIn: { at: string | null; ways: SignInWay[]; clients: ("own" | "described" | "registered")[]; scopes: string[] } | null
}

export type Difference = { tool: string; what: "new" | "gone" | "changed"; /** The lines that differ, with unusual characters made visible. */ says: string[] }

/** One hit in a public list. Text of strangers, shown as such. */
export type Listed = {
  list: string
  name: string
  title: string
  says: string
  /** What add() or try() takes. */
  source: string
  /** What is known without a doubt, for example "published by the owner of linear.app" or "nobody at Daychain has looked at it". */
  known: string[]
  others: /** How many entries of this list have the same name. */ number
}

/** A public list that can be searched. Each is off until the owner turns it on, except Daychain's own. Searching asks no address with words of the project in it: a list is fetched whole where it is small enough. */
export interface PublicList {
  readonly id: "daychain" | "collections" | "mcp-registry" | "deepseek-harness"
  readonly title: string
  readonly holds: "connectors" | "skills" | "both"
  /** One sentence on who fills it and who checks it. */
  readonly says: string
  /** False when the words of the search go to the list. Then the app says so next to the field. */
  readonly local: boolean
  search(words: string, limit: number): Promise<Listed[]>
}

// ── While a factory runs ─────────────────────────────────────────────────────

/** A tool for the engine. It fits FactoryTool in engine/src/tools/server.ts and belongs in `deferred`: found with tool_search, called with tool_call. */
export type ConnectorTool = ToolDef & {
  /** "linear.list_issues" */
  name: string
  /** The approved words, never the live ones. */
  hint: string
  shownTo(grant: Grant): boolean
}

/** A change outside, as it was asked for by an agent. Kept before the question is put, sent after the yes, exactly as it was shown. */
export type OutsideCall = {
  id: Id
  connector: string
  tool: string
  /** Checked against the schema when it was asked and again before it is sent. */
  args: Record<string, unknown>
  /** Over connector, address, tool, text digest and args. A yes is for this and nothing else. */
  digest: Digest
  about: DecisionClass
  heavy: boolean
  attempt: number
  task: Id | null
  goal: Id | null
  by: Principal
  /** Text of strangers had been read in this session before. Then `goal` and `auto` do not count, and the card says so. */
  afterStrangers: boolean
  askedAt: Millis
  /**
   * - unknown: it was sent and no answer came. It is never sent again by itself, because it may have happened.
   * - stale: the connector, the tool or its text is another one now. The yes is worth nothing any more.
   */
  state: "waiting" | "refused" | "sending" | "done" | "failed" | "unknown" | "stale"
  settled: { by: Principal; at: Millis } | null
  answer: ToolResult | null
}

/** One call in the record, reading ones too. */
export type CallLine = { id: number; at: Millis; connector: string; tool: string; attempt: number; task: Id | null; role: Role; host: string; args: Digest; effect: "read" | "change"; ok: boolean; why: string; bytes: number; ms: number; usd: number }

export type ConnectorState = {
  name: string
  /** paused: a person stopped it. changed: a tool has other words than the approved ones; the others go on. */
  state: "ready" | "changed" | "sign_in_again" | "no_answer" | "paused" | "not_approved"
  says: string
  differences: Difference[]
  checkedAt: Millis | null
  today: { calls: number; usd: number }
}

export type ConnectorsOptions = {
  factory: Id
  approved: ResolvedConnector[]
  door: Door
  hide(text: string): string
  /** For its own connectors.db with the calls. In the state folder of the factory. */
  folder: string
  /** Terms that must not leave: names of private projects, and what the settings list. A call that has one is refused. */
  privateTerms: string[]
  /** Addresses in a private network that the owner of the machine has opened, written as in VaultOptions. For connectors without a key; the door knows its own. */
  inside?: string[]
  /** What the engine knows about the work of a session: its goal, the person who gave it, and whether it began with text of strangers, for example a report from outside. */
  about(grant: Grant): { goal: Id | null; person: `person:${string}` | null; strangers: boolean }
  /** Runs a program of others: no source code, its own disk, removed at the end. sealedContainers() makes this function. */
  container: ConnectorContainers
  /** Puts the question to the owner and gives back its id. The engine keeps questions; it calls settle() with the answer. */
  ask(call: OutsideCall, card: Card): Promise<Id>
  /** Keeps a long answer as a file of the attempt and gives the reference with which it can be read in parts. */
  keep(attempt: number, name: string, text: string): Promise<string>
  /** Left out: the clock of this machine, with a day that begins at its midnight. */
  clock?: { now(): Millis; dayStart(): Millis }
}
export type ConnectorContainers = (recipe: Recipe, connector: string, use: {
  /** Takes each connection that the program makes to its only way out. It checks the host and adds the key. */
  serve(client: Duplex): Promise<void>
  /** Only for a key that is handed over, by the name the program knows it by. */
  secrets: Record<string, string>
}) => Promise<ConnectorContainer>
export type ConnectorContainer = {
  /** Its standard input and output, for a program that speaks MCP there. An empty command is the one of the image. */
  line(command: string[]): Promise<{ input: WritableStream<Uint8Array>; output: ReadableStream<Uint8Array> }>
  /** The last words of its error output, for people. */
  said(): string
  end(): Promise<void>
}

export interface Connectors {
  /** Everything a session of this grant may find. Compares with the pin first, at most once in ten minutes for each connector. */
  tools(grant: Grant): Promise<ConnectorTool[]>
  /** After the person's answer. Sends at most once. "goal": also yes to later calls of this tool for the same goal, where the rule allows it. */
  settle(call: Id, answer: "yes" | "no" | "goal", by: Principal): Promise<OutsideCall>
  /**
   * Answers that came after the session had ended, for the next brief of that task. `reader` is the session that gets this
   * brief: it is given only what its role may use, and counts from then on as one that read words of strangers when there
   * are any. Null: a person looks, and sees all of it.
   */
  answers(task: Id, reader: { attempt: number; role: Role } | null): OutsideCall[]
  state(): ConnectorState[]
  pause(name: string, by: Principal): void
  resume(name: string, by: Principal): void
  calls(ask: { connector?: string; before?: number; limit: number }): CallLine[]
  close(): Promise<void>
}

// ═══ 2. Plugins and skills ═══════════════════════════════════════════════════

/** What somebody gives: an address, or a folder on this machine. */
export type Source = { address: string; /** A branch, a tag or a commit. */ ref?: string | null; /** One part of it, when it holds many. */ path?: string }

/**
 * What it turned out to be. "skills": a folder of SKILL.md. "server": an address that speaks MCP. "server-list": a `.mcp.json`, of
 * which only names and addresses are read, and of a header only the name of the key that belongs there. "package": only its manifest
 * is read. "claude-plugin" is also the form of Droid and Cursor.
 */
export type Format = "daychain" | "agent-plugin" | "claude-plugin" | "codex-plugin" | "skills" | "server" | "server-list" | "package" | "deepseek-plugin" | "unknown"

/** Something that can be taken over. `changed`: what was translated or left out on the way, one sentence each. */
export type Part =
  | { kind: "skill"; name: string; says: string; roles: Role[]; changed: string[]; files: { path: string; text: string }[]; bytes: number }
  | { kind: "connector"; name: string; says: string; changed: string[]; entry: { url?: string; "x-daychain": ConnectorExtras } }
  /** A worker is always a draft: its text is taken, its rights and its model are not. */
  | { kind: "worker"; name: string; says: string; changed: string[]; text: string }
  | { kind: "shared"; name: string; says: string; /** As in addImport(). */ bundles: string[] }

/** The card. Every line is in Daychain's own words; words of strangers are in quotation marks. */
export type Offer = {
  id: Id
  source: LockedSource
  format: Format
  title: string
  by: string
  fits: "whole" | "partly" | "no"
  parts: Part[]
  left: { what: string; why: string }[]
  /** Other plugins that this one only lists. Each is looked at on its own. */
  holds: { name: string; says: string; source: Source }[]
  reaches: string[]
  secrets: { name: SecretName; what: string; exists: boolean }[]
  runs: { image: string; why: string }[]
  licence: { name: string | null; says: string }
  /** For example "80 others have this name", or "The package points to another repository". */
  mind: string[]
  /** What an update changes. Null the first time. */
  differences: Difference[] | null
}

/**
 * What the owner kept of it on the card: "skill/release-notes", or only the name where one part has it. Skills go to those who make
 * things unless `roles` says otherwise; for a judge the resolver asks. A connector is not added here but with tryConnector() and
 * addConnector(), because a yes needs to know what it can do.
 */
export type Choose = { parts: string[]; names?: Record<string, string>; roles?: Record<string, Role[]> }

// ═══ 3. A factory that extends itself ════════════════════════════════════════

/** What an agent says with the tool `missing`: "I need this and do not have it." It never stops the work. */
export type Missing = {
  id: Id
  attempt: number
  task: Id | null
  role: Role
  kind: "knowledge" | "tool" | "access" | "check"
  /** One sentence, and what it did instead. */
  what: string
  instead: string
  /** Rough minutes it cost, in the agent's own estimate. Only used to sort. */
  minutes: number
  afterStrangers: boolean
  at: Millis
}

/** Several that say the same. Worked on after 3 of them in 2 tasks, or when the owner says so. The numbers are those of learning (engine/src/memory/learn.ts). */
export type Wish = {
  id: Id
  title: string
  missing: Id[]
  tasks: number
  state: "collecting" | "making" | "trying" | "waiting" | "in" | "refused" | "put_aside" | "taken_out"
  proposal: Id | null
  /** For people: why nothing came of it, or what it waits for. Empty when there is nothing to say. */
  note: string
}

/**
 * What a toolmaker makes. There are only things a factory already has:
 * - skill: a SKILL.md, with small programs in its folder if it needs any. They run in the sealed computer of whoever uses them, like all other code.
 * - check: a command in a runner.
 * - automation: always off until the owner switches it on.
 * - connector: no model makes one, because an address that a model thought up is worth nothing. The card says what agents miss and
 *   names entries of Daychain's list that could fit. A yes changes no file: the owner goes on with tryConnector() and addConnector().
 */
export type Proposal = {
  id: Id
  wish: Id
  kind: "skill" | "check" | "automation" | "connector"
  title: string
  /** For people: what it is, and why. */
  says: string[]
  change: Change
  /** Only for a connector: names in `catalogue`, best first. */
  connectors: string[]
  /** What the resolver would ask about this change. Empty means: nothing new can be reached, and nothing is weaker. */
  asks: Ask[]
  madeBy: { attempt: number; model: string; /** The tasks whose notes were in its brief. Left out where nobody wrote it down; then it counts as if it knew them all. */ saw?: Id[] }
  /** By another model than the one that made it. */
  review: { attempt: number; model: string; ok: boolean; findings: Pick<Finding, "severity" | "what">[] } | null
  trial: Trial | null
  /** Text of strangers was in the session that made it, or in one of those that missed it. Then it always waits for the owner. */
  afterStrangers: boolean
  goesIn: GoesIn
  usd: number
  at: Millis
}

/**
 * by_itself, only when all of this holds: `asks` is empty; it is a new skill for makers, made of texts only, that names no address and has no
 * sentence that could soften a check; no text of strangers; the review is ok; the trial says better, or same and cheaper, also in a task that
 * the maker did not hear of; and `autonomy.extend` is auto. Everything else is a yes of the owner. What went in by itself is shown to the
 * owner afterwards, whole: settle() then keeps it or takes it out.
 */
export type GoesIn = { kind: "by_itself" | "owner"; because: string[] }

/** The same earlier task, from the same commit, with the same model, without and with the change. Nothing of it is merged. */
export type Trial = {
  runs: { task: Id | null; /** Or one of the spec's benchmarks. */ benchmark: string | null; model: string; before: TrialRun; after: TrialRun }[]
  /** "unclear" is an honest and common answer: one run of a model says little. */
  verdict: "better" | "same" | "worse" | "unclear"
  says: string
}
/** `from` is "record" when the earlier real run was used and not repeated. */
export type TrialRun = { from: "record" | "new"; attempt: number; passed: boolean; usd: number; minutes: number; turns: number; findings: number; /** Whether the agent opened the new part at all. */ used: boolean }

/** Per part of a factory: how often it was offered, opened and used in work that went in. */
export type PartUse = { part: string; /** Made by the factory itself, or added by a person. */ by: "factory" | "person"; since: Millis; offered: number; opened: number; helped: number; lastOpened: Millis | null; bytes: number }

export type Earlier = TrialRun & Pick<Attempt, "pick">

/** What makes a session for the toolmaker. The engine gives it; extend/ never starts a model itself. */
export interface Workshop {
  /** Writes in a copy of the tree in a sealed computer without a network. `files` are those it wrote or changed, by their path in the tree, as text. They are only looked at afterwards. `usd`: more it must not spend. */
  make(job: { brief: string; tree: ReadonlyMap<string, string>; may: string[]; usd: number }): Promise<{ attempt: number; model: string; files: ReadonlyMap<string, string>; usd: number; afterStrangers: boolean }>
  /** Reads a change with fresh eyes, on another model than `not`. */
  review(job: { change: Change; why: string; not: string; usd: number }): Promise<{ attempt: number; model: string; ok: boolean; findings: Pick<Finding, "severity" | "what">[]; usd: number }>
  /** Does an earlier task once more, up to the gate and never further. */
  again(job: { task: Id; factory: ResolvedFactory; usd: number }): Promise<TrialRun>
  /** What the earlier run of a task was, from the engine's own record. Null when its start can no longer be made. */
  earlier(task: Id): Promise<Earlier | null> | Earlier | null
}

export interface Grow {
  /** The tool `missing` for agents. The engine puts it into `deferred` as it is. */
  readonly tool: ToolDef
  missing(note: Omit<Missing, "id" | "at">): Missing
  wishes(): Wish[]
  /** Called by the engine when it has nothing better to do, and by a person for one wish. Stays inside `budgets.extendUsd`. */
  work(wish: Id | null): Promise<Proposal | null>
  proposal(id: Id): Proposal | null
  /** The owner's answer. A yes writes the change and approves exactly what the card showed. For one that went in by itself: a yes keeps it, a no takes it out. */
  settle(id: Id, yes: boolean, by: Principal): Promise<Result<Resolution>>
  /** Takes back a change that went in. Works as long as nobody changed the same lines since; otherwise it says which. */
  undo(id: Id, by: Principal): Promise<Result<Resolution>>
  /** `part` is the folder in the tree, for example "skills/release-notes". */
  used(line: { attempt: number; task: Id | null; part: string; what: "offered" | "opened" | "helped" }): void
  /** The skills in the factory's own files. Those of an import go with that import. */
  usage(): Promise<PartUse[]>
  /** Parts that nobody opened in 50 tasks or 30 days, the later of the two. What the factory made goes out by itself, and the log says so. What a person added is only proposed. */
  tidy(): Promise<{ out: string[]; proposed: string[] }>
  close(): void
}

// ═══ 4. For people ═══════════════════════════════════════════════════════════

/** A question on one screen: a sentence, what it means, and at most three answers. The app, the command and outside agents show the same. */
export type Card = {
  title: string
  /** What happens with a yes. */
  says: string[]
  /** For example who receives it, and the exact text that is sent. Words from elsewhere are marked. */
  shows: { label: string; text: string; strange: boolean }[]
  /** What can go wrong. */
  mind: string[]
  answers: { key: "yes" | "no" | "goal"; label: string }[]
  /** An outside agent may show this and may not answer it. */
  needs: "owner"
}

// ═══ 5. Settings ═════════════════════════════════════════════════════════════

/** One setting as it is now, for the command, the app and outside agents alike. */
export type Explained = {
  /** The real key, and the entry of the map that belongs to it. */
  key: string
  setting: Setting
  value: Value
  /** In one line, for example "20 dollars" or "Always another model". */
  shows: string
  /** Where it comes from, for example "From your organization, settings/house.yaml line 6", or "Daychain's own value". */
  from: string
  /** What it would be without this value, and who says that. Null when nothing is below. */
  below: { shows: string; from: string } | null
  /** Why it cannot be changed here now, for example a ceiling of this machine. Null when it can. */
  fixed: string | null
}

/** Values that no file of the factory has, by their key: what the service, the vault or this device says about its own settings. Whoever shows a page gives them along. */
export type Known = Readonly<Record<string, { value: Value; /** For people, for example "config.json of the service". */ from: string }>>

/**
 * What to do to change it. Nothing is done yet: whoever asked shows it, and hands it to the one who can.
 * - files: apply() of factory/, and approve() for what is in `asks`.
 * - choose: choose() of factory/. A value of null takes back what the owner chose before.
 * - elsewhere: the service, the vault or this device has a function of its own for it.
 */
export type Step =
  | { by: "files"; change: Change; asks: Ask[] }
  | { by: "choose"; key: string; value: Value }
  | { by: "elsewhere"; at: Setting["lives"]; value: Value }

// ═══ 6. All of it for one factory ════════════════════════════════════════════

/** What the service hands in for one factory. What is about sessions comes from its engine. */
export type ExtendedOptions = Pick<ConnectorsOptions, "container" | "about" | "ask" | "keep" | "inside" | "clock"> & {
  where: Where
  vault: Vault
  workshop: Workshop
  privateTerms?: string[]
  /**
   * Uses of keys that stand in no file, because an owner connected something in the service itself, such as the place where issues
   * are kept. They go to the vault in one list with those of the files. Asked each time: call follow() after they have changed.
   */
  beside?: () => Use[]
  /** Whether a session had read text of strangers in another way than through a connector. Those are known here. */
  strangers(attempt: number): boolean
  now?: () => Millis
}

/**
 * The vault, the connectors and the growing of one factory, joined. Whatever changes the files goes through here or is followed by
 * follow(): it reads them again, gives the vault the new rules, and opens the connectors again when they are not the same.
 */
export interface Extended {
  /** Its id on this machine, by which the vault and the state folder know it. */
  readonly factory: Id
  readonly where: Where
  readonly vault: Vault
  /** As it was read the last time. */
  resolution(): Resolution
  follow(): Promise<Resolution>

  apply(change: Change): Promise<Result<Resolution>>
  approve(given: { digest: Digest; by: Principal; via: Approval["via"] }): Promise<Result<Resolution>>
  choose(given: { key: ChoiceKey; value: Choice["value"] | null; by: Principal }): Promise<Result<Resolution>>

  /** All that belongs into `deferred` for one session: the tools of the connectors for its role, and `missing`. They go on working when the connectors change under a session. */
  tools(grant: Grant): Promise<ToolDef[]>
  /**
   * tryConnector() with the key of the draft, if it has one. The vault allows it for this moment only, and only when a person asks: a
   * draft can lead to any address of the hosts of that key, and nobody has said yes to it. For anybody else, null too, the key is used
   * only by a connector that is approved exactly like this. Without it the service is asked all the same, and says what it says to all.
   */
  try(draft: { name: string; entry: ConnectorEntry }, by: Principal | null): Promise<Tried>
  settle: Connectors["settle"]
  answers: Connectors["answers"]
  state: Connectors["state"]
  calls: Connectors["calls"]
  pause(name: string, by: Principal): Promise<void>
  resume(name: string, by: Principal): Promise<void>
  /** Each answer and each piece of work of it is followed by follow(). */
  readonly grow: Grow

  /** Ends it, and takes every rule of this factory out of the vault: then none of its secrets can be used. */
  close(): Promise<void>
}

// ═══ The module ══════════════════════════════════════════════════════════════

/** What extend/src/index.ts exports. `B` and `C` are the parts of docs/extend.md, section 7. */
export type ExtendModule = {
  // ── B: extend/src/connect and extend/src/catalogue ──
  catalogue: readonly Entry[]
  lists(options: { folder: string; on: PublicList["id"][] }): PublicList[]
  /** Asks a server what it can do, without a key or with one that is in the vault already. Calls no tool. */
  tryConnector(draft: { name: string; entry: ConnectorEntry }, by: Pick<ConnectorsOptions, "door" | "factory" | "container" | "inside">): Promise<Tried>
  /** What the vault is asked to begin with, after somebody chose a way on the card. */
  signInFor(draft: { name: string; entry: ConnectorEntry }, tried: Tried, choose: { way: SignInWay; by: `person:${string}`; owner: NewSecret["owner"]; secret?: SecretName }): Result<SignInStart>
  /** Writes the entry and its pin as one change. */
  addConnector(where: Where, draft: { name: string; from: Entry | null; entry: ConnectorEntry; tried: Tried }): Promise<Result<Change>>
  removeConnector(where: Where, name: string): Promise<Result<Change>>
  differences(pin: ConnectorPin, texts: LiveTool[], live: LiveTool[]): Difference[]
  /** What the resolver puts under the protection "connectors". */
  allowed(connector: ResolvedConnector): Allowed[]
  /** The rules for the vault, for the whole factory: connectors, providers, computers and forges. The service gives them to Vault.allow(). */
  uses(factory: ResolvedFactory): Use[]
  openConnectors(options: ConnectorsOptions): Promise<Connectors>

  // ── C: extend/plugins, extend/grow, extend/box and extend/src/settings ──
  /** Fetches at an exact commit, reads as data, runs nothing. `secrets`: the names in the vault, so that the card can say which keys are there. */
  look(source: Source, where: Where, about?: { secrets?: readonly SecretName[] }): Promise<Result<Offer>>
  add(where: Where, offer: Offer, choose: Choose): Promise<Result<Change>>
  /**
   * Looks again at every source that skills were copied from, and offers those that are different. add() takes them over. Changes
   * nothing. Shared parts move with updateImports() of factory/, and connectors say it themselves.
   */
  updates(where: Where): Promise<{ offers: Offer[]; /** Sources that could not be read now. */ problems: Problem[] }>
  /** Takes out a skill or a worker, however it came in: "skill/release-notes". */
  /** Several go together or not at all. */
  removePart(where: Where, part: string | readonly string[]): Promise<Result<Change>>
  openGrow(options: { where: Where; folder: string; workshop: Workshop; /** Whether this session had read text of strangers. */ strangers(attempt: number): boolean; now?: () => Millis }): Grow
  /** By title, sentence and the other words, best first. Finds "budget" when somebody types "budgte". Nothing leaves the machine. */
  findSettings(words: string): Setting[]
  explain(resolution: Resolution, key: string, known?: Known): Explained | null
  /** All of a page in the order of the map. Those that nobody can use yet are left out unless `all`. */
  page(resolution: Resolution, page: Setting["page"], all?: boolean, known?: Known): Explained[]
  /** Says who has to do what, and does nothing yet. `value` undefined takes it back: the line goes out of the file, and what is below counts again. */
  changeSetting(where: Where, key: string, value: Value | undefined, by: Principal): Promise<Result<Step>>
  // ── All of it together ──
  openExtend(options: ExtendedOptions): Promise<Extended>
  /** The card of a call to a service comes along with `ask` of ConnectorsOptions. */
  card(of: { offer: Offer } | { proposal: Proposal } | { asks: Ask[] }): Card
}
