// Throwaway repositories and records for the tests of context and memory.

import { Database } from "bun:sqlite"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import type { Assertion, Attempt, Contract, Crew, Grant, Handoff, Patch, Role, Seat, SeatSkill, TaskSpec } from "../../src/contract"
import type { Work } from "../../src/context/access"
import { createIndex } from "../../src/context/index"
import { ROLES } from "../../src/core/rules"
import { createGuard } from "../../src/memory/guard"
import { createSkills } from "../../src/memory/skills"
import { createMemory, type MemoryOptions } from "../../src/memory/store"

/** What an approved factory tells each role. Skills are given to the roles that `skills` names. */
export function crewOf(o: { skills?: { skill: Partial<SeatSkill> & { name: string }; to: Role[] }[]; says?: Partial<Record<Role, string>>; manner?: string } = {}): Crew {
  const seat = (role: Role): Seat => ({
    worker: `our-${role}`, instructions: o.says?.[role] ?? `OUR WORDS FOR THE ${role.toUpperCase()}.`,
    skills: (o.skills ?? []).filter(item => item.to.includes(role)).map(({ skill }) => ({ description: `When to use ${skill.name}.`, body: "Do it well.", files: [], ...skill })),
  })
  return { seats: Object.fromEntries(ROLES.map(role => [role, seat(role)])) as Crew["seats"], manner: o.manner ?? "" }
}
/** The roles that a skill for nobody in particular is given to. */
export const EVERYBODY: Role[] = ROLES.filter(role => role !== "user_tester")
export const START = Date.parse("2026-01-10T09:00:00.000Z")
export const DAY = 86_400_000

const made: string[] = []
export function folder(): string {
  const dir = mkdtempSync(join(tmpdir(), "daychain-test-"))
  made.push(dir)
  return dir
}
/** Call from `afterAll`. */
export const cleanUp = () => made.splice(0).forEach(dir => rmSync(dir, { recursive: true, force: true }))

export function run(dir: string, ...args: string[]): string {
  const result = Bun.spawnSync(["git", "-C", dir, "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgSign=false", "-c", "core.hooksPath=/dev/null", ...args], {
    env: { PATH: process.env.PATH!, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" },
  })
  if (result.exitCode !== 0) throw new Error(result.stderr.toString())
  return result.stdout.toString()
}

export function put(dir: string, files: Record<string, string | Uint8Array | null>) {
  for (const [path, content] of Object.entries(files)) {
    if (content === null) rmSync(join(dir, path))
    else {
      mkdirSync(dirname(join(dir, path)), { recursive: true })
      writeFileSync(join(dir, path), content)
    }
  }
}

export function repository(files: Record<string, string | Uint8Array>) {
  const dir = folder()
  run(dir, "init", "-q", "-b", "main")
  const commit = (changes: Record<string, string | Uint8Array | null>) => {
    put(dir, changes)
    run(dir, "add", "-A", "-f")
    run(dir, "commit", "-q", "-m", "change")
    return run(dir, "rev-parse", "HEAD").trim()
  }
  return { dir, first: commit(files), commit }
}

export async function memory(options: Partial<MemoryOptions> = {}) {
  const clock = { at: START }
  const dir = options.dir ?? folder()
  const make = (db = new Database(":memory:")) =>
    createMemory({ dir, db, guard: createGuard({ maxBytes: 16 * 1024, privateTerms: () => ["Bluebird Ltd"] }), evidenceExists: ref => /^(attempt|commit|finding|task):/.test(ref), now: () => clock.at, ...options })
  return { store: await make(options.db), dir, clock, again: make }
}

export async function setting(files: Record<string, string | Uint8Array>, crew: Crew | null = null) {
  const db = new Database(":memory:")
  const repo = repository(files)
  const index = createIndex(db)
  const { revision } = await index.build(repo.dir, "HEAD")
  const { store, clock } = await memory()
  const skills = createSkills({ db, crew, now: () => clock.at })
  return { crew, repo, index, revision, memory: store, skills, clock, project: { name: "Notes", promises: ["docs/promises/**"], checks: { test: ["bun", "test"] } } }
}

export const spec = (changes: Partial<TaskSpec> = {}): TaskSpec => ({
  title: "Refuse an empty note",
  goal: "Saving a note without a title must be refused with a clear message.",
  accept: ["an empty title is refused", "nothing is stored"],
  paths: ["src/notes/**"],
  testPaths: ["test/notes/**"],
  read: [],
  check: "test",
  fulfils: ["VAL-NOTE-001"],
  depends: [],
  kind: "feature",
  difficulty: 1,
  fixOf: null,
  ...changes,
})

export const assertion = (changes: Partial<Assertion> = {}): Assertion => ({ id: "VAL-NOTE-001", title: "Empty notes are refused", behaviour: "Pressing Save with an empty title shows a message and keeps the text.", surface: "web", requires: ["screenshot"], ...changes })

export const contract = (assertions: Assertion[] = [assertion()]): Contract => ({ goal: "G1", version: 1, frozenAt: START, digest: "d", assertions })

export const attempt = (changes: Partial<Attempt> = {}): Attempt => ({
  id: 1,
  goal: "G1",
  task: "T1",
  role: "coder",
  seat: "coder-1",
  pick: { harness: "h", model: "m", effort: "low" },
  route: { pick: { harness: "h", model: "m", effort: "low" }, p: 0.5, n: 0, source: "only", why: "" },
  outcome: "refused",
  reason: "review",
  detail: "- src/notes/save.ts:3: the empty title is stored Example: save('')",
  started: START,
  ended: START + 1000,
  billing: "metered",
  cost: 0.1,
  shadow: null,
  tokens: { fresh: 1, cached: 1, output: 1 },
  ...changes,
})

export const handoff = (changes: Partial<Handoff> = {}): Handoff => ({
  attempt: 1,
  summary: "I added the check in the save function because the form also calls it.",
  done: ["empty titles are refused"],
  notDone: ["the message is not translated"],
  commands: [{ command: ["bun", "test"], exitCode: 1, ms: 10 }],
  issues: [],
  files: ["src/notes/save.ts"],
  next: "Translate the message.",
  derived: false,
  ...changes,
})

export const patch = (text = "diff --git a/src/notes/save.ts b/src/notes/save.ts\n+  if (!title) throw new Error('empty')\n"): Patch => ({ text, files: [{ path: "src/notes/save.ts", added: 1, removed: 0 }], digest: "p" })

export const work = (revision: string, changes: Partial<Work> = {}): Work => ({
  revision,
  goal: { id: "G1", title: "Notes people can trust", body: "Notes are never lost and never empty." },
  task: { id: "T1", spec: spec() },
  contract: contract(),
  attempts: [],
  handoffs: [],
  findings: [],
  change: null,
  tests: null,
  message: null,
  thread: [],
  answers: [],
  ...changes,
})

export const grant = (role: Role, changes: Partial<Grant> = {}): Grant => ({
  attempt: 7,
  actor: `agent:${role}-1`,
  role,
  task: "T1",
  tools: [],
  write: [],
  deny: [],
  source: role !== "user_tester",
  run: "none",
  sayTo: "none",
  memory: role === "user_tester" ? "none" : "propose",
  ...changes,
})
