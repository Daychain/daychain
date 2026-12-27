// The seam. What the window of github.ts needs from any place where issues are kept. GitHub is behind it in github-hub.ts; Linear, GitLab or
// Jira would be one more file that makes a Tracker, and nothing else would change. Types and one error, nothing that runs.
//
// The rules stay on our side of the seam: which switch is on, what may go out, how much in an hour, what happens after a lost answer. A tracker
// only reads, writes one thing at a time, and says honestly what came of it.

import type { Millis } from "../protocol"

/** The one place that is connected: a repository on GitHub, a team in Linear. */
export type Place = {
  /** Stays when it gets another name, and differs when something else takes its name. This is what a connection is bound to. */
  id: string
  /** As people write it: "garden/shop". */
  name: string
  /** Whose it is. Another owner means that it moved. */
  owner: string
  url: string
  /** Whether strangers can read it. Anything but a clear no counts as yes. */
  public: boolean
  /** Nothing can be changed there any more. */
  archived: boolean
  /** Whether it takes issues at all. */
  issues: boolean
  /** What the key opens beyond this place, in words for a person. Empty: nothing that the tracker tells of. */
  tooMuch: string[]
}

export type TrackerIssue = {
  number: number
  title: string
  text: string
  url: string
  open: boolean
  /** Why it was closed: it is done, or nobody wants it any more. Null: it is open, or the tracker does not say. */
  reason: "done" | "dropped" | null
  /** What it seems to be, by its label or type. Null: it does not say. */
  kind: "fault" | "wish" | null
  /** Whoever wrote it. Its role there is no right here: words from a tracker are always words from outside. */
  by: { name: string; program: boolean }
  /** Nobody may write under it. */
  locked: boolean
  created: Millis
  changed: Millis
}

/** Where an issue is that is not here any more. */
export type Gone = { gone: "moved" | "deleted" | "hidden" }
export type Remark = { id: string; text: string; url: string }

/** What a message from the tracker means. It is only ever a nudge to look: nothing in it is believed or kept. */
export type Nudge =
  | { is: "refused"; why: string }
  | { is: "ignored"; delivery: string; why: string }
  /** `place`: something about the place itself changed. `issue`: this one did. */
  | { is: "look"; delivery: string; place: boolean; issue: number | null }

export interface Tracker {
  /** "github". Goes into the records. */
  readonly kind: string
  /** The host that requests go to, for the record of what left this computer. */
  readonly host: string
  place(): Promise<Place>
  /** The account that our own texts stand under, and whether it is that of a person and not of a program. */
  self(): Promise<{ name: string; person: boolean }>
  /** Tries to read issues, so that a key with too few rights is found before anything is switched on. */
  mayRead(): Promise<void>
  /**
   * Issues that changed since the cursor, one part at a time. An empty cursor begins with every open one: first some parts with the newest change first,
   * because there may be more than find room, and then all of them. The same issue can come twice and none is left out, except what is too large to be
   * read: `over` says so. Store the new cursor only together with what came.
   */
  changed(cursor: string): Promise<{ issues: TrackerIssue[]; cursor: string; more: boolean; over?: string }>
  /** A cursor that begins anew, and only with what changed since then. Null: with every open one. */
  begin(since: Millis | null): string
  issue(number: number): Promise<TrackerIssue | Gone>
  /** Who last opened or closed it. Null when nobody did since it was written, or when that cannot be found out. */
  turn(issue: TrackerIssue): Promise<{ open: boolean; at: Millis; by: string; program: boolean } | null>
  /** Null: it was removed. */
  remark(id: string): Promise<Remark | null>
  /** Our own remark with this mark in it, for after a lost answer. `since`: not older than this. */
  findRemark(issue: number, mark: string, since: Millis): Promise<Remark | null>
  addRemark(issue: number, text: string): Promise<Remark>
  changeRemark(id: string, text: string): Promise<Remark>
  /** Our own issue with this mark in it, for after a lost answer. `since`: not older than this. */
  findIssue(mark: string, since: Millis): Promise<TrackerIssue | null>
  addIssue(title: string, text: string): Promise<TrackerIssue>
  setOpen(issue: number, open: boolean): Promise<TrackerIssue>
}

/** What is needed to open a Tracker. */
export type Opening = {
  /** The place as `placeIn` gave it. */
  place: string
  key: () => Promise<string>
  /**
   * The way out that puts the key in by itself: the vault's door. With it `key` gives nothing that is worth anything, and the value of the key is never in
   * this process's hands. It throws what the vault said when it lets nothing out: `why` and `says`.
   */
  send?: (request: Request) => Promise<Response>
  now: () => Millis
  /** Called for each request, for the record of what left this computer. */
  left?: (bytes: number) => void
}
/** One entry for each tracker in TRACKERS of github.ts. All but `open` works without a key and without a connection. */
export type TrackerKind = {
  /** As people say it: "GitHub". */
  name: string
  open(o: Opening): Tracker
  /** The place in what a person wrote or copied from the browser. Null: it is none. */
  placeIn(said: string): string | null
  /** Where a change can be looked at that is on the main branch there. Null: nowhere. */
  changeUrl(place: { url: string }, revision: string): string | null
  /** A message that the tracker sent. */
  nudge(o: { headers: Headers; body: Uint8Array; secrets: string[]; place: string }): Nudge
}

/**
 * Why something did not work. The same words as in engine/src/publish/forge.ts, whose errors have this form already, so that they pass through
 * as they are. `lost`: a change without an answer; it may have happened.
 */
export type TrackerProblem = "auth" | "missing" | "refused" | "moved" | "rate" | "unreachable" | "lost" | "invalid"
export type TrackerError = Error & { problem: TrackerProblem; retryAt: Millis | null; status?: number | null; to?: string | null }

const PROBLEMS = new Set<string>(["auth", "missing", "refused", "moved", "rate", "unreachable", "lost", "invalid"])
/** By its form and not by its class: another tracker brings errors of its own. */
export const troubleIn = (error: unknown): TrackerError | null => (error instanceof Error && PROBLEMS.has((error as Partial<TrackerError>).problem as string) ? (error as TrackerError) : null)
export const trouble = (problem: TrackerProblem, message: string, more: { retryAt?: Millis | null; status?: number | null } = {}): TrackerError =>
  Object.assign(new Error(message), { problem, retryAt: more.retryAt ?? null, status: more.status ?? null, to: null })
