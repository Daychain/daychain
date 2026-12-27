// Putting a product live: shared types, and the few numbers that everybody has to
// agree on. The reasons are in docs/live.md.
//
// Three programs use this. The engine prepares a release and carries the decision of
// a person. A target puts it there: a server, a workflow, a provider. On a server the
// keeper does the work. It is a program of its own that goes on when no factory runs.
//
// No type here holds the value of a secret, with one exception that names itself:
// Handed. Nothing that comes from a product is ever more than data.

import type { Recipe, ValidationRun } from "../engine/src/computer/contract"
import type { Id, Millis, Principal } from "../engine/src/contract"
import type { Card } from "../extend/contract"
import type { SecretName } from "../vault/contract"

export type { Card, Id, Millis, Principal, SecretName }

export type Person = `person:${string}`
/** "sha256:" and 64 characters. */
export type Digest = `sha256:${string}`

// ── What a project says about running live ───────────────────────────────────

/**
 * `x-daychain.live` of a runner. Everything has a default that is found by itself, so most projects write nothing.
 * It is part of the approved factory: a change of it waits for the owner like a change of the recipe.
 * Commands are lists of words and never go through a shell.
 */
export type LiveRecipe = {
  /** Run once in the sealed computer, after the setup. What it leaves in the work folder goes into the release. Null: nothing has to be built. */
  build: string[] | null
  /** Names of services of the recipe that also run live. Each becomes a container of the same image. */
  services: string[]
  /** The one that gets the visitors. It has a port in the recipe. */
  front: string
  /** Answers 200 when the product can be used, and not before. Left out in the file: `ready` of the service. */
  ready: string
  /** What code reads in the running new one before a visitor gets it. Left out in the file: the page "/". */
  looks: Look[]
  /** What has to stay when the program is replaced. Empty: the product keeps nothing. */
  data: DataStore[]
  /** Brings the data into the form that this version needs. Runs once before the start, and has to do nothing when it runs a second time. */
  change: string[] | null
  /** Ordinary settings. A name that looks like a secret is refused here. */
  settings: Record<string, string>
  /** Names in the vault. The trial has values of its own, and never gets the live ones. */
  secrets: SecretName[]
  /** The only addresses the product can reach, by exact name, on port 443. Empty: none. */
  hosts: string[]
  limits: LiveLimits
  /** How the new one takes over. Left out in the file: "beside" when nothing is kept, "held" otherwise. */
  over: Over
}

/** Answers below 400, and `holds` is on the page when it is given. Only read, never sent anything. */
export type Look = { path: string; holds: string | null }

/**
 * How the image starts. It is written on the image itself and is part of its digest, so what was tried is also started in the same way.
 * The commands come from the services of the approved recipe.
 */
export type HowItStarts = Pick<LiveRecipe, "front" | "ready" | "looks" | "data" | "change"> & {
  v: 1
  workdir: string
  services: { name: string; command: string[]; port: number | null }[]
}

export type LiveLimits = Pick<Recipe["limits"], "memoryMb" | "cpus" | "pids"> & {
  /** For kept data. Linux does not enforce it on every disk, so the keeper measures and warns. */
  diskMb: number
}

/**
 * - beside: old and new run at the same time, also on the same data. Nobody waits. The product has to be made for it.
 * - held: visitors wait at the front for a moment while the old one stops and the new one starts. Never two programs on one database.
 */
export type Over = "beside" | "held"

export type DataStore =
  | { kind: "files"; name: string; path: string }
  /** One database file. The folder around it is kept as a whole, because SQLite puts files beside it. */
  | { kind: "sqlite"; name: string; path: string }
  /** The keeper runs it from an image named by digest, makes its password itself and gives the product the address under `setting`. */
  | { kind: "postgres"; name: string; image: string; setting: string }
  /** It runs somewhere else. Daychain cannot copy it, and says so on every card. */
  | { kind: "elsewhere"; name: string; secret: SecretName }

// ── A place ──────────────────────────────────────────────────────────────────

/** Also part of the names of containers, volumes and folders, so nothing else may stand in it. */
export const PLACE_NAME = /^[a-z][a-z0-9-]{0,30}$/

/** `<factory>.<project>.<name>`, for example "acme.shop.live". Unique on a server. */
export type PlaceId = string

export type PlaceKind = "live" | "trial"

export type LivePlace = {
  id: PlaceId
  factory: Id
  project: string
  name: string
  kind: PlaceKind
  target: TargetRef
  addresses: Address[]
  settings: Record<string, string>
  limits: LiveLimits
  /** What this one place may do without a person. */
  alone: Alone
  keep: Keep
  /** When a person first put something live here. Null: never, and then nothing goes there by itself. */
  first: Millis | null
}

/**
 * What the owner allowed for exactly this product and place. It is not in a file of the factory, because agents may propose
 * changes to files. Only a person with a fresh proof can widen it. Anybody who works here can take it back.
 */
export type Alone = {
  /** Going back to the release before, within `minutes` after going live. Never when that loses data, and never for something that was as bad before. */
  back: { minutes: number; by: Person; at: Millis } | null
  /** Going live without being asked. It ends by itself at `until`, at most ALONE_DAYS after `at`, and at once after the first release that went back. */
  live: { until: Millis; by: Person; at: Millis; /** "09:00" to "17:00" in this time zone. Null: at any time. */ hours: { from: string; to: string; zone: string } | null } | null
}

export type Address = {
  /** A domain, or the public address of the server itself. Lower case, in the form that DNS uses. */
  host: string
  kind: "own" | "server" | "trial"
  /** Exactly what the owner has to enter at the company where the domain is from. */
  records: { type: "A" | "AAAA" | "CNAME"; name: string; value: string }[]
  /** A certificate is asked for only once the records were seen: an authority allows five failed tries an hour. */
  state: "waits_for_records" | "waits_for_certificate" | "ok" | "failed"
  why: string
  certificate: { from: string; since: Millis; ends: Millis } | null
}

export type Keep = {
  logDays: number
  copies: { daily: number; weekly: number }
  /** Whole images of releases before this one, so that going back needs no building. */
  releases: number
}

// ── A target ─────────────────────────────────────────────────────────────────

export type TargetRef =
  /** The server on which this factory runs, or another one that the owner has. */
  | { kind: "server"; at: "here" | { user: string | null; host: string; port: number | null; /** The key of that server, as the owner confirmed it. */ known: string } }
  /** A workflow of the repository that can be started by hand. */
  | { kind: "workflow"; repository: string; file: string; /** Its input that gets the release. */ input: string }
  /** A program of the owner or of an add-on, in a sealed computer that reaches `hosts` and nothing else. */
  | { kind: "command"; command: string[]; image: string; secrets: SecretName[]; hosts: string[] }

/** What it can do. The card shows only what is true here, and says what is missing. */
export type TargetCan = {
  /** A trial address before customers see anything. */
  trial: boolean
  /** Customers notice nothing of the change. */
  withoutGap: boolean
  goBack: "at_once" | "by_doing_it_again" | "no"
  copyData: boolean
  domains: boolean
  logs: boolean
  /** It can say by itself that something is wrong. Otherwise Daychain only looks at the address. */
  watch: boolean
}

/** What look() found. It only reads, and it never installs or changes anything. */
export type TargetFacts = {
  at: Millis
  ok: boolean
  /** In plain words what is there, what is missing, and who can put it there. */
  lines: { what: string; ok: boolean; found: string; fix: string | null }[]
  system: { processor: "arm64" | "amd64"; memoryMb: number; freeMemoryMb: number; freeDiskMb: number; docker: string | null; keeper: string | null } | null
  /** Who already listens for visitors on port 80 and 443. The keeper never takes a port from another program. */
  ports: { port: 80 | 443; by: string | null }[]
  can: TargetCan
}

/** One small interface for every kind of target. The server is the first and has all of it. */
export interface Target {
  readonly ref: TargetRef
  look(): Promise<TargetFacts>
  /** Brings the image, when it is not there yet. A workflow or a command gets the commit instead and answers at once. */
  bring(release: Release, image: ReadableStream<Uint8Array> | null): Promise<void>
  /**
   * Takes an order and answers as soon as it is written down. The same id a second time does nothing new and gives the same
   * answer, so whoever got no answer simply asks again.
   */
  order(order: Order, handed: Handed): Promise<OrderReport>
  report(order: Id): Promise<OrderReport | null>
  state(place: PlaceId): Promise<PlaceState | null>
  /** From the one after `after`, and then as they come. */
  events(after: number, signal: AbortSignal): AsyncIterable<PlaceEvent>
  logs(place: PlaceId, o: { from: Millis | null; until: Millis | null; words: string; most: number }): Promise<LogLine[]>
  close(): Promise<void>
}

/**
 * Values of secrets, for this one order, from hand() of the vault. Never written to a log, an event or a report, and never part
 * of anything a digest is made of.
 */
export type Handed = { readonly secrets: ReadonlyMap<SecretName, string> }

// ── A release ────────────────────────────────────────────────────────────────

/** One exact state of the product, built once. Trial, live and going back all use this very image. */
export type Release = {
  /** Counts up in a project: "14". */
  id: Id
  project: string
  name: string
  /** A merged commit on the branch of the factory, whole. */
  commit: string
  goals: Id[]
  /** What the image holds: its layers and how it starts, without dates. The same on every server and for every version of Docker. */
  content: Digest
  /** The name under which Docker has it. Only a name: before every start the content is worked out again and compared. */
  image: string
  how: HowItStarts
  /** What the image was made from. */
  from: { recipe: Digest; base: string; /** Which files were left out, so that the owner can see it. */ leftOut: string[] }
  processor: "arm64" | "amd64"
  bytes: number
  built: Millis
  live: LiveRecipe
  /** From the rehearsal. "none" when nothing is kept, or when nothing is live yet. */
  data: DataChange
  proof: Proof
  state: ReleaseState
  /** What went wrong, in plain words. While it is "checking": what it waits for. Empty otherwise. */
  why: string
  /** The last lines of a trial that did not pass, because the trial itself is ended. Made-up data only, and text from the product, so only data. */
  log: LogLine[]
}

export type ReleaseState = "building" | "checking" | "ready" | "not_ready" | "live" | "went_back" | "replaced"

/** Without every one of these a release is never offered to the owner. */
export type Proof = {
  /** The user tester used this very image, on a trial with made-up data. `revision` of the run is `content`. */
  tried: { run: ValidationRun["id"]; passed: number; failed: number; unproven: { id: string; title: string }[] } | null
  /** No value from the vault and nothing that looks like a key was found in the image. */
  clean: boolean
  /** Null when nothing is kept, or when nothing is live yet. */
  rehearsal: Rehearsal | null
}

// ── Data ─────────────────────────────────────────────────────────────────────

/**
 * - none: the form stays the same.
 * - adds: only new things that the old version does not see. Going back keeps all data.
 * - breaks: something goes away or gets stricter. Going back is only possible to the copy, without what came after it.
 * - unknown: it could not be compared, and counts as "breaks".
 */
export type DataChange = {
  kind: "none" | "adds" | "breaks" | "unknown"
  /** For each difference one line made by code. */
  says: string[]
  /** What customers entered and is not there any more afterwards, with numbers. They come first on the card. Empty does not mean that nothing is lost, unless the kind is "none" or "adds". */
  loses: string[]
  /** What only got another name. It is needed later to say what was entered since. Absent: nothing did. */
  moved?: Moved[]
}
/** `column` null: the table `table` is called `to` from then on. Otherwise the field `column` of the table that is now called `table` is called `to`. */
export type Moved = { store: string; table: string; column: string | null; to: string }

/** The form of a database, without a single value from it. */
export type DataForm = {
  store: string
  columns: { table: string; column: string; type: string; required: boolean; hasDefault: boolean }[]
  /** Indexes, checks, triggers and foreign keys as their own text. A new or changed one counts as "breaks", unless it is a plain index. */
  rules: { table: string; name: string; plain: boolean; text: Digest }[]
}

/** The change, tried by code on a fresh copy of the real data in a computer without a network. No model sees any of it. */
export type Rehearsal = {
  at: Millis
  copy: Id
  change: { ok: boolean; ms: number; /** Run a second time it did nothing and did not fail. */ again: boolean }
  /** With the data after the change. */
  newStarts: { ok: boolean; /** From the start until every page that is looked at was right. */ ms: number; /** Empty when it does. */ why: string }
  oldStarts: { ok: boolean; ms: number; why: string }
  /** Rows of each table, before and after. */
  rows: { table: string; before: number; after: number }[]
  /** How long visitors wait for the change-over, put together from what was measured here: the old one stops, the copy and the change of the data when there is one, and the new one starts. */
  waitMs: number
  /** The same for going back: the new one stops, two times a copy when the data has to go back too, and the old one starts. */
  backMs: number
}

/** What one look at the kept data gives: its form, how many rows, and for each column one number made of all its values. No value is in it. */
export type DataLook = { form: DataForm[]; rows: { store: string; table: string; count: number }[]; sums: { store: string; table: string; column: string; sum: string; /** In how many rows there is something in it. */ filled: number }[] }

export type Copy = {
  id: Id
  place: PlaceId
  /** Which release was live when it was made. */
  release: Id
  at: Millis
  /** How long it took. The next one is worked out from it. */
  ms: number
  why: "before_change" | "daily" | "by_hand" | "before_restore" | "before_remove"
  /** For "before_restore": the copy that went back in its place. What stands in this one and not in that one is what was set aside. */
  instead: Id | null
  stores: { name: string; bytes: number; sha256: Digest }[]
  /** Opened, checked and counted by code. A copy that was never opened is not called a copy on a card. */
  checked: { at: Millis; ok: boolean; note: string } | null
  /** Only on the same server. If that is lost, so is this. */
  onlyHere: boolean
  until: Millis
}

// ── The card and the yes ─────────────────────────────────────────────────────

/** Everything a yes is about. Each line of it counts: when one changes, the yes is worth nothing any more. */
export type Offer = {
  v: 1
  id: Id
  /** The day on which it was made, from its first moment in UTC. It ends OFFER_DAYS later. Only the day, so that the same state gives the same digest all day. */
  made: Millis
  place: PlaceId
  release: Id
  commit: string
  content: Digest
  /** What is live now and will be replaced. Null: this is the first time. */
  replaces: { release: Id; content: Digest } | null
  data: DataChange["kind"]
  over: Over
  /** About how long customers wait, measured in the rehearsal. Above TIMES.hold they read a plain page from the beginning, and the card says how long. */
  wait: Seconds
  addresses: string[]
  settings: Record<string, string>
  /** Names and versions. Never a value, and no digest of one either. */
  secrets: { name: SecretName; version: number }[]
  hosts: string[]
  limits: LiveLimits
  back: Alone["back"]
  /** What in it needs a person, compared with what is live now. Empty: nothing, and then it may go by itself where the owner allowed that. */
  minds: NeedsPerson[]
  /** The words the owner reads. They are part of what is agreed to. */
  card: LiveCard
}

/** The card of going live. Its base is the same card as for everything else that waits for a yes. */
export type LiveCard = Card & {
  /** For customers, one short line each, without anything that could look like another part of the card. A model wrote it, the owner can change it, and it is marked as such. */
  changes: string[]
  /** Made by code from Proof. */
  proven: string[]
  /** Behaviours nobody could prove, by name. Never left out. */
  unproven: string[]
  risks: string[]
  /** Made by code: what "Go back" does here, about how long it takes, and what it cannot bring back. */
  back: string
  /** Whether it goes back by itself when it fails, and why not. Null: the owner did not allow it at this place. */
  alone: string | null
  data: string
  /** Its addresses, and what brings it there when that is not the server of the factory itself. A yes counts for this way only. */
  goes: string[]
  trial: string | null
}

/** SHA-256 over the offer in one fixed spelling, base64url. The card is sent with it, and the answer brings it back. */
export type Seen = string

export type Yes = {
  offer: Id
  seen: Seen
  /** "alone": the owner allowed it for this place. The record then names who and when. */
  by: Person | "alone"
  at: Millis
}

/** A yes is used at once. After this long it has to be given again. */
export const YES_MINUTES = 15
/** An offer nobody answers ends after this long. What is live may have moved on by then. Its trial stays as long, unless the memory is needed. */
export const OFFER_DAYS = 7
/** The longest that `Alone.live` can be allowed for. Both sides refuse more. */
export const ALONE_DAYS = 90

/**
 * Why a person has to decide. The rules are code: no model is asked.
 * Only when the list is empty and `Alone.live` holds may a release go live by itself.
 */
export type NeedsPerson =
  | "not_allowed_alone" | "first_time" | "new_place" | "new_address" | "new_host" | "new_secret" | "data_changes"
  | "something_unproven" | "protection_lowered" | "went_back_before" | "outside_hours" | "costs_money"

export type Permission = { ok: true } | { ok: false; why: NeedsPerson[]; says: string[] }

// ── Carrying it out ──────────────────────────────────────────────────────────

/**
 * What a target can be told. One at a time for a place: another one waits, and "back" goes before all that wait. Only `live`, `back`,
 * `settings`, `restore`, `stop`, `start` and `remove` change what customers get, so they name the person who wanted it, and both sides refuse them without.
 */
export type Order =
  | { do: "live"; id: Id; place: PlaceId; offer: Offer; yes: Yes; release: Release }
  /** To the release before. `data` puts the copy back as well, which only a person can want. */
  | { do: "back"; id: Id; place: PlaceId; from: Id; to: Id; data: { copy: Id } | null; by: Person | "alone"; why: string }
  /** Made on empty data. The same place gets the release that is live first and then the new one, so that the change of the data is tried too. A project has one trial at a time: a new one ends the one before. */
  | { do: "trial"; id: Id; place: PlaceId; release: Release; settings: Record<string, string>; /** Ends by itself. */ until: Millis; /** SHA-256 of the word that a stranger has to know. Null: it is only opened inside the app. */ word: Digest | null }
  | { do: "rehearse"; id: Id; place: PlaceId; release: Release }
  /**
   * The same release with other settings, addresses, limits or a new value of a secret. It is only started anew when one of these really changed.
   * The place keeps its name, project and kind. A permission in `alone` that is new has to be from the same person, just now.
   */
  | { do: "settings"; id: Id; place: PlaceId; to: LivePlace; by: Person }
  | { do: "copy"; id: Id; place: PlaceId; why: Copy["why"] }
  /** Looks whether a copy is still what it was when it was opened and counted. The product goes on. */
  | { do: "check"; id: Id; place: PlaceId; copy: Id }
  | { do: "restore"; id: Id; place: PlaceId; copy: Id; by: Person }
  /** Throws one copy away, for good. */
  | { do: "drop"; id: Id; place: PlaceId; copy: Id; by: Person }
  | { do: "stop" | "start"; id: Id; place: PlaceId; by: Person }
  /** Makes a last copy first, and keeps it for 30 days. "alone": a trial whose time is over. */
  | { do: "remove"; id: Id; place: PlaceId; by: Person | "alone" }

/** In this order. A step that does not apply is written down as skipped, with the reason. */
export const LIVE_STEPS = ["check", "room", "hold", "copy", "change", "start", "ready", "look", "switch", "after", "rest"] as const
/**
 * - check: the yes fits the offer, the offer fits what is live now, the image has this content
 * - room: memory, disk and ports are enough for it
 * - hold: visitors wait at the front, and read a plain page once TIMES.hold is over or when it is known to take longer. The old one ends its open work.
 *   Only for "held", and always when the change of the data is not only "adds"
 * - copy: of all kept data, opened and counted. After "hold", because an order that comes in between the copy and the hold would be lost when the copy goes back
 * - change: the data gets its new form
 * - start, ready: the new one runs, and `ready` answers
 * - look: a few things are read in the running new one, by code and by the user tester. Nothing is written
 * - switch: visitors get the new one. The one moment that counts, written in one piece
 * - after: the address is asked as a visitor would, and the watching begins
 * - rest: the old one ends its open work and stops. Its container and image stay
 */
export type LiveStep = (typeof LIVE_STEPS)[number]

/** "begun" is written before a step and "done" after it. A step found as begun is looked at again, and done again only when that is safe. */
export type StepLine = { step: LiveStep; state: "begun" | "done" | "skipped" | "failed"; at: Millis; ms: number | null; says: string }

export type OrderReport = {
  id: Id
  place: PlaceId
  /** "undone": it failed before the switch, and customers noticed nothing or only a short wait. */
  state: "waiting" | "running" | "done" | "undone" | "failed"
  steps: StepLine[]
  says: string
  /** What a person has to do now. Null: nothing. */
  needs: string | null
  /** It did not happen for want of memory or disk, or of a turn. That says nothing about the version, so the same can be tried again later. */
  again: boolean
  /** What was found out, for "rehearse" and "copy". */
  found: Found | null
}
export type Found = { rehearsal: Rehearsal; data: DataChange } | { copy: Copy }

export type Seconds = number
export const TIMES = {
  /** For `ready` to answer after the start. */
  ready: 60,
  /** The longest that a visitor waits at the front. From then on everybody reads the plain page, until the change-over is done or taken back. */
  hold: 10,
  /** For open requests of the old one. Whatever is still open then is cut off. A stream, such as a chat, has no end and is not waited for. */
  drain: 30,
  /** For the old one to stop after it was asked to. */
  stop: 30,
  /** The longest for a change of the data in the rehearsal. Going live it gets three times what it took there, and at least a minute. */
  change: 15 * 60,
} as const satisfies Record<string, Seconds>

// ── Watching ─────────────────────────────────────────────────────────────────

/** Counts of five minutes. No address, no name, no words from a request: only these numbers are kept. */
export type Counted = { place: PlaceId; release: Id; at: Millis; asked: number; refused: number; failed: number; /** Visitors who read the page of the front instead, because of a change-over. They are in none of the other numbers. */ page: number; p50: number; p95: number; checks: { ok: number; failed: number }; restarts: number; memoryMb: number; diskMb: number }

/** What is usual at this place, worked out by code from the last 14 days. Null until there are three days. */
export type Normal = { asked: number; failedPart: number; refusedPart: number; p95: number; from: Millis; until: Millis }

/** Proposed numbers. They are tried out on real products before they may call anybody at night. */
export const WATCH = {
  checkEvery: 10,
  downAfterChecks: 3,
  /** All of them, within five minutes. A quiet shop with one failed request is not an outage. */
  errors: { least: 5, part: 0.05, timesNormal: 3, /** It goes back by itself only when it is this many times as bad as the version before was. */ timesBefore: 2 },
  /** Requests that the product itself refuses, for example every booking. Some are always refused, so only a jump counts. */
  refused: { least: 10, part: 0.2, timesNormal: 3 },
  slow: { least: 50, p95Ms: 1_000, timesNormal: 2, minutes: 10 },
  crashes: { count: 3, minutes: 10 },
  disk: { warnPart: 0.85, stopPart: 0.95, fullInDays: 7, /** For the disk of the server itself. Below the second somebody is called, and nothing new goes live. */ leastMb: 3_072, callMb: 1_024 },
  /** Hours without a good daily copy before it is tried again, and before somebody is called. */
  copies: { againHours: 1, callHours: 48 },
  /** Part of its life that a certificate has left. Below `person` days somebody is called. */
  certificate: { renewPart: 1 / 3, personDays: 7 },
  /** How long a new release is watched closely. Also the longest for `Alone.back`. */
  close: { minutes: 30, mostMinutes: 24 * 60 },
} as const

export type FaultKind = "down" | "errors" | "refused" | "slow" | "crash" | "memory" | "disk" | "certificate" | "address" | "copy_failed" | "change_failed"

export type Fault = {
  kind: FaultKind
  place: PlaceId
  release: Id
  /** The same fault gives the same key, so that it becomes one item and not a hundred. */
  key: string
  since: Millis
  until: Millis | null
  /** Made by code, with numbers. Nothing that a customer entered, and no text from the product. */
  facts: string[]
  /** For an error in the product: its kind and where in the source, never its message. The message stays in the log on the server. */
  where: { file: string; line: number }[]
  /** Words of the path that are in the source of the product. Everything else in it is "*": "/orders/*". */
  path: string | null
  did: "nothing" | "started_again" | "went_back" | "called_a_person"
}

/** Whether going back by itself is right now. Code, and nothing else, answers this. */
export type BackAlone = { ok: true; to: Id } | { ok: false; why: "not_allowed" | "too_late" | "loses_data" | "nothing_before" | "was_like_that_before" | "already_went_back" | "settings_changed" }

export type PlaceState = {
  place: PlaceId
  release: Id | null
  since: Millis | null
  /** "unknown": nobody could look. It is never shown as well. */
  does: "well" | "badly" | "down" | "stopped" | "starting" | "unknown"
  /** One sentence for the owner: "Live since 14:05. It answers in 80 ms, with no errors." */
  says: string
  looked: Millis
  /** What runs now, so that an offer can say what is new in it. */
  with: { content: Digest; name: string; hosts: string[]; secrets: SecretName[]; settings: Record<string, string>; limits: LiveLimits; over: Over; /** How long it took to start the last time. Null: it was not measured. */ startMs: Millis | null } | null
  /** Releases that visitors were taken back from. */
  left: Id[]
  /** The last other version that was live. */
  before: { release: Id; /** What going back costs. */ data: "kept" | "lost_since_copy" | "not_possible"; copy: Id | null; /** About how long visitors wait for it. Null: nothing was measured. */ wait: Seconds | null } | null
  /** The settings and limits that this same version had before they were changed. Putting them back is an ordinary change of settings. */
  settingsBefore: { settings: Record<string, string>; limits: LiveLimits } | null
  /** When the last copy of the data was made that was opened and counted. Null: there is none, or no data. */
  copied: Millis | null
  faults: Fault[]
  addresses: Address[]
  now: Counted | null
  normal: Normal | null
  order: OrderReport | null
}

export type PlaceEvent = { id: number; at: Millis; place: PlaceId } & (
  | { type: "order"; report: OrderReport }
  | { type: "live"; release: Id; by: Yes["by"] }
  | { type: "back"; from: Id; to: Id; by: Yes["by"]; why: string }
  | { type: "fault"; fault: Fault }
  | { type: "copy"; copy: Copy }
  | { type: "address"; address: Address }
)

/** Text from the product, so only data. Shown to people of the factory, and never given to a model by itself: it may hold names of customers. */
export type LogLine = { at: Millis; release: Id; service: string; from: "out" | "err"; text: string }

// ── On the server: the keeper and the front ──────────────────────────────────

export const KEEPER_USER = "daychain-live"
export const FRONT_USER = "daychain-front"
/** One door for each factory, in a folder that only its user can enter. So the door already says who is asking. */
export const keeperDoor = (factory: string): string => `/run/daychain-live/doors/${factory}/door.sock`
/** Outside DAYCHAIN_HOME on purpose: customers' data does not belong in the copies of a factory. */
export const KEEPER_HOME = "/var/lib/daychain-live"
/** In memory. After a start of the server it is empty, and the keeper fills it before it starts a product. */
export const HANDED_HOME = "/run/daychain-live/handed"
export const FRONT_ADMIN = "/run/daychain-front/admin.sock"

/** On everything the keeper makes. It touches nothing without them. */
export const LABELS = { place: "dev.daychain.live.place", release: "dev.daychain.live.release", order: "dev.daychain.live.order", what: "dev.daychain.live.what" } as const

/** Names that follow from the release. So whoever starts again finds what is there, and a second start hits the first one's name. */
/** `run` is the release, and "14-2" when it is put there a second time. */
export const containerName = (place: PlaceId, run: Id, service: string): string => `dc-live-${place}-${run}-${service}`
export const volumeName = (place: PlaceId, store: string): string => `dc-live-${place}-${store}`
export const networkName = (place: PlaceId): string => `dc-live-${place}`
export const imageName = (factory: string, project: string, release: Id): string => `dc-live/${factory}.${project}:${release}`

/** What the front needs to know. From this, code makes the whole configuration of the front, and gives it over in one piece. */
export type FrontRoute = {
  place: PlaceId
  hosts: string[]
  /** Address and port of the container inside its own closed network. Null: there is nothing here right now, and the page says so without a promise. */
  to: { address: string; port: number } | null
  hold: boolean
  /** Visitors read "Back in a moment", and do not wait. */
  plain: boolean
  /** A trial for strangers asks for a word first. This is its SHA-256. Search engines are told to stay away. */
  word: Digest | null
}

/** One request, as the front hands it over. No address, no path, no name. `id` counts up, so nothing is counted twice. Status 0: the product was not asked, and the visitor read the page of the front. */
export type Asked = { id: number; at: Millis; place: PlaceId; status: number; ms: number }

export interface Front {
  /** Puts exactly these routes in force. When it fails, the ones before stay. */
  set(routes: FrontRoute[]): Promise<void>
  /** True as soon as nothing is open any more at this address, false after `most` seconds. */
  quiet(to: { address: string; port: number }, most: Seconds): Promise<boolean>
  /** Everything after `after` that is still remembered. The front keeps counting while the keeper is away. */
  asked(after: number): Promise<Asked[]>
  /** Asks for a page the way a visitor does. */
  visit(host: string, path: string): Promise<{ status: number; body: string }>
}

export type AskKeeper =
  | { ask: "look" }
  /** 0: only asks whether it is there. Otherwise the image follows, in pieces with their length before them, because nobody knows its size before. */
  | { ask: "bring"; release: Release; bytes: number }
  | { ask: "order"; order: Order; /** Follows as a frame of its own, never in this line. */ secrets: SecretName[] }
  | { ask: "report"; order: Id }
  | { ask: "state"; place: PlaceId }
  | { ask: "places" }
  | { ask: "copies"; place: PlaceId }
  | { ask: "aside"; place: PlaceId; copy: Id }
  | { ask: "events"; after: number }
  | { ask: "logs"; place: PlaceId; from: Millis | null; until: Millis | null; words: string; most: number }

// ── The part that the engine is handed ───────────────────────────────────────

/**
 * What came in between two copies, for the people of the factory: entries of `copy` that were not in the one that went back, new or changed.
 * It holds what customers entered. It is never written to a log or a record, and never given to a model.
 */
export type SetAside = {
  copy: Id
  tables: {
    store: string; table: string; columns: string[]
    /** The first ones of `all`, and then of `perhaps`. */
    rows: (string | null)[][]
    /** Entries that are new, or different in a field that both copies have. */
    all: number
    /** The same in every field that both have, but with something in a field that only the newer form has. The change may have filled it in, or a customer. Nobody can tell. */
    perhaps: number
  }[]
  /** Files that are new or changed, by path. Only the first ones. */
  files: { store: string; path: string }[]
}

/** The engine keeps the record of releases, offers and answers. This part makes them and carries them out. */
export interface Live {
  /** Finds out what is there without changing it, and proposes a place. */
  look(target: TargetRef, project: string): Promise<{ facts: TargetFacts; proposed: LivePlace | null }>
  /** Builds, packs, sweeps, tries and rehearses. Every part is kept, so a stop in between costs one part and not all. */
  prepare(o: { id: Id; name: string; project: string; commit: string; goals: Id[]; place: LivePlace; signal: AbortSignal; onStep(says: string): void }): Promise<Release>
  /** The offer, its card and its digest. The same state gives the same digest on the same day. */
  offer(release: Release, place: LivePlace, state: PlaceState | null, changes: string[]): Promise<{ offer: Offer; seen: Seen }>
  may(offer: Offer, place: LivePlace, now: Millis): Permission
  /** Refuses with a plain sentence when the yes is too old, or when anything of the offer is different by now. */
  goLive(offer: Offer, yes: Yes): Promise<OrderReport>
  goBack(o: { id: Id; place: PlaceId; data: boolean; by: Person; why: string }): Promise<OrderReport>
  order(order: Exclude<Order, { do: "live" | "back" }>): Promise<OrderReport>
  state(place: PlaceId): Promise<PlaceState>
  /** Every release of a project that this factory made, the newest first. */
  releases(project: string): Release[]
  /** The newest first. Also of a place that is closed, for as long as they are kept. None where Daychain makes no copies. */
  copies(place: PlaceId): Promise<Copy[]>
  /** What the product wrote. It may hold names of customers: for people of the factory, never given to a model by itself. */
  logs(place: PlaceId, o: { from: Millis | null; until: Millis | null; words: string; most: number }): Promise<LogLine[]>
  /** Opens the trial of a release that waits for an answer, also when it was ended meanwhile, and gives its address. */
  openTrial(project: string, release: Id): Promise<string>
  /** Ends it, for example after "not now". Nothing happens when there is none. */
  endTrial(project: string, release: Id): Promise<void>
  /** What a person can read and save after the data went back. */
  setAside(place: PlaceId, copy: Id): Promise<SetAside>
  /** Every place of this factory. After a start it goes on where it was, so nothing that happened meanwhile is missed. */
  follow(signal: AbortSignal): AsyncIterable<PlaceEvent>
}

/** What the engine records and an outside program can ask for. A program that asks for one that needs a person gets a question instead. */
export type LiveAction =
  | { kind: "place.create" | "place.change"; place: LivePlace }
  | { kind: "place.remove" | "place.stop" | "place.start"; place: PlaceId; note: string }
  | { kind: "place.alone"; place: PlaceId; alone: Alone }
  | { kind: "release.prepare"; place: PlaceId; /** Null: the newest merged state. */ commit: string | null; name: string }
  /** Changes the words for customers. The offer gets a new digest. */
  | { kind: "release.word"; release: Id; changes: string[] }
  | { kind: "release.go_live"; offer: Id; seen: Seen }
  | { kind: "release.refuse"; offer: Id; note: string }
  | { kind: "release.go_back"; place: PlaceId; data: boolean; note: string }
  | { kind: "copy.make" | "copy.check"; place: PlaceId; copy: Id | null }
  | { kind: "copy.restore" | "copy.remove" | "copy.read"; place: PlaceId; copy: Id; note: string }

/** Who may do it. "person" is an owner or a member who is signed in, never a program. */
export const LIVE_NEEDS = {
  "place.create": "owner", "place.change": "owner", "place.remove": "owner", "place.stop": "person", "place.start": "person", "place.alone": "owner",
  "release.prepare": "anyone", "release.word": "person", "release.go_live": "owner", "release.refuse": "person",
  /** With `data` it needs an owner. */
  "release.go_back": "person", "copy.make": "anyone", "copy.check": "anyone", "copy.restore": "owner", "copy.remove": "owner", "copy.read": "owner",
} as const satisfies Record<LiveAction["kind"], "owner" | "person" | "anyone">
