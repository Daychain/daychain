import type { Attempt, Goal, Patch, Task, TaskSpec } from "../../src/contract"
import { parsePatch } from "../../src/git/patch"
import type { ChangeFacts } from "../../src/publish/walkthrough"

export const attempt = (id: number, role: Attempt["role"], more: Partial<Attempt> = {}): Attempt => ({
  id, goal: "G1", task: "T1", role, seat: `${role}-1`, pick: { harness: "h", model: `${role}-model`, effort: "low" },
  route: { pick: { harness: "h", model: "m", effort: "low" }, p: 1, n: 0, source: "only", why: "" },
  outcome: "accepted", reason: null, detail: "", started: id * 100, ended: id * 100 + 50, billing: "metered", cost: 0.25, shadow: null, tokens: { fresh: 1, cached: 1, output: 1 }, ...more,
})

const spec: TaskSpec = { title: "Add a cart", goal: "Shoppers can keep items.", accept: ["Items stay after a reload"], paths: ["src/**"], testPaths: ["test/**"], read: [], check: "test", fulfils: [], depends: [], kind: "feature", difficulty: 1, fixOf: null }
const goal: Goal = { id: "G1", title: "A shop", body: "", state: "running", reason: "", budgetUsd: 1, by: "person:ann", origin: null, created: 0 }

export const file = (path: string, lines = 1) => `diff --git a/${path} b/${path}\nnew file mode 100644\nindex 0000000..1111111\n--- /dev/null\n+++ b/${path}\n@@ -0,0 +1,${lines} @@\n${"+x\n".repeat(lines)}`

export function facts(id: string, head: string, parent: string, more: Partial<ChangeFacts> & { spec?: Partial<TaskSpec> } = {}): ChangeFacts {
  const { spec: changed, ...rest } = more
  const task: Task = { id, goal: "G1", spec: { ...spec, ...changed }, status: "in_review", stage: "merge", reason: "", held: null, position: 0, commit: head, updated: 0 }
  const code: Patch = parsePatch(file("src/cart.ts", 3))
  return {
    goal, task, head, parent, code, tests: parsePatch(file("test/cart.test.ts")), handoff: null, validation: [],
    attempts: [attempt(1, "tester"), attempt(2, "coder", { outcome: "refused", reason: "check" }), attempt(3, "coder"), attempt(4, "reviewer", { detail: "No defect found." })],
    gate: { attempt: 3, commit: head, check: "test", passed: true }, ...rest,
  }
}
