import { Database } from "bun:sqlite"
import { afterAll, expect, test } from "bun:test"
import { join } from "node:path"
import type { Agent, Attempt, Attention, ChatMessage, Message, Task, Workstream } from "../src/protocol"
import { SCHEMA_VERSION, openStore, type TaskFacts } from "../src/store"
import { removeTempDirs, tempDir } from "./helpers"

afterAll(removeTempDirs)

const ws: Workstream = {
  id: "w", name: "W", engine: "fixture", repo: "r", branch: "main", state: "running", reason: "Working.",
  counts: { todo: 1, in_progress: 0, in_review: 0, done: 0, canceled: 0 }, waiting: 0, working: 0,
  spend: { today: 1.5, cap: null, total: 3 }, synced: 10,
}
const task = (id = "T1", over: Partial<Task> = {}): Task => ({
  workstream: "w", id, title: "Title", status: "todo", stage: "tests", waiting: false, reason: "Ready to start.",
  blockedBy: [], agents: [], cost: 0, tokens: 0, tries: 0, updated: 5, ...over,
})
const facts: TaskFacts = { goal: "Goal", accept: ["a"], paths: ["src/x.ts"], commit: "", hasPatch: false, hasTests: false }
const attempt = (id: number, over: Partial<Attempt> = {}): Attempt => ({
  id, task: "T1", kind: "code", role: "worker", agent: "worker-1", model: "m", harness: "h", started: id * 10, ended: null,
  outcome: "running", reason: "", detail: "", cost: 0, tokens: 0, ...over,
})
const message = (n: number, over: Partial<Message> = {}): Message => ({
  id: `w:e${n}`, workstream: "w", thread: "T1", kind: "notice", author: "system", to: [], body: `line ${n}`,
  evidence: [{ kind: "event", ref: String(n) }], at: 1000 + n, ...over,
})

test("migrations run once and a newer store is refused", () => {
  const path = join(tempDir(), "control.db")
  openStore(path).close()
  const raw = new Database(path)
  const rows = () => raw.query("SELECT version FROM migration ORDER BY version").all() as { version: number }[]
  expect(rows().map(r => r.version)).toEqual(Array.from({ length: SCHEMA_VERSION }, (_, i) => i + 1))
  expect((raw.query("PRAGMA journal_mode").get() as { journal_mode: string }).journal_mode).toBe("wal")

  const s = openStore(path)
  s.set("kept", "yes")
  s.close()
  expect(rows().length).toBe(SCHEMA_VERSION)
  const again = openStore(path)
  expect(again.get("kept")).toBe("yes")
  again.close()

  raw.run("INSERT INTO migration VALUES(?, 0)", [SCHEMA_VERSION + 1])
  raw.close()
  expect(() => openStore(path)).toThrow("newer version")
})

test("upserts say whether the row really changed", () => {
  const s = openStore(":memory:")
  expect(s.upsertWorkstream(ws)).toBe(true)
  expect(s.upsertWorkstream(ws)).toBe(false)
  // A new sync time alone is stored but is not a change.
  expect(s.upsertWorkstream({ ...ws, synced: 99 })).toBe(false)
  expect(s.workstream("w")!.synced).toBe(99)
  expect(s.upsertWorkstream({ ...ws, synced: 99, waiting: 1 })).toBe(true)
  expect(s.upsertWorkstream({ ...ws, synced: 99, waiting: 1, spend: { today: 1.5, cap: 20, total: 3 } })).toBe(true)
  expect(s.workstream("w")).toEqual({ ...ws, synced: 99, waiting: 1, spend: { today: 1.5, cap: 20, total: 3 } })
  expect(s.workstreams().length).toBe(1)

  expect(s.upsertTask(task(), facts, 0)).toBe(true)
  expect(s.upsertTask(task(), facts, 0)).toBe(false)
  expect(s.upsertTask(task("T1", { agents: ["worker-1"] }), facts, 0)).toBe(true)
  expect(s.upsertTask(task("T1", { agents: ["worker-1"] }), { ...facts, hasTests: true }, 0)).toBe(true)
  expect(s.upsertTask(task("T1", { agents: ["worker-1"] }), { ...facts, hasTests: true }, 3)).toBe(true)
  expect(s.setTaskWaiting("w", "T1", true)).toBe(true)
  expect(s.setTaskWaiting("w", "T1", true)).toBe(false)
  expect(s.task("w", "T1")).toEqual(task("T1", { agents: ["worker-1"], waiting: true }))

  expect(s.upsertAttempt("w", attempt(1))).toBe(true)
  expect(s.upsertAttempt("w", attempt(1))).toBe(false)
  expect(s.upsertAttempt("w", attempt(1, { ended: 50, outcome: "accepted", cost: 0.2 }))).toBe(true)
  expect(s.attempt("w", 1)).toEqual(attempt(1, { ended: 50, outcome: "accepted", cost: 0.2 }))

  const agent: Agent = { workstream: "w", id: "worker-1", name: "Mara", role: "worker", model: "m", harness: "h", state: "idle", activity: "x", task: null, since: 1, done: 0, refused: 0 }
  expect(s.upsertAgent(agent)).toBe(true)
  expect(s.upsertAgent(agent)).toBe(false)
  expect(s.upsertAgent({ ...agent, task: "T1" })).toBe(true)
  expect(s.agent("w", "worker-1")).toEqual({ ...agent, task: "T1" })
  expect(s.agents("w")).toEqual([{ ...agent, task: "T1" }])

  expect(s.upsertMessage(message(1))).toBe(true)
  expect(s.upsertMessage(message(1))).toBe(false)
  expect(s.upsertMessage(message(1, { body: "folded" }))).toBe(true)
  expect(s.message("w:e1")!.body).toBe("folded")
  expect(s.messageCount("w")).toBe(1)
  s.close()
})

test("cursors start at zero, are kept, and are cleared with the engine data of their workstream only", () => {
  const s = openStore(":memory:")
  expect(s.cursor("w", "event")).toBe(0)
  s.setCursor("w", "event", 41)
  s.setCursor("w", "attempt", 7)
  s.setCursor("w_2", "event", 5)
  s.setCursor("wx2", "event", 6)
  expect(s.cursor("w", "event")).toBe(41)
  s.upsertWorkstream(ws)
  s.upsertTask(task(), facts, 0)
  s.upsertMessage(message(1))
  s.clearEngineData("w")
  expect(s.cursor("w", "event")).toBe(0)
  expect(s.cursor("w", "attempt")).toBe(0)
  expect(s.cursor("w_2", "event")).toBe(5)
  s.clearEngineData("w_2")
  // "_" in an id is not a wildcard.
  expect(s.cursor("wx2", "event")).toBe(6)
  expect(s.tasks("w")).toEqual([])
  expect(s.messageCount("w")).toBe(0)
  expect(s.workstream("w")).not.toBeNull()
  s.unset("cursor:wx2:event")
  expect(s.cursor("wx2", "event")).toBe(0)
  s.close()
})

test("a transaction that throws leaves nothing behind, also when nested", () => {
  const s = openStore(":memory:")
  expect(() =>
    s.transaction(() => {
      s.set("a", "1")
      s.transaction(() => s.set("b", "2"))
      throw new Error("stop")
    }),
  ).toThrow("stop")
  expect(s.get("a")).toBeNull()
  expect(s.get("b")).toBeNull()
  s.transaction(() => {
    s.set("a", "1")
    try {
      s.transaction(() => {
        s.set("b", "2")
        throw new Error("inner")
      })
    } catch {}
  })
  expect(s.get("a")).toBe("1")
  expect(s.get("b")).toBeNull()
  s.close()
})

test("tasks come back in engine order with their detail and attempts", () => {
  const s = openStore(":memory:")
  s.upsertTask(task("B"), facts, 1)
  s.upsertTask(task("A"), { ...facts, commit: "abc", hasPatch: true }, 2)
  s.upsertTask(task("C"), facts, 0)
  expect(s.tasks("w").map(t => t.id)).toEqual(["C", "B", "A"])
  s.upsertAttempt("w", attempt(1, { task: "A", ended: 15, outcome: "rejected", agent: "lead-1", role: "lead" }))
  s.upsertAttempt("w", attempt(2, { task: "A", ended: 25, outcome: "accepted" }))
  s.upsertAttempt("w", attempt(3, { task: "A", agent: "worker-2" }))
  s.upsertAttempt("w", attempt(4, { task: "B" }))
  const d = s.taskDetail("w", "A")!
  expect(d.task.id).toBe("A")
  expect(d).toMatchObject({ goal: "Goal", accept: ["a"], paths: ["src/x.ts"], commit: "abc", hasPatch: true, hasTests: false })
  expect(d.attempts.map(a => a.id)).toEqual([3, 2, 1])
  expect(s.taskDetail("w", "nope")).toBeNull()
  expect(s.latestAttempt("w", "A")!.id).toBe(3)
  expect(s.latestAttempt("w", "nope")).toBeNull()
  expect(s.runningAttempts("w")).toEqual([3, 4])
  expect(s.taskAgents("w", "A")).toEqual(["worker-2", "worker-1", "lead-1"])
  expect(s.seatRows("w").map(r => [r.id, r.role, r.agent])).toEqual([[1, "lead", "lead-1"], [2, "worker", "worker-1"], [3, "worker", "worker-2"], [4, "worker", "worker-1"]])
  const f = s.agentFacts("w")
  expect(f.map(x => [x.agent, x.done, x.refused, x.latest.id])).toEqual([["lead-1", 0, 1, 1], ["worker-1", 1, 0, 4], ["worker-2", 0, 0, 3]])
  s.deleteTask("w", "B")
  expect(s.task("w", "B")).toBeNull()
  s.close()
})

test("messages page backwards, filter by thread, channel, agent and text", () => {
  const s = openStore(":memory:")
  for (let n = 1; n <= 7; n++) s.upsertMessage(message(n))
  s.upsertMessage(message(8, { kind: "finding", author: "reviewer-1", to: ["worker-1"], body: "The lock is too wide." }))
  s.upsertMessage(message(9, { kind: "done", author: "worker-1", thread: "T2", evidence: [{ kind: "commit", ref: "abc" }], body: "Merged 100%_ok" }))
  s.upsertMessage(message(10, { kind: "done", author: "worker-2", thread: "T2" }))
  s.upsertMessage(message(11, { kind: "question", author: "architect-1", thread: "general", to: ["director-1"] }))

  const latest = s.messages("w", { limit: 4 })
  expect(latest.items.map(m => m.id)).toEqual(["w:e8", "w:e9", "w:e10", "w:e11"])
  expect(latest.more).toBe(true)
  const older = s.messages("w", { limit: 4, before: latest.items[0]!.id })
  expect(older.items.map(m => m.id)).toEqual(["w:e4", "w:e5", "w:e6", "w:e7"])
  const oldest = s.messages("w", { limit: 4, before: older.items[0]!.id })
  expect(oldest.items.map(m => m.id)).toEqual(["w:e1", "w:e2", "w:e3"])
  expect(oldest.more).toBe(false)

  expect(s.messages("w", { thread: "T2", limit: 50 }).items.map(m => m.id)).toEqual(["w:e9", "w:e10"])
  expect(s.messages("w", { channel: "reviews", limit: 50 }).items.map(m => m.id)).toEqual(["w:e8"])
  expect(s.messages("w", { channel: "merges", limit: 50 }).items.map(m => m.id)).toEqual(["w:e9"])
  expect(s.messages("w", { channel: "blockers", limit: 50 }).items.map(m => m.id)).toEqual(["w:e11"])
  expect(s.messages("w", { channel: "decisions", limit: 50 }).items).toEqual([])
  expect(s.messages("w", { channel: "all", limit: 50 }).items.length).toBe(11)
  expect(s.messages("w", { agent: "worker-1", limit: 50 }).items.map(m => m.id)).toEqual(["w:e8", "w:e9"])
  expect(s.messages("w", { text: "LOCK", limit: 50 }).items.map(m => m.id)).toEqual(["w:e8"])
  expect(s.messages("w", { text: "100%_", limit: 50 }).items.map(m => m.id)).toEqual(["w:e9"])
  expect(s.messages("w", { text: "%", limit: 50 }).items.map(m => m.id)).toEqual(["w:e9"])
  expect(s.messages("other", { limit: 50 }).items).toEqual([])

  // An update in place keeps the message where it was.
  s.upsertMessage(message(2, { body: "updated" }))
  expect(s.messages("w", { thread: "T1", limit: 3, before: "w:e4" }).items.map(m => m.body)).toEqual(["line 1", "updated", "line 3"])
  expect(s.lastMessage("w", "system", "T1")!.id).toBe("w:e7")
  expect(s.lastMessage("w", "system", "T9")).toBeNull()
  expect(s.message("w:e8")).toEqual(message(8, { kind: "finding", author: "reviewer-1", to: ["worker-1"], body: "The lock is too wide." }))
  s.close()
})

test("decisions are stored once and attention is resolved once", () => {
  const s = openStore(":memory:")
  const d = { id: "w:d1", workstream: "w", task: "T1", class: "scope" as const, by: "director-1", summary: "Split", why: "Too big", at: 100 }
  expect(s.insertDecision(d)).toBe(true)
  expect(s.insertDecision({ ...d, summary: "other" })).toBe(false)
  s.insertDecision({ ...d, id: "w:d2", task: null, at: 200 })
  expect(s.decisions("w").map(x => x.id)).toEqual(["w:d2", "w:d1"])
  expect(s.decisions("w", 150).map(x => x.id)).toEqual(["w:d2"])
  expect(s.decisions("w")[1]).toEqual(d)

  const a: Attention = {
    id: "w:q:D1", workstream: "w", kind: "question", class: "promise", task: null, title: "A promise", body: "Advice. Question?",
    options: [{ id: "1", label: "Yes", detail: "Then this." }], opened: 50, resolved: null, resolvedBy: null, answer: null,
  }
  expect(s.upsertAttention(a)).toBe(true)
  expect(s.upsertAttention(a)).toBe(false)
  s.upsertAttention({ ...a, id: "w:engine", kind: "engine", class: "operations", opened: 60 })
  expect(s.attention("w").map(x => x.id)).toEqual(["w:engine", "w:q:D1"])
  expect(s.resolveAttention("w:q:D1", "Sam", "Yes", 70)).toEqual({ ...a, resolved: 70, resolvedBy: "Sam", answer: "Yes" })
  expect(s.resolveAttention("w:q:D1", "Kim", "No", 80)).toBeNull()
  expect(s.resolveAttention("missing", "Kim", null, 80)).toBeNull()
  expect(s.attention("w", true).map(x => x.id)).toEqual(["w:engine"])
  expect(s.attentionItem("w:q:D1")!.answer).toBe("Yes")
  s.close()
})

test("chat sessions keep their messages, steps and proposals", () => {
  const s = openStore(":memory:")
  s.insertChatSession({ id: "c1", workstream: "w", title: "New chat", created: 1, updated: 1 })
  s.insertChatSession({ id: "c2", workstream: "w", title: "Other", created: 2, updated: 2 })
  const user: ChatMessage = { id: "m1", session: "c1", role: "user", author: "Sam", body: "What needs me?", steps: [], proposals: [], state: "done", error: "", cost: 0, model: "", at: 10 }
  const reply: ChatMessage = { id: "m2", session: "c1", role: "orchestrator", author: "Orchestrator", body: "", steps: [], proposals: [], state: "streaming", error: "", cost: 0, model: "sonnet", at: 11 }
  s.upsertChatMessage(user)
  s.upsertChatMessage(reply)
  s.upsertChatMessage({ ...reply, body: "One thing.", state: "done", cost: 0.02, steps: [{ id: "s1", tool: "list_attention", input: "{}", done: true, error: false }] })
  s.addProposal("m2", { id: "p1", kind: "pause", title: "Pause the engine", detail: "No new work starts.", text: "", state: "open", note: "" }, { kind: "pause" })
  s.addProposal("m2", { id: "p2", kind: "idea", title: "Queue an idea", detail: "Dark mode.", text: "Dark mode", state: "open", note: "" }, { kind: "idea", text: "Dark mode" })
  s.updateChatSession("c1", { title: "What needs me?", updated: 11 })

  expect(s.chatSessions("w").map(x => x.id)).toEqual(["c1", "c2"])
  expect(s.chatSession("c1")).toEqual({ id: "c1", workstream: "w", title: "What needs me?", created: 1, updated: 11 })
  expect(s.chatSession("nope")).toBeNull()
  const list = s.chatMessages("c1")
  expect(list.map(m => m.id)).toEqual(["m1", "m2"])
  expect(list[0]).toEqual(user)
  expect(list[1]!.body).toBe("One thing.")
  expect(list[1]!.steps).toEqual([{ id: "s1", tool: "list_attention", input: "{}", done: true, error: false }])
  expect(list[1]!.proposals.map(p => p.id)).toEqual(["p1", "p2"])
  expect(s.proposal("p2")).toEqual({
    // The text a card shows is read from the stored action, whatever the proposal was given.
    proposal: { id: "p2", kind: "idea", title: "Queue an idea", detail: "Dark mode.", text: "Dark mode", state: "open", note: "" },
    session: "c1", message: "m2", action: { kind: "idea", text: "Dark mode" },
  })
  expect(s.setProposal("p1", "confirmed", "Confirmed by Sam")).toEqual({ id: "p1", kind: "pause", title: "Pause the engine", detail: "No new work starts.", text: "", state: "confirmed", note: "Confirmed by Sam" })
  expect(s.chatMessage("m2")!.proposals[0]!.state).toBe("confirmed")
  expect(s.setProposal("nope", "dismissed", "")).toBeNull()
  expect(s.proposal("nope")).toBeNull()
  s.close()
})

test("tokens, pairing codes and the audit log", () => {
  const s = openStore(":memory:")
  const info = { id: "t1", label: "Desktop", role: "owner" as const, user: "Sam", created: 1, used: null, revoked: false }
  s.insertToken(info, "hash-1")
  s.insertToken({ ...info, id: "t2", label: "Phone", role: "member" }, "hash-2")
  expect(() => s.insertToken({ ...info, id: "t3" }, "hash-1")).toThrow()
  expect(s.tokens()).toEqual([info, { ...info, id: "t2", label: "Phone", role: "member" }])
  expect(s.tokenHashes().map(t => [t.info.id, t.hash])).toEqual([["t1", "hash-1"], ["t2", "hash-2"]])
  s.touchToken("t2", 55)
  expect(s.revokeToken("t2")).toBe(true)
  expect(s.revokeToken("t2")).toBe(false)
  expect(s.revokeToken("nope")).toBe(false)
  expect(s.tokens()[1]).toMatchObject({ used: 55, revoked: true })

  const pairing = { hash: "code-1", created: 100, expires: 400, by: "Sam", person: "sam", device: "t1" }
  s.insertPairing(pairing)
  s.insertPairing({ ...pairing, hash: "code-2", person: null, device: null })
  expect(s.claimPairing("wrong", 200)).toBeNull()
  expect(s.claimPairing("code-1", 200)).toEqual(pairing)
  expect(s.claimPairing("code-1", 201)).toBeNull()
  expect(s.claimPairing("code-2", 400)).toBeNull()
  s.prunePairings(400)
  expect(s.claimPairing("code-2", 300)).toBeNull()

  const desk = { id: "tok_1", label: "Desktop app", role: "owner" as const }
  const first = s.audit({ at: 1, actor: "Sam", token: desk, via: "desktop", from: "127.0.0.1", action: "attention.resolve", target: "w:q:D1", detail: "option 1" })
  const second = s.audit({ at: 2, actor: "system", token: null, via: "system", from: "", action: "token.revoke", target: "t2", detail: "" })
  expect(first).toEqual({ id: 1, at: 1, actor: "Sam", token: desk, via: "desktop", from: "127.0.0.1", action: "attention.resolve", target: "w:q:D1", detail: "option 1" })
  expect(second).toMatchObject({ token: null, from: "" })
  expect(s.auditLog({ limit: 10 }).map(e => e.id)).toEqual([second.id, first.id])
  expect(s.auditLog({ limit: 10, before: second.id }).map(e => e.id)).toEqual([first.id])
  expect(s.auditLog({ limit: 1 }).length).toBe(1)
  s.close()
})

test("after a full disk the store works again, and says what was wrong and not what followed from it", () => {
  const s = openStore(join(tempDir(), "control.db")), pages = () => s.sql.one<{ page_count: number }>("PRAGMA page_count")!.page_count, big = "x".repeat(200_000)
  s.set("before", "kept")
  const full = () => s.sql.one(`PRAGMA max_page_count=${pages()}`), room = () => s.sql.one("PRAGMA max_page_count=1000000")
  full()
  // In one transaction, and in one inside another, where SQLite ends the outer one as well.
  expect(() => s.transaction(() => s.set("big", big))).toThrow("database or disk is full")
  expect(() => s.transaction(() => { s.set("small", "1"); s.transaction(() => s.set("big", big)) })).toThrow("database or disk is full")
  expect(() => s.transaction(() => { s.set("small", "1"); try { s.transaction(() => s.set("big", big)) } catch {} s.set("after", "1") })).toThrow()
  room()
  s.transaction(() => { s.set("now", "1"); s.transaction(() => s.set("big", big)) })
  expect([s.get("before"), s.get("now"), s.get("big")?.length]).toEqual(["kept", "1", big.length])
  // A refusal inside takes back only its own part, when whoever called goes on.
  s.transaction(() => { s.set("one", "1"); try { s.transaction(() => { s.set("two", "2"); throw new Error("no") }) } catch {} s.set("three", "3") })
  expect([s.get("one"), s.get("two"), s.get("three")]).toEqual(["1", null, "3"])
  s.close()
})

test("a sign-in never changes the role of its person", () => {
  const s = openStore(":memory:"), info = { id: "t1", label: "Desktop", role: "viewer" as const, user: "Vic", created: 1, used: null, revoked: false }
  s.insertToken(info, "hash-1")
  s.insertToken({ ...info, id: "t2", role: "owner", user: " vic " }, "hash-2")
  expect(s.sql.all("SELECT id, role FROM person")).toEqual([{ id: "vic", role: "viewer" }])
  expect(s.tokens().map(({ id, role }) => [id, role])).toEqual([["t1", "viewer"], ["t2", "viewer"]])
  s.close()
})
