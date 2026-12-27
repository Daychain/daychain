// What the engine needs from a place that hosts code. Everything that comes
// back was typed by someone on the internet: it is data and carries no authority.

import type { Millis } from "../contract"

export type Identity = { login: string; kind: "person" | "bot" }

export type RepositoryFacts = {
  /** Stays the same when a repository is renamed, and differs when another one takes its name. */
  id: string
  private: boolean
  archived: boolean
  defaultBranch: string
  canPush: boolean
}

export type Pull = {
  number: number
  url: string
  state: "open" | "closed" | "merged"
  draft: boolean
  head: string
  branch: string
  base: string
  /** Null while the forge is still working it out. */
  mergeable: boolean | null
  mergeCommit: string | null
}

export type CheckState = "pending" | "passing" | "failing"
export type Check = { name: string; state: CheckState; url: string; detail: string; at: Millis }

/** How much a post may do. Only trusted people can cause work. */
export type Trust = "trusted" | "outside" | "bot"

export type Review = { id: string; author: string; trust: Trust; head: string; verdict: "approved" | "changes" | "comment"; body: string; url: string; at: Millis }
export type ReviewThread = { id: string; resolved: boolean; path: string; line: number | null; comments: { id: string; author: string; body: string }[] }
export type Comment = { id: string; author: string; body: string; at: Millis }

/** One thing that happened on a pull request. The same one can arrive twice: `key` says so. */
export type ForgeSignal = {
  key: string
  kind: "comment" | "review" | "review_comment" | "check" | "conflict" | "merged" | "closed"
  pull: number
  branch: string
  /** The commit it is about, or null when it is about the pull request as a whole. */
  head: string | null
  author: string
  trust: Trust
  /** True for posts the factory made itself. */
  own: boolean
  /** File and line, or the name of the check. */
  where: string
  /** Only for checks. */
  state: CheckState | null
  body: string
  url: string
  at: Millis
}

export type PushTarget = { url: string; /** One HTTP header with the credential. Never logged. */ header: string | null }

export interface Forge {
  readonly kind: string
  whoami(): Promise<Identity>
  repository(): Promise<RepositoryFacts>
  /** Address and short-lived credential for one push. */
  pushTarget(): Promise<PushTarget>
  /** The open pull request for a branch, else the latest one, else null. Refuses to choose between two open ones. */
  findPull(branch: string): Promise<Pull | null>
  pull(number: number): Promise<Pull>
  openPull(o: { branch: string; base: string; title: string; body: string }): Promise<Pull>
  updatePull(number: number, o: { title?: string; body?: string; base?: string; state?: "open" | "closed" }): Promise<Pull>
  /** Turns a draft into a pull request that can be merged. */
  markReady(number: number): Promise<void>
  setStatus(commit: string, o: { context: string; state: CheckState; description: string; url: string }): Promise<void>
  checks(commit: string): Promise<Check[]>
  comment(number: number, body: string): Promise<{ id: string }>
  comments(number: number): Promise<Comment[]>
  reviews(number: number): Promise<Review[]>
  threads(number: number): Promise<ReviewThread[]>
  /** Merges only when the pull request still points at `expectedHead`. */
  merge(number: number, o: { expectedHead: string; title: string }): Promise<{ commit: string }>
  /**
   * What happened since the cursor on branches that start with `prefix`. An
   * empty cursor starts now. Delivers at least once; store the new cursor only
   * after the signals are stored.
   */
  poll(cursor: string, prefix: string): Promise<{ signals: ForgeSignal[]; cursor: string }>
}

/**
 * Why a request did not work.
 * - `auth`: the credential is refused or lacks a permission
 * - `missing`: it does not exist, or the credential may not see it
 * - `refused`: the forge understood and said no
 * - `moved`: the pull request no longer points at the expected commit
 * - `rate`: too many requests, try again at `retryAt`
 * - `unreachable`: no answer to a question. Safe to ask again.
 * - `lost`: no answer to a change. It may have happened, so look before trying again.
 * - `invalid`: the answer makes no sense
 */
export type ForgeProblem = "auth" | "missing" | "refused" | "moved" | "rate" | "unreachable" | "lost" | "invalid"

export class ForgeError extends Error {
  /** `status`: what the forge answered. `to`: where it says that the thing is now, only when that is at the same address. */
  constructor(readonly problem: ForgeProblem, message: string, readonly retryAt: Millis | null = null, readonly status: number | null = null, readonly to: string | null = null) {
    super(message)
  }
}

/**
 * First line of everything the factory posts. When it works under a person's
 * own account this tells its posts apart from what that person writes.
 */
export const MARK = "<!-- daychain -->"
/** Prefix of the factory's own status checks. */
export const OWN_CHECK = "daychain/"
/** Every branch the factory pushes starts with this. */
export const BRANCHES = "daychain/"
