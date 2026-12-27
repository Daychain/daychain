import { describe, expect, test } from "bun:test"
import type { Check, Pull, Review } from "../../src/publish/forge"
import { decideMerge, QUIET, type MergePolicy, type MergeState } from "../../src/publish/policy"

const HEAD = "a".repeat(40)
const OLD = "b".repeat(40)
const pull: Pull = { number: 1, url: "", state: "open", draft: false, head: HEAD, branch: "daychain/T1", base: "main", mergeable: true, mergeCommit: null }
const check = (name: string, state: Check["state"]): Check => ({ name, state, url: "", detail: "", at: 0 })
const review = (author: string, verdict: Review["verdict"], more: Partial<Review> = {}): Review => ({ id: author, author, trust: "trusted", head: HEAD, verdict, body: "", url: "", at: 1, ...more })
const green: MergeState = { pull, head: HEAD, gatePassed: true, base: "main", checks: [check("ci", "passing")], reviews: [], threads: [], approvals: [], self: "factory", since: 0, now: QUIET }
const auto: MergePolicy = { level: "auto", deploys: false, requiredChecks: ["ci"] }
const person: MergeState["approvals"] = [{ by: "person:ann", head: HEAD }]
const thread = { id: "t", path: "a", line: 1, comments: [] }

test("everything green merges at the highest level", () => expect(decideMerge(auto, green)).toEqual({ merge: true, ready: true, why: "Everything is green.", needs: null }))

describe("one thing missing holds the merge, whatever a person approved", () => {
  test.each([
    ["merged already", { pull: { ...pull, state: "merged" } }, "not open"],
    ["another head", { pull: { ...pull, head: OLD } }, "did not check"],
    ["another base", { pull: { ...pull, base: "daychain/T0" } }, "daychain/T0"],
    ["no gate", { gatePassed: false }, "gate has not passed"],
    ["a failed check", { checks: [check("ci", "passing"), check("lint", "failing")] }, "Failed: lint"],
    ["a running check", { checks: [check("ci", "passing"), check("lint", "pending")] }, "Waiting for checks"],
    ["a required check that is absent", { checks: [check("lint", "passing")] }, "required check: ci"],
    ["checks that may still appear", { now: QUIET - 1 }, "Waiting for checks"],
    ["changes requested", { reviews: [review("ann", "changes")] }, "ann asked for changes"],
    ["changes requested, then only a comment", { reviews: [review("ann", "changes"), review("ann", "comment", { at: 2 })] }, "ann asked for changes"],
    ["an open thread", { threads: [{ ...thread, resolved: false }] }, "still open"],
    ["a conflict", { pull: { ...pull, mergeable: false } }, "conflicts"],
    ["not known to be mergeable", { pull: { ...pull, mergeable: null } }, "still working out"],
  ] as [string, Partial<MergeState>, string][])("%s", (_, change, why) => {
    for (const policy of [auto, { ...auto, level: "approval" }, { ...auto, deploys: true }] as MergePolicy[]) {
      const decision = decideMerge(policy, { ...green, approvals: person, ...change })
      expect(decision.merge).toBe(false)
      expect(decision.needs).toBeNull()
      expect(decision.why).toContain(why)
    }
  })
  test("what is settled no longer holds it", () => {
    const reviews = [review("ann", "changes"), review("ann", "approved", { at: 2 }), review("eve", "changes", { trust: "outside" })]
    expect(decideMerge(auto, { ...green, reviews, threads: [{ ...thread, resolved: true }] }).merge).toBe(true)
  })
})

describe("who has to agree", () => {
  const cases: [MergePolicy["level"], boolean, "nobody" | "person" | "forge", boolean][] = [
    ["draft", false, "nobody", false], ["draft", false, "person", false], ["draft", false, "forge", false], ["draft", true, "person", false],
    ["approval", false, "nobody", false], ["approval", false, "person", true], ["approval", false, "forge", true], ["approval", true, "forge", false], ["approval", true, "person", true],
    ["auto", false, "nobody", true], ["auto", true, "nobody", false], ["auto", true, "forge", false], ["auto", true, "person", true],
  ]
  test.each(cases)("level %s, deploys %p, approved by %s: merge %p", (level, deploys, by, merge) => {
    const state = { ...green, approvals: by === "person" ? person : [], reviews: by === "forge" ? [review("ann", "approved")] : [] }
    expect(decideMerge({ ...auto, level, deploys }, state).merge).toBe(merge)
  })
  test("an approval counts only from a person, for this commit, and not from the factory itself", () => {
    const policy: MergePolicy = { ...auto, level: "approval" }
    for (const approvals of [[{ by: "agent:signer-1", head: HEAD }], [{ by: "system", head: HEAD }], [{ by: "person:ann", head: OLD }]] as MergeState["approvals"][]) expect(decideMerge(policy, { ...green, approvals })).toMatchObject({ merge: false, needs: "release" })
    for (const change of [{ author: "factory" }, { head: OLD }, { trust: "outside" }, { trust: "bot" }] as Partial<Review>[]) expect(decideMerge(policy, { ...green, reviews: [review("ann", "approved", change)] }).merge).toBe(false)
  })
  test("not saying whether merging deploys counts as deploying", () => {
    expect(decideMerge({ ...auto, deploys: undefined as unknown as boolean }, green)).toMatchObject({ merge: false, needs: "release" })
  })
})
