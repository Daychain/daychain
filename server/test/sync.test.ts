import { afterAll, expect, test } from "bun:test"
import { join } from "node:path"
import type { EngineAdapter, EngineAttempt, EngineEvent, EngineTask } from "../src/adapters/adapter"
import { createFixture } from "../src/adapters/fixture"
import type { NarrateContext } from "../src/narrate"
import type { PolicyContext, PolicyResult } from "../src/policy"
import type { Attempt, Attention, Live, Message, Task } from "../src/protocol"
import { openStore } from "../src/store"
import { activity, createSync, matchAttempt, taskStatus } from "../src/sync"
import { assignSeats, seatName } from "../src/team"
import { recordingBus, removeTempDirs, tempDir, testClock } from "./helpers"

afterAll(removeTempDirs)

const MINUTE = 60_000
const WS = { id: "demo", name: "Demo" }

// These tests are about sync itself, so every event becomes one plain notice and nothing is decided
// unless a test brings its own policy. The real narrator and policy have their own test files.
const plain = (c: NarrateContext): Message => ({ id: c.id, workstream: c.workstream, thread: c.thread, kind: "notice", author: "system", to: [], body: c.event.text, evidence: [{ kind: "event", ref: String(c.event.id) }], at: c.event.at })
const nothing = (): PolicyResult => ({ attention: [], decisions: [] })

function setup(path = ":memory:", clock = testClock(), policy: (ctx: PolicyContext) => PolicyResult = nothing) {
  const store = openStore(path)
  const adapter = createFixture({ now: clock.now })
  const rec = recordingBus()
  const sync = createSync({ store, bus: rec.bus, adapter, workstream: WS, now: clock.now, chunk: 40, narrate: plain, policy })
  return { store, adapter, sync, clock, ...rec }
}

const question = (ctx: PolicyContext, task: string | null): Attention => ({
  id: `${ctx.workstream}:q:${ctx.questions[0]!.id}`, workstream: ctx.workstream, kind: "question", class: "promise", task,
  title: "A promise to customers", body: ctx.questions[0]!.question, options: [], opened: ctx.now, resolved: null, resolvedBy: null, answer: null,
})

test("a first sync of the fixture brings everything over, in chunks", async () => {
  const { store, adapter, sync, take, clock } = setup()
  const first = await sync.pass()
  expect(first).toMatchObject({ ok: true, caughtUp: false })
  expect(first.changes.attempts).toBe(40)
  expect(first.changes.messages).toBe(0)
  const total = await sync.catchUp()
  expect(total.caughtUp).toBe(true)

  const attempts = await adapter.attempts(0, [], 100_000)
  const events = await adapter.events(0, 100_000)
  const snapshot = await adapter.snapshot()
  expect(store.tasks("demo").length).toBe(40)
  expect(store.seatRows("demo").length).toBe(attempts.length)
  expect(store.messageCount("demo")).toBe(events.length)
  expect(store.cursor("demo", "attempt")).toBe(attempts.length)
  expect(store.cursor("demo", "event")).toBe(events.length)

  // Engine states become the five statuses.
  const w = store.workstream("demo")!
  expect(w).toMatchObject({ id: "demo", name: "Demo", engine: "fixture", repo: "harbor", branch: "main", state: "running", reason: "Working on 6 tasks.", waiting: 0, synced: clock.start })
  expect(w.counts.done).toBe(18)
  expect(w.counts.canceled).toBe(2)
  expect(w.counts.in_review).toBe(1)
  expect(w.counts.in_progress).toBe(7)
  expect(w.counts.todo).toBe(12)
  expect(w.spend).toEqual(snapshot.spend)
  expect(store.workstreamExtra("demo")).toEqual({ direction: snapshot.direction.text, stateSince: clock.start, epoch: snapshot.epoch })

  const byId = new Map(store.tasks("demo").map(t => [t.id, t]))
  expect(byId.get("T2-03.1")).toMatchObject({ status: "in_review", stage: "sign-off", reason: "Waiting for the validator", waiting: false })
  expect(byId.get("T1-04.3")).toMatchObject({ status: "in_progress", stage: "blocked" })
  expect(byId.get("T1-04.3")!.reason).toContain("picked slot")
  expect(byId.get("T1-04.4")).toMatchObject({ status: "todo", stage: "blocked", reason: "Blocked by T1-04.3", blockedBy: ["T1-04.3"] })
  expect(byId.get("T1-05.4")).toMatchObject({ status: "todo", stage: "blocked", blockedBy: ["D1-1"] })
  expect(byId.get("T2-04.1")).toMatchObject({ status: "todo", stage: "tests", reason: "Ready to start.", blockedBy: [] })
  expect(byId.get("T0-01.1")!.reason).toMatch(/^Merged as [0-9a-f]{8}$/)
  expect(byId.get("T1-02.3")).toMatchObject({ status: "canceled", reason: "Canceled." })
  const coding = byId.get("T1-05.1")!
  expect(coding).toMatchObject({ status: "in_progress", stage: "code" })
  expect(coding.reason).toMatch(/^[A-Z][a-z]+ is writing the code\.$/)
  expect(coding.agents[0]).toMatch(/^worker-\d$/)
  expect(coding.agents.length).toBe(3)
  // Order, cost and detail come from the engine.
  expect(store.tasks("demo").map(t => t.id)).toEqual(snapshot.tasks.map(t => t.id))
  const engine = snapshot.tasks.find(t => t.id === "T1-01.2")!
  const detail = store.taskDetail("demo", "T1-01.2")!
  expect(detail.task).toMatchObject({ cost: engine.cost, tokens: engine.tokens, tries: 5, updated: engine.changed })
  expect(detail).toMatchObject({ goal: engine.goal, accept: engine.accept, paths: engine.paths, commit: engine.commit, hasPatch: true, hasTests: true })
  expect(detail.attempts.length).toBe(attempts.filter(a => a.task === "T1-01.2").length)

  // Every attempt sits on the seat the pure function gives it, and agents follow from that.
  const seats = assignSeats(attempts)
  for (const row of store.seatRows("demo")) expect(row.agent).toBe(seats.get(row.id)!.agent)
  const agents = store.agents("demo")
  expect(new Set(agents.map(a => a.id))).toEqual(new Set([...seats.values()].map(s => s.agent)))
  const working = agents.filter(a => a.state === "working")
  expect(working.length).toBe(attempts.filter(a => a.outcome === "running").length)
  expect(w.working).toBe(working.length)
  for (const a of agents) {
    const mine = attempts.filter(x => seats.get(x.id)!.agent === a.id)
    const latest = mine.at(-1)!
    expect(a).toMatchObject({
      name: seatName(a.role, Number(a.id.split("-")[1])), role: latest.role, model: latest.model, harness: latest.harness,
      done: mine.filter(x => x.outcome === "accepted").length, refused: mine.filter(x => x.outcome === "rejected").length,
      since: latest.ended ?? latest.started,
    })
    if (latest.task !== "DIRECTION") expect(a.activity).toContain(latest.task)
  }
  // An agent points at a task only when its latest attempt was on one, not on a plan item.
  expect(agents.find(a => a.role === "architect")!.task).toBe("T1-04.3")
  for (const a of agents) if (a.task !== null) expect(store.task("demo", a.task)).not.toBeNull()
  expect(agents.filter(a => a.state === "waiting")).toEqual([])

  // The plain narrator turns every event into one notice with a stable id.
  const page = store.messages("demo", { limit: 500 })
  expect(page.items.map(m => m.id)).toEqual(events.map(e => `demo:e${e.id}`))
  const merge = events.find(e => e.text.startsWith("merged into "))!
  expect(store.message(`demo:e${merge.id}`)).toEqual({
    id: `demo:e${merge.id}`, workstream: "demo", thread: merge.task!, kind: "notice", author: "system", to: [], body: merge.text,
    evidence: [{ kind: "event", ref: String(merge.id) }], at: merge.at,
  })
  expect(store.messages("demo", { thread: "general", limit: 500 }).items.length).toBe(events.filter(e => e.task === null).length)

  // What was published adds up to what is stored.
  const live = take()
  const sum = (type: Live["type"], pick: (e: any) => any[]) => live.filter(e => e.type === type).flatMap(pick)
  expect(sum("messages", e => e.messages).length).toBe(events.length)
  expect(new Set(sum("tasks", e => e.tasks).map((t: Task) => t.id)).size).toBe(40)
  expect(live.filter(e => e.type === "workstream").length).toBeGreaterThanOrEqual(1)
  expect(live.some(e => e.type === "attention" || e.type === "decisions")).toBe(false)
  store.close()
})

test("a pass with nothing new changes nothing and publishes nothing", async () => {
  const { store, sync, take } = setup()
  await sync.catchUp()
  take()
  const r = await sync.pass()
  expect(r).toEqual({ ok: true, caughtUp: true, changes: { tasks: 0, attempts: 0, agents: 0, messages: 0, attention: 0, decisions: 0 } })
  expect(take()).toEqual([])
  store.close()
})

test("only what changed is published when time moves on", async () => {
  const { store, adapter, sync, take, clock } = setup()
  await sync.catchUp()
  take()
  const before = new Map(store.tasks("demo").map(t => [t.id, JSON.stringify(t)]))
  const eventsBefore = store.messageCount("demo")

  clock.advance(5 * MINUTE)
  const r = await sync.catchUp()
  const live = take()
  expect(live.map(e => e.type)).toEqual(["workstream", "tasks", "agents", "messages"])
  const tasks = (live[1] as Extract<Live, { type: "tasks" }>).tasks
  const changed = store.tasks("demo").filter(t => before.get(t.id) !== JSON.stringify(t))
  expect(tasks.map(t => t.id).sort()).toEqual(changed.map(t => t.id).sort())
  expect(tasks.length).toBeGreaterThan(0)
  expect(tasks.length).toBeLessThan(15)
  expect(r.changes.tasks).toBe(tasks.length)
  const messages = (live[3] as Extract<Live, { type: "messages" }>).messages
  expect(messages.length).toBe(store.messageCount("demo") - eventsBefore)
  expect(messages.length).toBe((await adapter.events(eventsBefore, 1000)).length)
  const agents = (live[2] as Extract<Live, { type: "agents" }>).agents
  expect(agents.length).toBeLessThan(store.agents("demo").length)
  // Attempts that were running were read again and are closed now.
  expect(store.runningAttempts("demo")).toEqual((await adapter.attempts(0, [], 100_000)).filter(a => a.outcome === "running").map(a => a.id))
  expect((live[0] as Extract<Live, { type: "workstream" }>).workstream.synced).toBe(clock.now())
  store.close()
})

test("a restart with the same store adds nothing and duplicates nothing", async () => {
  const path = join(tempDir(), "control.db")
  const clock = testClock()
  const one = setup(path, clock)
  await one.sync.catchUp()
  const dump = () => {
    const s = openStore(path)
    const out = JSON.stringify([s.tasks("demo"), s.seatRows("demo"), s.agents("demo"), s.messages("demo", { limit: 500 }), s.workstream("demo"), s.cursor("demo", "event")])
    s.close()
    return out
  }
  one.store.close()
  const before = dump()

  const two = setup(path, clock)
  const r = await two.sync.catchUp()
  expect(r.changes).toEqual({ tasks: 0, attempts: 0, agents: 0, messages: 0, attention: 0, decisions: 0 })
  expect(two.take()).toEqual([])
  two.store.close()
  expect(dump()).toBe(before)

  // After the restart, new work continues on the right seats.
  const three = setup(path, clock)
  clock.advance(30 * MINUTE)
  await three.sync.catchUp()
  const attempts = await three.adapter.attempts(0, [], 100_000)
  const seats = assignSeats(attempts)
  expect(three.store.seatRows("demo").length).toBe(attempts.length)
  for (const row of three.store.seatRows("demo")) expect(row.agent).toBe(seats.get(row.id)!.agent)
  expect(three.store.messageCount("demo")).toBe((await three.adapter.events(0, 100_000)).length)
  three.store.close()
})

test("a restart puts a wrongly stored seat right", async () => {
  const path = join(tempDir(), "control.db")
  const clock = testClock()
  const one = setup(path, clock)
  await one.sync.catchUp()
  const victim = one.store.attempts("demo", "T1-01.2").at(-1)!
  const agents = one.store.task("demo", "T1-01.2")!.agents
  expect(agents).toContain(victim.agent)
  one.store.upsertAttempt("demo", { ...victim, agent: "worker-9" })
  one.store.upsertTask({ ...one.store.task("demo", "T1-01.2")!, agents: ["worker-9"] }, one.store.taskDetail("demo", "T1-01.2")!, 9)
  one.store.close()
  const two = setup(path, clock)
  await two.sync.pass()
  expect(two.store.attempt("demo", victim.id)!.agent).toBe(victim.agent)
  expect(two.store.task("demo", "T1-01.2")!.agents).toEqual(agents)
  expect(two.store.agent("demo", "worker-9")).toBeNull()
  two.store.close()
})

test("attention follows the policy: opened, kept, left closed after a person's answer, closed when it is gone", async () => {
  let wanted: (ctx: PolicyContext) => Attention[] = () => []
  const seen: PolicyContext[] = []
  const { store, sync, take, clock } = setup(":memory:", testClock(), ctx => {
    seen.push(ctx)
    return {
      attention: wanted(ctx),
      decisions: ctx.events
        .filter(e => e.event.text.startsWith("signed off by the director"))
        .map(e => ({ id: `demo:d${e.event.id}`, workstream: "demo", task: e.event.task, class: "sensitive_path" as const, by: e.attempt?.agent ?? "system", summary: e.event.text, why: "", at: e.event.at })),
    }
  })
  wanted = ctx => [question(ctx, "T1-05.4")]
  await sync.catchUp()

  // The policy saw the snapshot, the mapped tasks, the open question and the matched events.
  const last = seen.at(-1)!
  expect(last).toMatchObject({ workstream: "demo", now: clock.start, stateSince: clock.start })
  expect(last.tasks.length).toBe(40)
  expect(last.questions).toEqual(last.snapshot.questions)
  const signed = seen.flatMap(c => c.events).find(e => e.event.text.startsWith("signed off by the director"))!
  expect(signed.attempt).toMatchObject({ kind: "sign", role: "director", agent: "director-1" })
  expect(signed.task!.id).toBe("T2-01.1")
  expect(store.decisions("demo")).toEqual([{ id: `demo:d${signed.event.id}`, workstream: "demo", task: "T2-01.1", class: "sensitive_path", by: "director-1", summary: signed.event.text, why: "", at: signed.event.at }])

  const item = store.attention("demo", true)
  expect(item.length).toBe(1)
  expect(item[0]).toMatchObject({ id: "demo:q:D1-1", task: "T1-05.4", opened: clock.start, resolved: null })
  expect(store.task("demo", "T1-05.4")!.waiting).toBe(true)
  expect(store.tasks("demo").filter(t => t.waiting).length).toBe(1)
  expect(store.workstream("demo")!.waiting).toBe(1)
  const live = take()
  expect(live.filter(e => e.type === "attention").flatMap(e => (e as any).items).map((a: Attention) => a.id)).toEqual(["demo:q:D1-1"])
  expect(live.filter(e => e.type === "decisions").length).toBe(1)

  // Listed again later: nothing changes, and it keeps the time it was first opened.
  clock.advance(1000)
  expect((await sync.pass()).changes.attention).toBe(0)
  expect(store.attentionItem("demo:q:D1-1")!.opened).toBe(clock.start)

  // A person answers. The policy still lists it, but it stays resolved.
  store.resolveAttention("demo:q:D1-1", "Sam", "Promise it for email only", clock.now())
  take()
  const after = await sync.pass()
  expect(after.changes.attention).toBe(0)
  expect(store.attentionItem("demo:q:D1-1")).toMatchObject({ resolvedBy: "Sam", answer: "Promise it for email only" })
  expect(store.task("demo", "T1-05.4")!.waiting).toBe(false)
  expect(store.workstream("demo")!.waiting).toBe(0)
  expect(take().map(e => e.type)).toEqual(["workstream", "tasks"])

  // An item that is no longer wanted is closed by the system.
  wanted = ctx => [{ ...question(ctx, "T2-03.1"), id: "demo:other" }]
  await sync.pass()
  expect(store.task("demo", "T2-03.1")!.waiting).toBe(true)
  // The newest agent of a waiting task waits too, unless it is working.
  const holder = store.task("demo", "T2-03.1")!.agents[0]!
  const agent = store.agent("demo", holder)!
  expect(["waiting", "working"]).toContain(agent.state)
  expect(store.agents("demo").filter(a => a.state === "waiting").map(a => a.id)).toEqual(agent.state === "waiting" ? [holder] : [])
  wanted = () => []
  take()
  // One read that no longer lists it is not proof. The next one that agrees closes it.
  await sync.pass()
  expect(store.attentionItem("demo:other")!.resolved).toBeNull()
  clock.advance(3000)
  await sync.pass()
  expect(store.attentionItem("demo:other")).toMatchObject({ resolvedBy: "system", answer: null, resolved: clock.now() })
  expect(store.task("demo", "T2-03.1")!.waiting).toBe(false)
  expect(take().some(e => e.type === "attention")).toBe(true)
  store.close()
})

test("an engine that cannot be read keeps its data and shows as unreachable", async () => {
  const clock = testClock()
  const store = openStore(":memory:")
  const fixture = createFixture({ now: clock.now })
  let broken = false
  let closed: string[] = []
  const adapter: EngineAdapter = { ...fixture, snapshot: () => (broken ? Promise.reject(new Error("unable to open database file")) : fixture.snapshot()) }
  const rec = recordingBus()
  const policy = (ctx: PolicyContext): PolicyResult => ({
    attention: [question(ctx, null), ...(ctx.snapshot.state === "unreachable" && ctx.now - ctx.stateSince >= 2 * MINUTE ? [{ ...question(ctx, null), id: "demo:engine", kind: "engine" as const }] : [])],
    decisions: [],
  })
  const sync = createSync({ store, bus: rec.bus, adapter, workstream: WS, now: clock.now, policy })
  await sync.catchUp()
  const tasks = JSON.stringify(store.tasks("demo"))
  rec.take()

  broken = true
  clock.advance(3000)
  const r = await sync.catchUp()
  expect(r).toMatchObject({ ok: false, changes: { tasks: 0, attempts: 0, messages: 0 } })
  expect(store.workstream("demo")).toMatchObject({ state: "unreachable", reason: "The engine's records cannot be read.", repo: "harbor" })
  expect(store.workstreamExtra("demo").stateSince).toBe(clock.now())
  expect(JSON.stringify(store.tasks("demo"))).toBe(tasks)
  expect(rec.take().map(e => e.type)).toEqual(["workstream"])
  // The open question is kept, and after two minutes the policy can raise the engine itself.
  clock.advance(2 * MINUTE)
  await sync.pass()
  expect(store.attention("demo", true).map(a => a.id).sort()).toEqual(["demo:engine", "demo:q:D1-1"])

  broken = false
  await sync.pass()
  expect(store.workstream("demo")!.state).toBe("running")
  await sync.pass()
  closed = store.attention("demo").filter(a => a.resolvedBy === "system").map(a => a.id)
  expect(closed).toEqual(["demo:engine"])
  store.close()
})

/** An engine a test steers: its tasks, its state and whether it can be read. Attempts and events are the given lists. */
function steered(attempts: EngineAttempt[] = [], events: EngineEvent[] = []) {
  const clock = testClock()
  const dial = { tasks: [engineTask({ id: "T1" }), engineTask({ id: "T2" })], state: "running" as "running" | "stopped", broken: false, wanted: [] as string[] }
  const order: string[] = []
  const adapter: EngineAdapter = {
    kind: "test",
    snapshot: async () => {
      if (dial.broken) throw new Error("cannot be read")
      return {
        at: clock.now(), epoch: "one", state: dial.state, reason: "", repo: "r", branch: "main", spend: { today: 0, cap: null, total: 0 },
        direction: { text: "", at: 0, asked: false, running: false }, tasks: dial.tasks, questions: [], held: null,
      }
    },
    attempts: async after => (order.push("attempts"), attempts.filter(a => a.id > after)),
    events: async after => (order.push("events"), events.filter(e => e.id > after)),
    patch: async () => ({ patch: "", tests: "" }),
    spend: async () => ({ today: 0, cap: null, total: 0, days: [], roles: [], wasted: 0 }),
    act: async () => ({ ok: false, note: "" }),
    close() {},
  }
  const store = openStore(":memory:")
  const rec = recordingBus()
  const item = (ctx: PolicyContext, id: string): Attention => ({
    id, workstream: "demo", kind: "question", class: "promise", task: "T1", title: "A question", body: "", options: [], opened: ctx.now, resolved: null, resolvedBy: null, answer: null,
  })
  const policy = (ctx: PolicyContext): PolicyResult => ({ attention: dial.wanted.map(id => item(ctx, id)), decisions: [] })
  const sync = createSync({ store, bus: rec.bus, adapter, workstream: WS, now: clock.now, narrate: plain, policy })
  const pass = async () => (clock.advance(3000), await sync.pass())
  return { clock, dial, order, store, pass, ...rec }
}

test("an item that closed itself opens again when its cause is back, and one a person closed does not", async () => {
  const { clock, dial, store, pass, take } = steered()
  dial.wanted = ["demo:q:T1:same", "demo:q:T2:same"]
  await pass()
  const first = clock.now()
  store.resolveAttention("demo:q:T2:same", "Sam", "Yes", clock.now())

  // The engine takes the question back, then asks it again in the same words.
  dial.wanted = []
  await pass()
  await pass()
  expect(store.attentionItem("demo:q:T1:same")).toMatchObject({ resolvedBy: "system" })
  expect(store.task("demo", "T1")!.waiting).toBe(false)
  take()
  dial.wanted = ["demo:q:T1:same", "demo:q:T2:same"]
  await pass()
  expect(store.attentionItem("demo:q:T1:same")).toMatchObject({ resolved: null, resolvedBy: null, answer: null, opened: clock.now() })
  expect(clock.now()).toBeGreaterThan(first)
  expect(store.task("demo", "T1")!.waiting).toBe(true)
  expect(store.workstream("demo")!.waiting).toBe(1)
  const told = take().filter(e => e.type === "attention").flatMap(e => (e as Extract<Live, { type: "attention" }>).items)
  expect(told.map(a => [a.id, a.resolved])).toEqual([["demo:q:T1:same", null]])
  // The answer a person gave stands.
  expect(store.attentionItem("demo:q:T2:same")).toMatchObject({ resolvedBy: "Sam", answer: "Yes" })
  store.close()
})

test("a task or item that one read misses is kept until the next read misses it too", async () => {
  const { dial, store, pass } = steered()
  dial.wanted = ["demo:q:T1:same"]
  await pass()
  const all = dial.tasks

  // One read lists nothing, as when the plan folder is away for a moment. Nothing is removed or closed.
  dial.tasks = []
  dial.wanted = []
  await pass()
  expect(store.tasks("demo").map(t => t.id).sort()).toEqual(["T1", "T2"])
  expect(store.workstream("demo")!.counts.todo).toBe(2)
  expect(store.attentionItem("demo:q:T1:same")!.resolved).toBeNull()
  dial.tasks = all
  dial.wanted = ["demo:q:T1:same"]
  await pass()

  // A failed read in between does not count as agreeing.
  dial.tasks = [all[0]!]
  await pass()
  dial.broken = true
  await pass()
  expect(store.task("demo", "T2")).not.toBeNull()
  dial.broken = false
  await pass()
  expect(store.task("demo", "T2")).toBeNull()
  expect(store.task("demo", "T1")).not.toBeNull()
  store.close()
})

test("a short gap in reading does not restart the clock of the state the engine is in", async () => {
  const { clock, dial, store, pass } = steered()
  dial.state = "stopped"
  await pass()
  const since = store.workstreamExtra("demo").stateSince
  expect(since).toBe(clock.now())

  dial.broken = true
  await pass()
  expect(store.workstream("demo")!.state).toBe("unreachable")
  expect(store.workstreamExtra("demo").stateSince).toBe(clock.now())
  dial.broken = false
  await pass()
  expect(store.workstream("demo")!.state).toBe("stopped")
  expect(store.workstreamExtra("demo").stateSince).toBe(since)

  // After a long gap, or into another state, the clock starts again.
  dial.broken = true
  await pass()
  clock.advance(3 * MINUTE)
  dial.broken = false
  await pass()
  expect(store.workstreamExtra("demo").stateSince).toBe(clock.now())
  dial.broken = true
  await pass()
  dial.broken = false
  dial.state = "running"
  await pass()
  expect(store.workstreamExtra("demo").stateSince).toBe(clock.now())
  store.close()
})

test("events are read before attempts, so an attempt is never older than a line about it", async () => {
  const { order, store, pass } = steered([{ ...attempt(1, 1000, 2000), task: "T1", role: "worker" }], [{ id: 1, at: 2000, task: "T1", text: "x" }])
  await pass()
  expect(order).toEqual(["events", "attempts"])
  expect(store.messageCount("demo")).toBe(1)
  store.close()
})

test("an engine that could never be read still gets a workstream row and closes nothing", async () => {
  const clock = testClock()
  const store = openStore(":memory:")
  const fixture = createFixture({ now: clock.now })
  const adapter: EngineAdapter = { ...fixture, snapshot: () => Promise.reject(new Error("no such file")) }
  const rec = recordingBus()
  store.upsertAttention({ id: "demo:old", workstream: "demo", kind: "question", class: "promise", task: null, title: "t", body: "b", options: [], opened: 1, resolved: null, resolvedBy: null, answer: null })
  const sync = createSync({ store, bus: rec.bus, adapter, workstream: WS, now: clock.now })
  expect((await sync.pass()).ok).toBe(false)
  expect(store.workstream("demo")).toMatchObject({ state: "unreachable", engine: "fixture", waiting: 1 })
  expect(store.attentionItem("demo:old")!.resolved).toBeNull()
  store.close()
})

test("a different engine history replaces the copy", async () => {
  const clock = testClock()
  const { store, sync } = setup(":memory:", clock)
  await sync.catchUp()
  const before = store.messageCount("demo")
  store.upsertMessage({ id: "demo:e999999", workstream: "demo", thread: "general", kind: "notice", author: "system", to: [], body: "left over", evidence: [], at: 1 })

  // A fixture created half an hour later is anchored later: same ids, other times.
  const later = testClock(clock.start + 30 * MINUTE)
  const rec = recordingBus()
  const next = createSync({ store, bus: rec.bus, adapter: createFixture({ now: later.now }), workstream: WS, now: later.now, narrate: plain, policy: nothing })
  await next.catchUp()
  expect(store.message("demo:e999999")).toBeNull()
  expect(store.messageCount("demo")).toBe(before)
  expect(store.message("demo:e1")!.at).toBeGreaterThan(clock.start - 71 * 60 * MINUTE)
  expect(store.tasks("demo").length).toBe(40)
  expect(store.workstreamExtra("demo").epoch).toBe(`fixture:${later.start}`)
  store.close()
})

test("actions on the engine show up on the next pass", async () => {
  const { store, adapter, sync, take, clock } = setup()
  await sync.catchUp()
  take()
  await adapter.act({ kind: "pause" }, "Sam")
  clock.advance(3000)
  await sync.pass()
  expect(store.workstream("demo")).toMatchObject({ state: "paused", reason: "Paused. No new work starts." })
  expect(store.workstreamExtra("demo").stateSince).toBe(clock.now())
  const live = take()
  expect(live.map(e => e.type)).toEqual(["workstream", "messages"])
  expect((live[1] as Extract<Live, { type: "messages" }>).messages.map(m => m.body)).toEqual(["Paused Daychain admissions"])
  store.close()
})

test("start runs passes until stop", async () => {
  const { store, sync, clock } = setup()
  sync.start(5)
  sync.start(5)
  const until = async (there: () => boolean) => { for (const end = performance.now() + 4000; !there() && performance.now() < end; ) await Bun.sleep(5) }
  await until(() => store.tasks("demo").length === 40)
  expect(store.tasks("demo").length).toBe(40)
  await Bun.sleep(30)
  const synced = store.workstream("demo")!.synced
  clock.advance(1000)
  await until(() => store.workstream("demo")!.synced !== synced)
  expect(store.workstream("demo")!.synced).toBe(synced + 1000)
  sync.stop()
  await Bun.sleep(20)
  clock.advance(1000)
  await Bun.sleep(30)
  expect(store.workstream("demo")!.synced).toBe(synced + 1000)
  store.close()
})

test("a long history is read in bounded passes, quickly", async () => {
  // 3,000 attempts by many overlapping agents and 4,000 events on 300 tasks.
  const attempts: EngineAttempt[] = []
  const events: EngineEvent[] = []
  const roles = ["worker", "worker", "worker", "senior", "lead", "reviewer", "reviewer", "architect"]
  for (let id = 1; id <= 3000; id++) {
    const started = id * 1000
    attempts.push({
      id, task: `T-${id % 300}`, kind: id % 3 ? "code" : "review", role: roles[id % roles.length]!, model: "m", harness: "h", started,
      ended: started + 9000 + (id % 7) * 3000, outcome: id % 4 ? "accepted" : "rejected", reason: "", detail: "x".repeat(500), cost: 0.01, tokens: 100,
    })
  }
  for (let id = 1; id <= 4000; id++) events.push({ id, at: id * 750, task: id % 10 ? `T-${id % 300}` : null, text: `line ${id}` })
  const tasks = Array.from({ length: 300 }, (_, i) => engineTask({ id: `T-${i}`, state: i % 2 ? "done" : "ready" }))
  let largest = 0
  const adapter: EngineAdapter = {
    kind: "test",
    snapshot: async () => ({
      at: 0, epoch: "big", state: "running", reason: "Working.", repo: "r", branch: "main", spend: { today: 0, cap: null, total: 30 },
      direction: { text: "", at: 0, asked: false, running: false }, tasks, questions: [], held: null,
    }),
    attempts: async (after, _also, limit) => {
      const out = attempts.slice(after, after + limit)
      largest = Math.max(largest, out.length)
      return out
    },
    events: async (after, limit) => events.slice(after, after + limit),
    patch: async () => ({ patch: "", tests: "" }),
    spend: async () => ({ today: 0, cap: null, total: 0, days: [], roles: [], wasted: 0 }),
    act: async () => ({ ok: false, note: "" }),
    close() {},
  }
  const store = openStore(":memory:")
  const rec = recordingBus()
  const sync = createSync({ store, bus: rec.bus, adapter, workstream: WS, now: () => 5_000_000 })
  const started = performance.now()
  let passes = 0
  let slowest = 0
  for (;;) {
    const t = performance.now()
    const r = await sync.pass()
    slowest = Math.max(slowest, performance.now() - t)
    passes++
    if (r.caughtUp) break
  }
  // Generous limits: a query that grows with the square of the history takes minutes here, not a second.
  expect(performance.now() - started).toBeLessThan(20_000)
  expect(slowest).toBeLessThan(2_000)
  expect(largest).toBe(200)
  expect(passes).toBe(3000 / 200 + 4000 / 200 + 1)
  expect(store.seatRows("demo").length).toBe(3000)
  expect(store.messageCount("demo")).toBe(4000)
  const seats = assignSeats(attempts)
  expect(store.agents("demo").length).toBe(new Set([...seats.values()].map(s => s.agent)).size)
  const agent = store.agent("demo", "reviewer-1")!
  const mine = attempts.filter(a => seats.get(a.id)!.agent === "reviewer-1")
  expect(agent).toMatchObject({ done: mine.filter(a => a.outcome === "accepted").length, refused: mine.filter(a => a.outcome === "rejected").length, since: mine.at(-1)!.ended! })
  expect(store.task("demo", "T-7")!.agents).toEqual([...new Set(attempts.filter(a => a.task === "T-7").reverse().map(a => seats.get(a.id)!.agent))])
  store.close()
}, 30_000)

const engineTask = (over: Partial<EngineTask>): EngineTask => ({
  id: "T1", title: "t", state: "ready", phase: "tests", blocked: [], goal: "", accept: [], paths: [], approve: false, lastFail: "",
  commit: "", hasPatch: false, hasTests: false, changed: 0, cost: 0, tokens: 0, tries: 0, ...over,
})

test("every engine state maps to a status, a stage and a reason", () => {
  expect(taskStatus(engineTask({}), null)).toEqual({ status: "todo", stage: "tests", reason: "Ready to start." })
  expect(taskStatus(engineTask({ phase: "code" }), null)).toEqual({ status: "todo", stage: "code", reason: "Ready to start." })
  expect(taskStatus(engineTask({ state: "waiting", blocked: ["A", "B"] }), null)).toEqual({ status: "todo", stage: "blocked", reason: "Blocked by A, B" })
  expect(taskStatus(engineTask({ state: "waiting", blocked: ["A", "B", "C", "D", "E"] }), null).reason).toBe("Blocked by A, B, C and 2 more")
  expect(taskStatus(engineTask({ state: "held" }), null)).toEqual({ status: "todo", stage: "blocked", reason: "On hold." })
  expect(taskStatus(engineTask({ state: "running", phase: "tests" }), { name: "Quin", kind: "tests" })).toEqual({ status: "in_progress", stage: "tests", reason: "Quin is writing the tests." })
  expect(taskStatus(engineTask({ state: "running", phase: "review" }), { name: "Greta", kind: "review" })).toEqual({ status: "in_progress", stage: "review", reason: "Greta is reviewing the work." })
  expect(taskStatus(engineTask({ state: "running", phase: "check" }), { name: "Quin", kind: "tests" })).toEqual({ status: "in_progress", stage: "tests", reason: "Quin is writing the tests." })
  expect(taskStatus(engineTask({ state: "running", phase: "check" }), null)).toEqual({ status: "in_progress", stage: "review", reason: "The automatic checks are running." })
  expect(taskStatus(engineTask({ state: "running", phase: "spec" }), null)).toEqual({ status: "in_progress", stage: "", reason: "In progress." })
  expect(taskStatus(engineTask({ state: "approval", phase: "merge" }), null)).toEqual({ status: "in_review", stage: "sign-off", reason: "Waiting for the validator" })
  expect(taskStatus(engineTask({ state: "stuck", tries: 3, lastFail: "\nFAIL a > b\nmore" }), null)).toEqual({ status: "in_progress", stage: "blocked", reason: "FAIL a > b" })
  expect(taskStatus(engineTask({ state: "stuck" }), null)).toEqual({ status: "todo", stage: "blocked", reason: "Every attempt failed. The director decides what happens next." })
  expect(taskStatus(engineTask({ state: "done", commit: "0123456789abcdef" }), null)).toEqual({ status: "done", stage: "", reason: "Merged as 01234567" })
  expect(taskStatus(engineTask({ state: "done" }), null).reason).toBe("Done.")
  expect(taskStatus(engineTask({ state: "cancelled" }), null)).toEqual({ status: "canceled", stage: "", reason: "Canceled." })
})

const attempt = (id: number, started: number, ended: number | null, over: Partial<Attempt> = {}): Attempt => ({
  id, task: "T1", kind: "code", role: "worker", agent: "worker-1", model: "m", harness: "h", started, ended,
  outcome: ended === null ? "running" : "accepted", reason: "", detail: "", cost: 0, tokens: 0, ...over,
})
const event = (at: number): EngineEvent => ({ id: 1, at, task: "T1", text: "x" })

test("an event is matched to the attempt it belongs to", () => {
  const list = [attempt(3, 500, null), attempt(2, 200, 400), attempt(1, 0, 100)]
  expect(matchAttempt(event(50), list)!.id).toBe(1)
  expect(matchAttempt(event(101), list)!.id).toBe(1)
  expect(matchAttempt(event(190), list)!.id).toBe(2)
  expect(matchAttempt(event(402), list)!.id).toBe(2)
  // Just before an attempt starts, the event still belongs to the one that ended, unless the start is nearer.
  expect(matchAttempt(event(499), list)!.id).toBe(3)
  expect(matchAttempt(event(9000), list)!.id).toBe(3)
  // An attempt that starts long after the event is not its attempt.
  expect(matchAttempt(event(10), [attempt(4, 5000, null)])).toBeNull()
  expect(matchAttempt(event(10), [])).toBeNull()
})

test("an agent's activity line comes from its attempt", () => {
  expect(activity(attempt(1, 0, null, { kind: "tests" }))).toBe("Writing the tests for T1.")
  expect(activity(attempt(1, 0, 5))).toBe("Code for T1 finished.")
  expect(activity({ ...attempt(1, 0, 5, { kind: "direct" }), task: "DIRECTION" })).toBe("Review of the plan finished.")
  expect(activity({ ...attempt(1, 0, null, { kind: "direct" }), task: "DIRECTION" })).toBe("Looking at the whole plan.")
  expect(activity(attempt(1, 0, 5, { outcome: "rejected", reason: "review" }))).toBe("Code for T1 was refused (review).")
  expect(activity(attempt(1, 0, 5, { outcome: "infra", reason: "no model answer", kind: "review" }))).toBe("Review for T1 was interrupted (no model answer).")
  // The director answering a question, and a kind this service has no words for: never the engine's raw label.
  expect(activity(attempt(1, 0, null, { kind: "settle" }))).toBe("Answering a question for T1.")
  expect(activity(attempt(1, 0, 5, { kind: "settle" }))).toBe("The answer for T1 finished.")
  expect(activity(attempt(1, 0, null, { kind: "zz_new" }))).toBe("Working for T1.")
  expect(activity(attempt(1, 0, 5, { kind: "zz_new" }))).toBe("Work for T1 finished.")
})
