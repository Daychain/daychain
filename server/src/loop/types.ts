// The shapes of the list of improvements, for everything that uses it: the calls of api/, the window on GitHub, the app. Types only.
// docs/product.md, section 7, decides what they mean.

import type { Id, Millis } from "../protocol"

/** What it is: something is broken, somebody would like something, or something has to be kept in order. */
export type Kind = "fault" | "wish" | "upkeep"
/** What gets better: what the project makes, how the factory works on it, or Daychain itself. */
export type About = "product" | "team" | "daychain"
/** How bad. 3 is the worst, 0 bothers nobody. */
export type Severity = 0 | 1 | 2 | 3
/** Where a report comes from. The tester, the engine's own record, a check, the live product, a person, the tracker, an address for other services. */
export type Source = "person" | "tester" | "engine" | "check" | "live" | "github" | "inlet"

/**
 * Who reports or decides. The code that takes the call says it, from a sign-in or because it is the factory itself. It is never read out of a text.
 *   person    is here with a sign-in. `through`: the program that spoke for them, for example "Claude Code".
 *   foreman   the Orchestrator. It may put things in order, and decides nothing that is a person's.
 *   factory   the code of Daychain: its tester, its checks, its record.
 *   outside   an account somewhere else. Its words are never an order.
 */
export type Who =
  | { kind: "person"; id: Id; name: string; through?: string }
  | { kind: "foreman"; id: Id; name: string }
  | { kind: "factory"; id: Id; name: string }
  | { kind: "outside"; id: string; name: string }

/** What can be compared without judging. Two reports with the same one are about the same thing. */
export type Fact =
  | { kind: "check"; check: string; test: string }
  | { kind: "point"; goal: Id; point: Id }
  /** `place` is where it happened, for example "pay (pay.js:10)". Numbers of lines are left out of the comparison. */
  | { kind: "crash"; error: string; place: string }
  /** `reason` with the words that stay, as signatureFor of engine/src/memory/learn.ts makes them. The bare word "review" would join everything. */
  | { kind: "refusal"; role: string; reason: string }
  /** `tracker` is its kind, "github". `place` is the number of the repository there and not its name, which can change. */
  | { kind: "issue"; tracker: string; place: string; number: number }

export type Report = {
  project: Id
  source: Source
  /** The source's own name for this one thing. The same source and key is the same report again: it counts up and its words are taken over. */
  key: string
  facts: Fact[]
  kind: Kind
  /** Left out: "product". */
  about?: About
  /** Null: nobody said how bad it is. */
  severity: Severity | null
  /** 200 letters are kept. */
  title: string
  /** 2,000 letters are kept. */
  text: string
  /** What it was seen in: a commit or a version. Null: nobody knows. */
  version: string | null
  by: Who
  /** It came to an address for other services, and nobody signed it. */
  unsigned?: true
  /** Files of the project that it is about, when the reporter knows them. */
  paths?: string[]
  /** It is about a hole in security. Then nothing of it goes to a place that strangers can read. Words that say so count as well. */
  hole?: boolean
  /** The name of a number that will show whether it got better. See Factory.measure. */
  measure?: string
  /** The number of the message that brought it. The same one again is not a second time. */
  delivery?: string
  /** When it was seen. Left out: now. */
  at?: Millis
  /** Whoever wrote it only changed the words. They are taken over, and nothing was seen once more. */
  rewritten?: boolean
  /** Only from the factory itself: why nothing begins with it by itself, although it is exact enough. For example that a person stopped that work. */
  held?: string
}

/** What became of a report. `new`: an improvement of its own. `known`: it belongs to one that was there. */
export type Taken =
  | { taken: true; is: "new" | "known"; number: number; report: number }
  /** `again`: this delivery was here before. `full`: it was only counted, because there are too many. */
  | { taken: false; is: "again" | "full"; number: number | null; why: string }

export type State = "new" | "ready" | "working" | "watching" | "better" | "declined" | "quiet" | "joined"

export type Improvement = {
  /** One row of numbers for the whole factory. */
  number: number
  project: Id
  title: string
  /** What is better for whom, in one sentence. "" until somebody wrote it. */
  sentence: string
  kind: Kind
  about: About
  severity: Severity
  state: State
  /** Why it is in this state, in words. It can quote others, in quotation marks. */
  reason: string
  /** How often it was seen, those that are joined into it included. */
  times: number
  /** So many of these came from outside. */
  timesOutside: number
  first: Millis
  last: Millis
  cameBack: number
  order: Order
  /** Whether it starts by itself when the owner has allowed that, and if not, why. */
  itself: { may: boolean; why: string }
  /** The one that it is part of. */
  into: number | null
  /** Those that are part of it. */
  parts: number[]
  /** The goal that is on it, or was the last one. */
  goal: Id | null
  proof: Proof | null
  /** Why nothing of it may leave the factory. Null: it may. */
  stays: string | null
  /** The issue that stands for it outside. */
  issue: Issue | null
  made: Millis
  changed: Millis
  /** Grows with every change of it, so that somebody who decides says what they have seen. A report that only counts up is no change. */
  version: number
}

export type Order = {
  /** Its place in its group, 1 is first. */
  place: number
  points: number
  /** A person put it first. That beats every point. */
  pinned: boolean
  /** The reason for its place: "Seen four times, and it came back once." */
  why: string
  parts: { points: number; says: string }[]
}

export type Issue = { tracker: string; place: string; number: number; url: string; /** It is closed there. Not said: it is open, as far as anybody here knows. */ closed?: boolean }

export type Proof = {
  /** goal: proven in the factory. said: a person says that it is repaired. lesson: the team was told to do something differently. */
  how: "goal" | "said" | "lesson"
  at: Millis
  /** What has the repair in it. Null: nobody knows. */
  revision: string | null
  /** Whether it is on the main branch of the repository, and not only on the branch of the factory. */
  onMain: boolean
  /** Who said that it is in use, where nobody can see that it is on the main branch. */
  usedBy: string | null
  points: { what: string; proven: boolean }[]
  watchUntil: Millis
  verdict: Verdict | null
  /** Before and now, when there is a number for it. */
  numbers: { what: string; unit: string; wants: "less" | "more"; before: Sample | null; after: Sample | null; also: string[] } | null
  /** What can be said of it: "Proven in the factory. Not measured in use." */
  says: string
}
/** The middle of so many cases. For a share it is between 0 and 1. */
export type Sample = { cases: number; value: number }
export type Verdict = "better" | "the same" | "worse" | "mixed" | "too early"

/** One improvement with everything that its page shows. */
export type Whole = Improvement & {
  reports: Said[]
  goals: Try[]
  events: Change[]
}
export type Said = {
  id: number
  /** The improvement that it belongs to, also while that is part of another one. */
  home: number
  source: Source
  kind: Kind
  severity: Severity
  /** Words of whoever reported. Always shown as theirs. */
  title: string
  text: string
  by: Who
  version: string | null
  first: Millis
  last: Millis
  times: number
}
export type Try = { goal: Id | null; itself: boolean; by: string; at: Millis; ended: Millis | null; state: "asked" | "open" | "proven" | "failed" | "canceled" | "refused" | "gone"; says: string }

/** Something happened to an improvement. They have growing numbers and are never changed, so whoever knows the last one it saw misses nothing. */
export type Change = {
  id: number
  project: Id
  number: number
  at: Millis
  what: "made" | "report" | "looked" | "edited" | "placed" | "joined" | "parted" | "started" | "not-started" | "failed" | "canceled" | "proven" | "back" | "better" | "declined" | "opened" | "quiet" | "linked" | "kept" | "noted"
  by: Who
  /** One sentence of the service. Words of others stand in quotation marks. */
  says: string
}

/**
 * All that may ever leave the factory about an improvement: cleaned of secrets, addresses, folders of this computer, money, models and names of
 * people. `ok: false`: nothing may, and `why` is for the page here, not for outside.
 */
export type PublicText =
  | {
      ok: true
      title: string
      sentence: string
      state: State
      /** The state in words: "Being repaired". */
      says: string
      /** What is proven, a line for each point. Empty: nothing yet. */
      proof: string[]
      /** What has the repair in it, for a link to the change. */
      revision: string | null
      /** Proven, and on the main branch or in use as a person says. Before this is true an issue is never closed as repaired. */
      mayClose: boolean
    }
  | { ok: false; why: string }

/** How improvements start in a project. Off until an owner says something else. */
export type Way = "off" | "ask" | "itself"
export type Settings = {
  way: Way
  by: string | null
  at: Millis | null
  /** Set when it was switched off because two repairs in a row did not help. */
  stopped: string | null
}
