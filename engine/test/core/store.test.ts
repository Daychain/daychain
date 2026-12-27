import { Database } from "bun:sqlite"
import { afterAll, expect, test } from "bun:test"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { IntegrityError, openStore } from "../../src/core"
import { migrate, MIGRATIONS, SCHEMA_VERSION } from "../../src/core/schema"
import { assertion, PERSON, routeOf, spec, T0, validation, world } from "./helpers"

const folder = mkdtempSync(join(tmpdir(), "store-"))
afterAll(() => rmSync(folder, { recursive: true }))
const file = (name: string): string => join(folder, name)

test("a new database has the current version, write-ahead logging and foreign keys", () => {
  const path = file("new.db"), store = openStore(path, () => T0)
  const db = new Database(path)
  expect(db.query("PRAGMA user_version").get()).toEqual({ user_version: SCHEMA_VERSION })
  expect(db.query("PRAGMA journal_mode").get()).toEqual({ journal_mode: "wal" })
  expect(() => store.addAttempt({ goal: "G9", task: null, stage: "plan", role: "planner", seat: "planner-1", route: routeOf() })).toThrow()
  db.close(); store.close()
  const again = openStore(path, () => T0)
  expect(again.goals()).toEqual([])
  again.close()
})

test("migrations go forward one by one, and a failed one leaves the version before it", () => {
  const db = new Database(":memory:"), version = () => (db.query("PRAGMA user_version").get() as { user_version: number }).user_version
  migrate(db, ["CREATE TABLE a(x)"])
  db.run("INSERT INTO a VALUES(1)")
  expect(() => migrate(db, ["CREATE TABLE a(x)", "CREATE TABLE b(x)", "CREATE TABLE c(x); BROKEN"])).toThrow()
  expect(version()).toBe(2)
  expect(db.query("SELECT name FROM sqlite_master WHERE name = 'c'").get()).toBeNull()
  migrate(db, ["CREATE TABLE a(x)", "CREATE TABLE b(x)", "CREATE TABLE c(x)"])
  expect(version()).toBe(3)
  expect(db.query("SELECT x FROM a").get()).toEqual({ x: 1 })
  expect(() => migrate(db, ["CREATE TABLE a(x)"])).toThrow("newer engine")
})

test("a damaged file is refused with a way out", () => {
  const path = file("bad.db"), store = openStore(path, () => T0)
  for (let n = 0; n < 200; n++) store.addGoal({ title: `Goal ${n}`, body: "x".repeat(500), budgetUsd: 1, by: PERSON, origin: null })
  store.close()
  const bytes = readFileSync(path)
  bytes.fill(0x5a, 4096 * 3, bytes.length - 4096)
  writeFileSync(path, bytes)
  expect(() => openStore(path, () => T0)).toThrow(IntegrityError)
  expect(() => openStore(path, () => T0)).toThrow(/Restore a backup of .*bad\.db/)
  writeFileSync(file("text.db"), "this is not a database, it is a text file ".repeat(200))
  expect(() => openStore(file("text.db"), () => T0)).toThrow(IntegrityError)
})

test("every change a person could care about writes its event in the same transaction", () => {
  const { store } = world()
  const count = () => store.events(0, 10_000).length
  const goal = store.addGoal({ title: "A", body: "", budgetUsd: 1, by: PERSON, origin: null })
  store.addContract(goal, "d", [assertion("VAL-1")])
  const task = store.addTask(goal, spec()), attempt = store.addAttempt({ goal, task, stage: "code", role: "coder", seat: "coder-1", route: routeOf() })
  const question = { class: "legal" as const, task, goal, question: "Q?", advice: "A", options: [] }
  const changes: [string, () => unknown][] = [
    ["goal", () => store.setGoal(goal, { state: "running" }, "Go")], ["task", () => store.setTask(task, { reason: "r" }, "News")], ["attempt", () => store.endAttempt(attempt, "accepted", null, "")],
    ["attempt", () => store.addHandoff({ attempt, summary: "s", done: [], notDone: [], commands: [], issues: [], files: [], next: "", derived: false })],
    ["message", () => store.addMessage({ from: "agent:coder-1", to: [], task, kind: "progress", body: "Hi" })], ["decision", () => store.addDecision({ class: "scope", by: PERSON, summary: "s", why: "w", task })],
    ["finding", () => store.addFinding(goal, { task, assertion: null, by: attempt, severity: "minor", where: "x", what: "w", example: "e" })], ["finding", () => store.setFinding("F1", "fixed", "ok")],
    ["question", () => store.addQuestion(question, "t", {})], ["question", () => store.closeQuestion("Q1", "answered", "yes")], ["validation", () => store.addValidation(goal, validation({ "VAL-1": "pass" }))],
  ]
  for (const [type, change] of changes) {
    const before = count()
    change()
    expect([type, count()]).toEqual([type, before + 1])
    expect(store.events(0, 10_000).at(-1)!.type).toBe(type as never)
  }
  const before = { events: count(), reason: store.task(task)!.reason }
  expect(() => store.write(() => { store.setTask(task, { reason: "half" }, "half"); throw new Error("crash") })).toThrow("crash")
  expect({ events: count(), reason: store.task(task)!.reason }).toEqual(before)
})

test("a frozen contract cannot be changed or removed, not even past the kernel", async () => {
  const path = file("frozen.db"), { goal, store } = world({ file: path })
  await goal()
  const db = new Database(path)
  expect(() => db.run("UPDATE contract SET assertions = '[]'")).toThrow("frozen contract")
  expect(() => db.run("DELETE FROM contract")).toThrow("frozen contract")
  db.close(); store.close()
})

test("the database itself refuses two open steps, two merges and two questions about one thing", async () => {
  const path = file("unique.db"), { store, running } = world({ file: path }), { goal, tasks } = await running([{}, { paths: ["b.ts"] }]), db = new Database(path)
  const lease = { goal, stage: "merge" as const, attempt: null, writes: [], reservedUsd: 0 }, first = store.addLease("b", { ...lease, task: tasks[0]! })
  expect(() => store.addLease("b", { ...lease, task: tasks[1]! })).toThrow("UNIQUE")
  store.addStep(first.id, "gate", null)
  expect(() => store.addStep(first.id, "land", null)).toThrow("UNIQUE")
  const ask = () => db.run("INSERT INTO question(class, question, advice, options, effects, topic, at) VALUES('legal','q','a','[]','{}','t',1)")
  ask()
  expect(ask).toThrow("UNIQUE")
  db.close(); store.close()
})

test("a task cannot be stored before the contract is frozen", () => {
  const { store } = world(), goal = store.addGoal({ title: "A", body: "", budgetUsd: 1, by: PERSON, origin: null })
  expect(() => store.addTask(goal, spec())).toThrow("before its contract is frozen")
})

test("cursors give each record once, and running attempts can be read again", async () => {
  const { store, running } = world(), { goal, tasks } = await running()
  const ids = [1, 2, 3].map(n => store.addAttempt({ goal, task: tasks[0]!, stage: "code", role: "coder", seat: `coder-${n}`, route: routeOf() }))
  expect(store.attempts(0, [], 2).map(attempt => attempt.id)).toEqual(ids.slice(0, 2))
  expect(store.attempts(ids[1]!).map(attempt => attempt.id)).toEqual([ids[2]!])
  expect(store.attempts(ids[2]!, [ids[0]!]).map(attempt => attempt.id)).toEqual([ids[0]!])
  for (let n = 0; n < 5; n++) { store.addMessage({ from: "system", to: [], task: null, kind: "notice", body: String(n) }); store.addDecision({ class: "scope", by: "system", summary: String(n), why: "", task: null }) }
  expect(store.messages(2, 2).map(message => message.body)).toEqual(["2", "3"])
  const last = store.decisions(0).at(-3)!.id
  expect(store.decisions(last).map(decision => decision.summary)).toEqual(["3", "4"])
  const seen: number[] = []
  for (let cursor = 0; ;) { const page = store.events(cursor, 3); if (!page.length) break; seen.push(...page.map(event => event.id)); cursor = page.at(-1)!.id }
  expect(seen).toEqual(Array.from({ length: store.cursor() }, (_, n) => n + 1))
})

test("spending counts on the day it happens, also when a session runs past midnight", async () => {
  const { store, running, clock } = world(), { goal, tasks } = await running()
  const attempt = store.addAttempt({ goal, task: tasks[0]!, stage: "code", role: "coder", seat: "coder-1", route: routeOf() })
  const use = (cost: number) => store.spend(attempt, { fresh: 10, cached: 5, output: 1, usd: cost, billing: "metered" })
  use(1); use(0.5)
  expect(store.spentToday()).toBe(1.5)
  clock.now += 24 * 3600_000
  use(2)
  expect(store.spentToday()).toBe(2)
  expect([store.spentTotal(), store.spentOnGoal(goal), store.spentOnTask(tasks[0]!), store.attempt(attempt)!.cost]).toEqual([3.5, 3.5, 3.5, 3.5])
  expect(store.attempt(attempt)!.tokens).toEqual({ fresh: 30, cached: 15, output: 3 })
  expect(() => use(-1)).toThrow()
  expect(() => use(NaN)).toThrow()
  expect(store.costs("coder", "small")).toEqual([])
  store.endAttempt(attempt, "refused", "review", "")
  expect(store.costs("coder", "small")).toEqual([3.5])
})

test("a hold ends by itself and still counts the failures", async () => {
  const { store, running, clock } = world(), { tasks } = await running()
  store.setTask(tasks[0]!, { held: { why: "Gateway down.", retryAt: clock.now + 1000, tries: 2, same: 1 } }, "held")
  expect(store.task(tasks[0]!)!.held).toEqual({ why: "Gateway down.", retryAt: clock.now + 1000, tries: 2 })
  clock.now += 1000
  expect(store.task(tasks[0]!)!.held).toBeNull()
  expect(store.task(tasks[0]!)!.heldTries).toBe(2)
})

test("reserved task ids are never given out twice", async () => {
  const { store, running } = world(), { goal, tasks } = await running(), reserved = store.newTaskId()
  expect(store.addTask(goal, spec())).not.toBe(reserved)
  expect(store.addTask(goal, spec(), "ready", reserved)).toBe(reserved)
  expect(new Set([...tasks, reserved, store.newTaskId(), store.addTask(goal, spec())]).size).toBe(4)
})

test("ids that are not ids find nothing", async () => {
  const { store, running } = world()
  await running()
  for (const id of ["", "1", "G1", "T0", "T01", "T1 OR 1=1", "T-1", "T1.0", "t1"]) expect(store.task(id)).toBeNull()
})

test("a record from before providers and prices were known is read as it was", () => {
  const path = file("old.db"), old = new Database(path)
  migrate(old, MIGRATIONS.slice(0, 2))
  old.run("INSERT INTO goal(n, title, body, state, budget, by, created) VALUES(1, 'Old', '', 'done', 5, 'system', 1)")
  old.run("INSERT INTO lease(id, goal, stage, boot, started, reserved, writes) VALUES(1, 1, 'plan', 'b', 1, 0, '[]')")
  old.run("INSERT INTO attempt(id, lease, goal, stage, role, seat, harness, model, effort, route, started, ended, outcome) VALUES(1, 1, 1, 'plan', 'planner', 'planner-1', 'h', 'small', 'medium', '{}', 1, 2, 'accepted')")
  old.run("INSERT INTO spend(attempt, day, billing, fresh, cached, output, cost, shadow) VALUES(1, 1, 'metered', 10, 0, 5, 0.5, NULL)")
  old.close()
  const store = openStore(path, () => 10)
  expect(store.attempt(1)).toMatchObject({ pick: { harness: "h", model: "small", effort: "medium" }, cost: 0.5, unpriced: false })
  expect(store.attempt(1)!.pick).not.toHaveProperty("provider")
  expect(store.usage(0)).toMatchObject([{ provider: null, cost: 0.5, unpriced: false }])
  expect(store.unpricedToday()).toEqual({ sessions: 0, ms: 0 })
  store.close()
})

test("a record from before anybody could change a goal by hand opens, keeps its order, and can be changed then", () => {
  const path = file("before.db"), old = new Database(path)
  migrate(old, MIGRATIONS.slice(0, 5))
  for (const [n, title] of [[1, "First"], [2, "Second"]] as const) old.run("INSERT INTO goal(n, title, body, state, budget, by, created) VALUES(?, ?, '', 'running', 5, 'person:desk.for.ana', 1)", [n, title])
  old.run("INSERT INTO command(at, actor, kind, body, ok, note) VALUES(1, 'person:desk.for.ana', 'goal.create', '{}', 1, 'Made.')")
  old.close()
  const store = openStore(path, () => 10)
  expect(store.goals().map(({ id, position, paused }) => [id, position, paused])).toEqual([["G1", 1, null], ["G2", 2, null]])
  expect([store.taken(), store.begun("G1"), store.answerTo("call-1")]).toEqual([[], null, null])
  store.setGoal("G2", { position: 0 }, "Earlier"); store.close()
  const again = openStore(path, () => 11)
  expect(again.goals().toSorted((a, b) => a.position - b.position).map(({ id }) => id)).toEqual(["G2", "G1"])
  again.close()
})
