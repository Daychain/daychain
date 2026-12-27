// What the parts of the service know of each other. service.ts puts them together, and no part reaches into another one.
//
//   projects/, engines/, settings/, log.ts, trouble.ts     the work: which projects there are, their engines, what is wrong
//   people/, doors/, http.ts, auth.ts, audit.ts            who comes in, through which door, and what they may do
//
// Types only. Each interface says in its first line which side makes it.

import type { Caller, Handlers, Output, Who } from "../../api/contract"
import type { Name } from "../../api/operations"
import type { AdminState, HoldReason, Person } from "../../shell/connect/contract/client-contract"
import type { Attention, Id, Millis, TokenInfo } from "./protocol"
import type { PeopleHere } from "./people"
import type { Store } from "./store"

// ── The log: made by log.ts ──────────────────────────────────────────────────

export type Level = "error" | "warning" | "info"
export type LogLine = { id: number; at: Millis; level: Level; part: string; line: string }
/**
 * The service's own log. Anything that looks like a secret, and every value that hide() was told, is taken out before a line is kept or printed.
 * Never put the text of a chat, a code or a sign-in into a line, also not a cut one.
 */
export interface Log {
  /** `part` says who speaks: "service", "door", "people", "engine garden-shop". */
  add(level: Level, part: string, line: string): void
  /** Never lets this value through again, in no line and in no known encoding. For a key that was just read. */
  hide(value: string): void
  /** The newest first. `after` is the id of the last line of the part before. */
  read(o: { level?: Level; part?: string; find?: string; after?: number; limit: number }): { items: LogLine[]; next: number | null }
  /** Every line from now on. Gives back what ends it. */
  follow(hear: (line: LogLine) => void): () => void
}

// ── What is wrong: made by trouble.ts ────────────────────────────────────────

/** The kinds are those of the client contract, so that an app has its own sentence for each. */
export type TroubleKind = "engine-silent" | "engine-stopped" | "model-sign-in" | "model-key" | "computers" | "disk" | "answer-stuck" | "record" | "other"
export type TroubleNow = {
  /** The same trouble always has the same id: "engine:garden-shop", "door". So it is one line however often it is found, and `since` stays. */
  id: Id
  kind: TroubleKind
  project: Id | null
  /** What is wrong, for a person who does not program. */
  what: string
  /** What the factory does about it. */
  next: string
  /** What a person can do. Null when there is nothing to do but wait. */
  fix: string | null
  since: Millis
  fixes: "factory" | "person"
}
/** One list for everything that is wrong with the factory itself. It never goes to the Inbox: nobody can decide it. */
export interface Troubles {
  /** Begins, or changes the words of one that is there. */
  put(trouble: Omit<TroubleNow, "since">): void
  /** Over. Nothing happens when it was not there. */
  clear(id: Id): void
  /** The oldest first. */
  list(project?: Id): TroubleNow[]
  /** Begun, changed and ended ones. */
  follow(hear: (what: { is: "began" | "changed" | "ended"; trouble: TroubleNow }) => void): () => void
}

// ── The service's own settings: made by settings/ ────────────────────────────

/** What `config.json` says, with everything filled in. */
export type Settings = {
  /** What people see. The setup of a server writes it. */
  name: string
  /** Whose midnight starts a new day. */
  zone: string
  /** For the browser on this computer. Null: no port at all. */
  port: number | null
  bind: string
  /** More names the service answers to in the Host header. Lower case, no port. */
  hosts: string[]
  /** The https address from outside, without a slash at its end. Its name is one of those above by itself. */
  address: string | null
  /** The private socket for the app and the bridge. Null: none. */
  door: string | null
  /** The administrator's socket of a server. Null: none, as on a computer. */
  admin: string | null
  /** Keeps a sign-in for the app on this computer in desktop.token. False on a server. */
  localSignIn: boolean
  /** Memory for all sealed computers of this factory together. */
  computersMb: number
  /** Whether the example is shown. */
  demo: boolean
  /** The address at which newer versions of Daychain are listed. Null: nobody gave one, and none is looked for. */
  updatesFrom: string | null
  /** The folder for the copies of the factory, on a computer. Null: beside its data, on the same disk. */
  copiesIn: string | null
  /** For so many days the newest copy of each day stays: tooMany() in linux/src/backup/copies.ts. */
  copiesKept: number
}
export type SettingName = keyof Settings
export interface SettingsNow {
  /** Read it again each time. It changes while the service runs. */
  now(): Readonly<Settings>
  /** Called after a change, with the names of what is different. Whoever can follow at once does. What it can only follow after a restart it gives back, and the person is told. */
  follow(hear: (changed: SettingName[], now: Readonly<Settings>) => SettingName[] | void): () => void
}

// ── Projects and their engines: made by projects/ and engines/ ───────────────

/** What the doors have to know of the work, for the administrator's state and the light picture. It asks no model and waits for nothing. */
export interface Work {
  /** Every project that is not put away. */
  projects(): { id: Id; name: string }[]
  /** Whether every engine that should answer does. */
  ready(): boolean
  /** Steps that run at this moment, in all projects. */
  working(): number
  /** Open decisions of all projects. */
  waiting(): number
  /** Every reason that holds back a project, each once. */
  holds(): HoldReason[]
  /**
   * Starts nothing new, waits until no step runs, and then ends the service with 0. Answers at once. Asking twice is the same as once.
   * For POST /admin/restart.
   */
  restartWhenQuiet(): void
}

// ── People: made by people/ ──────────────────────────────────────────────────

/** Who is here. The same shape that api/ wants in ApiOptions.people, and what service.ts needs at the start. */
export interface People {
  byToken(token: string): { person: Who; signIn: Id; surface: "app" | "browser" | "command" } | null
  get(id: Id): Who | null
  all(): Who[]
  /** Those who are still here, the first one first. */
  owners(): Pick<Person, "id" | "name">[]
  /**
   * Makes sure that `file` (0600) holds a working sign-in of the owner of this computer, for the app beside it. A dead one is replaced, and the one
   * before stops working. "off": there must be none (settings.localSignIn), so one that lies there is ended and removed.
   */
  signInHere(file: string, want: "on" | "off"): "kept" | "new" | "replaced" | "none"
  /** What the service answers itself about people, devices, invites and sign-ins. */
  handlers: Handlers
  close(): void
}
/** What it gives back has more for the doors and the routes: see people/index.ts. */
export type OpenPeople = (o: { store: Store; home: string; settings: SettingsNow; log: Log; now: () => Millis }) => PeopleHere

/** The factory's own key. Made at the first start and kept in `<home>` with 0600. */
export interface FactoryIdentity {
  key: string
  /** Ed25519 over these bytes, base64url. */
  sign(text: string): string
}
export type OpenIdentity = (home: string) => FactoryIdentity

// ── Doors: made by doors/ ────────────────────────────────────────────────────

/** Answers a request that has come in. `here`: over a private socket or from this computer. */
export type Answerer = (request: Request, from: { address: string; here: boolean; login: TokenInfo | null; timeout(seconds: number): void }) => Promise<Response>
/**
 * The two private sockets. Each is made under a name of its own and moved into place with the right mode, and one that an earlier run left is replaced.
 * One that another service still answers at is left alone, and that is an error. The port stays with service.ts.
 */
export interface Doors {
  door: string | null
  admin: string | null
  close(): Promise<void>
}
export type OpenDoors = (o: {
  home: string
  store: Store
  settings: SettingsNow
  /** What http.ts makes: the same for the door and the port. */
  fetch: (request: Request, server: { requestIP(request: Request): { address: string } | null; timeout(request: Request, seconds: number): void; door?: true }) => Promise<Response>
  people: PeopleHere
  identity: FactoryIdentity
  work: Work
  troubles: Troubles
  log: Log
  version: string
  /** New at every start of the service. */
  run: string
}) => Promise<Doors>
/** What GET /admin/state answers, put together by doors/ from the parts above. */
export type { AdminState }

// ── What the service answers itself ──────────────────────────────────────────

/**
 * Operations of api/operations that are answered here and not in api/src: projects, approvals, settings, trouble, logs, people. api/ takes them as
 * `service.more` beside its own. Until it does, service.ts keeps them ready and nothing offers them.
 */
export type Own = Handlers

/**
 * Long work: it answers at once with a job and goes on by itself. api/ keeps the list that jobs.get reads, so it gives its own here. Until it does,
 * projects/jobs.ts keeps one that ends with the service.
 */
export interface Jobs {
  /** An Error with a `code` of api/operations/errors ends the job with that reason. What `work` gives back is the job's result. After `stays()` the end of the service does not end it: api/src/jobs.ts. */
  start(operation: Name, o: { project: Id | null; by: Caller | null; says: string }, work: (job: { signal: AbortSignal; say(text: string, part?: number | null): void; stays(): void }) => Promise<unknown>): Output<"jobs.get">
}
/** The path of a file that came with files.send, by the id that the call gave. Null: there is none, or somebody else sent it. api/ keeps them. */
export type SentFile = (id: Id, by: Caller) => string | null

// ── Added by people/, doors/, notices/ and shares/ ───────────────────────────
//
// store.ts: `store.sql` is for parts that keep tables of their own in control.db. Version 3 of its migrations is people/schema.ts; 4 is that of the conversations, the next free number is 5.
//
// What service.ts can use of these parts, beside the functions that open them:
//   openUploads(home).path(id)        doors/: where a file lies that the app sent over the door (PUT /api/uploads/{id}). SentFile asks it after the one of api/.
//   troubles.clear("door")            after openDoors, because the list is kept over a restart.
//   work.choose                       not there yet. Without it POST /api/choices goes through api/ for the one project, where more money or less asking waits
//                                     for a yes with a proof. With it (the port's act("limits.set" | "autonomy.set")) an owner in the app has it done at once.

/** What happened and may be worth a word to somebody. */
export type News = {
  kind: "question" | "goal-done" | "trouble" | "limit" | "message" | "release" | "answer"
  project: Id | null
  /** What it is about: { kind: "goal", id: "G12" }. A mute of this id, of the project or of `under` keeps it quiet. */
  about: { kind: string; id: Id }
  /** The goal or task that it belongs to, when that is something else. */
  under?: Id[]
  /** One sentence of the service. Words from outside stand in quotation marks. */
  says: string
  /** Names this one thing, so that it is told once however often it is found: "goal-done:garden-shop:G12". */
  news: string
  /** For an answer: when this person asked. Whoever wrote in the quiet hours is called in them too. */
  wrote?: Millis
  /** Only these people. Left out: whoever it concerns, which is everybody who may answer for a question and everybody for the rest. */
  to?: Id[]
}
/** Made by notices/. Whoever finds out something calls tell(): the engine's goals and releases, for example. Questions and trouble are heard from the bus and from Troubles by itself. */
export interface Telling { tell(news: News): void }

/** Made by outside.ts. Called by everything that lets something out: the engine's own doorman, the vault, webhooks, add-ons. Never with what was sent. */
export interface Outside {
  add(left: { at?: Millis; project: Id | null; host: string; why: string; allowedBy: string; calls?: number; bytes?: number; refused?: number }): void
}

/**
 * What the calls of the client contract need of a project, beside the operations in Own. Each may be missing: then a paused project says "person", and an
 * answer is only kept in the record ("saved").
 */
export interface WorkMore {
  holdsOf?(project: Id): HoldReason[]
  /** Brings the answer of a person to the engine. `as` is "person:<id>". "received": the engine has it. "continued": the work goes on. `ok` with
   * "saved": nothing takes answers there, so it stays on record. Not ok: it is brought again every few seconds, and after a minute it is trouble. */
  answer?(item: Attention, said: { option: Id | null; text: string }, as: string): Promise<{ ok: boolean; note: string; answered: "saved" | "received" | "continued" }>
  /** One goal with everything around it, as goals.get gives it. For what is shown to somebody outside. */
  goal?(project: Id, goal: Id): Promise<Output<"goals.get"> | null>
  /**
   * What an owner sets directly in the app, for the whole factory: "budgets.dayUsd" or "autonomy.<step>". Null takes the choice back. api/ sets it for one
   * project with limits.set and autonomy.set. Without this the door does the same when there is one project, and says so otherwise.
   */
  choose?(choice: { key: string; value: number | string | null }, by: Id): Promise<Output<"approvals.get">>
  /** Ends the programs of a person who left, and says how many there were. api/ has them. */
  endPrograms?(person: Id): number
}
