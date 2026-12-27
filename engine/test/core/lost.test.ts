// A factory may take a test away that was there before. Somebody else than its
// maker looks at that where there is one, and the owner reads of it at the end.

import { expect, test } from "bun:test"
import type { Profile } from "../../src/contract"
import { parsePatch } from "../../src/git/patch"
import { profileOf, validation, world, type World } from "./helpers"

const OLD = "test/old.test.ts", GONE = `${OLD} is deleted, with "an old promise"`
const without = parsePatch(`diff --git a/${OLD} b/${OLD}\ndeleted file mode 100644\nindex 111111..000000\n--- a/${OLD}\n+++ /dev/null\n@@ -1,1 +0,0 @@\n-test("an old promise", () => expect(1).toBe(2))\n`)
/** The makers all use one model, so only another one may sign. */
const plain = profileOf(), withSigner: Profile = { ...plain, roles: { ...plain.roles, signer: [{ harness: "h", model: "judge", effort: "low" }] } }

/** A goal of one task whose tester takes the old test away. It passed its review. */
async function reviewed(profile: Profile): Promise<{ w: World; goal: string; task: string; row: () => string[] }> {
  const w = world({ profile }), { goal, tasks: [task] } = await w.running([{ testPaths: [OLD] }])
  w.step(task!, { kind: "ok", patch: without, base: "c0" })
  w.until(task!, "review")
  w.step(task!)
  return { w, goal, task: task!, row: () => [w.store.task(task!)!.stage, w.store.task(task!)!.reason] }
}
const recorded = (w: World) => w.store.decisions(0).filter(decision => decision.summary.includes("tests that were there")).map(({ class: kind, by, why }) => [kind, by, why])
const END = "All 1 agreed behaviours are confirmed. Tests that were there before were taken away or check less: "

test("the signer looks at a change that takes a test away, and the owner reads of it at the end", async () => {
  const { w, goal, task, row } = await reviewed(withSigner)
  expect(row()).toEqual(["sign", `Waiting for the signer, because a test that was there is taken away or checks less: ${GONE}.`])
  w.step(task, { kind: "ok", note: "It could never pass." })
  expect(row()[0]).toBe("merge")
  w.step(task)
  expect(recorded(w)).toEqual([["engineering", "agent:signer-1", `${GONE}. The signer agreed: It could never pass.`]])
  w.goalStep(goal, "validate", { kind: "ok", run: validation({ "VAL-1": "pass" }) })
  expect(w.store.goal(goal)!.reason).toBe(`${END}${GONE} (${task}).`)
})

test("a signer that wants the test back sends it to whoever writes tests", async () => {
  const { w, task, row } = await reviewed(withSigner)
  w.step(task, { kind: "refused", reason: "sign", detail: "The promise still holds, only its test is old.", maker: "tests" })
  expect(row()[0]).toBe("tests")
})

test("with nobody else who could look, the work goes on and the record says so", async () => {
  const { w, goal, task, row } = await reviewed(plain)
  expect(row()[0]).toBe("merge")
  w.step(task)
  expect(recorded(w)).toEqual([["engineering", "system", `${GONE}. Only its reviewer looked at that, because no other model may sign here.`]])
  w.goalStep(goal, "validate", { kind: "ok", run: validation({ "VAL-1": "fail" }) })
  for (let n = 0; n < 12 && w.store.goal(goal)!.state !== "done_with_exceptions"; n++) {
    for (const other of w.store.tasks(goal).filter(item => item.status !== "done" && item.status !== "canceled" && !item.parked)) w.until(other.id, "merged")
    if (w.store.goal(goal)!.state === "validating") w.goalStep(goal, "validate", { kind: "ok", run: validation({ "VAL-1": "fail" }) })
  }
  expect(w.store.goal(goal)!.reason).toContain(GONE)
})

test("a signer who drops out does not hold up what is not sensitive", async () => {
  const { w, task, row } = await reviewed(withSigner)
  w.step(task, { kind: "refused", reason: "blocked", detail: "Every model that may sign also worked on this task (judge).", final: true })
  expect(row()[0]).toBe("merge")
  w.step(task)
  expect(recorded(w)).toEqual([["engineering", "system", `${GONE}. Only its reviewer looked at that, because no other model may sign here.`]])
})
