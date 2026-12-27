// Who decides, when to stop trying, and what counts as spent.
import { expect, test } from "bun:test"
import type { DecisionClass, Patch } from "../../src/contract"
import { classify, forPerson, PERSON_CLASSES, type Result } from "../../src/core"
import { personal } from "../../src/core/rules"
import { BOSS, patchOf, PERSON, profileOf, recipe, routeOf, validation, world } from "./helpers"

const profile = profileOf(`paths: { sensitive: ["src/auth/**"], promises: ["docs/promises.md"] }`)
profile.recipe = { ...recipe, checks: { all: ["sh", "scripts/gate.sh"], one: ["bun", "test", "tests/one.test.ts"] } }
const about = (paths: string[], label: unknown = "engineering"): DecisionClass => classify({ paths, label }, profile)

test("fixed rules about files come first, whatever the label says", () => {
  const rules: [string, DecisionClass][] = [
    ["LICENSE", "legal"], ["packages/a/NOTICE.md", "legal"], ["docs/promises.md", "promise"], ["Docs/Promises.md", "promise"],
    [".daychain/project.yaml", "security_lowered"], ["app/.Daychain/skills/x/SKILL.md", "security_lowered"], ["eslint.config.js", "security_lowered"], ["app/vitest.config.ts", "security_lowered"], ["scripts/gate.sh", "security_lowered"],
    [".github/workflows/ci.yml", "release"], ["Fly.toml", "release"], ["infra/main.tf", "release"], ["docker-compose.yml", "release"],
  ]
  for (const [path, kind] of rules) for (const label of ["engineering", "sensitive_path", "nonsense", undefined]) expect([path, about(["src/a.ts", path], label)]).toEqual([path, kind])
  // Files that only look alike are ordinary work, and so is a test that a check names.
  for (const path of ["src/license-plate.ts", "src/license.ts", "docs/other.md", "src/gate.sh", "tests/one.test.ts", "src/deploying.ts"]) expect([path, about([path])]).toEqual([path, "engineering"])
})

test("files that decide how work is judged are a person's decision, wherever they stand", () => {
  const judging = ["Makefile", "justfile", "Taskfile.yml", "vite.config.ts", "packages/a/tsconfig.json", "tsconfig.build.json", "setup.cfg", "tests/conftest.py", ".mocharc.json", ".npmrc", "lefthook.yml", ".husky/pre-commit", "Dockerfile", ".pre-commit-config.yaml", "scripts/check-types.ts", "bin/lint", "tools/ci/verify.sh", "package.json", "crates/a/Cargo.toml", "pyproject.toml"]
  for (const path of judging) expect([path, about([path])]).toEqual([path, "security_lowered"])
  for (const path of ["AGENTS.md", "CLAUDE.md", "packages/a/AGENTS.md", ".agents/skills/x.md", ".claude/settings.json"]) expect([path, about([path])]).toEqual([path, "direction"])
  for (const path of ["src/tools/button.ts", "src/checkout.ts", "docs/agents.txt", "scripts/import-data.ts", "bun.lock"]) expect([path, about([path])]).toEqual([path, "engineering"])
})

test("whatever a check calls belongs to the check, however it is written down", () => {
  const with_ = (command: string[]) => ({ ...profile, recipe: { ...recipe, checks: { all: command } } })
  for (const command of [["sh", "-c", "set -e; ./verify && node build/all.mjs --strict"], ["./verify", "build/all.mjs"], ["env", "RUN=build/all.mjs", "verify"]])
    for (const path of ["verify", "build/all.mjs"]) expect([command, classify({ paths: [path], label: "engineering" }, with_(command))]).toEqual([command, "security_lowered"])
  // A helper that stands beside the tests decides over all of them. A test decides over itself.
  expect(classify({ paths: ["tests/run-all.ts"], label: "engineering" }, with_(["bun", "tests/run-all.ts"]))).toBe("security_lowered")
  expect(classify({ paths: ["tests/all.test.ts"], label: "engineering" }, with_(["bun", "test", "tests/all.test.ts"]))).toBe("engineering")
})

test("new versions of dependencies are engineering; the scripts beside them are not", () => {
  const change = (path: string, lines: string[]): Patch => ({
    text: `diff --git a/${path} b/${path}\nindex 1111111..2222222 100644\n--- a/${path}\n+++ b/${path}\n@@ -1,1 +1,${lines.length + 1} @@\n "a": 1,\n${lines.map(line => `+${line}\n`).join("")}`,
    digest: "d", files: [{ path, added: lines.length, removed: 0 }],
  })
  const kinds = (path: string, ...lines: string[]) => personal([change(path, lines)], profile).map(item => item.class)
  expect(kinds("package.json", '    "left-pad": "^1.3.0",', '  "devDependencies": {', "  },", '    "@types/node": "24.0.1"')).toEqual([])
  expect(kinds("Cargo.toml", 'serde = "1.0.200"', 'tokio = { version = "1.38" }')).toEqual([])
  expect(kinds("pyproject.toml", '  "requests>=2.32,<3",')).toEqual([])
  for (const line of ['    "test": "true",', '    "postinstall": "node x.js"', '    "left-pad": "git+https://example.test/x.git",', '  "jest": { "coverageThreshold": {} },']) expect([line, kinds("package.json", line)]).toEqual([line, ["security_lowered"]])
  expect(kinds("pyproject.toml", 'addopts = "--ignore=tests/slow"')).toEqual(["security_lowered"])
})

test("a label can hand a subject to a person and never take it away from one", () => {
  for (const label of PERSON_CLASSES) expect(forPerson(about(["src/auth/login.ts"], label))).toBe(true)
  expect(about(["docs/promises.md"], "scope")).toBe("promise")
})

test("what nobody can place goes to a person", () => {
  for (const label of [null, "", "Engineering", "ship it", 3, {}, "constructor"]) expect(forPerson(about([], label))).toBe(true)
})

test("a path rule alone goes to the signer, not to a person", () => {
  for (const label of ["engineering", "scope", "nonsense"]) expect(about(["src/auth/login.ts"], label)).toBe("sensitive_path")
  expect(forPerson("sensitive_path")).toBe(false)
})

test("a change to a licence waits for a person even when every checkpoint is automatic", async () => {
  const w = world(), { tasks: [task] } = await w.running([{ paths: ["src/a.ts", "LICENSE"] }])
  w.step(task!, { kind: "ok", patch: patchOf(["src/a.ts", "LICENSE"]), base: "c0" })
  w.step(task!); w.step(task!)
  expect(w.store.questions("open")).toMatchObject([{ class: "legal", task, question: "Do you approve this change to a licence or legal text: Add a list?" }])
  expect((await w.kernel.run({ kind: "change.approve", task: task!, note: "" }, BOSS)).ok).toBe(false)
  expect((await w.kernel.run({ kind: "change.approve", task: task!, note: "" }, PERSON)).ok).toBe(true)
  w.step(task!)
  expect(w.store.task(task!)!.stage).toBe("merged")
})

test("the same fault in the surroundings stops a task at the third time, and other faults do not add up", async () => {
  const w = world(), { tasks } = await w.running([{ paths: ["a"] }, { paths: ["b"] }, { paths: ["c"] }])
  const fail = (task: string, detail: string, cause: "model" | "environment"): void => { w.clock.now += 3_600_000; w.step(task, { kind: "infra", detail, cause }) }
  for (const n of [1, 2]) fail(tasks[0]!, `The computer could not be made (${n} s).`, "environment")
  expect(w.store.task(tasks[0]!)!.parked).toBe(false)
  fail(tasks[0]!, "The computer could not be made (31 s).", "environment")
  expect(w.store.task(tasks[0]!)).toMatchObject({ parked: true, tries: 0 })
  expect(w.store.task(tasks[0]!)!.reason).toContain("came back 3 times")
  for (const detail of ["No disk.", "No disk.", "No image.", "No disk.", "No disk."]) fail(tasks[1]!, detail, "environment")
  // A model that cannot be reached comes back by itself, so its work only waits.
  for (let n = 0; n < 5; n++) fail(tasks[2]!, "The gateway does not answer.", "model")
  expect(w.store.tasks().map(task => task.parked)).toEqual([true, false, false])
  expect(w.store.questions("open")).toEqual([])
})

test("a goal whose surroundings keep failing stops with the reason, and never counts as proven", async () => {
  const w = world(), goal = await w.goal(), broken: Result = { kind: "infra", detail: "The image is missing.", cause: "environment" }
  for (let n = 0; n < 3; n++) w.goalStep(goal, "plan", broken)
  expect(w.store.goal(goal)).toMatchObject({ state: "paused", reason: expect.stringContaining("The image is missing.") })
  const other = await w.running([{ paths: ["x"] }])
  w.until(other.tasks[0]!, "merge"); w.step(other.tasks[0]!)
  for (let n = 0; n < 3; n++) w.goalStep(other.goal, "validate", broken)
  expect(w.store.goal(other.goal)).toMatchObject({ state: "done_with_exceptions", reason: expect.stringContaining("VAL-1") })
})

test("two refusals that show a wrong task go to rescue; tests at fault go to a tester first", async () => {
  const w = world(), { tasks: [task] } = await w.running([{ paths: ["src/a.ts"], testPaths: ["test/a.ts"] }])
  w.step(task!)
  w.step(task!, { kind: "refused", reason: "tests", detail: "The test expects a wrong total." })
  expect(w.store.task(task!)!.stage).toBe("tests")
  expect(w.flow.roleOf(w.store.task(task!)!, "tests")).toBe("tester")
  w.step(task!, { kind: "refused", reason: "blocked", detail: "The description contradicts itself." })
  expect(w.store.task(task!)!.stage).toBe("rescue")
})

test("a refusal that leaves nothing to try sets the task aside at once", async () => {
  const w = world(), { tasks: [task] } = await w.running([{}])
  w.until(task!, "review")
  w.step(task!, { kind: "refused", reason: "blocked", detail: "It cannot be done.", final: true })
  expect(w.store.task(task!)).toMatchObject({ parked: true, reason: "Set aside. It cannot be done." })
})

test("a subscription run is never written down as free", async () => {
  const w = world(), { goal, tasks: [task] } = await w.running([{}])
  const attempt = (): number => w.store.addAttempt({ goal, task: task!, stage: "code", role: "coder", seat: `coder-${Math.random()}`, route: routeOf() })
  const known = attempt(), unknown = attempt(), paid = attempt()
  w.store.spend(known, { billing: "subscription", fresh: 10, cached: 0, output: 2, usd: 0 })
  w.store.spend(known, { billing: "subscription", fresh: 0, cached: 0, output: 0, usd: 1.5 })
  w.store.spend(unknown, { billing: "subscription", fresh: 10, cached: 0, output: 2, usd: 0 })
  w.store.spend(paid, { billing: "metered", fresh: 10, cached: 0, output: 2, usd: 0.5 })
  expect(w.store.attempt(known)).toMatchObject({ billing: "subscription", cost: 0, shadow: 1.5 })
  expect(w.store.attempt(unknown)).toMatchObject({ billing: "subscription", cost: 0, shadow: null })
  expect(w.store.attempt(paid)).toMatchObject({ billing: "metered", cost: 0.5, shadow: null })
  // The caps count what a run is worth, so a subscription cannot run without a limit.
  expect(w.store.spentToday()).toBe(2)
  expect(w.store.spentOnTask(task!)).toBe(2)
  expect(w.store.usage(0).map(row => [row.attempt, row.billing, row.shadow])).toEqual([[known, "subscription", 1.5], [unknown, "subscription", null], [paid, "metered", null]])
})

test("how often a harness and model finish is measured over their last sessions", async () => {
  const w = world(), { goal, tasks: [task] } = await w.running([{}])
  const ran = (finished: boolean | null, model = "small"): void => {
    const id = w.store.addAttempt({ goal, task: task!, stage: "code", role: "coder", seat: `coder-${Math.random()}`, route: routeOf(model) })
    if (finished !== null) w.store.setFinished(id, finished)
    w.store.endAttempt(id, "refused", "check", "")
  }
  for (const finished of [false, false, true, null, true, true]) ran(finished)
  ran(false, "big")
  expect(w.store.finishing({ harness: "h", model: "small" }, 50)).toEqual({ n: 5, rate: 0.6 })
  expect(w.store.finishing({ harness: "h", model: "small" }, 3)).toEqual({ n: 3, rate: 1 })
  expect(w.store.finishing({ harness: "h", model: "new" }, 50)).toEqual({ n: 0, rate: 0 })
})

test("a goal remembers where it came from, and a made-up origin is refused", async () => {
  const w = world(), make = (origin: unknown) => w.kernel.run({ kind: "goal.create", title: "A", body: "", budgetUsd: 1, origin: origin as null }, PERSON)
  const made = await make({ kind: "signal", ref: "S1" })
  expect(w.store.goal(made.id!)!.origin).toEqual({ kind: "signal", ref: "S1" })
  for (const origin of ["S1", { kind: "rumour", ref: "x" }, { kind: "signal", ref: "" }]) expect((await make(origin)).ok).toBe(false)
})

test("the checkpoint for incoming work is not the engine's to change", async () => {
  const w = world()
  expect(await w.kernel.run({ kind: "autonomy.set", checkpoint: "intake", mode: "auto" }, PERSON)).toMatchObject({ ok: false, note: expect.stringContaining("control plane") })
  // Nothing reads these two yet. A setting that does nothing must not look as if it did.
  for (const checkpoint of ["publish", "lesson"] as const) expect(await w.kernel.run({ kind: "autonomy.set", checkpoint, mode: "auto" }, PERSON)).toMatchObject({ ok: false, note: expect.stringContaining("not available yet") })
})

test("with nothing set, a person is asked what a goal promises and nothing about how it is made", async () => {
  const w = world({ profile: profileOf("budgets: { dayUsd: 20 }") }), goal = await w.goal()
  await w.add(goal)
  expect(w.flow.approvePlan(goal, "system", "")).toMatchObject({ ok: false, needsPerson: true })
  const [question] = w.store.questions("open")
  expect(question).toMatchObject({ class: "direction", goal })
  // Another plan for behaviours that the person agreed to before is engineering.
  expect((await w.kernel.run({ kind: "plan.approve", goal, note: "" }, PERSON)).ok).toBe(true)
  const [task] = w.store.tasks(goal)
  w.until(task!.id, "merged")
  expect(w.store.questions("open")).toEqual([])
  w.store.setGoal(goal, { state: "contract" }, "test")
  await w.add(goal, { paths: ["src/more.ts"] })
  expect(w.flow.approvePlan(goal, "system", "").ok).toBe(true)
  // Behaviours nobody has seen are asked about again.
  w.freeze(goal, ["VAL-1", "VAL-2"])
  w.store.setGoal(goal, { state: "contract" }, "test")
  await w.add(goal, { paths: ["src/two.ts"], fulfils: ["VAL-2"] })
  expect(w.flow.approvePlan(goal, "system", "")).toMatchObject({ ok: false, needsPerson: true })
})

test("a finished goal can be checked again, an unfinished one cannot", async () => {
  const w = world(), { goal, tasks: [task] } = await w.running([{}])
  expect((await w.kernel.run({ kind: "validation.run", goal }, PERSON)).ok).toBe(false)
  w.until(task!, "merge"); w.step(task!)
  w.goalStep(goal, "validate", { kind: "ok", run: validation({ "VAL-1": "pass" }) })
  expect(w.store.goal(goal)!.state).toBe("done")
  expect((await w.kernel.run({ kind: "validation.run", goal }, PERSON)).ok).toBe(true)
  expect(w.store.goal(goal)!.state).toBe("validating")
})
