// What the builders of "one client, many factories" share. The design is docs/desktop-client.md.
//
//   Part 1  the app's own words: connections, their states, what the screens may ask the native layer
//   Part 2  additions to server/src/protocol.ts (protocol 2)
//   Part 3  the server: linux/src/contract.ts is its only definition, and is passed on here
//
// A few small functions and tables are here as well as the types,
// because Rust and TypeScript both have to follow them to the letter. vectors.json holds examples of them, and both languages
// test against that one file. The native layer reads calls.json. Neither is written by hand: after a change here, run in this folder
//   RENEW=1 bun test ./client-contract.check.ts

import type {
  Attention as AttentionBefore,
  ChatMessage as ChatMessageBefore,
  ChatSession as ChatSessionBefore,
  DecisionClass,
  Id,
  Live as LiveBefore,
  Millis,
  Proposal as ProposalBefore,
  ProposalKind,
  Resolve as ResolveBefore,
  Role,
  Workstream as WorkstreamBefore,
} from "../../../server/src/protocol"
import type { BridgeDoor } from "../../../linux/src/contract"

// ═════════════════════════════════════════════════════════════════════════════
// Part 1. The app: connections, and the calls between the screens and the native layer
// ═════════════════════════════════════════════════════════════════════════════

/** Made by the app from 16 random bytes: "c_" and 22 characters of base64url. Never anything a factory says about itself: two factories may use the same ids. */
export type ConnectionId = `c_${string}`

/** A factory's public Ed25519 key, base64url, 43 characters. It is also the factory's identity: there is no second id. */
export type FactoryKey = string
/** Two keys are compared as text, so each key has one spelling: the last character carries two bits that must be zero. */
export const FACTORY_KEY = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/

/** Where a factory is. The native layer owns this; the screens only get `where` as text. */
export type Place =
  /** On this computer. The door is `<home>/door.sock`, in a folder only this user can open. The first version starts and stops one: the default state folder. */
  | { kind: "here"; home: string }
  /** Over the system's ssh. `host` may be a name from the person's own ssh settings. `factory` is its short name on that server. */
  | { kind: "ssh"; user: string | null; host: string; port: number | null; factory: string }
  /** Later (step 4). */
  | { kind: "https"; host: string; port: number }

/**
 * One line in the app's own list, `connections.json` (mode 0600). It never holds a sign-in.
 * Nothing here comes from a factory without having been checked and cut to length.
 */
export type ConnectionRecord = {
  id: ConnectionId
  /** The person's own name for it. Starts as the factory's name. At most 40 characters, one line. */
  name: string
  /** Letter and colour, chosen by the app so that no two connections look the same. Not from the factory. */
  mark: Mark
  place: Place
  factory: FactoryKey
  /** Who this device is there. When it changes, everything held for this connection is thrown away. */
  person: Id | null
  added: Millis
  lastUsed: Millis
  /** The person switched it off. It stays in the list and is not contacted. */
  off: boolean
  /** All that is kept on disk of a factory that is away: when, and one state word. Never content. */
  lastSeen: { at: Millis; engine: "running" | "paused" | "stopped" } | null
}

export type Mark = { letter: string; colour: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 }

// ── States of a connection ───────────────────────────────────────────────────

export type ConnectionState =
  | { is: "off" }
  | { is: "connecting"; step: "reaching" | "checking" | "loading"; lastSeen: Millis | null }
  /** Connected. `slow` after 25 seconds without a sign of life, which is one missed keep-alive. */
  | { is: "ready"; since: Millis; slow: boolean }
  /** Not reachable now. The app tries again by itself at `nextTry`, and at once after waking or a network change. */
  | { is: "away"; why: AwayReason; since: Millis; lastSeen: Millis | null; nextTry: Millis }
  /**
   * Trying again soon cannot help. Where nothing of ours was refused, the app looks again every few minutes and after waking, because the
   * cause can go away on the other side; the state stays as it is meanwhile. "signed-out", "server-unknown", "login-refused" and
   * "too-much-data" wait for a person, because repeating them cannot help or gets this computer blocked.
   */
  | { is: "stopped"; why: StopReason; since: Millis; lastSeen: Millis | null }

export type AwayReason =
  | "no-network"
  | "server-silent"
  | "factory-down"
  | "factory-updating"

export type StopReason =
  | "signed-out"
  /** The keychain does not open, or the file cannot be read now. Nobody is signed out, and a new code would not help. */
  | "sign-in-locked"
  /** Not a reason to try again: it would send too much again, for ever. */
  | "too-much-data"
  | "server-unknown"
  | "server-key-changed"
  | "login-refused"
  /** The road goes through another server, and that one did not let us pass. Its own ssh decides this, not our options. */
  | "between-refused"
  | "no-daychain"
  | "login-not-allowed"
  | "other-factory"
  | "not-proven"
  | "certificate"
  | "app-too-old"
  | "factory-too-old"
  | "moved"

export type StateButton = "try-now" | "connect" | "compare-key" | "enter-code" | "get-app" | "show-update" | "start" | null

/** What the app says, in its own words. "start" is only drawn for a factory on this computer; for one on a server it is "try-now". A button that is an owner's is only drawn for an owner.
 * Two reasons are never shown for a factory on this computer, because the native layer puts them right itself. "signed-out": it reads
 * desktop.token again, and restarts the service when that is refused too, which writes a new one. "factory-too-old": it replaces the running
 * service by the one in the app.
 * `{name}`, `{server}` and `{login}` come from the app's own list; without a typed login `{login}` is "your login". Text from ssh or a server is never shown as is. */
export const WORDS = {
  "no-network": { says: "This computer is offline.", button: null },
  "server-silent": { says: "{server} does not answer.", button: "try-now" },
  "factory-down": { says: "{server} answers, but the factory on it is not running.", button: "start" },
  "factory-updating": { says: "{name} is being updated. It lets running steps finish first, so this can take a while. If it takes hours, whoever runs {server} can look with: sudo daychain server:status", button: null },
  "too-much-data": { says: "{name} sent more than this app accepts, so it was disconnected.", button: "try-now" },
  "signed-out": { says: "This device is signed out of {name}. An owner can make a new code in the app. If you are the only owner, type this on {server}: sudo daychain server:invite", button: "enter-code" },
  "sign-in-locked": { says: "This computer's sign-in for {name} cannot be read. Unlock your keychain, then try again.", button: "try-now" },
  "server-unknown": { says: "The app does not know {server} yet. Compare its key first.", button: "compare-key" },
  "server-key-changed": { says: "{server} shows a different key than before. That happens after a reinstall, and also when someone is in between. Another network can also lead to another computer with that name. Ask whoever runs the server. If they confirm the new key, remove this factory here and add it again.", button: "try-now" },
  "login-refused": { says: "{server} did not accept this computer's SSH key for {login}. If your keys are in a password manager, unlock it. Otherwise ask whoever runs the server to add your key.", button: "try-now" },
  "between-refused": { says: "The server on the way to {server} did not let this computer through. Connect to {server} once in a terminal, then try again.", button: "try-now" },
  "no-daychain": { says: "There is no Daychain on {server}. Whoever runs the server can install it, or you can check the address.", button: "try-now" },
  "login-not-allowed": { says: "{login} may not reach this factory. Its administrator can allow that.", button: "try-now" },
  "other-factory": { says: "A different factory answers in the place of {name}. Nothing was sent to it. If it was set up anew, remove this one here and add it again.", button: "try-now" },
  "not-proven": { says: "What answers cannot prove that it is {name}. Nothing was sent to it. Ask whoever runs {server} what answers there.", button: "try-now" },
  certificate: { says: "The certificate of {server} is not valid.", button: "try-now" },
  "app-too-old": { says: "{name} needs a newer Daychain app.", button: "get-app" },
  "factory-too-old": { says: "{name} runs a Daychain that is too old for this app. Whoever runs {server} can update it.", button: "show-update" },
  moved: { says: "This factory has moved to another computer.", button: "connect" },
} as const satisfies Record<AwayReason | StopReason, { says: string; button: StateButton }>

// ── What the screens see ─────────────────────────────────────────────────────

export type ConnectionView = {
  id: ConnectionId
  name: string
  mark: Mark
  /** "This Mac", "anna@build-01", "factory.example.com". */
  where: string
  kind: Place["kind"]
  /** The login that was typed. Null when the person's ssh settings decide it, and for a factory that is not reached over SSH. */
  login: string | null
  state: ConnectionState
  /** What the factory last said about itself. Null until it was reached in this run of the app. */
  factory: FactoryInfo | null
  summary: Summary | null
  me: { name: string; role: Role } | null
  lastUsed: Millis
  /** Another connection has a name that looks nearly the same. Both then show where they run. */
  lookalike: ConnectionId | null
}

export type AppInfo = {
  version: string
  protocol: ProtocolRange
  /** "file": this build has no Apple certificate, so sign-ins are in a file only this user can read. Settings says so. */
  signIns: "keychain" | "file"
  /**
   * How the list of factories was found at the start. "restored": it was damaged or gone, and an older copy is used, so the person should look whether all
   * factories are in it. "lost": the copy was damaged too, and the factories have to be added again. The damaged file is kept beside the list.
   */
  list: "good" | "restored" | "lost"
}

/**
 * JSON that came from a factory, handed over as text. The native layer has checked that it is JSON and within the limits.
 * The page parses it itself. Passed on unparsed as data, Tauri would run small messages as script.
 */
export type Text<T> = string & { readonly __holds?: T }
export const readText = <T>(text: Text<T>): T => JSON.parse(text) as T

/**
 * One random value per press of a button: 16 bytes, base64url, 22 characters. The same value goes along when the call is repeated. After "It was not sent"
 * a second press for the same content also sends the same value: the first may still arrive after the app asked.
 */
export type ActionId = string

export type ScreenRequest = {
  connection: ConnectionId
  /** One of SCREEN_CALLS. Anything else is refused before it leaves this computer. */
  method: "GET" | "POST" | "DELETE"
  path: string
  /** JSON text. Never with GET. */
  body?: string
  /** Needed for every POST and DELETE. */
  action?: ActionId
}

export type Answer =
  | { got: "answer"; status: number; body: Text<unknown> }
  /**
   * `sent: "no"`: it never left, so it can be offered again. `sent: "maybe"`: the line broke while waiting.
   * Then the app asks GET /api/actions/<id> once it is connected again, and says "It was received" or "It was not sent".
   */
  | { got: "nothing"; sent: "no" | "maybe"; why: AwayReason | StopReason | "timeout" }

/** What arrives on an opened stream, as Text<StreamItem[]>, in small batches of about 16 ms. */
export type StreamItem =
  | { state: ConnectionState }
  | { event: Live }
  /** Events were missed. Everything held for this connection is read again, and until that is done no decision can be pressed. */
  | { reload: true }

/** `full` for the factory on screen, `summary` for all others. */
export type StreamScope = "full" | "summary"

/** Stands for Tauri's `Channel`, so that this file needs no package. */
export type Outlet<T> = { onmessage: (message: T) => void }

/**
 * Every command the native layer has. The build names each one, and only the bundled page in the main window may call them.
 * A call that this contract does not allow (not on the list, no action, a reply that does not fit the step) rejects its promise: that is a
 * mistake in the screens and never a state of a factory.
 */
export type Native = {
  app_info(): Promise<AppInfo>

  /** The list, again on every change, as a whole. */
  connections_watch(args: { to: Outlet<Text<ConnectionView[]>> }): Promise<void>
  connection_change(args: { connection: ConnectionId; name?: string; off?: boolean }): Promise<void>
  /**
   * Signs this device out there when it can be reached, and forgets it here in any case. Changes nothing else at the factory. With the last
   * connection to a server its key goes from the app's file as well. A key that has changed goes with the first: removing and adding again is the
   * only way past it, and the other factories of that server are "server-unknown" until the new key was compared.
   * `erasedHere: false`: the disk or the keychain did not take the change, and the factory can be back in the list at the next start.
   */
  connection_remove(args: { connection: ConnectionId }): Promise<{ signedOutThere: boolean; erasedHere: boolean }>
  /** Tries now. For a stop such as "login-refused" this is the only thing that tries again. */
  connection_try(args: { connection: ConnectionId }): Promise<void>

  add_start(args: { typed: string } | { here: true } | { again: ConnectionId }): Promise<AddStep>
  add_reply(args: { attempt: string; reply: AddReply }): Promise<AddStep>
  add_cancel(args: { attempt: string }): Promise<void>

  request(args: ScreenRequest): Promise<Answer>
  /** The native layer closes all streams of a page that loads again, because a forgotten channel reports no error. */
  stream_open(args: { connection: ConnectionId; scope: StreamScope; to: Outlet<Text<StreamItem[]>> }): Promise<number>
  stream_close(args: { stream: number }): Promise<void>

  /** Asks for a folder in the system's own window, bundles its committed state with git, sends it, and then does POST /api/projects with `action`: its answer comes back. */
  project_send(args: { connection: ConnectionId; name: string; action: ActionId; progress: Outlet<{ sent: number; of: number }> }): Promise<Answer | { got: "canceled" } | { got: "problem"; problem: FolderProblem }>
  /**
   * Puts the finished work of a workstream into a git repository on this computer, as a new branch. Changes no other branch.
   * The folder is the one project_send used, which the native layer remembers. Without one (started empty, another computer) it asks for a folder.
   */
  result_fetch(args: { connection: ConnectionId; workstream: Id }): Promise<{ folder: string; branch: string } | { got: "canceled" } | { got: "problem"; problem: FolderProblem | "other-project" | "broken" }>

  /** The one factory of this computer that the app looks after. */
  local_factory(args: { do: "start" | "stop" }): Promise<void>
  /** The answer to the question at quitting while agents work on this Mac. */
  quit(args: { localFactory: "keep-working" | "stop" }): Promise<void>
  /** Only http and https. A private or loopback address comes back as "ask" the first time. */
  link_open(args: { url: string; sure?: boolean }): Promise<{ opened: boolean; ask?: { host: string } }>
}

/** What can be wrong with a chosen folder. The app has a sentence and a way out for each; git's own text is not shown. */
export type FolderProblem = "no-git" | "not-a-repository" | "nothing-committed" | "too-large"

// ── Adding a factory ─────────────────────────────────────────────────────────
// The native layer decides the next step, so a screen cannot skip a check. "choose" is left out when the server has one factory.

export type AddStep = { attempt: string } & (
  /** Before the first contact: where the name really goes, as ssh itself reads it from the person's settings. `through` is a jump host, or "a command in your ssh settings". */
  | { step: "target"; server: string; login: string; port: number; through: string | null }
  /** First contact. The same value is printed by `server:install` and `server:invite`, beside the code, so a person compares two lines they can see. Written as ServerKey says. */
  | { step: "compare-key"; server: string; keyType: string; fingerprint: string }
  | { step: "choose"; factories: { short: string; name: string; can: BridgeDoor }[] }
  /** The identity was proven. The role and the inviter are what the factory says, and are shown as such. */
  | { step: "invited"; address: string; factoryName: string; as: string; role: Role; by: string }
  | { step: "code"; factoryName: string }
  /** An owner has to approve this device first (step 4, for the owner role). */
  | { step: "approval"; factoryName: string }
  /** The same key is already in the list. The person can let the existing connection use this way from now on. */
  | { step: "known"; connection: ConnectionId }
  | { step: "done"; connection: ConnectionId }
  /**
   * After "wrong-code" and "code-ended" a { code } can follow, after "not-an-address" only a new add_start, after any other { go } for the same step again.
   * What readCode refuses is "wrong-code" too, and does not leave this computer.
   * "not-saved": the disk is full or the keychain does not open. The code was not used up by it: { go } goes on from there, with a code that still
   * works or with the sign-in that it already brought.
   */
  | { step: "problem"; why: AwayReason | StopReason | "not-an-address" | "wrong-code" | "code-ended" | "not-saved" }
)

export type AddReply =
  | { go: true }
  | { keyIsRight: true }
  | { factory: string }
  | { code: string }
  | { useThisWay: true }

// ── What may be typed ────────────────────────────────────────────────────────

/** user@server, server, user@server:port, [::1]. Never a leading dash, so ssh cannot read it as an option. */
const USER = "[A-Za-z0-9_][A-Za-z0-9._-]{0,63}"
const HOST = "[A-Za-z0-9_][A-Za-z0-9._-]{0,252}"
const TARGET = new RegExp(`^(?:(${USER})@)?(?:(${HOST})|\\[([0-9A-Fa-f:.]{2,45})\\])(?::([1-9][0-9]{0,4}))?$`)

export function readTarget(typed: string): { user: string | null; host: string; port: number | null } | null {
  const found = TARGET.exec(typed)
  if (!found) return null
  const port = found[4] === undefined ? null : Number(found[4])
  if (port !== null && port > 65535) return null
  return { user: found[1] ?? null, host: found[2] ?? found[3]!, port }
}

/** Letters and digits that are hard to mix up. No I, O, 0 or 1. */
export const CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

/** Twelve letters: four that name the invite, eight that are its secret. "ab3d k7qm-2xwp" is read as well. */
export function readCode(typed: string): { invite: Id; secret: string } | null {
  // Only a to z become capitals and only these four are spaces: languages differ about the rest, and "ß" would become two letters.
  const letters = typed.replace(/[ \t\r\n-]/g, "").replace(/[a-z]/g, (c) => c.toUpperCase())
  if (letters.length !== 12 || [...letters].some((c) => !CODE_LETTERS.includes(c))) return null
  return { invite: letters.slice(0, 4), secret: letters.slice(4) }
}

/**
 * An invite as text to paste (step 4). An ordinary web address: a browser opens the factory's own join page,
 * the app reads it after pasting. What follows "#" is not sent to any server, also not by a link preview.
 * `s` is 16 random bytes in base64url. It is only ever used as this text, never decoded.
 */
const INVITE = new RegExp(
  `^https://([a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?|\\[[0-9a-f:.]{2,45}\\])(?::([1-9][0-9]{0,4}))?/join#v=1&f=(${FACTORY_KEY.source.slice(1, -1)})&i=([${CODE_LETTERS}]{4})&s=([A-Za-z0-9_-]{22})$`,
)

/** `host` as in Place: an IPv6 address without its brackets. */
export type InviteLink = { host: string; port: number; factory: FactoryKey; invite: Id; secret: string }

export function readInvite(pasted: string): InviteLink | null {
  const found = pasted.length <= 512 ? INVITE.exec(pasted.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, "")) : null
  if (!found) return null
  const port = found[2] === undefined ? 443 : Number(found[2])
  return port > 65535 ? null : { host: found[1]!.replace(/[[\]]/g, ""), port, factory: found[3]!, invite: found[4]!, secret: found[5]! }
}

// ── What the screens may ask a factory ───────────────────────────────────────

/**
 * The whole list. "*" stands for one part of the path. The check writes it to calls.json beside this file, which the
 * native layer reads, so there is one list. The calls that answer with a sign-in, a file or a stream are not on it:
 * /api/identity, /api/join, /api/join/look, /api/events, /api/uploads/*, /api/workstreams/{ws}/result, DELETE /api/devices/me.
 * Compare with screenCall() below, never with the list alone: "/api/devices/me" fits "/api/devices/*", and a service reads
 * "%2e%2e" and "\\" in one part as a way up to another call.
 */
export const SCREEN_CALLS = [
  "GET /api/me",
  "GET /api/summary",
  "GET /api/actions/*",
  "GET /api/workstreams",
  "GET /api/workstreams/*",
  "GET /api/workstreams/*/tasks",
  "GET /api/workstreams/*/tasks/*",
  "GET /api/workstreams/*/tasks/*/patch",
  "GET /api/workstreams/*/agents",
  "GET /api/workstreams/*/messages",
  "GET /api/workstreams/*/attention",
  "GET /api/workstreams/*/decisions",
  "GET /api/workstreams/*/spend",
  "GET /api/workstreams/*/since",
  "GET /api/chat/sessions",
  "GET /api/chat/sessions/*/messages",
  "GET /api/people",
  "GET /api/devices",
  "GET /api/invites",
  "GET /api/audit",
  "POST /api/attention/*/resolve",
  "POST /api/chat/sessions",
  "POST /api/chat/sessions/*/messages",
  "POST /api/chat/sessions/*/stop",
  "POST /api/proposals/*/confirm",
  "POST /api/proposals/*/dismiss",
  "GET /api/projects",
  "POST /api/projects",
  "POST /api/projects/*/setup",
  "GET /api/approval",
  "POST /api/approval",
  "POST /api/choices",
  "POST /api/workstreams/*/pause",
  "POST /api/workstreams/*/continue",
  "POST /api/invites",
  "DELETE /api/invites/*",
  "DELETE /api/devices/*",
] as const
export type ScreenCall = (typeof SCREEN_CALLS)[number]

const PART = /^(?:[A-Za-z0-9._~!'()*:@-]|%[0-9A-F]{2})+$/
/**
 * Dots alone; an encoded slash, backslash or control character; and an encoded letter, digit or "-._~", which nobody has to encode:
 * the service reads "/api/devices/%6De" as "/api/devices/me".
 */
const WAY_OUT = /^\.{1,2}$|%(?:[01][0-9A-F]|2[DEF]|3[0-9]|4[1-9A-F]|5[0-9ACF]|6[1-9A-F]|7[0-9AEF])/
/** What may stand in a query without being encoded. Rust's HTTP library refuses to send a quote or an angle bracket. */
const QUERY = /^(?:[A-Za-z0-9._~!$&'()*+,;=:@/?-]|%[0-9A-F]{2})*$/

/** The entry of the list that a request fits, or null: then it is refused. `path` is as it goes on the line, with its query. */
export function screenCall(method: string, path: string): ScreenCall | null {
  const found = /^(\/[^?]*)(?:\?(.*))?$/.exec(path)
  if (!found || !QUERY.test(found[2] ?? "") || path.length > 4096) return null
  const parts = found[1]!.split("/").slice(1)
  if (parts.some((part) => !PART.test(part) || WAY_OUT.test(part)) || `${method} ${found[1]}` === "DELETE /api/devices/me") return null
  return SCREEN_CALLS.find((call) => {
    const [verb, route] = call.split(" ") as [string, string]
    const wanted = route.split("/").slice(1)
    return verb === method && wanted.length === parts.length && wanted.every((part, i) => part === "*" || part === parts[i])
  }) ?? null
}

/** What the native layer accepts from one factory. Past a limit that factory is disconnected, and only that one. */
export const LIMITS = {
  answerBytes: 32 * 1024 * 1024,
  eventBytes: 4 * 1024 * 1024,
  eventsPerSecond: 5_000,
  openCalls: 32,
  /** To the door. Over SSH: from starting ssh to the bridge's first line, at the first try. */
  connectMs: 10_000,
  /** A line that needed longer gets twice the time at the next try, up to this. Somebody may have to approve the use of a key first. */
  longestConnectMs: 60_000,
  /** Without a new byte. A read and a change also have `answerMs` in all, so a drip cannot hold a call for ever. */
  readMs: 15_000,
  writeMs: 30_000,
  answerMs: 120_000,
  /** Sending a project and getting a result: no limit in all, but never this long without a byte. */
  transferSilentMs: 60_000,
  transferBytes: 2 * 1024 * 1024 * 1024,
  /** The factory writes a line every 20 seconds. */
  silentMs: 45_000,
} as const

// ═════════════════════════════════════════════════════════════════════════════
// Part 2. Additions to server/src/protocol.ts
// Types with a name that protocol.ts already has replace the one there.
// ═════════════════════════════════════════════════════════════════════════════

/** Protocol 1 was never released. The first released app and factory speak 2. */
export const PROTOCOL = 2
/** From the first release on: the present one and the one before it. */
export const PROTOCOLS: ProtocolRange = { from: 2, to: 2 }
/** Whole numbers, 1 ≤ from ≤ to. */
export type ProtocolRange = { from: number; to: number }

/** The highest both speak, or which side is too old. */
export function agree(app: ProtocolRange, factory: ProtocolRange): number | "app-too-old" | "factory-too-old" {
  const both = Math.min(app.to, factory.to)
  if (both >= app.from && both >= factory.from) return both
  return app.to < factory.from ? "app-too-old" : "factory-too-old"
}

/** Goes along with every call after the identity check. */
export const HEADERS = {
  /** What agree() gave. Without it, or outside its range, the factory answers 400 "protocol": it cannot know otherwise how to answer this app. */
  protocol: "X-Daychain-Protocol",
  /** An ActionId, with every POST and DELETE. */
  action: "X-Daychain-Action",
  /** "desktop", "web" or "cli", for the audit log. It proves nothing. */
  surface: "X-Daychain-Surface",
} as const
/** The `Host` on a private socket, here and through the bridge. The service checks that name on every request. */
export const DOOR_HOST = "localhost"

// ── Capabilities ─────────────────────────────────────────────────────────────

/** What a factory can do beyond the protocol both speak. `since` is known by the app, so a factory cannot make up a version to update to. */
export const CAPABILITIES = {
  chat: { since: "1.0", name: "Talking to the Orchestrator" },
  "projects.send": { since: "1.0", name: "Sending a project from this computer" },
  "projects.result": { since: "1.0", name: "Getting the finished work back" },
  since: { since: "1.0", name: "What happened while you were away" },
  "invites.people": { since: "1.1", name: "Inviting other people" },
  "decisions.assign": { since: "1.1", name: "Choosing who decides what" },
} as const
export type Capability = keyof typeof CAPABILITIES

// ── Identity: asked before anything secret is sent ───────────────────────────
// POST /api/identity   public   body: IdentityQuestion → Identity

export type IdentityQuestion = {
  /** 32 random bytes, base64url, new for every connection. */
  nonce: string
}

export type Identity = {
  key: FactoryKey
  protocol: ProtocolRange
  /**
   * SHA-256 of the public key in the certificate the factory itself serves (its SubjectPublicKeyInfo in DER), base64url. Null on a private socket and when a
   * proxy holds the certificate. The app accepts null over HTTPS only when the system trusts the certificate; otherwise
   * it has to be the one the app sees on the line, or someone could stand in between and pass the question on.
   */
  tls: string | null
  /** Set when this copy of the factory was retired by a move. */
  moved: boolean
  /** Ed25519 over the UTF-8 bytes of identityText(...), base64url, 86 characters. */
  signature: string
}
/** What the factory signs. An answer that does not have the form above, or whose `key` does not fit FACTORY_KEY, is "not-proven" like a wrong signature. */

export function identityText(nonce: string, said: Omit<Identity, "signature">): string {
  return ["daychain-identity-1", said.key, nonce, said.tls ?? "-", said.protocol.from, said.protocol.to, said.moved ? "moved" : "here"].join("\n")
}

// GET /api/health   public → { ok: true }. For monitoring. It names no version, no project and no person.
//                   With ?nonce=<16 to 64 letters, digits, "_" or "-"> also { protocol, proof }: that it is the service of its own state folder
//                   (server/src/proof.ts). The app of the same computer asks for it before it sends anything that is a secret.

// ── People, devices and invites ──────────────────────────────────────────────

/** A person has one record and one role in a factory. A device belongs to a person and cannot do more than that person. */
export type Person = { id: Id; name: string; role: Role; added: Millis; removed: Millis | null }

export type Device = {
  id: Id
  person: Id
  /** "MacBook of Anna". */
  name: string
  surface: "desktop" | "browser"
  /** As the device says it. Used for one hint: a lost laptop may also still have a login on the server. */
  way: "here" | "ssh" | "https"
  /** The login it used, for that same hint. */
  login: string | null
  added: Millis
  used: Millis | null
  /** A sign-in ends 90 days after its last use. */
  ends: Millis
  /** The device that made the invite this one used. Null for a code made on the server. */
  invitedBy: Id | null
  signedOut: Millis | null
}

export type Invite = {
  id: Id
  /** A further device of someone who is already here, or a new person. Two different things from the first screen on. */
  for: { device: Id } | { person: string; role: Role }
  form: "code" | "link"
  madeBy: { person: Id; device: Id } | "server"
  made: Millis
  /** A code lives 15 minutes. A link lives 24 hours unless chosen otherwise, at most 7 days. Both work once. */
  ends: Millis
  /** After five wrong tries this one invite ends. Others are not touched. */
  wrong: number
  state: "open" | "used" | "ended" | "withdrawn" | "waits-for-owner"
}
/** POST /api/invites. A link needs HTTPS and "invites.people". The secret is shown once and stored only as SHA-256. */
export type NewInvite = { for: "my-device" } | { for: { person: string; role: Role }; hours?: number }
export type InviteMade = { invite: Invite; code: string } | { invite: Invite; link: string }

/** POST /api/join/look, public: what an invite is for. Needs the secret, so it tells nothing to someone who guesses ids. */
export type JoinLook = { invite: Id; secret: string }
export type JoinLookAnswer = { factoryName: string; person: string; role: Role; by: string; ends: Millis }

/** POST /api/join, public. In the app only the native layer calls it, after the identity check. */
export type Join = JoinLook & { device: Pick<Device, "name" | "surface" | "way" | "login"> }
export type Joined = { state: "in"; token: string; me: Me } | { state: "waits-for-owner"; ends: Millis }

/** DELETE /api/devices/{id}. Streams end in the same step, open invites of the device are withdrawn. */
export type SignOutDevice = { alsoWhatItAdded: boolean }
export type SignedOut = { devices: Id[]; invites: Id[]; streamsEnded: number }

/** GET /api/me. Replaces Me: the buttons follow what the factory says this person may do, not a rule of the app's own. */
export type Me = {
  person: { id: Id; name: string; role: Role }
  device: { id: Id; name: string }
  factory: FactoryInfo
  /**
   * May confirm the Orchestrator's proposals, invite, sign out other people's devices, read the audit log, add a project, pause and
   * continue, give the owner's yes and set the daily limit. Everyone may see and sign out their own devices.
   * After a refusal with "role" the app reads this again: no event tells that a role changed.
   */
  may: { confirm: ProposalKind[]; chat: boolean; invite: boolean; devices: boolean; audit: boolean; projects: boolean; hold: boolean; protect: boolean }
  /** The kinds of decision this person may answer. `Attention.needs` counts as well. */
  decides: HumanClass[]
}

export type FactoryInfo = {
  key: FactoryKey
  name: string
  version: string
  /** The time zone the daily limit follows, for example "Europe/Amsterdam". Chosen at setup, not the server's clock. */
  zone: string
  can: Capability[]
}

/**
 * GET /api/summary. The light stream has only this, "hello" and "bye". Counted for the person who asks, over all workstreams.
 * `engine` is "running" when one of them runs, "stopped" when none answers, otherwise "paused".
 */
export type Summary = {
  /** Open decisions this person may answer. A viewer always has 0. */
  waitsOnYou: number
  oldest: Millis | null
  working: number
  engine: "running" | "paused" | "stopped"
  spentToday: number
  dailyLimit: number | null
  trouble: Trouble | null
}

/** What is wrong with the factory itself. It never goes to the Inbox: nobody can decide it. */
export type Trouble = {
  /** The app has its own sentence for each, and the command where one helps. A hacked factory could otherwise tell a person what to type on their own computer. */
  kind: "engine-silent" | "engine-stopped" | "model-sign-in" | "model-key" | "computers" | "disk" | "answer-stuck" | "record" | "other"
  /** The factory's own words: "The model program is not signed in on the server." Shown as "says the factory", as plain text without a button to copy. */
  what: string
  /** What the factory does about it. Its own words as well, so never a command. */
  next: string
  since: Millis
  fixes: "factory" | "operator"
}

// ── Work on hold ─────────────────────────────────────────────────────────────

/** Why the engine starts nothing new. Lifting one never lifts another. */
export type HoldReason = "person" | "limit" | "credentials" | "integrity" | "environment" | "update" | "restored" | "moved"

/** Who ends it. "itself": the engine, once the cause is gone. */
export const LIFTED_BY = {
  person: "owner",
  integrity: "owner",
  restored: "owner",
  limit: "itself",
  credentials: "itself",
  environment: "itself",
  update: "server:update",
  moved: "nobody",
} as const satisfies Record<HoldReason, "owner" | "itself" | "server:update" | "nobody">

/**
 * POST /api/workstreams/{ws}/pause sets "person". POST /api/workstreams/{ws}/continue lifts what an owner may lift, and only what the
 * person saw: `lifts` names all present holds that LIFTED_BY gives to an owner, no more and no fewer, or the answer is 409 "changed". Other
 * holds do not count and stay. Both answer with the Workstream, and work without the Orchestrator, because a factory whose model does not
 * answer has to be able to go on as well.
 */
export type Continue = { lifts: HoldReason[] }

/** `waiting` counts for everybody. What waits on the person at the screen is counted from Attention with Me, never from `waiting`. */
export type Workstream = WorkstreamBefore & { holds: HoldReason[] }

// ── Decisions that wait on a person ──────────────────────────────────────────

/** Only these reach a person. "operations" is Trouble now, and engineering is settled by agents. */
export type HumanClass = Extract<DecisionClass, "spend_limit" | "legal" | "promise" | "data_policy" | "security_lowered" | "release" | "direction">

/** The lowest role that may answer an ordinary question of this kind. Checked by the factory; the app only follows Me.decides and Attention.needs. */
export const DECIDED_BY = {
  spend_limit: "owner",
  legal: "owner",
  promise: "owner",
  data_policy: "owner",
  security_lowered: "owner",
  release: "owner",
  direction: "member",
} as const satisfies Record<HumanClass, Role>

/** SHA-256 over the exact content a person sees, base64url. It changes when the title, text, options or their order change. Only the factory works it out; the app sends back what it got. */
export type Seen = string

export type Attention = Omit<AttentionBefore, "class" | "kind"> & {
  class: HumanClass
  kind: "question" | "approval" | "limit"
  seen: Seen
  /**
   * The lowest role for this one item. DECIDED_BY, except that "direction" needs an owner in two cases: no rule could place the question
   * (policy.ts `matched: false`, rules.ts `classify`), because it may be about money or law, and a change to what every agent is told (rules.ts `HOUSE`).
   */
  needs: Role
  /** Whose turn it is, for everybody else: "an owner", "Maria". */
  waitsOn: string
  /** Null while it is open. An answer that stays at "saved" for a minute is Trouble. */
  answered: "saved" | "received" | "continued" | null
}
/** The factory answers 409 "changed" with the new item when `seen` is not the present content. */
export type Resolve = ResolveBefore & { seen: Seen }

export type Proposal = Omit<ProposalBefore, "state"> & {
  seen: Seen
  /** The person whose message led to it, shown on the card. */
  askedBy: { id: Id; name: string }
  /** "stale" once the facts behind it changed. */
  state: ProposalBefore["state"] | "stale"
}
/** `kind` goes along, so an app that shows the wrong button text cannot confirm something else. */
export type SettleProposal = { seen: Seen; kind: ProposalKind }

/**
 * Whose conversation it is. Everyone in the factory can read a shared one; the first line of the chat says so. In the first version all are
 * shared and `shared` is true. A private one needs more than this field: lists, messages, the live stream and since would have to leave it out for others.
 */
export type ChatSession = ChatSessionBefore & { by: { id: Id; name: string }; shared: boolean }
export type ChatMessage = Omit<ChatMessageBefore, "proposals"> & { proposals: Proposal[] }

// ── One action, once ─────────────────────────────────────────────────────────
// Every POST and DELETE of a signed-in device carries an ActionId. The factory keeps the answer for 24 hours per device
// and gives the same answer to a repeat, without doing it again. Two exceptions, because no secret is ever stored:
//   POST /api/invites   the kept answer has no `code` or `link`. A repeat gives { invite } alone, and the app offers to withdraw it and make another.
//   POST /api/join      has no device yet, so nothing is kept. When its answer is lost the code is used up: the app says so and asks for a new one.
//                       The device that was made shows up in the list as never used, to be signed out.

/** GET /api/actions/{id}. { known: false } means "not sent" only within 24 hours of the press; after that the app says nothing about it. */
export type ActionOutcome = { known: false } | { known: true; done: false } | { known: true; done: true; status: number; answer: unknown }

export type ErrorCode =
  | "signed-out"
  | "role"
  | "not-found"
  | "changed"
  | "settled"
  | "wrong"
  | "too-large"
  | "slow-down"
  | "on-hold"
  | "engine-silent"
  | "protocol"
  | "broken"
/** The app chooses what to do by `code`. `now` holds the present item with "changed" and "settled" of a decision or proposal; after Continue and Approve the app reads again. */
export type ErrorBody = {
  error: string; code: ErrorCode; now?: Attention | Proposal
  /** Nothing was done: this waits for the person's yes. The app opens its window for it (GET /api/v1/asks/<id>), and after the yes it is done. It is never sent again. */
  ask?: { id: string; code: string }
}

// ── The live stream ──────────────────────────────────────────────────────────
// GET /api/events?scope=full|summary

export type Live =
  | Exclude<LiveBefore, { type: "hello" | "workstream" | "attention" | "chat" }>
  /** Always the first event. `resumed: false` means: load everything again. `run` changes when the service starts. */
  | { type: "hello"; protocol: number; at: Millis; run: string; resumed: boolean }
  | { type: "workstream"; workstream: Workstream }
  | { type: "attention"; workstream: Id; items: Attention[] }
  | { type: "chat"; session: Id; message: ChatMessage }
  | { type: "summary"; summary: Summary }
  /** The last event before the factory closes the stream on purpose. */
  | { type: "bye"; why: "signed-out" | "stopping" | "updating" }
// An event with an unknown `type` is not dropped: the app reads that factory again, at most once a minute.

// ── Projects, and coming back ────────────────────────────────────────────────

/** POST /api/projects, owner only, because it adds a repository (docs/framework.md, section 5). For "folder" the native layer first sends one git bundle to PUT /api/uploads/{id}. It makes that id itself, like an ActionId; sending to the same id again replaces what came before. */
export type NewProject = { name: string; from: "empty" } | { name: string; from: "folder"; upload: Id }

// No work starts before the owner's yes to the protected settings (docs/framework.md, sections 5 and 6), so the first version needs these calls.
// The service answers them with look, setUp, apply, resolve, approve and choose of factory/src/contract.ts. That file is still changing; its owner checks these shapes.

/**
 * The answer to NewProject. Nothing of the project has run. A project that brings a `.daychain/` skips the questions and goes to the yes.
 * GET /api/projects gives a ProjectFound[] of those whose questions are not answered yet, so that an app that was closed in between can go on.
 */
export type ProjectFound = { project: Id; hasFactory: boolean; about: string | null; models: { id: string; label: string; local: boolean }[]; notes: string[] }
/** POST /api/projects/{id}/setup: the four questions of `daychain init`. A model is written as in factory.yaml, for example "here/qwen3-coder"; any may be typed. `judge: null`: the same model judges. */
export type ProjectAnswers = { about: string; preset: "careful" | "balanced" | "hands-off"; dayUsd: number; maker: string; judge: string | null }
/** GET /api/approval, and the answer to POST setup, approval and choices. `says` is in Daychain's words, with text from files quoted. `digest` is null when nothing waits. */
export type Approval = {
  digest: string | null
  asks: { key: string; project: Id | null; why: "first" | "weaker" | "changed"; says: string[] }[]
  /** Why no work can start, each with its way out. */
  problems: { what: string; fix: string }[]
}
/** POST /api/approval: the owner's yes to exactly what was shown. 409 "changed" when the files say something else by now. */
export type Approve = { digest: string }
/** POST /api/choices: what an owner sets directly. Null takes the choice back. Raising the limit here is itself the owner's yes. */
export type OwnerChoice = { key: "budgets.dayUsd"; value: number | null } | { key: `autonomy.${string}`; value: "ask" | "auto" | null }

/**
 * GET /api/workstreams/{ws}/result, native layer only: a git bundle with the factory's branch, for a repository that has `base`.
 * The bundle is the body. ResultHead is in the header RESULT_HEADER, as JSON in which everything outside ASCII is written as \u....
 */
export type ResultHead = { branch: string; commit: string; base: string | null }
export const RESULT_HEADER = "X-Daychain-Result"

/** GET /api/workstreams/{ws}/since?at=. Read from the record, so it also works after weeks. */
export type SinceThen = {
  from: Millis
  finished: { task: Id; title: string }[]
  decidedWithoutYou: number
  waiting: number
  spent: number
  more: boolean
}

// ── The service's own settings, added to config.json ─────────────────────────

export type ServiceSettings = {
  /** The private socket for the app and the bridge. Default `<home>/door.sock`. */
  door: string
  /** The browser version on 127.0.0.1. Null: no port at all, which is what a server gets. */
  port: number | null
  /** Write `desktop.token` for the app on this computer. False on a server: no standing owner sign-in lies there. */
  localSignIn: boolean
  zone: string
  /** How much memory all sealed computers of this factory may use together. */
  computersMb: number
}

// ═════════════════════════════════════════════════════════════════════════════
// Part 3. The server
// ═════════════════════════════════════════════════════════════════════════════

export * from "../../../linux/src/contract"
