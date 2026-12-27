// Invented data for the dev mock: a payments ledger project with about sixty tasks
// and fourteen agents, and a second workstream with 300 tasks for checking list speed.
// Everything is shaped by the real wire types.

import type {
  Agent,
  Attention,
  ChatMessage,
  ChatSession,
  Decision,
  Id,
  Message,
  MessageKind,
  Millis,
  Task,
  TaskDetail,
  TaskStatus,
  Workstream,
} from "@protocol"

import { LONG_TASK, attemptsFor, buildBulk, longThread, seeded } from "./mock-more"

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

export type World = {
  workstreams: Workstream[]
  tasks: Record<Id, Task[]>
  details: Record<string, Omit<TaskDetail, "task">>
  agents: Record<Id, Agent[]>
  messages: Record<Id, Message[]>
  attention: Attention[]
  decisions: Decision[]
  sessions: ChatSession[]
  chat: Record<Id, ChatMessage[]>
}

type Plan = [id: string, title: string, status: TaskStatus, stage?: string, reason?: string]

const LEDGER: Plan[] = [
  ["T0-01.1", "Money type with currency and minor units", "done"],
  ["T0-01.2", "Rounding rules per currency", "done"],
  ["T0-02.1", "Account and journal model", "done"],
  ["T0-02.2", "Double-entry check on every posting", "done"],
  ["T0-03.1", "Storage layer for journals", "done"],
  ["T0-03.2", "Storage migrations", "done"],
  ["T0-04.1", "Health and version endpoints", "done"],
  ["T0-04.2", "Structured request logs", "done"],
  ["T1-01.1", "Record a card payment", "done"],
  ["T1-01.2", "Refuse a duplicate payment by idempotency key", "done"],
  ["T1-02.1", "Refund a payment in full", "done"],
  ["T1-02.2", "Partial refunds", "in_review", "review"],
  ["T1-03.1", "Payout batches per merchant", "done"],
  ["T1-03.2", "Retry a failed payout", "in_review", "sign-off", "Waiting for the validator"],
  ["T1-04.1", "Fees per payment method", "done"],
  ["T1-04.2", "Fee invoices at month end", "in_progress", "code"],
  ["T1-05.1", "Webhook intake with signature check", "done"],
  ["T1-05.2", "Webhook replay after an outage", "in_review", "review"],
  ["T1-06.1", "Dispute opened by the bank", "in_progress", "tests"],
  ["T1-06.2", "Dispute evidence upload", "todo", "blocked", "Blocked by T1-06.1"],
  ["T2-01.1", "Import bank statements", "done"],
  ["T2-01.2", "Match statement lines to payouts", "in_review", "review"],
  ["T2-02.1", "Flag unmatched lines after three days", "in_progress", "code"],
  ["T2-02.2", "Manual match with a reason", "todo"],
  ["T2-03.1", "Daily balance snapshot", "done"],
  ["T2-03.2", "Torn-write protection for snapshots", "in_progress", "blocked", "The tests fail the full check twice"],
  ["T2-04.1", "Reconciliation report as CSV", "done"],
  ["T2-04.2", "Reconciliation report as PDF", "canceled", "", "Dropped: the CSV covers it"],
  ["T3-01.1", "Ledger export for accountants", "in_progress", "code", "Asked you about the delivery date"],
  ["T3-01.2", "VAT summary per country", "todo"],
  ["T3-02.1", "Public API: list transactions", "done"],
  ["T3-02.2", "Public API: cursor paging", "in_review", "review"],
  ["T3-03.1", "API keys with scopes", "in_progress", "code"],
  ["T3-03.2", "Rate limits per key", "todo", "blocked", "Blocked by T3-03.1"],
  ["T3-04.1", "Merchant dashboard totals", "todo"],
  ["T3-04.2", "Dashboard: payout calendar", "todo"],
  ["T4-01.1", "Alert on ledger imbalance", "done"],
  ["T4-01.2", "Alert on stuck payouts", "in_progress", "tests"],
  ["T4-02.1", "Backfill fees for March", "done"],
  ["T4-02.2", "Backfill tool with dry run", "done"],
  ["T4-03.1", "Load test: 500 payments per second", "todo"],
  ["T4-03.2", "Index for the transactions list", "done"],
  ["T4-04.1", "Data retention for webhook bodies", "in_progress", "code", "Asked you how long to keep them"],
  ["T4-04.2", "Delete merchant data on request", "todo", "blocked", "Blocked by T4-04.1"],
  ["T5-01.1", "Exchange rates from the central bank feed", "done"],
  ["T5-01.2", "Convert at the booking rate", "in_progress", "code"],
  ["T5-02.1", "Settle in the merchant's currency", "todo"],
  ["T5-02.2", "Rounding differences account", "todo"],
  ["T5-03.1", "Currency on every report", "todo"],
  ["T5-03.2", "Yen and other zero-decimal currencies", "todo"],
  ["T5-04.1", "Rate cache with expiry", "done"],
  ["T5-04.2", "Fallback when the feed is down", "todo"],
  ["T6-01.1", "Idempotent webhooks under retry storms", "todo"],
  ["T6-01.2", "Lock ordering for concurrent refunds", "todo"],
  ["T6-02.1", "Audit trail for manual matches", "todo"],
  ["T6-02.2", "Sign exports", "canceled", "", "Dropped: accountants did not ask for it"],
  ["T6-03.1", "Fuzz the statement parser", "todo"],
  ["T6-03.2", "Property tests for the money type", "done"],
  ["T6-04.1", "Runbook for a failed payout day", "todo"],
  ["T6-04.2", "Disaster restore drill", "todo"],
]

const WAITING = new Set(["T4-04.1", "T3-01.1"])

const SEATS: [id: string, name: string, role: string, model: string, harness: string][] = [
  ["worker-1", "Mara", "worker", "haiku", "claude"],
  ["worker-2", "Timo", "worker", "haiku", "claude"],
  ["worker-3", "Iris", "worker", "gpt-mini", "codex"],
  ["worker-4", "Noor", "worker", "haiku", "claude"],
  ["worker-5", "Finn", "worker", "gpt-mini", "codex"],
  ["worker-6", "Lena", "worker", "haiku", "claude"],
  ["senior-1", "Ada", "senior", "sonnet", "claude"],
  ["senior-2", "Bram", "senior", "sonnet", "claude"],
  ["lead-1", "Quin", "lead", "opus", "claude"],
  ["reviewer-1", "Greta", "reviewer", "sonnet", "claude"],
  ["reviewer-2", "Hal", "reviewer", "gpt", "codex"],
  ["reviewer-3", "Ines", "reviewer", "sonnet", "claude"],
  ["architect-1", "Yusuf", "architect", "opus", "claude"],
  ["director-1", "Grace", "director", "opus", "claude"],
]

const counts = (tasks: Task[]): Record<TaskStatus, number> => {
  const out: Record<TaskStatus, number> = { todo: 0, in_progress: 0, in_review: 0, done: 0, canceled: 0 }
  for (const task of tasks) out[task.status] += 1
  return out
}

export function summarise(ws: Workstream, tasks: Task[], agents: Agent[], attention: Attention[], now: Millis): Workstream {
  return {
    ...ws,
    counts: counts(tasks),
    waiting: attention.filter((a) => a.workstream === ws.id && a.resolved === null).length,
    working: agents.filter((a) => a.state === "working").length,
    synced: now,
  }
}

const SIDE: [id: string, name: string, state: Workstream["state"], reason: string, titles: string[]][] = [
  ["checkout", "Mobile checkout", "paused", "Paused: today's spend reached the daily cap.", ["Apple Pay sheet", "Saved cards list", "Address autocomplete", "3-D Secure challenge screen", "Receipt email", "Retry a declined card", "Guest checkout", "Order summary totals", "Promo code field"]],
  ["parser", "Statement parser rewrite", "running", "Working through the plan.", ["Streaming reader", "CAMT.053 entries", "MT940 entries", "Character set detection", "Balance check per statement", "Parser benchmarks", "Golden files from three banks"]],
  ["help", "Help centre search", "running", "Working through the plan.", ["Index articles on publish", "Typo tolerance", "Search suggestions", "Zero-result report", "Rank by article views"]],
  ["partner", "Partner API v2", "stopped", "Stopped by Robin yesterday.", ["Versioned routes", "OAuth client credentials", "Webhook subscriptions", "Sandbox merchants", "Deprecation headers", "Changelog page"]],
  ["fraud", "Fraud rules sandbox", "unreachable", "The engine has not answered for 14 minutes.", ["Rule language", "Replay last week's payments", "Rule versions", "Dry-run report"]],
]

export function buildWorld(now: Millis): World {
  const random = seeded(7)
  const ago = (ms: number) => now - ms
  const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)]!

  // ── The main workstream ────────────────────────────────────────────────────
  const workers = SEATS.filter((seat) => seat[2] === "worker" || seat[2] === "senior")
  const reviewers = SEATS.filter((seat) => seat[2] === "reviewer")
  const agents: Agent[] = SEATS.map(([id, name, role, model, harness]) => ({
    workstream: "ledger",
    id,
    name,
    role,
    model,
    harness,
    state: "idle",
    activity: "",
    task: null,
    since: ago(Math.floor(random() * 3 * DAY) + HOUR),
    done: Math.floor(random() * 14) + 2,
    refused: Math.floor(random() * 4),
  }))
  const agentById = new Map(agents.map((agent) => [agent.id, agent]))

  const AGE: Record<TaskStatus, [number, number]> = {
    in_progress: [0, 3 * HOUR],
    in_review: [20 * MIN, 9 * HOUR],
    todo: [2 * HOUR, 6 * DAY],
    done: [3 * HOUR, 20 * DAY],
    canceled: [2 * DAY, 9 * DAY],
  }
  let free = [...workers]
  const tasks: Task[] = LEDGER.map(([id, title, status, stage = "", reason = ""]) => {
    const [min, max] = AGE[status]
    const holders: Id[] = []
    if (status !== "todo" && status !== "canceled") {
      const worker = status === "in_progress" && free.length ? free.shift()! : pick(workers)
      holders.push(worker[0])
      if (status === "in_review" || status === "done") holders.unshift(pick(reviewers)[0])
    }
    const tries = status === "todo" ? 0 : 1 + Math.floor(random() * 3)
    return {
      workstream: "ledger",
      id,
      title,
      status,
      stage,
      waiting: WAITING.has(id),
      reason,
      blockedBy: /Blocked by (\S+)/.exec(reason)?.[1] ? [/Blocked by (\S+)/.exec(reason)![1]!] : [],
      agents: holders,
      cost: tries ? Number((0.2 + random() * 2.4).toFixed(2)) : 0,
      tokens: tries * (40_000 + Math.floor(random() * 220_000)),
      tries,
      updated: ago(min + Math.floor(random() * (max - min))),
    }
  })
  free = []

  const DOING: Record<string, string> = {
    tests: "Writing the tests",
    code: "Writing the code",
    blocked: "Reading the failing check",
    review: "Reviewing the change",
    "sign-off": "Checking the change before sign-off",
  }
  for (const task of tasks) {
    if (task.status !== "in_progress" && task.status !== "in_review") continue
    const holder = agentById.get(task.agents[0]!)
    if (!holder || holder.state !== "idle") continue
    holder.state = task.waiting ? "waiting" : "working"
    holder.task = task.id
    holder.activity = task.waiting ? "Has a question for you" : `${DOING[task.stage] ?? "Working"} for ${task.id}`
    holder.since = task.updated
  }
  const LAST = ["Merged", "Sent back a change", "Signed off", "Wrote the tests for", "Planned"]
  for (const agent of agents) {
    if (agent.state !== "idle") continue
    const done = pick(tasks.filter((task) => task.status === "done"))
    agent.task = done.id
    agent.activity = `${agent.role === "architect" ? "Planned" : agent.role === "director" ? "Signed off" : pick(LAST.slice(0, 4))} ${done.id}`
  }

  const details: World["details"] = {}
  for (const task of tasks) {
    details[`ledger/${task.id}`] = {
      goal: `${task.title}. The ledger must stay balanced after every step, and a repeated request must not book twice.`,
      accept: ["Every rule has a test", "The full check passes", "No posting leaves the ledger unbalanced"],
      paths: task.id === LONG_TASK ? ["src/ledger/**", "test/ledger/**", "docs/refunds.md"] : [`src/ledger/${task.id.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.ts`, "test/ledger/**"],
      attempts: [],
      commit: task.status === "done" ? (0x1a2b3c4 + task.id.length * 7919 + Math.floor(random() * 0xffff)).toString(16).slice(0, 7) : "",
      hasPatch: task.status !== "todo" && task.status !== "canceled",
      hasTests: task.tries > 0,
    }
  }

  // ── Messages: what the agents said, made from the task list ────────────────
  const SAY: Record<string, [kind: MessageKind, from: "worker" | "reviewer" | "director", text: string][]> = {
    done: [
      ["progress", "worker", "Tests first. I wrote eleven cases, two of them for the repeated request."],
      ["finding", "reviewer", "Approved. The idempotency key is checked before the posting, which is the order that matters."],
      ["done", "worker", "Merged. The full check passed on the first run."],
    ],
    in_review: [
      ["progress", "worker", "Code is up. The amount is kept in minor units end to end."],
      ["finding", "reviewer", "Sending this back. A refund larger than what is left is refused, but the test only covers the equal case."],
      ["progress", "worker", "Added the larger-than-left case and a refund of zero. Both are refused with a clear reason."],
    ],
    in_progress: [
      ["kickoff", "worker", "Starting with the tests. I will keep the change inside the paths of the task."],
      ["progress", "worker", "The tests fail for the right reason. Moving on to the code."],
    ],
    blocked: [
      ["objection", "worker", "The full check fails twice in a row on a test I did not touch: the snapshot is read while it is being written."],
      ["decision", "director", "This is a real fault, not a flaky test. Keep the task, write to a temporary file and rename it."],
    ],
  }
  const messages: Message[] = []
  let serial = 0
  for (const task of tasks) {
    if (task.id === LONG_TASK) {
      messages.push(...longThread("ledger", task, now))
      continue
    }
    const lines = SAY[task.stage === "blocked" && task.status === "in_progress" ? "blocked" : task.status]
    if (!lines) continue
    const worker = task.agents[task.agents.length - 1] ?? "worker-1"
    const reviewer = task.agents.length > 1 ? task.agents[0]! : "reviewer-1"
    lines.forEach(([kind, from, text], i) => {
      const author = from === "worker" ? worker : from === "reviewer" ? reviewer : "director-1"
      messages.push({
        id: `m${++serial}`,
        workstream: "ledger",
        thread: task.id,
        kind,
        author,
        to: from === "worker" ? [] : [worker],
        body: text,
        evidence: kind === "done" ? [{ kind: "commit", ref: details[`ledger/${task.id}`]!.commit }] : [],
        at: task.updated - (lines.length - 1 - i) * 7 * MIN,
      })
    })
  }
  messages.push({
    id: `m${++serial}`,
    workstream: "ledger",
    thread: "general",
    kind: "notice",
    author: "system",
    to: [],
    body: "Wave 14 started with 9 tasks.",
    evidence: [],
    at: ago(3 * HOUR),
  })
  messages.sort((a, b) => a.at - b.at)

  // ── Attempts: the record behind every task that was started ────────────────
  const attemptRandom = seeded(11)
  const attemptSerial = { next: 1 }
  for (const task of tasks) details[`ledger/${task.id}`]!.attempts = attemptsFor(task, agents, attemptRandom, attemptSerial)

  // ── Things that wait on a person, and things decided without one ───────────
  const attention: Attention[] = [
    {
      id: "att-1",
      workstream: "ledger",
      kind: "question",
      class: "data_policy",
      task: "T4-04.1",
      title: "How long may we keep webhook bodies?",
      body: "Keep them for 30 days. That covers every replay we have needed so far, and the bodies hold card holder names.\n\nThe retention job needs a number before it can ship. How long should webhook bodies be kept?",
      options: [
        { id: "30", label: "30 days", detail: "Covers every replay so far" },
        { id: "90", label: "90 days", detail: "Matches the dispute window" },
        { id: "7", label: "7 days", detail: "Keeps the least data" },
      ],
      opened: ago(4 * MIN),
      resolved: null,
      resolvedBy: null,
      answer: null,
    },
    {
      id: "att-2",
      workstream: "ledger",
      kind: "question",
      class: "promise",
      task: "T3-01.1",
      title: "Can we promise the accountant export by Friday?",
      body: "Say Friday for the CSV and the week after for the VAT summary. The export is in code now; the VAT summary has not started.\n\nThe accountants asked for a date they can plan around. What may we promise?",
      options: [
        { id: "split", label: "CSV on Friday, VAT a week later", detail: "What the plan supports today" },
        { id: "both", label: "Both on Friday", detail: "Needs VAT to jump the queue" },
        { id: "none", label: "No date yet", detail: "Ask again when the export is in review" },
      ],
      opened: ago(40 * MIN),
      resolved: null,
      resolvedBy: null,
      answer: null,
    },
    {
      id: "att-3",
      workstream: "checkout",
      kind: "limit",
      class: "spend_limit",
      task: null,
      title: "Today's spend reached the daily cap",
      body: "Raise the cap to $60 for today. Four tasks are in review and stopping now means that work is redone tomorrow.\n\nThe engine paused new work at $40.00. Raise today's cap, or leave it paused until tomorrow?",
      options: [
        { id: "raise", label: "Raise to $60 for today", detail: "Lets the four reviews finish" },
        { id: "wait", label: "Leave it paused", detail: "Work resumes at midnight" },
      ],
      opened: ago(2 * HOUR),
      resolved: null,
      resolvedBy: null,
      answer: null,
    },
  ]

  const DECIDED: [by: Id, cls: Decision["class"], task: Id | null, hoursAgo: number, summary: string, why: string][] = [
    ["director-1", "engineering", "T2-03.2", 1.5, "Kept the torn-write task and asked for a rename-based write", "The failing check showed a real fault: a reader saw half a snapshot. A retry would have hidden it."],
    ["director-1", "sensitive_path", "T1-03.1", 5, "Signed off payout batches", "The change touches the payout path. The reviewer checked the totals against the journal and the check passed twice."],
    ["architect-1", "scope", "T2-01.2", 9, "Split statement matching into exact and fuzzy matching", "Exact matching covers nine lines in ten and can ship alone. Fuzzy matching needs its own tests."],
    ["director-1", "scope", "T2-04.2", 27, "Dropped the PDF reconciliation report", "The CSV opens in every tool the accountants named. A PDF would copy the same numbers."],
    ["reviewer-1", "engineering", "T1-02.2", 30, "Sent partial refunds back once", "A refund larger than what is left was not tested."],
    ["director-1", "sensitive_path", "T1-05.1", 49, "Signed off the webhook signature check", "The comparison runs in constant time and the secret never reaches a log line."],
    ["architect-1", "dependency", "T5-01.1", 52, "Chose the central bank's daily file over a paid rates service", "It is free, it is the rate the accountants use, and one file a day is enough for booking rates."],
    ["director-1", "scope", "T6-02.2", 75, "Dropped signed exports", "Nobody who receives the export asked for a signature. It can return as its own task."],
    ["lead-1", "engineering", "T4-03.2", 98, "Added an index instead of a cache for the transactions list", "The list is read by date and merchant. An index fixes the slow query without a second copy of the data."],
  ]
  const decisions: Decision[] = DECIDED.map(([by, cls, task, hours, summary, why], i) => ({
    id: `dec-${i + 1}`,
    workstream: "ledger",
    task,
    class: cls,
    by,
    summary,
    why,
    at: ago(hours * HOUR),
  }))

  // ── Workstreams ────────────────────────────────────────────────────────────
  const allTasks: Record<Id, Task[]> = { ledger: tasks }
  const allAgents: Record<Id, Agent[]> = { ledger: agents }
  const workstreams: Workstream[] = [
    summarise(
      {
        id: "ledger",
        name: "Payments ledger",
        engine: "fixture",
        repo: "~/code/payments-ledger",
        branch: "main",
        state: "running",
        reason: "Working through wave 14.",
        counts: counts([]),
        waiting: 0,
        working: 0,
        spend: { today: 18.42, cap: 40, total: 612.8 },
        synced: now,
      },
      tasks,
      agents,
      attention,
      now,
    ),
  ]
  SIDE.forEach(([id, name, state, reason, titles], n) => {
    const live = state === "running"
    const side: Task[] = titles.map((title, i) => {
      const status: TaskStatus = i < 2 ? "done" : i === 2 ? "in_review" : i < 5 && live ? "in_progress" : "todo"
      return {
        workstream: id,
        id: `T1-0${Math.floor(i / 2) + 1}.${(i % 2) + 1}`,
        title,
        status,
        stage: status === "in_review" ? "review" : status === "in_progress" ? "code" : "",
        waiting: false,
        reason: "",
        blockedBy: [],
        agents: status === "todo" ? [] : [`worker-${(i % 3) + 1}`],
        cost: status === "todo" ? 0 : 0.8,
        tokens: status === "todo" ? 0 : 90_000,
        tries: status === "todo" ? 0 : 1,
        updated: ago((n + 1) * (i + 1) * 23 * MIN),
      }
    })
    const team: Agent[] = SEATS.slice(0, 3).map(([agentId, agentName, role, model, harness], i) => {
      const task = side.find((t) => t.status === "in_progress" && t.agents[0] === agentId)
      return {
        workstream: id,
        id: agentId,
        name: agentName,
        role,
        model,
        harness,
        state: live && task ? "working" : "idle",
        activity: live && task ? `Writing the code for ${task.id}` : `Merged ${side[i % 2]!.id}`,
        task: task?.id ?? side[i % 2]!.id,
        since: ago((n + 2) * (i + 1) * 31 * MIN),
        done: 3 + i,
        refused: i,
      }
    })
    allTasks[id] = side
    allAgents[id] = team
    for (const task of side) {
      details[`${id}/${task.id}`] = { goal: `${task.title}.`, accept: ["The full check passes"], paths: ["src/**"], attempts: [], commit: "", hasPatch: false, hasTests: false }
    }
    workstreams.push(
      summarise(
        { id, name, engine: "fixture", repo: `~/code/${id}`, branch: "main", state, reason, counts: counts([]), waiting: 0, working: 0, spend: { today: id === "checkout" ? 40 : 6.1 * (n + 1), cap: 40, total: 120 * (n + 1) }, synced: ago((n + 1) * 47 * MIN) },
        side,
        team,
        attention,
        ago((n * n + 1) * 53 * MIN),
      ),
    )
  })

  // ── A large workstream: 300 tasks and 24 agents ────────────────────────────
  const bulk = buildBulk("warehouse", now)
  allTasks.warehouse = bulk.tasks
  allAgents.warehouse = bulk.agents
  // A task waits on a person only while an open item points at it.
  bulk.tasks
    .filter((task) => task.waiting)
    .forEach((task, i) => {
      attention.push({
        id: `att-w${i + 1}`,
        workstream: "warehouse",
        kind: "question",
        class: "promise",
        task: task.id,
        title: `When may ${task.title.toLowerCase()} cut over?`,
        body: "Cut over on Sunday night. Orders are lowest then and the carriers do not collect.\n\nThe warehouse leads need a time they can plan staff around. When may this cut over?",
        options: [
          { id: "sunday", label: "Sunday night", detail: "Lowest order volume" },
          { id: "later", label: "Not this week", detail: "Ask again after the stock count" },
        ],
        opened: ago((i + 1) * 50 * MIN),
        resolved: null,
        resolvedBy: null,
        answer: null,
      })
    })
  for (const task of bulk.tasks) {
    details[`warehouse/${task.id}`] = {
      goal: `${task.title}. Both systems must agree on every count while the move is under way.`,
      accept: ["The full check passes", "Counts match in both systems for a full day"],
      paths: [`src/warehouse/${task.id.toLowerCase()}.ts`, "test/warehouse/**"],
      attempts: attemptsFor(task, bulk.agents, attemptRandom, attemptSerial),
      commit: task.status === "done" ? (0x2b3c4d5 + Number(task.id.replace(/\D/g, "")) * 7919).toString(16).slice(0, 7) : "",
      hasPatch: task.status !== "todo" && task.status !== "canceled",
      hasTests: task.tries > 0,
    }
  }
  workstreams.push(
    summarise(
      { id: "warehouse", name: "Warehouse migration", engine: "fixture", repo: "~/code/warehouse", branch: "main", state: "running", reason: "Working through wave 31.", counts: counts([]), waiting: 0, working: 0, spend: { today: 33.6, cap: 40, total: 2140.5 }, synced: now },
      bulk.tasks,
      bulk.agents,
      attention,
      now,
    ),
  )

  // ── An earlier conversation with the Orchestrator ──────────────────────────
  const sessions: ChatSession[] = [
    { id: "chat-3", workstream: "ledger", title: "What is holding up the refunds work?", created: ago(26 * MIN), updated: ago(9 * MIN) },
    { id: "chat-2", workstream: "ledger", title: "Spend this week", created: ago(2 * DAY), updated: ago(2 * DAY - 6 * MIN) },
    { id: "chat-1", workstream: "ledger", title: "Plan for multi-currency", created: ago(6 * DAY), updated: ago(6 * DAY - 20 * MIN) },
  ]
  const base = { session: "chat-3", steps: [], proposals: [], state: "done" as const, error: "", cost: 0, model: "" }
  const chat: Record<Id, ChatMessage[]> = {
    "chat-3": [
      { ...base, id: "c1", role: "user", author: "Sam", body: "Finance asked again about partial refunds. They need them before month end.", at: ago(26 * MIN) },
      { ...base, id: "c2", role: "user", author: "Robin", body: "What is holding up the refunds work?\n\nI need to know if month end is at risk.", at: ago(25 * MIN) },
      {
        ...base,
        id: "c3",
        role: "orchestrator",
        author: "Orchestrator",
        model: "sonnet",
        cost: 0.04,
        steps: [
          { id: "c3-1", tool: "get_task", input: '{"task":"T1-02.2"}', done: true, error: false },
          { id: "c3-2", tool: "get_attempts", input: '{"task":"T1-02.2"}', done: true, error: false },
          { id: "c3-3", tool: "read_patch", input: '{"task":"T1-02.2"}', done: true, error: false },
          { id: "c3-4", tool: "search_messages", input: '{"query":"refund larger than what is left"}', done: true, error: false },
        ],
        body: "Partial refunds (T1-02.2) are in review for the second time. The first review sent it back because a refund larger than what is left was not tested. Finn added that case 40 minutes ago and Greta is reading it now.\n\nNothing else stands in the way. Full refunds (T1-02.1) merged last week, so month end is **not at risk** unless this review fails again.",
        at: ago(25 * MIN - 20_000),
      },
      { ...base, id: "c4", role: "user", author: "Robin", body: "Who is on the reconciliation tasks right now?", at: ago(12 * MIN) },
      {
        ...base,
        id: "c5",
        role: "orchestrator",
        author: "Orchestrator",
        model: "sonnet",
        cost: 0.03,
        steps: [
          { id: "c5-1", tool: "list_tasks", input: '{"status":"in_progress"}', done: true, error: false },
          { id: "c5-2", tool: "list_agents", input: '{"agents":["worker-3","worker-4","reviewer-1"]}', done: true, error: false },
        ],
        body: "Three agents. Iris is coding the unmatched-lines flag (T2-02.1), Noor is on the torn-write fault in T2-03.2, and Greta has statement matching (T2-01.2) next in her review queue.\n\nT2-03.2 is the one to watch: the full check failed twice, and Grace decided it is a real fault rather than a flaky test.",
        at: ago(12 * MIN - 15_000),
      },
      { ...base, id: "c6", role: "user", author: "Robin", body: "Pause the engine while I look at the torn-write fault.", at: ago(10 * MIN) },
      {
        ...base,
        id: "c7",
        role: "orchestrator",
        author: "Orchestrator",
        model: "sonnet",
        cost: 0.02,
        steps: [{ id: "c7-1", tool: "propose_action", input: '{"kind":"pause"}', done: true, error: false }],
        body: "I can pause it. Agents finish the step they are on and start nothing new; work in review stays where it is.",
        proposals: [
          { id: "prop-1", kind: "pause", title: "Pause the engine", detail: "Seven agents finish their current step. Nothing new starts until you resume.", text: "", state: "dismissed", note: "Dismissed by Robin" },
        ],
        at: ago(10 * MIN - 10_000),
      },
    ],
    "chat-2": [
      { ...base, session: "chat-2", id: "b1", role: "user", author: "Robin", body: "How much did we spend this week?", at: ago(2 * DAY) },
      { ...base, session: "chat-2", id: "b2", role: "orchestrator", author: "Orchestrator", model: "sonnet", steps: [{ id: "b2-1", tool: "get_spend", input: "{}", done: true, error: false }], body: "$148.20 since Monday. Review is the largest share at $61.", at: ago(2 * DAY - 20_000) },
    ],
    "chat-1": [
      { ...base, session: "chat-1", id: "a1", role: "user", author: "Robin", body: "What is the plan for multi-currency?", at: ago(6 * DAY) },
      { ...base, session: "chat-1", id: "a2", role: "orchestrator", author: "Orchestrator", model: "sonnet", body: "Eight tasks under T5. Rates first, then conversion at the booking rate, then settlement.", at: ago(6 * DAY - 20_000) },
    ],
  }

  return { workstreams, tasks: allTasks, details, agents: allAgents, messages: { ledger: messages }, attention, decisions, sessions, chat }
}
