import { describe, expect, it } from "vitest"
import type { Agent, Attention, ChatMessage, ChatSession, Live, Message, Task, Workstream } from "@protocol"
import {
  agentKey,
  appendDelta,
  applyLive,
  channelKey,
  channelsOf,
  forgetLoads,
  initialState,
  insertMessages,
  mergeMessages,
  olderKey,
  putProposal,
  reconcile,
  setChat,
  setLoad,
  setOlder,
  setOpenAttention,
  setSessions,
  setTasks,
  threadKey,
  upsert,
  upsertChat,
  type AppState,
} from "./state"

const task = (id: string, over: Partial<Task> = {}): Task => ({
  workstream: "w",
  id,
  title: `Task ${id}`,
  status: "todo",
  stage: "",
  waiting: false,
  reason: "",
  blockedBy: [],
  agents: [],
  cost: 0,
  tokens: 0,
  tries: 0,
  updated: 1,
  ...over,
})

const agent = (id: string, over: Partial<Agent> = {}): Agent => ({
  workstream: "w",
  id,
  name: id,
  role: "worker",
  model: "m",
  harness: "h",
  state: "idle",
  activity: "",
  task: null,
  since: 1,
  done: 0,
  refused: 0,
  ...over,
})

const message = (id: string, at: number, over: Partial<Message> = {}): Message => ({
  id,
  workstream: "w",
  thread: "T1",
  kind: "progress",
  author: "worker-1",
  to: [],
  body: id,
  evidence: [],
  at,
  ...over,
})

const chat = (id: string, over: Partial<ChatMessage> = {}): ChatMessage => ({
  id,
  session: "s",
  role: "orchestrator",
  author: "Orchestrator",
  body: "",
  steps: [],
  proposals: [],
  state: "done",
  error: "",
  cost: 0,
  model: "sonnet",
  at: 1,
  ...over,
})

const workstream = (id: string, over: Partial<Workstream> = {}): Workstream => ({
  id,
  name: id,
  engine: "fixture",
  repo: "",
  branch: "main",
  state: "running",
  reason: "",
  counts: { todo: 0, in_progress: 0, in_review: 0, done: 0, canceled: 0 },
  waiting: 0,
  working: 0,
  spend: { today: 0, cap: null, total: 0 },
  synced: 1,
  ...over,
})

const run = (state: AppState, ...events: Live[]) => events.reduce(applyLive, state)
const ids = (list: { id: string }[]) => list.map((item) => item.id)
const byId = (item: { id: string }) => item.id

describe("upsert", () => {
  it("replaces known items where they are and adds new ones at the end", () => {
    const list = [task("a"), task("b"), task("c")]
    const next = upsert(list, [task("d"), task("b", { status: "done" })], byId)
    expect(ids(next)).toEqual(["a", "b", "c", "d"])
    expect(next[1]?.status).toBe("done")
    expect(next[0]).toBe(list[0])
  })

  it("returns the same list when an update repeats what is known", () => {
    const list = [task("a"), task("b")]
    expect(upsert(list, [task("b"), task("a")], byId)).toBe(list)
    expect(upsert(list, [], byId)).toBe(list)
  })

  it("takes the last version when one batch names an item twice", () => {
    const next = upsert([], [task("a", { tries: 1 }), task("a", { tries: 2 })], byId)
    expect(next).toHaveLength(1)
    expect(next[0]?.tries).toBe(2)
  })
})

describe("reconcile", () => {
  it("drops what is gone, keeps the order of what stays, adds the rest", () => {
    const list = [task("a"), task("b"), task("c")]
    expect(ids(reconcile(list, [task("c"), task("d"), task("a")], byId))).toEqual(["a", "c", "d"])
  })

  it("returns the same list for the same snapshot in another order", () => {
    const list = [task("a"), task("b")]
    expect(reconcile(list, [task("b"), task("a")], byId)).toBe(list)
  })
})

describe("insertMessages", () => {
  it("orders new messages by time and keeps equal times in arrival order", () => {
    const list = insertMessages([message("a", 10), message("c", 30)], [message("b", 20), message("d", 30), message("e", 5)])
    expect(ids(list)).toEqual(["e", "a", "b", "c", "d"])
  })

  it("updates a known message in place while its time is the same", () => {
    const list = [message("a", 10), message("b", 20)]
    const next = insertMessages(list, [message("a", 10, { body: "more" })])
    expect(ids(next)).toEqual(["a", "b"])
    expect(next[0]?.body).toBe("more")
    expect(next[1]).toBe(list[1])
    expect(insertMessages(list, [message("b", 20)])).toBe(list)
  })

  it("moves a known message to its new time, so the list reads as the service lists it", () => {
    // The service moves a progress message along: same id, new text, later time.
    const list = [message("a", 10), message("b", 20), message("c", 30)]
    const next = insertMessages(list, [message("a", 25, { body: "second try" })])
    expect(next.map((m) => [m.id, m.at])).toEqual([["b", 20], ["a", 25], ["c", 30]])
    expect(next[1]?.body).toBe("second try")
    // Past everything: it becomes the latest. Together with a new message, both land by time.
    expect(ids(insertMessages(list, [message("a", 99)]))).toEqual(["b", "c", "a"])
    expect(ids(insertMessages(list, [message("d", 40), message("a", 35)]))).toEqual(["b", "c", "a", "d"])
    // Named twice in one batch: the last version counts, and it is there once.
    const twice = insertMessages(list, [message("a", 25), message("a", 45, { body: "third try" })])
    expect(twice.map((m) => [m.id, m.at, m.body])).toEqual([["b", 20, "b"], ["c", 30, "c"], ["a", 45, "third try"]])
  })

  it("adds a message once when a batch repeats it", () => {
    expect(ids(insertMessages([], [message("a", 1), message("a", 1)]))).toEqual(["a"])
  })
})

describe("channelsOf", () => {
  it("files messages under the saved views", () => {
    expect(channelsOf(message("m", 1, { kind: "finding" }))).toEqual(["all", "reviews"])
    expect(channelsOf(message("m", 1, { kind: "decision" }))).toEqual(["all", "decisions"])
    expect(channelsOf(message("m", 1, { kind: "objection" }))).toEqual(["all", "blockers"])
    expect(channelsOf(message("m", 1, { kind: "question" }))).toEqual(["all", "blockers"])
    expect(channelsOf(message("m", 1, { kind: "done" }))).toEqual(["all"])
    expect(channelsOf(message("m", 1, { kind: "done", evidence: [{ kind: "commit", ref: "abc" }] }))).toEqual(["all", "merges"])
  })
})

describe("chat lists", () => {
  it("appends text to the streaming reply only", () => {
    const list = [chat("u", { role: "user", body: "hi" }), chat("r", { state: "streaming" })]
    const one = appendDelta(list, "r", "Hel")
    const two = appendDelta(one, "r", "lo")
    expect(two[1]?.body).toBe("Hello")
    expect(two[0]).toBe(list[0])
    expect(appendDelta(two, "u", "x")).toBe(two)
    expect(appendDelta(two, "missing", "x")).toBe(two)
    expect(appendDelta(two, "r", "")).toBe(two)
  })

  it("keeps streamed text when a snapshot of the same reply is behind", () => {
    const list = appendDelta([chat("r", { state: "streaming", body: "Hello" })], "r", " there")
    const step = { id: "1", tool: "get_task", input: "{}", done: true, error: false }
    const next = upsertChat(list, chat("r", { state: "streaming", body: "Hello", steps: [step] }))
    expect(next[0]?.body).toBe("Hello there")
    expect(next[0]?.steps).toEqual([step])
  })

  it("takes the final text as it is", () => {
    const list = [chat("r", { state: "streaming", body: "Hello there, and" })]
    expect(upsertChat(list, chat("r", { state: "done", body: "Hello there." }))[0]?.body).toBe("Hello there.")
  })

  it("returns the same list for the same message", () => {
    const list = [chat("r", { body: "x" })]
    expect(upsertChat(list, chat("r", { body: "x" }))).toBe(list)
  })
})

describe("applyLive", () => {
  it("upserts tasks by id without moving them", () => {
    const start = setTasks(initialState, "w", [task("a"), task("b"), task("c")])
    const next = run(start, { type: "tasks", workstream: "w", tasks: [task("b", { status: "in_review", updated: 9 }), task("d")] })
    expect(ids(next.data.w!.tasks)).toEqual(["a", "b", "c", "d"])
    expect(next.data.w!.tasks[1]?.status).toBe("in_review")
    expect(next.data.w!.tasks[0]).toBe(start.data.w!.tasks[0])
  })

  it("returns the same state when an event changes nothing", () => {
    const start = run(
      initialState,
      { type: "workstream", workstream: workstream("w") },
      { type: "tasks", workstream: "w", tasks: [task("a")] },
      { type: "agents", workstream: "w", agents: [agent("worker-1")] },
    )
    const again = run(
      start,
      { type: "hello", protocol: 1, at: 5 },
      { type: "workstream", workstream: workstream("w") },
      { type: "tasks", workstream: "w", tasks: [task("a")] },
      { type: "agents", workstream: "w", agents: [agent("worker-1")] },
    )
    expect(again).toBe(start)
  })

  it("keeps workstreams in place when one changes", () => {
    const start = run(initialState, { type: "workstream", workstream: workstream("a") }, { type: "workstream", workstream: workstream("b") })
    const next = run(start, { type: "workstream", workstream: workstream("a", { waiting: 2 }) })
    expect(ids(next.workstreams)).toEqual(["a", "b"])
    expect(next.workstreams[0]?.waiting).toBe(2)
    expect(next.workstreams[1]).toBe(start.workstreams[1])
  })

  it("leaves other workstreams alone", () => {
    const start = setTasks(setTasks(initialState, "w", [task("a")]), "x", [task("a", { workstream: "x" })])
    const next = run(start, { type: "tasks", workstream: "w", tasks: [task("a", { tries: 3 })] })
    expect(next.data.x).toBe(start.data.x)
  })

  it("files a message under its thread, its author and its channels", () => {
    const finding = message("m1", 10, { kind: "finding", author: "reviewer-1", thread: "T2" })
    const next = run(initialState, { type: "messages", workstream: "w", messages: [finding, message("m2", 5)] })
    const lists = next.data.w!.messages
    expect(ids(lists[threadKey("T2")]!)).toEqual(["m1"])
    expect(ids(lists[threadKey("T1")]!)).toEqual(["m2"])
    expect(ids(lists[agentKey("reviewer-1")]!)).toEqual(["m1"])
    expect(ids(lists[channelKey("all")]!)).toEqual(["m2", "m1"])
    expect(ids(lists[channelKey("reviews")]!)).toEqual(["m1"])
    expect(lists[channelKey("decisions")]).toBeUndefined()
  })

  it("files a message under every agent it was sent to, as the service does", () => {
    const note = message("m1", 10, { author: "reviewer-1", to: ["worker-1", "worker-2", "worker-1"] })
    const lists = run(initialState, { type: "messages", workstream: "w", messages: [note] }).data.w!.messages
    expect(ids(lists[agentKey("reviewer-1")]!)).toEqual(["m1"])
    expect(ids(lists[agentKey("worker-1")]!)).toEqual(["m1"])
    expect(ids(lists[agentKey("worker-2")]!)).toEqual(["m1"])
  })

  it("remembers per view whether older messages are left", () => {
    const key = olderKey("w", channelKey("all"))
    const more = setOlder(initialState, key, "more")
    expect(more.older[key]).toBe("more")
    expect(setOlder(more, key, "more")).toBe(more)
    expect(setOlder(more, key, "end").older[key]).toBe("end")
    expect(more.older[olderKey("w", channelKey("reviews"))]).toBeUndefined()
  })

  it("merges a loaded page with what arrived live", () => {
    const live = run(initialState, { type: "messages", workstream: "w", messages: [message("m3", 30)] })
    const next = mergeMessages(live, "w", channelKey("all"), [message("m1", 10), message("m3", 30), message("m2", 20)])
    expect(ids(next.data.w!.messages[channelKey("all")]!)).toEqual(["m1", "m2", "m3"])
  })

  it("marks an empty view as loaded", () => {
    const next = mergeMessages(initialState, "w", threadKey("T9"), [])
    expect(next.data.w!.messages[threadKey("T9")]).toEqual([])
    expect(mergeMessages(next, "w", threadKey("T9"), [])).toBe(next)
  })

  it("updates attention by id, so a resolved item replaces the open one", () => {
    const open: Attention = {
      id: "a1",
      workstream: "w",
      kind: "question",
      class: "promise",
      task: null,
      title: "t",
      body: "b",
      options: [],
      opened: 1,
      resolved: null,
      resolvedBy: null,
      answer: null,
    }
    const next = run(
      initialState,
      { type: "attention", workstream: "w", items: [open] },
      { type: "attention", workstream: "w", items: [{ ...open, resolved: 9, resolvedBy: "Robin", answer: "yes" }] },
    )
    expect(next.data.w!.attention).toHaveLength(1)
    expect(next.data.w!.attention[0]?.resolved).toBe(9)
  })

  it("drops an open item the service no longer lists, and keeps the answered ones", () => {
    const item = (id: string, resolved: number | null): Attention => ({
      id, workstream: "w", kind: "question", class: "promise", task: null, title: id, body: "", options: [],
      opened: 1, resolved, resolvedBy: resolved === null ? null : "Robin", answer: resolved === null ? null : "yes",
    })
    const before = run(initialState, { type: "attention", workstream: "w", items: [item("still", null), item("elsewhere", null), item("answered", 5)] })
    // Events were missed: "elsewhere" was answered on another device, "new" was asked.
    const after = setOpenAttention(before, "w", [item("still", null), item("new", null)])
    expect(after.data.w!.attention.map((a) => a.id)).toEqual(["still", "answered", "new"])
    expect(after.data.w!.attention[0]).toBe(before.data.w!.attention[0])
    // The same list again changes nothing, so nothing re-renders.
    expect(setOpenAttention(after, "w", [item("still", null), item("new", null)])).toBe(after)
  })

  it("forgets loads so that a view asks again, and keeps what it holds", () => {
    const loaded = setLoad(setLoad(run(initialState, { type: "tasks", workstream: "w", tasks: [task("T1")] }), "tasks:w", "ready"), "chat:s1", "ready")
    const next = forgetLoads(loaded, ["chat:s1", "never-loaded"])
    expect(next.loads).toEqual({ "tasks:w": "ready" })
    expect(next.data).toBe(loaded.data)
    expect(forgetLoads(next, ["chat:s1"])).toBe(next)
  })

  it("streams a reply: message, deltas, steps, then the final text", () => {
    const next = run(
      initialState,
      { type: "chat", session: "s", message: chat("u", { role: "user", body: "What needs me?" }) },
      { type: "chat", session: "s", message: chat("r", { state: "streaming" }) },
      { type: "chat.delta", session: "s", message: "r", text: "Two " },
      { type: "chat.delta", session: "s", message: "r", text: "things." },
    )
    expect(ids(next.chat.s!)).toEqual(["u", "r"])
    expect(next.chat.s![1]?.body).toBe("Two things.")
    const done = run(next, { type: "chat", session: "s", message: chat("r", { state: "done", body: "Two things." }) })
    expect(done.chat.s![1]?.state).toBe("done")
    expect(done.chat.s![0]).toBe(next.chat.s![0])
  })

  it("drops text for a session it has not seen", () => {
    expect(run(initialState, { type: "chat.delta", session: "nope", message: "r", text: "x" })).toBe(initialState)
  })

  it("moves a session's time forward when a message arrives", () => {
    const session: ChatSession = { id: "s", workstream: "w", title: "First", created: 1, updated: 1 }
    const start = setSessions(initialState, "w", [session])
    const next = run(start, { type: "chat", session: "s", message: chat("u", { role: "user", at: 50 }) })
    expect(next.data.w!.sessions[0]?.updated).toBe(50)
  })
})

describe("setChat", () => {
  it("keeps a reply that arrived live after the load was asked for", () => {
    const live = run(initialState, { type: "chat", session: "s", message: chat("r2", { state: "streaming", at: 9 }) })
    const next = setChat(live, "s", [chat("u1", { role: "user" }), chat("r1")])
    expect(ids(next.chat.s!)).toEqual(["u1", "r1", "r2"])
  })

  it("returns the same state for the same messages", () => {
    const start = setChat(initialState, "s", [chat("u1", { role: "user" })])
    expect(setChat(start, "s", [chat("u1", { role: "user" })])).toBe(start)
    expect(setChat(initialState, "empty", []).chat.empty).toEqual([])
  })
})

describe("putProposal", () => {
  it("replaces the proposal inside its reply", () => {
    const proposal = { id: "p1", kind: "pause" as const, title: "Pause", detail: "", text: "", state: "open" as const, note: "" }
    const start = setChat(initialState, "s", [chat("r", { proposals: [proposal] })])
    const next = putProposal(start, { ...proposal, state: "confirmed", note: "by Robin" })
    expect(next.chat.s![0]?.proposals[0]?.state).toBe("confirmed")
    expect(putProposal(start, { ...proposal, id: "other" })).toBe(start)
  })
})
