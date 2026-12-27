// Prints how fast the index is and how large briefs get on the repository this
// file is part of. Not a test: run it with `bun test/context/measure.ts`.

import { Database } from "bun:sqlite"
import { mkdtempSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import type { Role } from "../../src/contract"
import { buildBrief } from "../../src/context/brief"
import { matches } from "../../src/core/globs"
import { createIndex } from "../../src/context/index"
import { createGuard } from "../../src/memory/guard"
import { createSkills } from "../../src/memory/skills"
import { createMemory } from "../../src/memory/store"
import { assertion, contract, spec, work } from "./helpers"

const repo = fileURLToPath(new URL("../../..", import.meta.url))
const dir = mkdtempSync(join(tmpdir(), "daychain-measure-"))
const median = (values: number[]) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]!
async function timed<T>(times: number, run: (i: number) => T | Promise<T>): Promise<{ ms: number; last: T }> {
  const all: number[] = []
  let last!: T
  for (let i = 0; i < times; i++) {
    const from = performance.now()
    last = await run(i)
    all.push(performance.now() - from)
  }
  return { ms: Math.round(median(all) * 10) / 10, last }
}

try {
  const cold = await timed(5, i => createIndex(new Database(join(dir, `cold${i}.db`), { create: true })).build(repo, "HEAD"))
  const db = new Database(join(dir, "index.db"), { create: true })
  const index = createIndex(db)
  const before = await index.build(repo, "HEAD~1")
  const next = await timed(1, () => index.build(repo, "HEAD"))
  const warm = await timed(5, () => index.build(repo, "HEAD"))
  const { revision } = warm.last
  console.log(`Index of ${cold.last.files} files, ${Math.round(index.files(revision).reduce((sum, file) => sum + file.bytes, 0) / 1024)} KB, revision ${revision.slice(0, 12)}`)
  console.log(`  cold ${cold.ms} ms; next revision ${next.ms} ms, reading ${next.last.read} of ${next.last.files} (after ${before.files}); same revision again ${warm.ms} ms`)
  const queries = ["build a context window with a receipt", "schedule", "Window.render", "how are leases renewed when an agent holds a task", "src/autonomy.py", "relay message signature", "audit schema version"]
  const search = await timed(queries.length * 10, i => index.search(revision, queries[i % queries.length]!))
  console.log(`  search ${search.ms} ms (median of ${queries.length * 10}); database ${Math.round(statSync(join(dir, "index.db")).size / 1024)} KB`)

  const memory = await createMemory({ dir: join(dir, "memory"), db, guard: createGuard({ maxBytes: 16 * 1024, privateTerms: () => [] }), evidenceExists: () => true, now: Date.now })
  const skills = createSkills({ db, crew: null, now: Date.now })
  const project = { name: "Daychain", promises: ["README.md"], checks: { test: ["python3", "-m", "unittest", "discover", "-s", "tests"] } }
  const tasks: [Role, Parameters<typeof spec>[0]][] = [
    ["coder", { title: "Say which source was refused", goal: "When a source does not fit in the context window, the receipt names it.", paths: ["src/context.py", "src/project_context.py"], testPaths: ["tests/test_context.py"], read: ["docs/context.md"] }],
    ["coder", { title: "Give a lease back early", goal: "An agent that finishes gives its lease back at once, and the next wave can use it.", paths: ["src/wave*.py"], testPaths: ["tests/test_wave*.py"], read: ["docs/wave.md"] }],
    ["tester", { title: "Refuse an unknown autonomy level", goal: "A level that does not exist is refused with a clear message.", paths: ["src/autonomy.py"], testPaths: ["tests/test_autonomy*.py"], read: ["src/autonomy*.py", "docs/autonomy.md"] }],
    ["senior", { title: "Retry a relay message once", goal: "A message that the relay did not confirm is sent once more and never twice.", paths: ["src/buzz.py", "src/chat_*.py"], testPaths: ["tests/test_buzz.py"], read: ["docs/buzz.md"] }],
    ["coder", { title: "Show the audit version in reports", goal: "Every audit report says which schema version it follows.", paths: ["src/audit*.py"], testPaths: ["tests/test_audit*.py"], read: ["docs/audit.md"] }],
  ]
  console.log("\nBriefs, system text included, against pasting the same files in full")
  for (const [role, changes] of tasks) {
    const task = spec({ fulfils: ["VAL-1"], ...changes })
    const { ms, last } = await timed(5, () => buildBrief({ index, memory, skills, project }, role, work(revision, { task: { id: "T1", spec: task }, contract: contract([assertion({ id: "VAL-1" })]) })))
    if (!last.ok) throw new Error(last.reason)
    const files = index.files(revision).filter(file => file.readable && matches(file.path, ["AGENTS.md", ...task.paths, ...task.testPaths, ...task.read]))
    const full = files.reduce((sum, file) => sum + file.bytes, 0)
    const kb = (bytes: number) => (bytes / 1024).toFixed(1)
    console.log(`  ${role}, ${task.title}: ${kb(last.brief.receipt.bytes)} KB against ${kb(full)} KB for ${files.length} files; ${last.brief.receipt.included.length} parts in, ${last.brief.receipt.offered.length} offered; ${ms} ms`)
  }
} finally {
  rmSync(dir, { recursive: true, force: true })
}
