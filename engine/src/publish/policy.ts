// When a pull request may be merged. One pure function, so the rule can be read
// and tested on its own and no prompt or forge text can talk around it.

import type { Principal, DecisionClass, Millis } from "../contract"
import { isPerson } from "../core/rules"
import { OWN_CHECK, type Check, type Pull, type Review, type ReviewThread } from "./forge"

export type MergePolicy = {
  /**
   * - `draft`: the factory opens drafts and never merges.
   * - `approval`: merges when everything is green and a person approved this exact commit.
   * - `auto`: merges when everything is green.
   */
  level: "draft" | "approval" | "auto"
  /** True when merging into the base branch releases or deploys anything. Every merge then needs a person, at every level. */
  deploys: boolean
  /** Checks that must be there and pass. All other checks must not fail or still be running. */
  requiredChecks: string[]
}

/** Recorded by the engine when a person approves a merge. */
export type Approval = { by: Principal; head: string }

export type MergeState = {
  pull: Pull
  /** The commit the engine published, and whether its own gate passed on it. */
  head: string
  gatePassed: boolean
  /** The branch work is finally merged into. */
  base: string
  checks: Check[]
  reviews: Review[]
  threads: ReviewThread[]
  approvals: Approval[]
  /** Account the factory works under. It cannot approve its own work. */
  self: string
  /** Since when this commit has been there to be checked. */
  since: Millis
  now: Millis
}

export type MergeDecision = { merge: boolean; /** Take it out of draft: only a person or nothing at all is missing. */ ready: boolean; why: string; needs: DecisionClass | null }

/** Checks take a moment to appear after a push. Before that, "no checks" does not mean "all green". */
export const QUIET = 2 * 60_000

export function decideMerge(policy: MergePolicy, s: MergeState): MergeDecision {
  const wait = (why: string, ready = false, needs: DecisionClass | null = null): MergeDecision => ({ merge: false, ready, why, needs })
  if (s.pull.state !== "open") return wait("The pull request is not open.")
  if (s.pull.head !== s.head) return wait("The pull request has commits that the engine did not check.")
  if (s.pull.base !== s.base) return wait(`It builds on ${s.pull.base}, which has to be merged first.`)
  if (!s.gatePassed) return wait("The gate has not passed on this commit.")
  const checks = s.checks.filter((check) => !check.name.startsWith(OWN_CHECK))
  const failing = checks.filter((check) => check.state === "failing")
  if (failing.length) return wait(`Failed: ${failing.map((check) => check.name).join(", ")}.`)
  const missing = policy.requiredChecks.filter((name) => !s.checks.some((check) => check.name === name))
  if (missing.length) return wait(`Waiting for a required check: ${missing.join(", ")}.`)
  if (checks.some((check) => check.state === "pending") || s.now - s.since < QUIET) return wait("Waiting for checks to finish.")

  // The latest verdict of each person counts. A plain comment does not take one back.
  const verdicts = new Map<string, Review>()
  for (const review of [...s.reviews].sort((a, b) => a.at - b.at)) if (review.trust === "trusted" && review.verdict !== "comment") verdicts.set(review.author, review)
  const against = [...verdicts.values()].filter((review) => review.verdict === "changes")
  if (against.length) return wait(`${against.map((review) => review.author).join(", ")} asked for changes.`)
  if (s.threads.some((thread) => !thread.resolved)) return wait("A review comment is still open.")
  if (s.pull.mergeable === false) return wait("It conflicts with newer work.")

  const person = s.approvals.some((approval) => isPerson(approval.by) && approval.head === s.head)
  const onForge = [...verdicts.values()].some((review) => review.verdict === "approved" && review.head === s.head && review.author !== s.self)
  if (policy.level === "draft") return wait("Everything is green. A person merges it.")
  // Anything but a clear "no" counts as deploying. Approving code on the forge is not approving a release.
  if (policy.deploys !== false && !person) return wait("Merging releases this change, so a person has to approve it.", true, "release")
  if (policy.level === "approval" && !person && !onForge) return wait("Everything is green. A person has to approve this commit.", true, "release")
  if (s.pull.mergeable === null) return wait("The forge is still working out whether it can be merged.", true)
  return { merge: true, ready: true, why: "Everything is green.", needs: null }
}
