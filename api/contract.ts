// What the builders of the ways into a factory share. The design is docs/api.md.
//
//   Part 1  a call and its answer, the same for every way in
//   Part 2  who calls: persons, programs, and the person's yes
//   Part 3  what the service has behind it: ports, handlers, the api that server/ mounts
//   Part 4  the door for agents
//   Part 5  commands, connections and packages
//
// The operations themselves are data in operations/. Types, a few constants and one line that makes a name: nothing here runs anything.

import type { ErrorCode, Input, Name, Output, Role, Today } from "./operations"
import type { Tool } from "./operations/tools"
import type { ConnectionRecord, Place } from "../shell/connect/contract/client-contract"

export type { Catalogue, ErrorCode, Input, Name, NeedId, Operation, Output, Role, Today, Way } from "./operations"
export type { Tool } from "./operations/tools"
export type Id = string
export type Millis = number

/** Of the calls. It stands in their address. A new field is no new version; a field that goes or means something else is. */
export const VERSION = 1
export const PREFIX = "/api/v1"
/** The paths that this folder answers. Everything else stays with server/src/http.ts. */
export const OURS = [`${PREFIX}/`, "/mcp", "/confirm/", "/in/", "/oauth/", "/.well-known/oauth-protected-resource", "/.well-known/oauth-authorization-server"] as const

// ═════════════════════════════════════════════════════════════════════════════
// Part 1. A call and its answer
// ═════════════════════════════════════════════════════════════════════════════

export const HEADERS = {
  /** 8 to 200 characters. The same key never does the same thing twice, for 24 hours. */
  key: "Idempotency-Key",
  /** The name the app uses for the same thing. Accepted as well. */
  action: "X-Daychain-Action",
  /** The `version` that the caller saw. */
  if: "If-Match",
  /** The desktop app puts "1" here on what a page of it asks over the private socket. Such a call may what one from a browser may, and not more. */
  page: "Daychain-Page",
  /** "1": change nothing and say what would happen. */
  try: "Daychain-Try",
  /** With every answer: the place in the record after it. */
  mark: "Daychain-Mark",
  /** With every answer: the number to give when something is wrong. */
  request: "Daychain-Request",
  /** "wait=20": a long call may answer with its end if that comes within so many seconds. */
  prefer: "Prefer",
  /** With files: the digest and the fields of the answer, as JSON in which everything outside ASCII is written as \u.... */
  sha256: "Daychain-Sha256",
  result: "Daychain-Result",
} as const

/** What goes with a call and is not part of its input. The same names in every way in: --key, --if, --try, --fields, --wait. */
export type Options = {
  key?: string
  if?: string
  try?: boolean
  /** Paths with dots, "*" for every item: ["id", "spend.today", "items.*.title"]. Left out: everything. In HTTP the query field `fields`. */
  fields?: string[]
  /** For long work: seconds to wait for its end, at most 45. */
  wait?: number
  signal?: AbortSignal
}

/** What a call with `try` gives instead of its result. */
export type Trial = {
  would: string[]
  /** False when it would be refused. Then `problem` says why. */
  possible: boolean
  /** False: nobody looked whether it is possible, because this operation can only find that out by doing it. Left out: it was looked at. */
  checked?: boolean
  problem: Problem | null
  /** It would become a request to a person. */
  asks: boolean
  costs: string | null
  /** For what changes files: the difference. */
  files: { path: string; diff: string }[]
}

/** RFC 9457, `application/problem+json`. The words are for a person, `code` is for programs. */
export type Problem = { type: string; title: string; status: number; detail: string; code: ErrorCode; next: string; retry: number | null; at?: string; now?: unknown; request: string }

/** How a call ends, before it is put on any line. `ask`: a program asked for something that a person decides (HTTP 202). `job`: it goes on by itself (HTTP 202). */
export type Answer<T = unknown> =
  | { got: "data"; data: T; version: string | null; mark: string | null }
  | { got: "try"; trial: Trial }
  | { got: "ask"; ask: Output<"asks.get"> }
  | { got: "job"; job: Output<"jobs.get"> }
  | { got: "file"; type: string; bytes: number; sha256: string; fields: unknown; body: ReadableStream<Uint8Array> }
  | { got: "stream"; events: AsyncIterable<StreamItem> }
  | { got: "problem"; problem: Problem }
export type StreamItem = { id: string; data: unknown } | { gap: true; mark: string } | { still: true }

/** The limits of one call. */
export const LIMITS = {
  bodyBytes: 1_000_000,
  /** For files.send. A repository as a bundle can be large. */
  fileBytes: 512_000_000,
  answerBytes: 4_000_000,
  waitSeconds: 45,
  /** A key and the answer to it are kept so long. */
  keyMs: 24 * 3_600_000,
  /** Events are kept so long, or until there are more than `events`. */
  eventMs: 14 * 24 * 3_600_000,
  events: 200_000,
  /** calls.read and calls.run. */
  steps: 25, calls: 200, callsMs: 30_000, sideBySide: 4, resultChars: 400_000,
  /** A quiet stream says something this often. */
  beatMs: 15_000,
  proofMs: 10 * 60_000, /** How long a way waits that was added because all the others were lost. */ lostMs: 24 * 3_600_000, askMs: 24 * 3_600_000, askOutsideMs: 15 * 60_000, openAsks: 20, wrongProofs: 5, lockMs: 15 * 60_000,
  /** What an agent gets at once. Claude Code warns at 10,000 tokens. */
  toolChars: 16_000, toolMost: 60_000,
} as const

/** The client that everybody uses who is no agent: the command line, the app, a script, the agents' door. Made from the catalogue, so that a wrong name or field is a mistake that TypeScript finds. */
export interface Client {
  /** Throws a CallError for a problem, and a NeedsPerson when a person has to say yes first. */
  call<N extends Name>(name: N, input: Input<N>, options?: Options): Promise<Output<N>>
  /** The same without throwing, for callers that show every ending. */
  ask<N extends Name>(name: N, input: Input<N>, options?: Options): Promise<Answer<Output<N>>>
  /** For names that are only known at run time. The service checks the input. */
  any(name: string, input: unknown, options?: Options): Promise<Answer>
  file(name: Name, input: unknown, options?: Options): Promise<{ type: string; sha256: string; fields: unknown; body: ReadableStream<Uint8Array> }>
  send(input: Input<"files.send">, body: Blob | ReadableStream<Uint8Array>): Promise<Output<"files.send">>
  /** Goes on by itself after a break. A `gap` tells that something was missed: read the picture again. */
  follow(input: Input<"events.stream">, options?: Options): AsyncIterable<StreamItem>
  readonly where: string
  close(): void
}
/** How requests get to a factory. The same four for the command line and for the agents' door. */
export type Line = { where: string; fetch(path: string, init: RequestInit): Promise<Response>; close(): void }
export type OpenLine = (place: Place, o: { timeoutMs: number }) => Promise<Line>
export type MakeClient = (line: Line, signIn: SignIn | null, o?: { surface?: Surface; now?: () => Millis }) => Client

// ═════════════════════════════════════════════════════════════════════════════
// Part 2. Who calls
// ═════════════════════════════════════════════════════════════════════════════

/** Where a call came in. The service knows it from the line and the sign-in, never from what the caller says. */
export type Surface = "app" | "browser" | "command" | "agent" | "call" | "webhook"

/** A program's sign-in: "dcp_" and 32 random bytes in base64url. Only its SHA-256 is stored. It is valid on the paths of OURS and nowhere else. */
export const PROGRAM_TOKEN = /^dcp_[A-Za-z0-9_-]{43}$/
export type SignIn = { kind: "person" | "program"; token: string }

export type Who = { id: Id; name: string; role: Role }
export type Grant = Output<"programs.get">["grant"]
export type Program = Output<"programs.get">
export type Caller =
  | { kind: "person"; person: Who; signIn: Id; surface: Surface }
  /** `says`: how the program calls itself. Shown as "says it is", and never used for a decision. */
  | { kind: "program"; person: Who; program: { id: Id; name: string; grant: Grant }; signIn: Id; surface: Surface; says: string | null }
  /** For the operations in PUBLIC. `here`: over the private socket or from this computer. */
  | { kind: "nobody"; here: boolean; surface: Surface }

/**
 * Whether this caller may do this, before the handler runs. The order is fixed, and the first that applies counts:
 *   1 not built, here or at all        → not-built
 *   2 a program and `ask: false`       → person-only
 *   3 the person's role now            → role
 *   4 the grant: name, project, hours, end → not-allowed
 *   5 the grant's limits               → limit
 *   6 a person decides                 → "ask" for a program, "prove" for a person
 *   7 otherwise                        → "yes"
 * "prove" makes an ask as well, and the person settles it in the same breath. A sign-in alone is never enough, because the service cannot tell
 * whether a person or a program in that person's account holds it. A proof with a passkey or from the app counts for the same sign-in for
 * LIMITS.proofMs more, except for what is `final`, goes `outside` or gives rights. A word counts once: other programs share the terminal.
 * What somebody may do is worked out again for every call: a person who became a viewer has programs that can only look.
 */
export type May = "yes" | "ask" | "prove" | { no: ErrorCode; detail: string }
export type MayI = (caller: Caller, name: Name, input: unknown, at: CallAt) => Promise<May>
/** The sets a grant can name. Everything else in `may` is the exact name of an operation. `ask` operations are included: a set gives the right to ask. */
export const SETS = {
  look: "Every operation that reads.",
  work: "look, and: start and change goals, answer questions, write messages and remarks, judge changes, retry and move tasks, pause, hand over, report, put improvements in order, remember.",
  run: "Every operation, except those that no program can ask for.",
} as const
/** What `work` adds to `look`, by the beginning of the name. */
export const WORK = ["goals.", "contracts.", "plans.", "tasks.", "agents.message", "agents.stop", "agents.hold", "agents.go_on", "exchanges.", "changes.approve", "changes.send_back", "merges.approve", "comments.", "findings.", "validations.run", "checks.run", "questions.answer", "messages.", "channels.join", "chats.", "work.", "products.", "wishes.add", "library.", "signals.", "improvements.", "issues.", "memory.write", "memory.dispute", "calls.run", "jobs.stop", "asks.withdraw"] as const
/** What `daychain connect` proposes. The person sees it and can change it. */
export const FIRST_GRANT = { role: "member", may: ["work"], projects: null, limits: { usdPerDay: 10, usdPerGoal: 5, goalsPerDay: 10, callsPerMinute: 120, hours: null }, days: 90 } as const

// ── A person's yes ───────────────────────────────────────────────────────────

/** Letters and digits that nobody confuses. The code finds a request. It gives no right. */
export const ASK_CODE = /^[A-HJ-NP-Z2-9]{4}$/
export type Ask = Output<"asks.get">
/**
 * Everything the person sees and everything that will be used. `seen` is the SHA-256 over its JSON with sorted names, base64url, and the yes counts
 * for this digest only. When the sentences would be different at the moment of the yes, because the world changed, the request becomes "stale" and
 * nothing is done. `Ask.text` is that JSON itself, for the window of the app: it shows what is in it, and signs what it showed.
 *   factory  the number of this factory, and `name` what it is called
 *   input    the digest of the input, without what is secret in it. The sentences say what it means
 *   always   why this one needs its own yes each time, also within LIMITS.proofMs. Null: an ordinary decision
 */
export type AskText = { v: 2; factory: string; name: string; ask: Id; code: string; operation: Name; input: string; if: string | null; program: Id; person: Id; by: Ask["by"]; does: string[]; costs: string | null; always: string | null; ends: Millis }
/**
 * What shows that a person is there. A sign-in alone never does, because a program that runs in the person's account can use it.
 *   passkey   the browser's, bound to the factory's address. The challenge is the ask's digest and 16 random bytes
 *   word      typed into the terminal itself, hidden, at least 12 characters. Kept with argon2id. Five wrong ones lock for a quarter of an hour
 *   app       the desktop app on one Mac, after its own window outside the page and after macOS found out who sits there. Its key is made in the Secure
 *             Enclave and never leaves it: ECDSA P-256 with SHA-256, DER, over APP_SIGNS and the digest
 */
export type PersonProof = NonNullable<Input<"asks.settle">["proof"]>
/** What stands in front of a digest that the app signs, so that its signature is good for nothing else. */
export const APP_SIGNS = "daychain yes 2 "
export interface Proofs {
  /** Whose passkey this is, for the page that a person opens without being signed in. Null: nobody's, or it does not hold. */
  who(answer: string, challenge: string): Promise<Id | null>
  of(person: Id): Output<"proofs.list">["items"]
  challenge(person: Id, digest: string): { challenge: string; allow: string[] }
  /** Null when it holds. Otherwise the sentence for the person. Wrong words are counted, for each sign-in by itself. */
  wrong(person: Id, digest: string, proof: PersonProof, signIn?: Id): Promise<string | null>
}

// ═════════════════════════════════════════════════════════════════════════════
// Part 3. The service
// ═════════════════════════════════════════════════════════════════════════════

/** A failure that a handler throws. Everything else it throws is "broken", and only the log has the reason. */
/** `next`: what to do now, where the sentence of the code does not lead there. Empty when the answer is final, so that nobody is sent to try again. */
export interface Refusal extends Error { code: ErrorCode; at?: string; now?: unknown; retry?: number; next?: string }

export type CallAt = {
  caller: Caller
  now: Millis
  request: string
  /** Null for operations without a project. */
  port: ProjectPort | null
  options: Pick<Options, "if" | "try" | "wait">
  signal: AbortSignal
  /** The request that this call answers. It is there when what would happen is worked out for the yes, and when it is done. */
  ask?: Id | null
  /** Whoever said yes to it. The caller is still the one who asked. */
  yes?: Who | null
  /** Nobody was asked this time, because this person allowed the same thing to this program for a while. */
  again?: Id
}
/**
 * One for each operation without an open need, and none for the others: a test compares the two. A handler knows nothing of HTTP, tools or
 * commands. `version` is what the caller can send as `if`.
 */
export type Handler<N extends Name> = (input: Input<N>, at: CallAt) => Promise<Output<N> | Given<Output<N>>>
export type Given<T> = { data: T; version?: string; job?: Id; file?: Extract<Answer, { got: "file" }>; stream?: AsyncIterable<StreamItem> }
/** What would happen, in sentences of the service. Needed for every operation that a program can ask for, because the ask shows it. */
export type Would<N extends Name> = (input: Input<N>, at: CallAt) => Promise<Omit<Trial, "asks" | "problem">>
/** Whether this one call is for a person, for operations whose `person` has a `when`. The sentence says why. */
export type Decides<N extends Name> = (input: Input<N>, at: CallAt) => Promise<string | null>
export type Handlers = { [N in Name]?: { run: Handler<N>; would?: Would<N>; decides?: Decides<N> } }

/**
 * One project, whatever engine it has. Two are written: `engine` (the private socket of engine/src/serve.ts) and `store` (server/src/store.ts
 * with an adapter: the demo and the older engine). Each says itself what it can do, and nothing else is offered for that project.
 */
export interface ProjectPort {
  readonly id: Id
  readonly kind: "engine" | "store"
  can(name: Name): boolean
  /** Why nobody works here yet, when that is no fault: it is not set up, waits for a yes, or is just starting. It is said in place of "cannot do". */
  rests?(): { no: "not-now" | "engine-silent"; detail: string; next: string; retry?: number } | null
  /** Reads what the operations in `now: "socket …"` and `"http …"` need, already in the shapes of operations/models.ts. */
  read<N extends Name>(name: N, input: Input<N>, signal: AbortSignal): Promise<Output<N>>
  /** Passes one action on. `as` is what the engine's own record shows: "person:anna", or for a program "program:claude-code-anna.for.anna". `ids`: when it made several things. */
  act(name: Name, input: Record<string, unknown>, as: string, along?: Along): Promise<{ ok: boolean; says: string; id: Id | null; ids?: Id[]; settled?: boolean }>
  /** Why a person has to decide this, or null when whoever asks may. Nothing is done. Without it nobody knows, and then a person is asked. */
  person?(name: Name, input: Record<string, unknown>, as: string): Promise<string | null>
  /** Changes as they happen, from this port's own place on. It ends when the engine goes, and is opened again by whoever reads it. */
  events(after: string | null, signal: AbortSignal): AsyncIterable<PortEvent>
}
/** `yes`: the person who said yes to exactly this. `once`: a name for this very call, so that the engine does it one time however often it comes. `try`: only what would come of it. */
export type Along = { yes?: string; once?: string; try?: boolean }
/** `small`: another line says it already, or it matters only to those who do the work. */
export type PortEvent = { at: string; type: EventType; id: Id | null; says: string; small?: true; data?: unknown }

export const EVENT_TYPES = [
  "goal.created", "goal.changed", "goal.done", "goal.canceled", "task.changed", "task.merged", "attempt.started", "attempt.ended", "agent.changed", "message.posted", "message.changed", "turn.changed", "exchange.changed", "wish.changed",
  "question.asked", "question.answered", "decision.made", "finding.reported", "validation.ended", "change.waits", "change.commented", "change.merged",
  "release.ready", "release.failed", "release.live", "release.rolled_back", "place.fault", "place.well", "copy.failed", "domain.ready",
  "ask.made", "ask.settled", "job.changed", "chat.answered", "improvement.changed", "improvement.asks", "work.held", "work.resumed", "limit.reached", "trouble.began", "trouble.ended", "program.joined", "program.stopped", "log",
] as const
export type EventType = (typeof EVENT_TYPES)[number]

export type ApiOptions = {
  /** The folder for api.db (0600): programs, requests, proofs, keys, jobs, webhooks, events. Its own file, so that server/src/store.ts stays as it is. */
  home: string
  version: string
  /** Read again for every request: projects come and go. */
  projects(): ProjectPort[]
  /** The people and today's tokens, from server/src/auth.ts and store.ts. */
  people: { byToken(token: string): { person: Who; signIn: Id; surface: Surface } | null; get(id: Id): Who | null; all(): Who[] }
  /** Things that only the service has: the Orchestrator's chat, today's tokens and codes, the audit list, the folder of the factory files. Null: not there. */
  service: Service
  /** The addresses under which the factory is reached, the public one first. For links and for sign-in from outside. Empty: only here. */
  addresses: string[]
  /** The secrets that webhooks and inlets sign with. Until vault/ is there: a file with mode 0600 in `home`. */
  secrets: { get(name: string): string | null; set(name: string, value: string): void; remove(name: string): void }
  now?: () => Millis
}
export type Service = {
  record(entry: { at: Millis; caller: Caller; operation: Name; target: string; detail: string; ok: boolean; ask: Id | null; from: string }): void
  records(input: Input<"records.list">): Output<"records.list">
  chat: Pick<Handlers, "chats.list" | "chats.create" | "chats.get" | "chats.send" | "chats.stop" | "proposals.list" | "proposals.confirm" | "proposals.dismiss"> | null
  tokens: Pick<Handlers, "tokens.list" | "tokens.create" | "tokens.revoke" | "invites.create" | "invites.accept">
  factory: { folder: string } | null
}
/** What the request came in on. Never read from a header of the request, except the address when a proxy was named in the settings. `door`: the private socket, which only programs of the same account on the same computer reach. */
export type Peer = { from: string; here: boolean; door?: boolean; surface: Surface; timeout(request: Request, seconds: number): void }
export type Api = {
  /** Null when the path is none of OURS. server/src/http.ts asks this first and goes on by itself when it gets null. */
  fetch(request: Request, peer: Peer): Promise<Response | null>
  /** One call without HTTP: for the agents' door on the same service, and for tests. */
  call(caller: Caller, name: string, input: unknown, options?: Options): Promise<Answer>
  /** Names that can be called for this caller now. */
  offered(caller: Caller, project: Id | null): Name[]
  close(): Promise<void>
}
export type CreateApi = (o: ApiOptions) => Api


// ── What the service gives to the parts of the second builder ────────────────

/** A sign-in for a program that came in through a browser or a workflow: short, with one to renew it. */
export type ShortSignIn = { access: string; renew: string | null; ends: Millis }
export interface ProgramSignIns {
  /** `client` is the address or number under which the outside program is registered. `renew: false` for a workflow, which asks anew each time. */
  give(program: Id, o: { client: string; resource: string; renew: boolean }): ShortSignIn
  /** Uses up the old one. An old one that comes a second time ends every sign-in of this client for the program, because then somebody has a copy. */
  renew(token: string, client: string): ShortSignIn | null
  end(token: string): void
  /** The program that an owner let in for this repository and workflow, or null. The claims were checked against GitHub's keys before. */
  trusted(claims: { repository: string; workflow: string; branch: string | null }): Program | null
}
export const ACCESS_MS = 3_600_000
/** Everything a part may use of the service. It never sees the database. */
export type Inside = {
  api: Api
  /** Who a request comes from, by its sign-in alone. A Problem when that is not valid. */
  callerOf(request: Request, peer: Peer): Promise<Caller | Problem>
  proofs: Proofs
  signIns: ProgramSignIns
  /** The factory's name and its addresses, the public one first. */
  name(): string
  addresses(): string[]
  version: string
  now(): Millis
}
/** A part answers its own paths of OURS. Null: not mine. api/src/http.ts asks them in the order of `parts` in api/src/index.ts. */
export type Part = { fetch(request: Request, peer: Peer): Promise<Response | null>; close(): void }
export type MakePart = (inside: Inside) => Part

/** operations/coverage.test: what is there today and what covers it. An entry without an operation needs its reason. */
export type Covered = { way: Today; by: Name[]; why?: string }

// ═════════════════════════════════════════════════════════════════════════════
// Part 4. The door for agents
// ═════════════════════════════════════════════════════════════════════════════

/** Both kinds of client are served: the newest protocol without a handshake, and the older ones with one. Never more than the client asked for. */
export const MCP = { newest: "2026-07-28", older: ["2025-11-25", "2025-06-18"], name: "daychain", tasks: "io.modelcontextprotocol/tasks" } as const

export type Rpc = { jsonrpc: "2.0"; id?: string | number; method?: string; params?: Record<string, unknown>; result?: unknown; error?: { code: number; message: string; data?: unknown } }
/** What a client said it can do. With the newest protocol it comes with each message, with the older ones from the handshake. */
export type ClientCan = { protocol: string; says: string | null; asksWith: { form: boolean; url: boolean }; tasks: boolean; progress: string | number | null }

export type DoorOptions = {
  /** The factories this agent may use, the first one is the default. Over standard input: from the person's list. Over HTTP: this one. */
  factories(): Promise<{ name: string; client: Client; isDefault: boolean }[]>
  /** The project of the folder the agent works in, or null. */
  projectHere(factory: string): Promise<Id | null>
  /** Null when signed in. Otherwise what the person has to do, as the text of every tool. Asking to be let in happens once and not with every call. */
  signedOut(): Promise<string | null>
  version: string
}
/**
 * Speaks the protocol and knows no line: standard input and output, and HTTP, each put a small file around it. It keeps nothing between two
 * messages except the handshake of the older protocols, because some clients start it several times and others send every message elsewhere.
 */
export type Door = {
  handle(message: Rpc, send: (message: Rpc) => void, o: { signal: AbortSignal; session?: ClientCan }): Promise<void>
  close(): void
}
export type CreateDoor = (o: DoorOptions) => Door

/**
 * What a tool answers: one text and nothing else, because clients differ in which part the model gets to see. In this order:
 *   the words, ready to be passed on; the facts, one line each; text from outside between marks; "Next:"; "More:" when something was left out.
 */
export type ToolText = { words: string; lines: string[]; outside: OutsideText[]; next: string | null; more: string | null }
export type OutsideText = { from: string; text: string }
/**
 * Text that agents, files, people or services wrote. The fields are marked in the schemas ("x-foreign"), so nobody has to remember it.
 * Short ones on one line stand in quotation marks. Longer ones stand between two lines with the same random word, new for every answer:
 *   ---- from outside 7f3a: message of coder-2 ----
 *   ---- end of 7f3a ----
 * Hidden and control characters are written out, as `visible` of cli/src/terminal.ts does. A line of the text that looks like such a mark gets a space in front.
 * "Next:" is always a sentence of the service and never has words from outside in it.
 */
export type MarkOutside = (text: OutsideText, word: string) => string
export type RenderTool = (tool: Tool, call: Name, answer: Answer, o: { most: number }) => { text: string; isError: boolean; images: { type: string; data: string }[] }

// ═════════════════════════════════════════════════════════════════════════════
// Part 5. Commands, connections and packages
// ═════════════════════════════════════════════════════════════════════════════

/** The shape of `Command` in cli/src/commands.ts, cut down to what is needed here, as linux/src/contract.ts does it. cli/ takes the list from integrations/src/commands.ts into its own. */
export type WayCommand = {
  name: string
  /** A second name for daily use: `daychain goal` for `daychain goals:create`. */
  short?: string
  takes: string
  about: string
  more?: string
  options?: Record<string, { takes?: string; many?: true; about: string }>
  examples?: string[]
  run(context: WayContext): Promise<{ code?: ExitCode; data: Record<string, unknown> }>
}
export type WayContext = {
  terminal: { interactive: boolean; stdin: import("node:tty").ReadStream; stdout: import("node:tty").WriteStream; say(text?: string, indent?: number): void; complain(text: string): void }
  env: Record<string, string | undefined>
  /** The folder it was called in. */
  folder: string
  args: string[]
  flags: { yes: boolean; json: boolean; plain: boolean }
  options: Record<string, string | boolean | string[] | undefined>
}
/**
 * 0 done. 1 not done. 2 called wrongly. 3 a person has to say yes first: the request is made, and its code is on the last line.
 * 4 not so yet: the time of `wait` is over. 5 the factory does not answer. 130 stopped with ctrl-c.
 */
export type ExitCode = 0 | 1 | 2 | 3 | 4 | 5 | 130
/** Options that every command for an operation has. `--at` names the factory, because `--factory` already names a folder. */
export const COMMAND_OPTIONS = {
  at: { takes: "<factory>", about: "Which factory of your list" },
  project: { takes: "<id>", about: "Which project. Otherwise the one of this folder" },
  try: { about: "Change nothing and say what would happen" },
  fields: { takes: "<names>", about: "Only these fields, with commas between them" },
  whole: { about: "Print everything, also what is folded for a person who reads it" },
  if: { takes: "<version>", about: "Only when it is still the version you saw" },
  key: { takes: "<key>", about: "The same key never does it twice. Made by itself otherwise" },
  wait: { about: "Come back when long work has ended" },
  "at-most": { takes: "<time>", about: "With --wait or `wait`: how long, for example 30m" },
  input: { takes: "<file>", about: "The whole input as JSON from a file, or - for standard input" },
} as const

/**
 * From a field to its option: budgetUsd → --budget-usd. A field in `command.args` stands without a name, in that order. yes and no: --x and --no-x.
 * A list: the option several times. Something with fields of its own: JSON, or @file. A field never has the name of an option in COMMAND_OPTIONS or
 * of the shared ones in cli/src/commands.ts, except where the command is written by hand; test/catalogue.test.ts looks.
 */
export const optionName = (field: string): string => field.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`)
/** Commands that do more than one call. They are written by hand, like all that happen on the computer in front of you (`at: "computer"`). The others are made from the catalogue. */
export const BY_HAND = ["factory.start", "factory.stop", "asks.settle", "invites.accept", "proofs.add", "secrets.set", "events.stream", "events.wait", "projects.result", "files.send", "work.resume", "chats.send", "messages.post", "messages.list", "work.hand_over", "work.take", "work.return", "factories.add"] as const satisfies readonly Name[]

/** Where the command line keeps what is its own: DAYCHAIN_CLIENT_HOME, otherwise ~/.local/state/daychain/client, 0700. All files 0600. */
export const CLIENT_FILES = {
  /** KnownFactory[]. No sign-in in it. Only the command writes it. The app's own list, connections.json, is read as well and never written. */
  factories: "factories.json",
  /** The person's own sign-in at each factory: people/<factory>.json. */
  people: "people",
  /** One file for each program and factory: programs/<factory>/<program>.json. */
  programs: "programs",
  /** Which factory is used when none is named, and by which folder. */
  defaults: "defaults.json",
} as const
export type ProgramFile = { v: 1; factory: string; program: Id; token: string; ends: Millis }
/** `key` is null for a factory that has none yet (needs "server.identity"). When there is one, it is compared at every connection. `app`: from the app's list. */
export type KnownFactory = Pick<ConnectionRecord, "id" | "name" | "place" | "added" | "off"> & { key: ConnectionRecord["factory"] | null; app: boolean }
export type Connections = {
  all(): Promise<KnownFactory[]>
  /** In this order: the one that is named, the folder's, the usual one, the only one. */
  find(named: string | null, folder: string): Promise<KnownFactory | null>
  /** As a person, or as the program named with --as. */
  client(factory: KnownFactory, as: string | null): Promise<Client>
}

/** One outside program that `daychain connect` knows. Each is one entry of a table, so a new one takes a few lines. */
export type ConnectTarget = {
  id: string
  name: string
  kind: Program["kind"]
  /** Whether it is there, and which version, found without starting a session. */
  look(env: WayContext["env"]): Promise<{ found: boolean; version: string | null; where: string | null }>
  /** What will be done, before anything is. A command of the program itself where it has one, otherwise a change to one file, or something the person does. */
  steps(o: { command: string; as: string; scope: "me" | "project"; folder: string; env: WayContext["env"] }): Promise<ConnectStep[]>
  /** What the person can put in by hand, for example a status line. Shown and never written. */
  hints?(o: { command: string }): { title: string; text: string }[]
  /** Asks the program whether it sees the tools. No model is called. */
  check(env: WayContext["env"]): Promise<{ ok: boolean; says: string }>
}
export type ConnectStep =
  | { do: "run"; command: string[]; undo: string[]; says: string }
  /** `before` and `after` are the whole file. It is written next to the old one and moved into place, and only when `before` is still what is there. */
  | { do: "edit"; file: string; before: string | null; after: string; says: string }
  | { do: "open"; url: string; says: string }
  | { do: "person"; says: string }

/** The one folder that Claude Code, Codex, Copilot, Antigravity and others all read. Generated from the skills and this list, never written by hand. */
export const PACKAGE_FILES = [".claude-plugin/plugin.json", ".codex-plugin/plugin.json", "plugin.json", ".mcp.json", "mcp.json", "mcp_config.json", "hooks/hooks.json", "README.md", "icon.png"] as const
export const SKILLS = ["daychain", "give-work", "answer-what-waits", "find-out-why", "hand-over", "set-up"] as const
