import { describe, expect, test } from "bun:test"
import type { Attempt, ModelPick, Profile, Role } from "../src/contract"
import { alike, authorsOf, choiceFaults, judgeable, judgedItself, leavesJudge, pickName, plannersWith } from "../src/judges"

const pick = (model: string, over: Partial<ModelPick> = {}): ModelPick => ({ harness: "h", model, effort: "", ...over })
/** Roles as "coder: a b". What is left out gets `rest`. */
function profile(rest: string, roles: Partial<Record<Role, string>> = {}, over: { judges?: Profile["judges"]; sensitive?: boolean } = {}): Profile {
  const all = ["planner", "tester", "coder", "reviewer", "signer", "user_tester", "rescuer", "explorer", "orchestrator"] as Role[]
  const list = (names: string): ModelPick[] => names.split(" ").filter(Boolean).map(name => pick(name))
  return { roles: { senior: [], ...Object.fromEntries(all.map(role => [role, list(rest)])), ...Object.fromEntries(Object.entries(roles).map(([role, names]) => [role, list(names)])) }, judges: over.judges ?? "other-model", paths: { sensitive: over.sensitive ? ["src/pay/**"] : [], locked: [], shared: [], promises: [] } } as unknown as Profile
}
const names = (picks: ModelPick[]): string => picks.map(pickName).join(" ")

test("two picks are the same model whatever provider or effort they name", () => {
  expect(alike(pick("vendor/big-4", { provider: "a" }), pick("big-4", { provider: "b", effort: "high" }))).toBe(true)
  expect(alike(pick("big-4"), pick("big-5"))).toBe(false)
  // Which one a program takes by itself is not known, so it may be any of its own, and none of another program's.
  expect(alike(pick(""), pick("big-5"))).toBe(true)
  expect(alike(pick(""), pick("", { harness: "other" }))).toBe(false)
  expect(alike(pick("", { provider: "a" }), pick("", { provider: "b" }))).toBe(false)
})

describe("a choice of models", () => {
  test("with an answer for everything has no faults", () => {
    for (const good of [profile("a b"), profile("a", { reviewer: "b" }), profile("a", { reviewer: "b", signer: "c" }, { sensitive: true }), profile("a b", {}, { sensitive: true }), profile("a", {}, { judges: "same-model", sensitive: true }), profile("a", { reviewer: "a b" })]) expect(choiceFaults(good)).toEqual([])
  })

  test("without one is told once, in words that say what to do", () => {
    expect(choiceFaults(profile("a", {}, { sensitive: true }))).toEqual(['roles.reviewer: a would have to judge its own work, and here a model may not do that. Name a reviewer that neither plans nor writes tests or code, or set judges to "same-model": then it judges in a session of its own, and the record says so.'])
    expect(choiceFaults(profile("a", { reviewer: "b", signer: "a" }, { sensitive: true }))).toEqual([expect.stringContaining("roles.signer: a would have to sign off its own work on sensitive paths")])
    // The tests would come from one of them and the code from the other, so neither may judge both.
    expect(choiceFaults(profile("a", { coder: "b", reviewer: "a b" }))).toHaveLength(1)
    // Who plans may review the code, but not the plan.
    expect(choiceFaults(profile("a", { planner: "b", reviewer: "b" }))).toHaveLength(1)
  })

  test("that names a program which can never run it says that, whatever may judge", () => {
    const never = (one: ModelPick): string | null => (one.model === "b" ? "h cannot use b." : null)
    expect(choiceFaults(profile("a", { reviewer: "b" }, { judges: "same-model" }), never)).toEqual(["roles.reviewer: h cannot use b."])
    expect(choiceFaults(profile("a", { reviewer: "b c" }), never)).toEqual([])
    expect(choiceFaults(profile("a", { reviewer: "b a" }), never)).toEqual([expect.stringContaining("a would have to judge its own work")])
    // Nothing sensitive is named, so nobody has to sign.
    expect(choiceFaults(profile("a", { reviewer: "c", signer: "b" }), never)).toEqual([])
  })
})

test("a model whose work nobody could judge makes nothing, and the others stay in order", () => {
  const { roles } = { roles: judgeable(profile("weak", { planner: "weak strong", coder: "weak middle strong", senior: "strong", reviewer: "strong" })) }
  expect([names(roles.planner), names(roles.coder), names(roles.senior), names(roles.reviewer)]).toEqual(["weak", "weak middle", "", "strong"])
  const same = profile("one", { senior: "one" }, { judges: "same-model" })
  expect(judgeable(same)).toBe(same.roles)
  expect(names(judgeable(profile("a b")).coder)).toBe("a b")
})

test("the next maker leaves somebody who did none of the work", () => {
  const two = profile("a b"), signs = profile("a b c", { signer: "c" })
  expect([leavesJudge(two, "coder", pick("a"), [pick("a")], false), leavesJudge(two, "coder", pick("b"), [pick("a")], false)]).toEqual([true, false])
  expect(leavesJudge(two, "tester", pick("b"), [], false)).toBe(true)
  expect([leavesJudge(signs, "coder", pick("c"), [], false), leavesJudge(signs, "coder", pick("c"), [], true)]).toEqual([true, false])
  expect(leavesJudge(profile("a", {}, { judges: "same-model" }), "coder", pick("a"), [pick("a")], true)).toBe(true)
})

test("a stronger planner joins only while somebody is left who can check", () => {
  expect(names(plannersWith(profile("x", { planner: "a b c", reviewer: "b" }), pick("a")))).toBe("a c")
  expect(names(plannersWith(profile("x", { planner: "a b c", reviewer: "b" }, { judges: "same-model" }), pick("b")))).toBe("b c")
})

describe("the record of a task", () => {
  const attempt = (id: number, role: Role, model: string, outcome: Attempt["outcome"] = "accepted"): Attempt => ({ id, role, outcome, pick: pick(model) }) as Attempt

  test("counts whoever wrote a part of it, also when it was refused, and nobody whose session broke", () => {
    expect(names(authorsOf([attempt(1, "tester", "a"), attempt(2, "coder", "b", "refused"), attempt(3, "coder", "c", "infra"), attempt(4, "senior", "d", "stopped"), attempt(5, "reviewer", "e")]))).toBe("a b")
  })

  test("says when the last judges were among them", () => {
    const made = [attempt(1, "tester", "a"), attempt(2, "coder", "b")]
    expect(judgedItself([...made, attempt(3, "reviewer", "c"), attempt(4, "signer", "d")])).toBeNull()
    expect(judgedItself([...made, attempt(3, "reviewer", "a"), attempt(4, "signer", "d")])).toBe("a, which also did the work, in a session of its own")
    expect(judgedItself([...made, attempt(3, "reviewer", "a"), attempt(4, "signer", "vendor/b")])).toStartWith("a, vendor/b, which")
    // Only the judgement about the change that was merged counts.
    expect(judgedItself([...made, attempt(3, "reviewer", "a"), attempt(4, "coder", "b"), attempt(5, "reviewer", "c")])).toBeNull()
  })
})
