// For tests: a change as the service gives it, with somebody who made it and somebody who reads it.

import type { Id } from "@protocol"
import { standIn } from "../calls/stand-in"
import { agent, anna, colleague, picture, task } from "../goal/samples"

export const list = (...items: unknown[]) => ({ items, next: null, mark: null })
export const theo = colleague("coder-1", "Theo")
export const noor = colleague("reviewer-1", "Noor")

export const diffOf = (path: string, lines: string, at = "@@ -1,3 +1,3 @@") => `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n${at}\n${lines}\n`
export const CODE = diffOf("src/move.ts", " const a = 1\n-const open = false\n+const open = true\n export { a }") + diffOf("src/page.tsx", " <p>\n-  Old\n+  New\n </p>")
export const TESTS = diffOf("test/move.test.ts", "+it works", "@@ -0,0 +1,1 @@")

export const change = (more: object = {}) => ({
  id: "T4", project: "shop", task: "T4", title: "People can move an appointment", state: "in_review", by: theo, judges: [], commit: null, url: null, seen: "s1", updated: 2_000,
  files: [{ path: "src/move.ts", added: 1, removed: 1, part: "code" }, { path: "src/page.tsx", added: 1, removed: 1, part: "code" }, { path: "test/move.test.ts", added: 1, removed: 0, part: "tests" }], ...more,
})
export const remark = (id: Id, more: object = {}) => ({ id, change: "T4", by: noor, at: 1_500, file: null, line: null, body: "A remark.", replyTo: null, settled: false, told: null, ...more })
export const attempt = (id: number, more: object = {}) => ({ id, project: "shop", task: "T4", step: "coder", agent: "coder-1", model: "m", program: "p", outcome: "accepted", reason: "", detail: "It can be moved now.", started: 1_000 + id, ended: 1_100 + id, cost: 0, tokens: 0, ...more })

export const READS = ["changes.get", "changes.list", "changes.diff", "comments.list", "tasks.get", "goals.get", "plans.get", "proof.list", "agents.list"]
export const WRITES = ["comments.add", "comments.settle", "goals.create", "chats.create"]

/** Lines in parts, as the service cuts them. */
export const diffs = (code: string, tests = "", part = 100_000) => ({ path }: { path: string }) => {
  const query = new URLSearchParams(path.split("?")[1])
  const text = query.get("part") === "tests" ? tests : code
  const from = Number(query.get("after") ?? 0)
  return { change: "T4", part: query.get("part") ?? "code", text: text.slice(from, from + part), files: [], next: from + part < text.length ? String(from + part) : null }
}

/** A factory with one change that can be read, and what else the test says. */
export function factoryWith(more: Record<string, unknown> = {}, can: readonly string[] = [...READS, ...WRITES], role = "owner") {
  return standIn({
    "/me": { kind: "person", person: { id: "anna", name: "Anna", role }, may: [...can], asks: [] },
    "/projects/shop": { id: "shop", name: "Garden shop", state: "running", holds: [], can: [...can] },
    "/projects/shop/changes/T4": change(),
    "/projects/shop/changes/T4/diff": diffs(CODE, TESTS),
    "/projects/shop/changes/T4/comments": list(),
    "/projects/shop/tasks/T4": { words: "", mark: "ev_1", task: task("T4"), spec: { title: "", goal: "Somebody who cannot come moves it.", fulfils: ["VAL-1"] }, attempts: [attempt(7)], handoffs: [], messages: [], findings: [], change: null },
    "/projects/shop/goals/G2": picture(),
    "/projects/shop/goals/G2/plan": { goal: "G2", state: "approved", tasks: [{ task: "T4", spec: { title: "", fulfils: ["VAL-1"] } }], seen: null },
    "/projects/shop/proof": list(),
    "/projects/shop/agents": list(agent("coder-1", { name: "Theo" }), agent("reviewer-1", { name: "Noor", role: "reviewer" })),
    ...more,
  })
}
export { agent, anna }
