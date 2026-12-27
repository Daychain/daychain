import { Database } from "bun:sqlite"
import { afterAll, beforeAll, expect, test } from "bun:test"
import { mkdirSync, renameSync, utimesSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { EngineAdapter } from "../src/adapters/adapter"
import { createHost } from "../src/adapters/host"
import { openStore } from "../src/store"
import { createSync } from "../src/sync"
import { recordingBus, removeTempDirs, tempDir, testClock } from "./helpers"

// A small stand-in for the project host: its database, its task files and its socket.
const dir = tempDir()
const repo = join(dir, "example-repo")
const dbPath = join(dir, "daychain.db")
const socket = join(dir, "h.sock")
const clock = testClock(new Date(2026, 0, 15, 12, 0, 0).getTime())
const T = clock.start
const HOUR = 3_600_000

let writer: Database
let server: ReturnType<typeof Bun.serve> | null = null
let host: EngineAdapter
const calls: { method: string; path: string; generation: string | null; type: string | null; body: string }[] = []
let report: Record<string, unknown> = {}
let answer: (path: string) => Response | null = () => null

const taskFile = (id: string, extra = "") =>
  writeFileSync(join(repo, "plan/tasks", `${id}.yaml`), `id: ${id}\ntitle: Title of ${id}\ngoal: |\n  Goal of ${id}.\naccept:\n  - First point\n  - Second point\npaths: [src/${id}.ts]\ncheck: run tests\n${extra}`)

function serve() {
  server = Bun.serve({
    unix: socket,
    async fetch(req) {
      const url = new URL(req.url)
      calls.push({ method: req.method, path: url.pathname, generation: req.headers.get("X-Daychain-Generation"), type: req.headers.get("content-type"), body: await req.text() })
      if (req.method === "GET" && url.pathname === "/api/report") return Response.json(report)
      if (req.headers.get("X-Daychain-Generation") !== "gen-1") return Response.json({ ok: false }, { status: 403 })
      return answer(url.pathname) ?? Response.json({ ok: true })
    },
  })
}

beforeAll(() => {
  mkdirSync(join(repo, "plan/tasks"), { recursive: true })
  taskFile("A-1.1")
  taskFile("A-1.2", "depends: [A-1.1]\n")
  taskFile("A-2.1", "depends: [A-1.1]\ntests:\n  paths: [test/a.ts]\n")
  taskFile("A-2.2", "depends: [A-1.2, A-1.1]\n")
  taskFile("A-3.1", "approve: true\n")
  taskFile("A-3.2")
  taskFile("A-4.1")
  taskFile("A-4.2")
  taskFile("A-5.1", "depends: [D-1]\n")
  taskFile("A-5.2", "depends: [D-3]\ntests:\n  paths: [test/b.ts]\n")
  taskFile("B-1.1", "depends: [A-4]\n")
  writeFileSync(join(repo, "plan/tasks/notes.txt"), "not a task")
  writeFileSync(join(repo, "plan/tasks/broken.yaml"), "id: [unclosed")
  writeFileSync(join(repo, "plan/tasks/odd.yaml"), "id: ../../escape\ntitle: x\n")
  writeFileSync(
    join(repo, "plan/backlog.yaml"),
    `stages:
  - stage: 0
    name: One
    tasks:
      - {id: A-1, title: First}
      - {id: D-1, title: A decision, ask: "Do you approve the plan as written?", quick: {q: "May customers cancel for free?", background: "Some background that explains what this is about.", options: [{answer: "Yes", result: "They can."}, {answer: "No", result: "They cannot."}, {answer: 5}]}}
      - {id: D-2, title: A later decision, ask: "Which colour?"}
      - {id: D-3, title: An answered decision, ask: "Already answered?"}
      - {id: A-4, title: Fourth}
      - {id: A-5, title: Fifth, deps: [D-1]}
      - {id: A-6, title: Sixth, deps: [D-2, A-5]}
`,
  )

  writer = new Database(dbPath, { create: true })
  writer.exec(`PRAGMA journal_mode = WAL;
    CREATE TABLE task(id TEXT PRIMARY KEY, state TEXT NOT NULL, step INTEGER NOT NULL DEFAULT 0, tests_patch TEXT, patch TEXT, last_fail TEXT,
      base TEXT, commit_id TEXT, changed INTEGER, position INTEGER, phase TEXT, role TEXT, budget REAL, held INTEGER DEFAULT 0);
    CREATE TABLE attempt(id INTEGER PRIMARY KEY, task TEXT NOT NULL, kind TEXT NOT NULL, role TEXT NOT NULL, model TEXT NOT NULL, harness TEXT NOT NULL,
      effort TEXT NOT NULL, key TEXT UNIQUE NOT NULL, budget REAL NOT NULL, started INTEGER NOT NULL, ended INTEGER, outcome TEXT NOT NULL DEFAULT 'running', reason TEXT, detail TEXT);
    CREATE TABLE request(id INTEGER PRIMARY KEY, attempt INTEGER NOT NULL, at INTEGER NOT NULL, model TEXT NOT NULL, fresh INTEGER, cached INTEGER, written INTEGER,
      output INTEGER, cost REAL NOT NULL DEFAULT 0, ms INTEGER, status INTEGER, estimated INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX request_attempt ON request(attempt);
    CREATE TABLE event(id INTEGER PRIMARY KEY, at INTEGER NOT NULL, task TEXT, text TEXT NOT NULL);
    CREATE TABLE setting(name TEXT PRIMARY KEY, value TEXT NOT NULL);`)
  const task = writer.prepare("INSERT INTO task(id, state, tests_patch, patch, last_fail, commit_id, changed, position, phase, held) VALUES(?,?,?,?,?,?,?,?,?,?)")
  task.run("A-1.1", "done", "tests diff", "code diff", null, "abcdef0123456789", T - 50_000, 2, "merge", 0)
  task.run("A-1.2", "running", "tests diff", null, null, null, T - 40_000, 1, "code", 0)
  task.run("A-3.1", "approval", "t", "p", null, null, T - 30_000, 3, "review", 0)
  task.run("A-3.2", "stuck", null, null, "FAIL the first line\nand more", null, T - 20_000, 4, "solve", 0)
  task.run("A-4.1", "cancelled", null, null, null, null, T - 10_000, 5, "check", 0)
  task.run("A-4.2", "ready", null, null, null, null, T - 9000, 6, "check", 1)
  task.run("A-2.2", "ready", null, null, null, null, T - 8000, 0, "check", 0)
  task.run("GONE-1", "done", null, null, null, "ffff", T - 7000, 9, "merge", 0)

  const attempt = writer.prepare("INSERT INTO attempt(id, task, kind, role, model, harness, effort, key, budget, started, ended, outcome, reason, detail) VALUES(?,?,?,?,?,?,'high',?,1,?,?,?,?,?)")
  attempt.run(1, "A-1.1", "tests", "lead", "model-a", "plan", "k1", T - 26 * HOUR, T - 26 * HOUR + 60_000, "accepted", "", "")
  attempt.run(2, "A-1.1", "review", "reviewer", "model-b", "plan", "k2", T - 26 * HOUR + 70_000, T - 26 * HOUR + 90_000, "accepted", "accept", "")
  attempt.run(3, "A-1.1", "code", "worker", "model-c", "api", "k3", T - 3 * HOUR, T - 3 * HOUR + 60_000, "rejected", "check", "error: the first failing line")
  attempt.run(4, "A-1.1", "code", "senior", "model-d", "api", "k4", T - 2 * HOUR, T - 2 * HOUR + 60_000, "accepted", null, null)
  attempt.run(5, "ping", "chat", "director", "model-e", "plan", "k5", T - 2 * HOUR, T - 2 * HOUR + 10, "accepted", "", "")
  attempt.run(6, "A-1.2", "code", "worker", "model-c", "api", "k6", T - 60_000, null, "running", null, null)
  attempt.run(7, "A-1.1", "bench", "worker", "model-c", "api", "k7", T - 50_000, T - 40_000, "accepted", "", "")
  attempt.run(8, "DIRECTION", "direct", "director", "model-e", "plan", "k8", T - 30_000, T - 20_000, "accepted", "", "")
  attempt.run(9, "A-3.2", "tests", "lead", "model-a", "plan", "k9", T - 25_000, T - 21_000, "infra", "no model answer", "x")

  const request = writer.prepare("INSERT INTO request(attempt, at, model, fresh, cached, written, output, cost) VALUES(?,?,?,?,?,?,?,?)")
  request.run(1, T - 26 * HOUR, "model-a", 100, 1000, 10, 50, 0.5)
  request.run(1, T - 26 * HOUR + 1, "model-a", 100, null, null, 50, 0.25)
  request.run(3, T - 3 * HOUR, "model-c", 10, 20, 30, 40, 0.125)
  request.run(4, T - 2 * HOUR, "model-d", 1, 1, 1, 1, 1)
  request.run(5, T - 2 * HOUR, "model-e", 1, 1, 1, 1, 4)
  request.run(6, T - 50_000, "model-c", 5, 5, 5, 5, 0.0625)
  request.run(7, T - 45_000, "model-c", 9, 9, 9, 9, 8)
  request.run(9, T - 24_000, "model-a", 2, 2, 2, 2, 0.03125)

  const event = writer.prepare("INSERT INTO event(id, at, task, text) VALUES(?,?,?,?)")
  event.run(1, T - 27 * HOUR, null, "Daychain project engine online")
  event.run(2, T - 26 * HOUR, "A-1.1", "tests, try 1/3: model-a (plan)")
  event.run(3, T - 26 * HOUR + 90_001, "A-1.1", "tests approved, coding can start")
  event.run(4, T - 3 * HOUR + 60_001, "A-1.1", "refused (check): error: the first failing line")
  event.run(5, T - 2 * HOUR + 60_500, "A-1.1", "merged into main as abcdef01")
  event.run(6, T - 60_000, "A-1.2", "code, try 1/3: model-c (api)")

  const setting = writer.prepare("INSERT INTO setting VALUES(?,?)")
  setting.run("paused", "0")
  setting.run("day_usd", "40")
  setting.run("direct:last", JSON.stringify({ at: T - 20_000, report: "Build the first part, then the second.", changes: ["x"], advice: [] }))
  setting.run("question:A-3.2", JSON.stringify({ q: "One part keeps failing. How should we go on?", background: "Several models tried.", options: [{ answer: "Try again", result: "Costs a little more." }, { answer: "Leave it", result: "Other work continues." }] }))
  setting.run("question:A-1.1", "")
  setting.run("answer:D-3", "D-3 An answered decision\nYes")
  setting.run("idea:I-7", JSON.stringify({ id: "I-7", title: "An idea" }))

  report = { engine: { generation: "gen-1", paused: false, reason: "Waiting for budget", running: 1 }, repo: "example-repo", branch: "main", paused: false, halted: "", today: 1, cap: 50, direction: { at: 1, asked: false, running: true } }
  serve()
  host = createHost({ socket, db: dbPath, repo, now: clock.now })
})

afterAll(() => {
  host.close()
  server?.stop(true)
  writer.close()
  removeTempDirs()
})

test("a snapshot joins task files, database rows and the host's report", async () => {
  const s = await host.snapshot()
  expect(s).toMatchObject({ at: T, epoch: `host:${T - 27 * HOUR}`, state: "running", reason: "Working on 1 task.", repo: "example-repo", branch: "main" })
  expect(s.spend).toEqual({ today: 0.125 + 1 + 4 + 0.0625 + 8 + 0.03125, cap: 50, total: 0.5 + 0.25 + 0.125 + 1 + 4 + 0.0625 + 8 + 0.03125 })
  expect(s.direction).toEqual({ text: "Build the first part, then the second.", at: T - 20_000, asked: false, running: true })

  // Tasks come from the files, in the host's order: by position, then tasks it never touched.
  expect(s.tasks.map(t => t.id)).toEqual(["A-2.2", "A-1.2", "A-1.1", "A-3.1", "A-3.2", "A-4.1", "A-4.2", "A-2.1", "A-5.1", "A-5.2", "B-1.1"])
  const by = new Map(s.tasks.map(t => [t.id, t]))
  expect(by.get("A-1.1")).toEqual({
    id: "A-1.1", title: "Title of A-1.1", state: "done", phase: "done", blocked: [], goal: "Goal of A-1.1.\n", accept: ["First point", "Second point"],
    paths: ["src/A-1.1.ts"], approve: false, lastFail: "", commit: "abcdef0123456789", hasPatch: true, hasTests: true, changed: T - 50_000,
    // Attempts 1, 3 and 4. The benchmark attempt on this task is left out, as the host does.
    cost: 0.5 + 0.25 + 0.125 + 1, tokens: 1160 + 150 + 100 + 4, tries: 3,
  })
  expect(by.get("A-1.2")).toMatchObject({ state: "running", phase: "code", blocked: [], hasTests: true, hasPatch: false, cost: 0.0625, tokens: 20, tries: 1 })
  expect(by.get("A-2.1")).toMatchObject({ state: "ready", phase: "tests", blocked: [], tries: 0, cost: 0 })
  expect(by.get("A-2.2")).toMatchObject({ state: "waiting", phase: "code", blocked: ["A-1.2"] })
  expect(by.get("A-3.1")).toMatchObject({ state: "approval", phase: "merge", approve: true })
  expect(by.get("A-3.2")).toMatchObject({ state: "stuck", lastFail: "FAIL the first line\nand more", tries: 1 })
  expect(by.get("A-4.1")).toMatchObject({ state: "cancelled" })
  expect(by.get("A-4.2")).toMatchObject({ state: "held" })
  // An open decision blocks, an answered one does not, and a plan item is finished only when all its tasks are.
  expect(by.get("A-5.1")).toMatchObject({ state: "waiting", blocked: ["D-1"] })
  expect(by.get("A-5.2")).toMatchObject({ state: "ready", blocked: [] })
  expect(by.get("B-1.1")).toMatchObject({ state: "waiting", blocked: ["A-4"] })
  expect(by.get("A-2.1")!.changed).toBeGreaterThan(0)

  // A stored question, and the one plan decision that is due. The later and the answered decision are not asked.
  expect(s.questions).toEqual([
    { id: "A-3.2", task: "A-3.2", question: "One part keeps failing. How should we go on?", background: "Several models tried.", options: [{ answer: "Try again", result: "Costs a little more." }, { answer: "Leave it", result: "Other work continues." }], for: "owner", asked: "" },
    { id: "D-1", task: null, question: "May customers cancel for free?", background: "Some background that explains what this is about.", options: [{ answer: "Yes", result: "They can." }, { answer: "No", result: "They cannot." }], for: "owner", asked: "" },
  ])
})

test("the host is asked for its report at most every thirty seconds", async () => {
  const gets = () => calls.filter(c => c.path === "/api/report").length
  const before = gets()
  await host.snapshot()
  await host.snapshot()
  await host.spend()
  expect(gets()).toBe(before)
  clock.advance(31_000)
  await host.snapshot()
  expect(gets()).toBe(before + 1)
  expect(calls.every(c => c.method === "GET")).toBe(true)
})

test("paused and halted engines say so", async () => {
  report = { ...report, paused: true }
  clock.advance(31_000)
  expect(await host.snapshot()).toMatchObject({ state: "paused", reason: "Paused. No new work starts." })
  report = { ...report, paused: false, halted: "day limit reached" }
  clock.advance(31_000)
  expect(await host.snapshot()).toMatchObject({ state: "stopped", reason: "Day limit reached." })
  report = { ...report, halted: "" }
  writer.run("UPDATE task SET state='ready' WHERE id='A-1.2'")
  clock.advance(31_000)
  expect(await host.snapshot()).toMatchObject({ state: "running", reason: "Waiting for budget." })
  writer.run("UPDATE task SET state='running' WHERE id='A-1.2'")
})

test("attempts carry cost and tokens from the request table and leave out chat and benchmarks", async () => {
  const all = await host.attempts(0, [], 100)
  expect(all.map(a => a.id)).toEqual([1, 2, 3, 4, 6, 8, 9])
  expect(all[0]).toEqual({
    id: 1, task: "A-1.1", kind: "tests", role: "lead", model: "model-a", harness: "plan", started: T - 26 * HOUR, ended: T - 26 * HOUR + 60_000,
    outcome: "accepted", reason: "", detail: "", cost: 0.75, tokens: 1310,
  })
  expect(all[1]).toMatchObject({ kind: "review", reason: "accept", cost: 0, tokens: 0 })
  expect(all[2]).toMatchObject({ outcome: "rejected", reason: "check", detail: "error: the first failing line", cost: 0.125, tokens: 100 })
  expect(all[3]).toMatchObject({ outcome: "accepted", reason: "", detail: "" })
  expect(all[4]).toMatchObject({ id: 6, outcome: "running", ended: null, cost: 0.0625, tokens: 20 })
  expect(all[6]).toMatchObject({ id: 9, outcome: "infra", reason: "no model answer" })

  expect((await host.attempts(0, [], 3)).map(a => a.id)).toEqual([1, 2, 3])
  expect((await host.attempts(3, [], 2)).map(a => a.id)).toEqual([4, 6])
  expect((await host.attempts(8, [6, 5, 3], 10)).map(a => a.id)).toEqual([3, 6, 9])
  expect(await host.attempts(9, [], 10)).toEqual([])

  // A running attempt that is read again shows how it ended.
  writer.run("UPDATE attempt SET ended=?, outcome='rejected', reason='review', detail='- too wide' WHERE id=6", [T])
  writer.run("INSERT INTO request(attempt, at, model, fresh, cached, written, output, cost) VALUES(6, ?, 'model-c', 1, 1, 1, 1, 0.5)", [T])
  expect(await host.attempts(9, [6], 10)).toEqual([
    { id: 6, task: "A-1.2", kind: "code", role: "worker", model: "model-c", harness: "api", started: T - 60_000, ended: T, outcome: "rejected", reason: "review", detail: "- too wide", cost: 0.5625, tokens: 24 },
  ])
})

test("events are read from a cursor", async () => {
  const all = await host.events(0, 100)
  expect(all.map(e => e.id)).toEqual([1, 2, 3, 4, 5, 6])
  expect(all[0]).toEqual({ id: 1, at: T - 27 * HOUR, task: null, text: "Daychain project engine online" })
  expect(all[3]).toEqual({ id: 4, at: T - 3 * HOUR + 60_001, task: "A-1.1", text: "refused (check): error: the first failing line" })
  expect((await host.events(2, 2)).map(e => e.id)).toEqual([3, 4])
  expect(await host.events(6, 10)).toEqual([])
})

test("patches are read for one task", async () => {
  expect(await host.patch("A-1.1")).toEqual({ patch: "code diff", tests: "tests diff" })
  expect(await host.patch("A-1.2")).toEqual({ patch: "", tests: "tests diff" })
  expect(await host.patch("' OR 1=1 --")).toEqual({ patch: "", tests: "" })
})

test("spend is summed per day, role and model", async () => {
  const s = await host.spend()
  expect(s.total).toBe(0.5 + 0.25 + 0.125 + 1 + 4 + 0.0625 + 8 + 0.03125 + 0.5)
  expect(s.today).toBe(s.total - 0.75)
  expect(s.cap).toBe(50)
  // Refused and interrupted attempts: 3, 6 and 9.
  expect(s.wasted).toBe(0.125 + 0.5625 + 0.03125)
  expect(s.days.length).toBe(2)
  expect(s.days[0]).toMatchObject({ cost: 0.75, merged: 0 })
  expect(s.days[1]).toMatchObject({ cost: s.today, merged: 1 })
  expect(s.days[0]!.day < s.days[1]!.day).toBe(true)
  expect(s.days[1]!.day).toMatch(/^2026-01-15$/)
  expect(s.roles).toEqual([
    { role: "senior", model: "model-d", cost: 1, tokens: 4, attempts: 1, accepted: 1 },
    { role: "lead", model: "model-a", cost: 0.78125, tokens: 1318, attempts: 2, accepted: 1 },
    { role: "worker", model: "model-c", cost: 0.6875, tokens: 124, attempts: 2, accepted: 0 },
    { role: "director", model: "model-e", cost: 0, tokens: 0, attempts: 1, accepted: 1 },
    { role: "reviewer", model: "model-b", cost: 0, tokens: 0, attempts: 1, accepted: 1 },
  ])
})

test("a changed task file is read again and a broken one keeps its last good content", async () => {
  const path = join(repo, "plan/tasks/A-2.1.yaml")
  writeFileSync(path, "id: A-2.1\ntitle: A new title\ngoal: New goal\naccept: [One]\npaths: [src/new.ts, 7]\n")
  utimesSync(path, new Date(T / 1000 + 100), new Date(T / 1000 + 100))
  let t = (await host.snapshot()).tasks.find(x => x.id === "A-2.1")!
  expect(t).toMatchObject({ title: "A new title", goal: "New goal", accept: ["One"], paths: ["src/new.ts"], phase: "code" })
  writeFileSync(path, "id: A-2.1\ntitle: [half written")
  utimesSync(path, new Date(T / 1000 + 200), new Date(T / 1000 + 200))
  t = (await host.snapshot()).tasks.find(x => x.id === "A-2.1")!
  expect(t.title).toBe("A new title")
  taskFile("A-9.9")
  expect((await host.snapshot()).tasks.some(x => x.id === "A-9.9")).toBe(true)
})

test("actions go to the host's routes with the generation it reported", async () => {
  const posts = () => calls.filter(c => c.method === "POST")
  expect(await host.act({ kind: "pause" }, "Sam")).toEqual({ ok: true, note: "Paused. No new work starts." })
  expect(await host.act({ kind: "resume" }, "Sam")).toEqual({ ok: true, note: "Resumed. Work starts again." })
  expect(await host.act({ kind: "idea", text: "  Gift cards  " }, "Sam")).toEqual({ ok: true, note: "The idea is queued for the architect." })
  expect(await host.act({ kind: "direct", text: "Reminders first." }, "Sam")).toEqual({ ok: true, note: "The director will look at the whole plan." })
  expect(posts().map(c => [c.path, c.body])).toEqual([
    ["/api/pause", '{"on":true}'],
    ["/api/pause", '{"on":false}'],
    ["/api/idea", '{"text":"Gift cards"}'],
    ["/api/direct", '{"text":"Reminders first."}'],
  ])
  for (const c of posts()) expect([c.generation, c.type]).toEqual(["gen-1", "application/json"])

  // Texts the host would refuse are never sent.
  const sent = posts().length
  expect((await host.act({ kind: "idea", text: "x".repeat(601) }, "Sam")).ok).toBe(false)
  expect((await host.act({ kind: "idea", text: "   " }, "Sam")).ok).toBe(false)
  expect((await host.act({ kind: "direct", text: "x".repeat(4001) }, "Sam")).ok).toBe(false)
  expect((await host.act({ kind: "direct", text: "a\0b" }, "Sam")).ok).toBe(false)
  expect(posts().length).toBe(sent)

  // The host's refusals come back as a sentence.
  answer = () => Response.json({ ok: false }, { status: 409 })
  expect(await host.act({ kind: "resume" }, "Sam")).toEqual({ ok: false, note: "The engine is held for a check and cannot be resumed from here." })
  answer = () => Response.json({ ok: false }, { status: 400 })
  expect(await host.act({ kind: "direct", text: "Again" }, "Sam")).toEqual({ ok: false, note: "The director is already asked to look at the plan." })
  answer = () => null
  // A host that restarted has a new generation; the fresh report before each action picks it up.
  report = { ...report, engine: { generation: "gen-2", paused: false, reason: "" } }
  expect(await host.act({ kind: "pause" }, "Sam")).toEqual({ ok: false, note: "The engine restarted or is shutting down. Try again." })
  expect(posts().at(-1)!.generation).toBe("gen-2")
  report = { ...report, engine: { generation: "gen-1", paused: false, reason: "" } }
})

test("a question says who it is for and which asking it is", async () => {
  const line = writer.prepare("INSERT INTO event(id, at, task, text) VALUES(?,?,?,?)")
  const asked = async (id: string) => (await host.snapshot()).questions.find(q => q.id === id)
  // No line about it: shown to the owner, without a mark.
  expect(await asked("A-3.2")).toMatchObject({ for: "owner", asked: "" })
  // The engine passed it to its director: it is one agent asking another.
  line.run(50, T, "A-3.2", "goes to the director")
  expect(await asked("A-3.2")).toMatchObject({ for: "agent", asked: "50" })
  writer.run("INSERT INTO setting VALUES('question:A-1.2', ?)", [JSON.stringify({ q: "Which way should the list be sorted?", background: "", options: [] })])
  line.run(51, T, "A-1.2", "the architect asks the director")
  expect(await asked("A-1.2")).toMatchObject({ for: "agent", asked: "51" })
  line.run(52, T, "A-1.2", "every model on the ladder failed: goes to the director")
  expect(await asked("A-1.2")).toMatchObject({ for: "agent", asked: "52" })
  // Asked of the owner, and later asked again: the newest line counts, and each asking has its own mark.
  line.run(53, T, "A-3.2", "needs you: One part keeps failing. How should we go on?")
  expect(await asked("A-3.2")).toMatchObject({ for: "owner", asked: "53" })
  line.run(54, T, "A-3.2", "tests, try 1/3: model-a (plan)")
  line.run(55, T, "A-3.2", "needs you: One part keeps failing. How should we go on?")
  expect(await asked("A-3.2")).toMatchObject({ for: "owner", asked: "55" })
  // A plan decision that is due has no line and is the owner's.
  expect(await asked("D-1")).toMatchObject({ for: "owner", asked: "" })
  writer.run("DELETE FROM event WHERE id >= 50")
  writer.run("DELETE FROM setting WHERE name = 'question:A-1.2'")
})

test("an engine that paused itself names its line for as long as that pause lasts", async () => {
  const line = writer.prepare("INSERT INTO event(id, at, task, text) VALUES(?,?,?,?)")
  const held = async () => (clock.advance(31_000), (await host.snapshot()).held)
  line.run(60, T - 5 * 60_000, "A-1.2", "Dispatch held for reconciliation. No automatic replay.")
  // The line alone says nothing while the engine runs.
  expect(await held()).toBeNull()
  report = { ...report, paused: true }
  expect(await held()).toEqual({ id: 60, at: T - 5 * 60_000, text: "Dispatch held for reconciliation. No automatic replay." })
  // A newer pause by a person is not the engine's own.
  line.run(61, T, null, "Paused Daychain admissions")
  expect(await held()).toBeNull()
  line.run(62, T, "A-1.2", "PAUSED: model-c does not receive tool results. Choose another model for this role, then press Start")
  expect((await held())?.id).toBe(62)
  line.run(63, T, null, "Resumed Daychain admissions")
  expect(await held()).toBeNull()
  writer.run("DELETE FROM event WHERE id >= 60")
  report = { ...report, paused: false }
  clock.advance(31_000)
  await host.snapshot()
})

test("one failed report is not an outage, and it is asked for again soon", async () => {
  const gets = () => calls.filter(c => c.path === "/api/report").length
  const good = report
  clock.advance(31_000)
  expect((await host.snapshot()).state).toBe("running")
  // The host gives an answer that is no report. Its last one still counts, and the failure is not kept for thirty seconds.
  report = {}
  clock.advance(31_000)
  const before = gets()
  expect((await host.snapshot()).state).toBe("running")
  expect(gets()).toBe(before + 1)
  await host.snapshot()
  expect(gets()).toBe(before + 1)
  clock.advance(6000)
  expect((await host.snapshot()).state).toBe("running")
  expect(gets()).toBe(before + 2)
  // After a minute without a report the engine is unreachable.
  clock.advance(25_000)
  expect((await host.snapshot()).state).toBe("unreachable")
  // The first answer puts it right again.
  report = good
  clock.advance(6000)
  expect((await host.snapshot()).state).toBe("running")
})

test("a plan folder that is away is a failed read, and nothing is removed or closed because of it", async () => {
  const store = openStore(":memory:")
  const sync = createSync({ store, bus: recordingBus().bus, adapter: host, workstream: { id: "w", name: "W" }, now: clock.now })
  await sync.catchUp()
  const tasks = store.tasks("w").length
  expect(tasks).toBeGreaterThan(10)
  const open = store.attention("w", true).map(a => a.id)
  expect(open.some(id => id.startsWith("w:q:D-1:"))).toBe(true)

  renameSync(join(repo, "plan"), join(repo, "plan.away"))
  await expect(host.snapshot()).rejects.toThrow("The plan in the engine's repository cannot be read.")
  for (let i = 0; i < 3; i++) {
    clock.advance(3000)
    expect((await sync.pass()).ok).toBe(false)
  }
  expect(store.tasks("w").length).toBe(tasks)
  expect(store.workstream("w")).toMatchObject({ state: "unreachable", reason: "The engine's records cannot be read." })
  expect(store.attention("w", true).map(a => a.id)).toEqual(open)
  // Only the tasks folder is away: the same.
  renameSync(join(repo, "plan.away"), join(repo, "plan"))
  renameSync(join(repo, "plan/tasks"), join(repo, "plan/tasks.away"))
  await expect(host.snapshot()).rejects.toThrow()
  renameSync(join(repo, "plan/tasks.away"), join(repo, "plan/tasks"))

  clock.advance(3000)
  expect((await sync.pass()).ok).toBe(true)
  expect(store.tasks("w").length).toBe(tasks)
  expect(store.attention("w", true).map(a => a.id)).toEqual(open)
  expect(store.attention("w").filter(a => a.resolvedBy === "system")).toEqual([])
  store.close()
})

test("a project that has no plan yet is an empty engine, not a failed read", async () => {
  const fresh = join(dir, "fresh.db")
  const made = new Database(fresh, { create: true })
  made.exec(`CREATE TABLE task(id TEXT PRIMARY KEY, state TEXT NOT NULL, step INTEGER NOT NULL DEFAULT 0, tests_patch TEXT, patch TEXT, last_fail TEXT,
      base TEXT, commit_id TEXT, changed INTEGER, position INTEGER, phase TEXT, role TEXT, budget REAL, held INTEGER DEFAULT 0);
    CREATE TABLE attempt(id INTEGER PRIMARY KEY, task TEXT NOT NULL, kind TEXT NOT NULL);
    CREATE TABLE request(id INTEGER PRIMARY KEY, attempt INTEGER NOT NULL, at INTEGER NOT NULL, fresh INTEGER, cached INTEGER, written INTEGER, output INTEGER, cost REAL NOT NULL DEFAULT 0);
    CREATE TABLE event(id INTEGER PRIMARY KEY, at INTEGER NOT NULL, task TEXT, text TEXT NOT NULL);
    CREATE TABLE setting(name TEXT PRIMARY KEY, value TEXT NOT NULL);`)
  made.close()
  const empty = createHost({ socket, db: fresh, repo: join(dir, "no-such-repo"), now: clock.now })
  expect(await empty.snapshot()).toMatchObject({ tasks: [], questions: [], held: null })
  empty.close()
})

test("without the socket the database still gives the whole picture", async () => {
  server!.stop(true)
  server = null
  // The last report counts for a minute. After that the engine is unreachable.
  clock.advance(61_000)
  const s = await host.snapshot()
  expect(s).toMatchObject({ state: "unreachable", reason: "The engine does not answer. This is what its records show.", branch: "", repo: "example-repo" })
  // The daily limit falls back to the host's stored setting.
  expect(s.spend.cap).toBe(40)
  expect(s.tasks.length).toBe(12)
  expect(s.tasks.find(t => t.id === "A-2.2")).toMatchObject({ state: "waiting", blocked: ["A-1.2"] })
  expect(s.questions.length).toBe(2)
  expect((await host.attempts(0, [], 100)).length).toBe(7)
  expect((await host.spend()).cap).toBe(40)
  expect(await host.act({ kind: "pause" }, "Sam")).toEqual({ ok: false, note: "The engine does not answer. Nothing was changed." })

  // And it notices when the host is back.
  serve()
  clock.advance(31_000)
  expect((await host.snapshot()).state).toBe("running")
})

test("the database is only ever read", async () => {
  const other = createHost({ socket, db: dbPath, repo, now: clock.now })
  await other.snapshot()
  const changes = () => (writer.query("SELECT (SELECT count(*) FROM task) + (SELECT count(*) FROM setting) + (SELECT count(*) FROM event) + (SELECT count(*) FROM attempt) + (SELECT count(*) FROM request) n").get() as { n: number }).n
  const before = changes()
  await other.attempts(0, [], 10)
  await other.events(0, 10)
  await other.patch("A-1.1")
  await other.spend()
  expect(changes()).toBe(before)
  other.close()
  // A read-only connection refuses writes outright.
  const probe = new Database(dbPath, { readonly: true })
  expect(() => probe.run("INSERT INTO setting VALUES('x', 'y')")).toThrow()
  probe.close()
})

test("a missing database is an error, not an empty engine", async () => {
  const missing = createHost({ socket, db: join(dir, "nope.db"), repo, now: clock.now })
  await expect(missing.snapshot()).rejects.toThrow()
  await expect(missing.events(0, 1)).rejects.toThrow()
  missing.close()
})
