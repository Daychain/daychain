// What the engine, the service and the tools say to each other about talking. docs/messages.md, sections 4 to 6 and 9.
//
// People write in bits, so nobody answers a message: a colleague answers a turn, which is everything one person says to her in one place until the
// answer is there. The service holds the messages that people see and says who answers them. The engine holds which session was given what.
// Everything that is sent has a number that it keeps, so that sending it twice does it once.

import type { Id, Millis, ModelPick, Role } from "../contract"

/** What this engine can do. It stands in its snapshot. What is not there is not sent to it. */
export type Can = "turn" | "exchange" | "hold" | "programs" | "settle"

// ── Somebody writes to a colleague ───────────────────────────────────────────

/** Whoever writes, as the service knows them from the sign-in. "quin": the service's own Quin asks, for the person in `for`. */
export type Speaker = {
  id: Id
  name: string
  is: "person" | "program" | "quin"
  /** For whom a program or Quin acts. Null for a person. */
  for: string | null
  /** Of the person, also for a program or Quin. */
  role: "viewer" | "member" | "owner"
  /** Whether this person programs. Then names of files and tests help. */
  programs: boolean
}
/** One message of the turn. `id` is the service's, "m_" and 26 signs. */
export type TurnItem = { id: Id; at: Millis; words: string }
/** A line of the talk so far. The words are data, whoever said them. */
export type Said = { name: string; is: "person" | "program" | "agent" | "quin"; at: Millis; words: string }
/** A wish of this talk that is not over. Only one of these can be taken back. */
export type OpenWish = { id: Id; line: string; state: "with-quin" | "work" | "goal" }

/** The fields of the action `turn.deliver`. The same turn with more items adds them, and with the same items it changes nothing. */
export type Delivery = {
  /** "t_" and 26 signs, made by the service. */
  turn: Id
  /** The seat, "coder-1". A seat is the address. The name may change. */
  to: Id
  person: Speaker
  /** `open` false: only its members read it. Then nothing of it may be repeated elsewhere. */
  room: { id: Id; name: string; open: boolean }
  goal: Id | null
  task: Id | null
  /** Everything the turn holds so far, the oldest first. */
  items: TurnItem[]
  /** The last five of the thread before this turn, the oldest first, and how many more there are. */
  thread: Said[]
  more: number
  wishes: OpenWish[]
  /** After this it has failed: two minutes after the last item. */
  until: Millis
}

/**
 * waits    written down, nobody has it
 * read     the words went into the session that works
 * looking  a short session runs for it
 * answered the answer is there
 * left     read, and nothing is to be said to it: an "ok"
 * passed   somebody else answers
 * failed   nobody does
 */
export type TurnState = "waits" | "read" | "looking" | "answered" | "left" | "passed" | "failed"
export const OPEN_TURN: readonly TurnState[] = ["waits", "read", "looking"]
/** Why a turn is in its state, where the state alone does not say it. The service makes the line for people out of it. */
export const TURN_REASONS = {
  // waits
  "next-step": "She works. It goes along with her next step.",
  "one-model": "There is one model and it is working. The answer comes between two steps.",
  "engine-away": "The factory's engine does not answer. Only the service says this.",
  // looking, answered
  "long-step": "She is in a long step, so it is answered from her record.",
  "judging": "She is judging. It is answered from what she had settled before.",
  "free": "She is not at work now.",
  "paused": "Work is paused, or her task is out of money. Talking goes on.",
  // passed
  "gone": "She is no longer in the team.",
  "no-money": "Today's limit for talking is used.",
  "no-voice": "This engine cannot carry messages. Only the service says this.",
  "asked-quin": "The person gave it to Quin. Only the service says this.",
  // failed
  "no-reply": "The model did not reply.",
  "no-model": "There is no model that can be used now.",
  "too-late": "The time for it is over.",
  "interrupted": "The engine was stopped in between, and the time is over.",
} as const
export type TurnReason = keyof typeof TURN_REASONS

/** What a point of the record can be waited for. Nothing else can be promised to anybody. */
export type Until =
  /** `about` is a task, "T41". */
  | "task-in-project"
  /** `about` is an assertion, "VAL-LIST-001". */
  | "point-proven"
  /** `about` is a goal, "G12". True as well when it is certain that it cannot be finished. */
  | "goal-over"
/** What a turn asks for. The engine writes it down when it is over, with the state "answered" or "left", and never for a single message of it. */
export type TurnAsk =
  | { kind: "pass_on"; line: string }
  | { kind: "take_back"; wish: Id }
  | { kind: "tell_when"; about: Id; until: Until }
  /** The hold itself is there already. This tells the service from which turn it came. */
  | { kind: "hold"; attempt: number }

/** One row of `GET /turns?after=`. */
export type TalkTurn = {
  id: Id
  to: Id
  person: Id
  room: Id
  goal: Id | null
  task: Id | null
  state: TurnState
  reason: TurnReason | null
  /** Ids of the items that the session has. More may have come since. */
  has: Id[]
  /** When the words went into a session. */
  read: Millis | null
  /** The attempt that has it, or had it last. Null: a short session did. */
  attempt: number | null
  /** `message` is the row of `GET /messages` with the words. `asOf` is null when she said it at work, else the moment from which her record is. */
  answer: { message: number; asOf: Millis | null; model: string | null } | null
  asks: TurnAsk[]
  /** What the short sessions for it cost. Left out when there was none, or when no price is known. What she says at work belongs to the cost of her task. */
  usd?: number
  at: Millis
  until: Millis
  /** Grows with every change of any turn. `after` is compared with this and not with the id, because a turn goes through several states. */
  change: number
}

// ── Holding ──────────────────────────────────────────────────────────────────

/** One in the snapshot. "held": the answer of her next tool call does not come back. "put-down": that took ten minutes, and the task begins again when it is let go. */
export type Hold = { attempt: number; seat: Id; task: Id | null; state: "held" | "put-down"; by: string; /** Null: with a button. */ turn: Id | null; since: Millis; until: Millis }

// ── Colleagues among themselves ──────────────────────────────────────────────

export type ExchangeState = "talking" | "settled" | "look-again" | "by-quin" | "stopped"
/** One row of `GET /exchanges?after=`. Its words are the messages with its id. */
export type Exchange = {
  /** "x_" and 26 signs, made by the engine. */
  id: Id
  goal: Id
  task: Id | null
  /** The seats in it, three at most, whoever began it first. "quin" is the engine's Quin. */
  between: Id[]
  /** For people, by whoever began it: what a customer would notice, 80 characters at most. */
  about: string
  state: ExchangeState
  /** "look-again": who looks. "stopped": the person, "person:anna". Null otherwise. */
  by: string | null
  count: number
  /** The service's id of the message of a person with which it all began. Null: the work itself did. */
  cause: Id | null
  opened: Millis
  ended: Millis | null
  /** As in TalkTurn. */
  change: number
}
/** The last line of a short session in an exchange, and of the letter that goes with refused work. `answer` false ends it. Only a judge has `look_again`. */
export type Closing = { about: string; text: string; answer: boolean; look_again?: boolean }

// ── How colleagues speak, from the approved factory ──────────────────────────

/** `sounds` are two sentences, or none. `more` is the text of the file that the factory names, not its path. */
export type Voice = { is: string; sounds: string[]; more: string | null }
/** The voices of one role by first name. OTHERS is the line for every name without one. */
export type Voices = Partial<Record<Role, Record<string, Voice>>>
export const OTHERS = "others"

/** `x-daychain.talk` of the factory, with every value filled in. */
export type TalkRules = {
  /** False: colleagues write to each other only when work is sent back. */
  between: boolean
  names: "people" | "roles"
  voices: boolean
  /** The model that everybody talks with. Null: each with the model of its own seat. The factory only takes one of a program and a provider that somebody works with already. */
  model: ModelPick | null
  /** Parts of the day's limit, never on top of it. */
  usdPerDay: number
  usdForQuin: number
}
export const TALK_RULES: TalkRules = { between: true, names: "people", voices: true, model: null, usdPerDay: 1, usdForQuin: 2 }

/** Numbers of docs/messages.md that no factory changes yet. One place, so that the service and the engine count alike. */
export const TALK_LIMITS = {
  messageChars: 8_000, files: 10, withOneResult: 12_000, answerChars: 1_200, betweenChars: 2_000, lineChars: 80,
  waiting: 20, turnsInSession: 10, blocksInResult: 3, shortAtOnce: 2, looks: 5,
  quietMs: 3_000, shortAfterMs: 20_000, answerWithinMs: 60_000, answerWithinCalls: 5, letGoMs: 75_000, turnMs: 120_000, holdMs: 600_000, keptMs: 3_600_000,
  answerUsd: 0.1, quinAnswerUsd: 0.5,
  inExchange: 6, colleagues: 3, unasked: 3, openExchanges: 2, samePairADay: 2, fromOneMessage: 12, forGoalADay: 60,
} as const
