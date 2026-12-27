// The shapes of messages in the service: rooms, what was said in them, who answers and what came of it. Types, and the numbers that belong to them.
// docs/messages.md decides what they mean, section 9 has the tables. What goes over to the engine is in engine/src/talk/types.ts, and what a person,
// a command or an outside agent gets is Message, Turn, Channel and the others in api/operations/models.ts.
//
//   post.ts    writes a message, finds or opens its turns, and only then sends them
//   follow.ts  copies turns, exchanges and messages of the engine, by origin
//   says.ts    the one line under a message. Nobody else words it
//   names.ts   who has which name, once in the factory
//   see.ts     mayRead: the one question for every way out
//   index.ts   puts them together, and service.ts knows only this one

import type { Handlers } from "../../../api/contract"
import type { AgentMessage, Principal, TalkAction } from "../../../engine/src/contract"
import type { Can, Exchange, Hold, OpenWish, Said, Speaker, TalkTurn, TurnAsk, TurnReason, TurnState, Until } from "../../../engine/src/talk/types"
import type { Id, Millis } from "../protocol"

export type { Can, Exchange, Hold, OpenWish, Said, Speaker, TalkTurn, TurnAsk, TurnReason, TurnState, Until }

// ── Rooms ────────────────────────────────────────────────────────────────────

/** view: nobody writes in it. direct: people only, and no model ever reads it. colleague: one for each seat, its id is the seat. quin: one for each person. */
export type RoomKind = "view" | "channel" | "direct" | "goal" | "colleague" | "quin"
/** The rooms that are there from the start. A goal has its own id, "G12", a colleague that of the seat, "coder-1". */
export const EVERYONE = "everyone", CHECKS = "checks"
/** What a person calls the talk with the Orchestrator. In the tables it is one room for each person: quinOf("anna"). */
export const QUIN = "quin"
export const quinOf = (person: Id): Id => `${QUIN}:${person}`
export type Room = { project: Id; id: Id; kind: RoomKind; name: string; purpose: string; /** False: only its members read it, and no owner by being one. */ open: boolean; madeBy: Id | null; at: Millis; closed: Millis | null }
export type Member = { project: Id; room: Id; who: Id; since: Millis }
/** A talk with Quin has titles, and its person can show one to everybody. Threads of tasks need no row. */
export type Thread = { project: Id; room: Id; id: Id; title: string; shared: boolean }

// ── What was said ────────────────────────────────────────────────────────────

/** As in the catalogue. Steps of the work are "notice", without a name and without "I". What people and colleagues say to each other is "word". */
export type Kind = "kickoff" | "progress" | "handoff" | "finding" | "objection" | "decision" | "done" | "question" | "notice" | "word"
export type Through = "app" | "browser" | "command" | "agent" | "call" | "webhook" | "factory"
export type Row = {
  n: number
  /** "m_" and 26 signs that grow with time. */
  id: Id
  project: Id
  room: Id
  /** A task or the first message. Null: in the room itself. */
  thread: Id | null
  author: Principal
  /** The name of that moment. */
  name: string
  /** For Quin and for programs: the person. */
  actsFor: Id | null
  through: Through
  kind: Kind
  body: string
  quotes: Id | null
  /** The turn that it answers. */
  answers: Id | null
  exchange: Id | null
  /** The message of a person with which it began. For the record and for the limits. It never gives a right. */
  cause: Id | null
  /** engineOrigin, callOrigin or chatOrigin. The same one twice is one message. */
  origin: string | null
  madeWith: string | null
  cost: number | null
  steps: { tool: string; done: boolean; error: boolean }[]
  at: Millis
  edited: Millis | null
  removed: Millis | null
}
/** `epoch` changes with a new record of the engine, whose numbers then begin again. */
export const engineOrigin = (epoch: string, id: number): string => `engine:${epoch}:${id}`
export const callOrigin = (device: Id, key: string): string => `call:${device}:${key}`
export const chatOrigin = (id: Id): string => `chat:${id}`

// ── Who answers ──────────────────────────────────────────────────────────────

export type TurnRow = {
  id: Id; project: Id; room: Id; thread: Id | null; person: Id
  /** The seat, or "quin". */
  who: Id
  state: TurnState; reason: TurnReason | null
  /** Its messages, the oldest first. */
  messages: Id[]
  answer: Id | null
  /** From which moment the record was. Null: said at work, or no answer. */
  asOf: Millis | null
  asks: TurnAsk[]
  at: Millis
  /** Two minutes after the last message. The service lets it fail by itself when no engine does. */
  until: Millis
}
/** Everything that the line under a message may use. `time`: a moment as this person reads it, "10:32". */
export type Known = { name: string; state: TurnState; reason: TurnReason | null; since: Millis; /** Set for "passed" and for `gone`. */ instead: string | null; time(at: Millis): string }
/** The line for a turn. "" for answered, and for everything that is said by the answer itself. The sentences are those of section 2. */
export type Says = (known: Known) => string

// ── What came of it ──────────────────────────────────────────────────────────

/** One message makes one wish, however many colleagues pass it on. */
export type WishState = "with-quin" | "work" | "goal" | "back" | "declined"
export type WishRow = { id: Id; message: Id; project: Id; person: Id; via: Id | null; line: string; state: WishState; /** "G14" or "T52". */ became: Id | null; because: string | null; at: Millis }
/** The goal or the task that comes of a wish has this as its origin, so that a stopped service makes it once. */
export const wishOrigin = (wish: Id): string => `wish:${wish}`
export type PromiseRow = { id: Id; project: Id; person: Id; room: Id; message: Id; about: Id; until: Until; at: Millis; ended: Millis | null }

export type ReadRow = { person: Id; project: Id; room: Id; n: number; at: Millis }
export type SignRow = { message: Id; who: Id; sign: "yes" | "no" | "thanks" | "looking" | "done"; at: Millis }
/** `holder`: a person's id, or "garden-shop/coder-1". `plain`: how it is compared, "mara". Two holders never have the same one at the same time. */
export type NameRow = { plain: string; name: string; holder: string; project: Id | null; since: Millis; until: Millis | null }
export type LinkRow = { message: Id; start: number; length: number; kind: "goal" | "task" | "change" | "question" | "file" | "person" | "agent"; id: Id }
export type FileRow = { message: Id; file: Id; name: string; type: string; bytes: number }

// ── The engine, as this module sees it ───────────────────────────────────────

/** One project's engine. Made in service.ts from the socket. */
export interface TalkEngine {
  /** From its snapshot. Null: it does not answer now. Empty: an older one, and then Quin answers instead. */
  can(): Can[] | null
  held(): Hold[]
  /** Changes with a new record. */
  epoch(): string
  /** `ok` false: it refused, and `says` is why. It throws when the engine is not there, and then the turn waits with "engine-away". */
  act(action: TalkAction, as: Principal): Promise<{ ok: boolean; says: string }>
  turns(after: number): Promise<TalkTurn[]>
  exchanges(after: number): Promise<Exchange[]>
  messages(after: number): Promise<AgentMessage[]>
}

// ── The module, as the service sees it ───────────────────────────────────────

/** Step by step: what has no open need in api/operations/needs.ts has to be here, and nothing else. */
export type TalkCalls = Pick<Handlers, "messages.list" | "messages.post" | "messages.again" | "messages.withdraw" | "messages.change" | "messages.remove" | "messages.remind" | "messages.react" | "messages.forward" | "messages.read"
  | "channels.list" | "channels.create" | "channels.change" | "channels.join" | "channels.leave" | "channels.archive" | "channels.mute" | "exchanges.stop" | "exchanges.allow" | "agents.hold" | "agents.go_on">
/** Who asks to see something. A program is asked as itself: it reads no talk between people and nobody's talk with Quin. */
export type Asks = { is: "person" | "program"; id: Id; person: Id }
export interface Messages {
  handlers: TalkCalls
  /** "Mara". For everything that shows an agent: Agent, Actor, briefs, notices. */
  nameOf(project: Id, seat: Id): string
  mayRead(who: Asks, project: Id, room: Id): boolean
  /** After the start and after each event of an engine: copies what is new, and sends what was written and not sent. Once more does no harm. */
  catchUp(project: Id): Promise<void>
  /** Quin says something in a room, for a person. The one way for him to write there. */
  quin(o: { project: Id; room: Id; thread: Id | null; for: Id; body: string; answers: Id | null; origin: string }): Id
  close(): void
}

// ── Numbers of section 9 that only the service counts ────────────────────────

/** Those that the engine counts too are TALK_LIMITS. `programs` are the guests of the page: outside agents. */
export const POST_LIMITS = { personAMinute: 30, programAMinute: 10, programADay: 200, inDirect: 20, answersInOne: 3, pictureBytes: 10_000_000, fileBytes: 25_000_000, notedWithinMs: 300_000, callsApartMs: 1_200_000 } as const
/** Of each day's limit for talking. One person alone has all of it. */
export const SHARES = { member: 1 / 3, program: 1 / 10, keptForOwners: 1 / 3 } as const
