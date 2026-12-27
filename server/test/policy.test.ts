import { expect, test } from "bun:test"
import type { EngineAdapter, EngineQuestion, EngineSnapshot, EngineTask } from "../src/adapters/adapter"
import { createFixture } from "../src/adapters/fixture"
import { classify, policy, type MatchedEvent, type PolicyContext } from "../src/policy"
import type { Attempt, AttemptOutcome, DecisionClass, Task } from "../src/protocol"
import { openStore } from "../src/store"
import { createSync } from "../src/sync"
import { seatOf } from "../src/team"
import { recordingBus, testClock } from "./helpers"

const MINUTE = 60_000
const NOW = Date.UTC(2026, 0, 15, 12, 0, 0)

const snapshot = (over: Partial<EngineSnapshot> = {}): EngineSnapshot => ({
  at: NOW, epoch: "e", state: "running", reason: "Working on 2 tasks.", repo: "harbor", branch: "main",
  spend: { today: 3, cap: 50, total: 20 }, direction: { text: "", at: 0, asked: false, running: false }, tasks: [], questions: [], held: null, ...over,
})

function context(over: Partial<PolicyContext> = {}): PolicyContext {
  const s = over.snapshot ?? snapshot()
  return { workstream: "w", now: NOW, snapshot: s, stateSince: NOW - 10 * MINUTE, tasks: [], questions: s.questions, events: [], ...over }
}

const ask = (question: string, background = "", options: EngineQuestion["options"] = [], id = "T1", task: string | null = "T1"): EngineQuestion => ({ id, task, question, background, options, for: "owner", asked: "" })

const task = (id: string, over: Partial<Task> = {}): Task => ({
  workstream: "w", id, title: `Title of ${id}`, status: "in_progress", stage: "code", waiting: false, reason: "", blockedBy: [], agents: [], cost: 0, tokens: 0, tries: 1, updated: NOW, ...over,
})

function attempt(id: number, kind: string, agent: string, from: number, to: number, outcome: AttemptOutcome = "accepted", reason = "", detail = "", on = "T1"): Attempt {
  return { id, task: on, kind, role: seatOf(agent)!.role, agent, model: "north/model-2", harness: "runner", started: NOW + from * MINUTE, ended: NOW + to * MINUTE, outcome, reason, detail, cost: 0, tokens: 0 }
}

const matched = (id: number, minutes: number, text: string, attempts: Attempt[] = [], over: Partial<MatchedEvent> = {}): MatchedEvent => ({
  event: { id, at: NOW + minutes * MINUTE, task: "T1", text }, attempt: null, task: task("T1"), attempts: [...attempts].reverse(), review: null, ...over,
})

// ── The classifier ───────────────────────────────────────────────────────────

const SORTED: [string, EngineQuestion, DecisionClass, boolean, boolean][] = [
  ["a promise", ask("May we promise customers that reminders always arrive a day ahead?"), "promise", true, true],
  ["something customers will notice", ask("Will people notice if the booking page moves to a new address?"), "promise", true, true],
  ["a guarantee", ask("Do we guarantee that a booked slot is never given away?"), "promise", true, true],
  ["a price", ask("Is the price of the larger plan right at twenty a month?"), "spend_limit", true, true],
  ["spending", ask("May we spend more on stronger models this week?"), "spend_limit", true, true],
  ["an amount", ask("Is $40 a day enough for the coming week?"), "spend_limit", true, true],
  ["a budget", ask("Should the budget for this part double?"), "spend_limit", true, true],
  ["a licence", ask("Which licence should the server have?"), "legal", true, true],
  ["a license, spelled the other way", ask("May we use a part with a copyleft license?"), "legal", true, true],
  ["a contract", ask("Do we need a contract with the hosting company?"), "legal", true, true],
  ["the law", ask("Is it legal to keep call recordings?"), "legal", true, true],
  ["deleting", ask("How long do we keep bookings before we delete them?"), "data_policy", true, true],
  ["retention", ask("What retention do we want for old messages?"), "data_policy", true, true],
  ["who can read", ask("Who can read a customer's past bookings?"), "data_policy", true, true],
  ["privacy", ask("Does the sign-up page need a privacy text?"), "data_policy", true, true],
  ["lowering a protection", ask("May we skip the sign-off for changes to the help pages?"), "security_lowered", true, true],
  ["a release", ask("Shall we publish the first version this week?"), "release", true, true],
  ["direction", ask("Should reminders come before the calendar view on the roadmap?"), "direction", true, true],
  ["priority of the whole plan", ask("What has priority now: more features or fewer faults?"), "direction", true, true],
  // A failing task is engineering, whatever its title says.
  ["the stock question for a failing task", ask("One part keeps failing: Price list for customers. How should we go on?", "Several models tried to build this part and each result was refused.", [{ answer: "Try again with a different approach", result: "Costs a little more model time." }]), "engineering", false, true],
  // Code in the question: one agent asking another.
  ["code in the question", ask("Should `parse_slot` return an Option or an error?"), "engineering", false, true],
  ["a path in the question", ask("Is it fine that plan.yaml lists the steps twice?"), "engineering", false, true],
  ["a task number in the question", ask("T1-04.2 needs the tool left-pad. Which version do we pin?"), "engineering", false, true],
  ["code in the question, money only in an option", ask("Which of `a::b` or `c::d` do we keep?", "", [{ answer: "a::b", result: "Costs more model time." }]), "engineering", false, true],
  // A human word in the question beats code in it: missing a human decision is the worse mistake.
  ["code and a human word in the question", ask("May `delete_account` also delete the customer's invoices?"), "data_policy", true, true],
  ["a licence with a version number", ask("Is AGPL-3.0 the right licence for the server?"), "legal", true, true],
  // The question itself says nothing, its background does.
  ["a human word only in the background", ask("May the build computer go online once?", "It fetches one free building block. There is no cost."), "spend_limit", true, true],
  ["a human word only in an option", ask("Which way do we go?", "", [{ answer: "The simple way", result: "Customers see no change." }]), "promise", true, true],
  // Nothing fits: shown to be safe, and never filed as engineering.
  ["a question nothing fits", ask("Did you personally approve the second entry in the list?"), "direction", true, false],
  ["another question nothing fits", ask("May the build computer go online once to fetch a free building block?"), "direction", true, false],
]

test.each(SORTED)("a question about %s", (_, q, cls, shown, fitted) => {
  expect(classify(q)).toEqual({ class: cls, ask: shown, matched: fitted })
  // What is sorted as engineering is never shown, and what is shown is never engineering.
  const items = policy(context({ snapshot: snapshot({ questions: [q] }) })).attention
  expect(items.map(a => a.class)).toEqual(shown ? [cls] : [])
})

// ── What never waits on a person ─────────────────────────────────────────────

const engineTask = (id: string, over: Partial<EngineTask>): EngineTask => ({
  id, title: `Title of ${id}`, state: "ready", phase: "code", blocked: [], goal: "", accept: [], paths: ["src/accounts/reset.ts"], approve: false,
  lastFail: "", commit: "", hasPatch: false, hasTests: true, changed: NOW, cost: 0, tokens: 0, tries: 2, ...over,
})

test("a path rule or approve: true alone never creates attention", () => {
  const tasks = [engineTask("T1", { state: "approval", phase: "merge", approve: true, hasPatch: true }), engineTask("T2", { state: "approval", phase: "merge", hasPatch: true })]
  const code = [attempt(1, "code", "worker-1", -9, -5, "accepted", "waits for sign-off")]
  const r = policy(
    context({
      snapshot: snapshot({ tasks }),
      tasks: [task("T1", { status: "in_review", stage: "sign-off", reason: "Waiting for the validator" }), task("T2", { status: "in_review", stage: "sign-off", reason: "Waiting for the validator" })],
      events: [matched(1, -5, "passed everything, waits for the director's sign-off", code), matched(2, -5, "passed everything, waits for Robin's approval", code)],
    }),
  )
  expect(r).toEqual({ attention: [], decisions: [] })
})

test("a stuck or failing task never creates attention, with or without the engine's stock question", () => {
  const tasks = [engineTask("T1", { state: "stuck", lastFail: "FAIL test/zone.test.ts > switching zone keeps the slot", tries: 6 })]
  const stuck = [task("T1", { stage: "blocked", reason: "FAIL test/zone.test.ts > switching zone keeps the slot" })]
  const failing = ask("One part keeps failing: Time zones on the booking page. How should we go on?", "Several models tried to build this part.", [
    { answer: "Try again with a different approach", result: "Costs a little more model time; the parts that depend on it wait a bit longer." },
    { answer: "Leave it for now", result: "Other work continues." },
  ])
  const solve = [attempt(1, "solve", "architect-1", -3, -1, "accepted", "question")]
  const events = [
    matched(1, -1, `needs you: ${failing.question}`, solve),
    matched(2, -1, "every model on the ladder failed: goes to the director", solve),
    matched(3, -1, "goes to the director", solve),
    matched(4, -1, "the task itself has to change (blocked): The previous model said it could not be done: no provider.", solve),
    matched(5, -1, "refused (check): FAIL test/zone.test.ts", solve),
    matched(6, -1, "the tests themselves fail the full check: back to the test writer", solve),
  ]
  expect(policy(context({ snapshot: snapshot({ tasks }), tasks: stuck, events }))).toEqual({ attention: [], decisions: [] })
  expect(policy(context({ snapshot: snapshot({ tasks, questions: [failing] }), tasks: stuck, events }))).toEqual({ attention: [], decisions: [] })
})

// ── Questions ────────────────────────────────────────────────────────────────

const PROMISE = ask(
  "May we promise customers that reminders always arrive at least a day ahead?",
  "Customers get a message before their appointment. A time in writing makes a late reminder a broken promise.",
  [
    { answer: "Promise it for email only", result: "Customers can rely on it. A late email means an apology" },
    { answer: "Make no promise", result: "Nothing to make good when a reminder is late." },
  ],
  "D1-1",
  null,
)

test("an owner question becomes one item: advice first, then the question, with the engine's choices", () => {
  const [item, ...rest] = policy(context({ snapshot: snapshot({ questions: [PROMISE] }) })).attention
  expect(rest).toEqual([])
  expect(item).toEqual({
    id: item!.id,
    workstream: "w",
    kind: "question",
    class: "promise",
    task: null,
    title: "A promise to customers",
    body: "Advice: Promise it for email only. Customers can rely on it. A late email means an apology.\n\nMay we promise customers that reminders always arrive at least a day ahead?\n\nCustomers get a message before their appointment. A time in writing makes a late reminder a broken promise.",
    options: [
      { id: "1", label: "Promise it for email only", detail: "Customers can rely on it. A late email means an apology" },
      { id: "2", label: "Make no promise", detail: "Nothing to make good when a reminder is late." },
    ],
    opened: NOW,
    resolved: null,
    resolvedBy: null,
    answer: null,
  })
  expect(item!.id).toMatch(/^w:q:D1-1:[0-9a-z]+$/)

  // A question on a task points at the task. One that fits no kind says so and is still shown.
  const odd = policy(context({ snapshot: snapshot({ questions: [ask("Did you approve the second entry yourself?", "It is on file under your name.")] }) })).attention[0]!
  expect(odd).toMatchObject({ kind: "question", class: "direction", task: "T1", title: "A question for you", options: [] })
  expect(odd.body).toBe("Did you approve the second entry yourself?\n\nIt is on file under your name.\n\nThis question did not fit a known kind, so it is shown to you to be safe.")
})

test("attention ids are the same for the same cause and new for a new one", () => {
  const id = (c: PolicyContext) => policy(c).attention.map(a => a.id)
  const one = id(context({ snapshot: snapshot({ questions: [PROMISE] }) }))
  expect(id(context({ now: NOW + 3 * 60 * MINUTE, snapshot: snapshot({ questions: [{ ...PROMISE, background: "Other words." }] }) }))).toEqual(one)
  // Another question about the same item is another item, so an answer to the first never hides it.
  const reworded = id(context({ snapshot: snapshot({ questions: [{ ...PROMISE, question: "May we promise customers a reminder two days ahead?" }] }) }))
  expect(reworded).not.toEqual(one)
  expect(reworded[0]).toMatch(/^w:q:D1-1:/)
  expect(id(context({ workstream: "other", snapshot: snapshot({ questions: [PROMISE] }) }))[0]).toBe(one[0]!.replace(/^w:/, "other:"))
})

// ── Limit and engine ─────────────────────────────────────────────────────────

test("spend at or over the daily cap is one limit item per day and cap", () => {
  const at = (today: number, cap: number | null, now = NOW) => policy(context({ now, stateSince: now - MINUTE, snapshot: snapshot({ spend: { today, cap, total: 99 } }) })).attention
  expect(at(49.99, 50)).toEqual([])
  expect(at(120, null)).toEqual([])
  expect(at(0, 0)).toEqual([])
  const [reached] = at(50, 50)
  expect(reached).toMatchObject({ kind: "limit", class: "spend_limit", task: null, title: "Today's spending limit is reached", options: [], opened: NOW })
  expect(reached!.body).toBe("The engine has spent today's limit of $50.00. No new work starts until tomorrow.\n\nTo go on today, raise the daily limit in the engine's settings. This closes by itself when spending is under the limit again.")
  expect(reached!.id).toMatch(/^w:limit:\d{4}-\d{2}-\d{2}:50$/)
  // More spending on the same day is the same item. A raised cap or a new day is a new one.
  expect(at(61.5, 50)[0]).toEqual(reached!)
  expect(at(80, 80)[0]!.id).not.toBe(reached!.id)
  expect(at(50, 50, NOW + 36 * 60 * MINUTE)[0]!.id).not.toBe(reached!.id)
})

test("a question one agent puts to another never waits on a person, and a question asked again is a new item", () => {
  const forAgent: EngineQuestion = { ...PROMISE, for: "agent" }
  expect(policy(context({ snapshot: snapshot({ questions: [forAgent] }) })).attention).toEqual([])
  const id = (asked: string) => policy(context({ snapshot: snapshot({ questions: [{ ...PROMISE, asked }] }) })).attention[0]!.id
  expect(id("961")).toBe(`${id("")}:961`)
  expect(id("1013")).not.toBe(id("961"))
})

test("an engine that is silent or stopped is raised after two minutes, not before", () => {
  const run = (state: EngineSnapshot["state"], minutes: number, reason = "Waiting for a model to come back.", spend = { today: 3, cap: 50 as number | null, total: 20 }) =>
    policy(context({ stateSince: NOW - minutes * MINUTE, snapshot: snapshot({ state, reason, spend }) })).attention

  expect(run("unreachable", 1.9)).toEqual([])
  const [silent] = run("unreachable", 2)
  expect(silent).toMatchObject({ id: `w:engine:unreachable:${NOW - 2 * MINUTE}`, kind: "engine", class: "operations", task: null, title: "The engine does not answer", options: [] })
  expect(silent!.body).toBe("The engine has not answered for more than two minutes. What you see is its last known state.\n\nCheck that it is still running where it was started. This closes by itself when it answers again.")
  // The same outage keeps its id. A later one is a new item.
  expect(policy(context({ now: NOW + 5 * MINUTE, stateSince: NOW - 2 * MINUTE, snapshot: snapshot({ state: "unreachable" }) })).attention[0]!.id).toBe(silent!.id)
  expect(run("unreachable", 3)[0]!.id).not.toBe(silent!.id)

  expect(run("stopped", 1)).toEqual([])
  const [stopped] = run("stopped", 30)
  expect(stopped).toMatchObject({ id: `w:engine:stopped:${NOW - 30 * MINUTE}`, kind: "engine", class: "operations", title: "The engine has stopped" })
  expect(stopped!.body).toBe("The engine has started no new work for more than two minutes. It says: Waiting for a model to come back.\n\nLook at the engine where it runs. This closes by itself when work starts again.")
  expect(run("stopped", 30, "")[0]!.body).toContain("It says: no reason given.")
  // A stop at the daily limit is told once, as the limit.
  expect(run("stopped", 30, "Day limit reached.", { today: 50, cap: 50, total: 60 }).map(a => a.kind)).toEqual(["limit"])
  // A person who pauses the engine knows. A running engine needs nobody.
  expect(run("paused", 600, "Paused. No new work starts.")).toEqual([])
  expect(run("running", 600)).toEqual([])
})

test("an engine that paused itself is raised for as long as that pause lasts, however old its line is", () => {
  const line = { id: 41, at: NOW - 5 * MINUTE, text: "Dispatch held for reconciliation. No automatic replay." }
  const paused = (over: Partial<EngineSnapshot> = {}) => snapshot({ state: "paused", reason: "Paused. No new work starts.", held: line, ...over })
  // The line is five minutes old and none of this pass's events: the state alone raises the item.
  const first = policy(context({ snapshot: paused() })).attention
  expect(first).toEqual([
    {
      id: "w:engine:paused:41", workstream: "w", kind: "engine", class: "operations", task: null, title: "The engine paused itself",
      body: "Dispatch held for reconciliation. No automatic replay.\n\nNothing new starts until someone looks at the engine where it runs. This closes by itself when the engine runs again.",
      options: [], opened: NOW, resolved: null, resolvedBy: null, answer: null,
    },
  ])
  // Hours later it is the same item. It is gone when the engine runs, and when the pause is a person's.
  expect(policy(context({ now: NOW + 300 * MINUTE, snapshot: paused() })).attention.map(a => a.id)).toEqual(["w:engine:paused:41"])
  expect(policy(context({ snapshot: paused({ state: "running" }) })).attention).toEqual([])
  expect(policy(context({ snapshot: paused({ held: null }) })).attention).toEqual([])
  // A line met in this pass's events raises nothing by itself: the adapter says whether the engine is still held.
  const met = matched(44, -0.5, "Dispatch held for reconciliation. No automatic replay.", [], { task: null })
  expect(policy(context({ events: [met], snapshot: snapshot({ state: "paused" }) })).attention).toEqual([])
  // Another pause of its own is another item.
  expect(policy(context({ snapshot: paused({ held: { id: 42, at: NOW, text: "PAUSED: north/model-2 does not receive tool results. Choose another model for this role, then press Start" } }) })).attention[0]).toMatchObject({ id: "w:engine:paused:42", title: "The engine paused itself" })
})

// ── Decisions ────────────────────────────────────────────────────────────────

const SIGN = [attempt(1, "code", "worker-2", -30, -20, "accepted", "waits for sign-off"), attempt(2, "sign", "director-2", -10, -8, "accepted", "signed")]
const RESCUE = [attempt(1, "code", "senior-1", -30, -20, "rejected", "blocked", "no"), attempt(2, "rescue", "director-1", -10, -8, "accepted", "fix")]
const SOLVE = [attempt(1, "code", "senior-1", -30, -20, "rejected", "check", "no"), attempt(2, "solve", "architect-2", -10, -8, "accepted", "fix")]
const REVIEW = attempt(9, "direct", "director-1", -10, -1, "accepted", "", "", "DIRECTION")
const LONG_REPORT = `Booking works end to end. ${"Reminders come next. ".repeat(12)}`.trim()

type Settled = { name: string; m: MatchedEvent; snapshot?: EngineSnapshot; class: DecisionClass; by: string; task: string | null; summary: string; why: string }
const SETTLED: Settled[] = [
  { name: "a sign-off", m: matched(1, -7.9, "signed off by the director: Reset links now expire after one hour.", SIGN), class: "sensitive_path", by: "director-2", task: "T1", summary: 'Signed off "Title of T1".', why: "Reset links now expire after one hour." },
  { name: "a send-back", m: matched(2, -7.9, "sent back by the director: The reset link never expires.", SIGN), class: "sensitive_path", by: "director-2", task: "T1", summary: 'Sent "Title of T1" back to the coder.', why: "The reset link never expires." },
  { name: "a third refusal", m: matched(3, -7.9, "refused three times by the director: Still no expiry.", SIGN), class: "sensitive_path", by: "director-2", task: "T1", summary: 'Refused "Title of T1" for the third time.', why: "Still no expiry." },
  { name: "a repair", m: matched(4, -7.9, "repaired by the director: The brief forbade what the goal asks for.", RESCUE), class: "scope", by: "director-1", task: "T1", summary: 'Repaired the task "Title of T1".', why: "The brief forbade what the goal asks for." },
  { name: "a split", m: matched(5, -7.9, "split into smaller tasks by the director: Three interfaces in one task.", RESCUE), class: "scope", by: "director-1", task: "T1", summary: 'Split "Title of T1" into smaller tasks.', why: "Three interfaces in one task." },
  { name: "a drop", m: matched(6, -7.9, "dropped by the director: The fault it repairs does not exist.", RESCUE), class: "scope", by: "director-1", task: "T1", summary: 'Dropped "Title of T1".', why: "The fault it repairs does not exist." },
  { name: "a repair whose reason the engine cut", m: matched(7, -7.9, `repaired by the director: ${"y".repeat(220)}`, RESCUE), class: "scope", by: "director-1", task: "T1", summary: 'Repaired the task "Title of T1".', why: `${"y".repeat(220)}…` },
  { name: "an answer for one plan item", m: matched(8, -7.9, "decided by the director: One page with steps, not three pages.", [attempt(2, "rescue", "director-1", -10, -8, "accepted", "", "", "P1")], { event: { id: 8, at: NOW - 7.9 * MINUTE, task: "P1", text: "decided by the director: One page with steps, not three pages." }, task: null }), class: "scope", by: "director-1", task: null, summary: "Answered the open question on P1.", why: "One page with steps, not three pages." },
  { name: "an answer out of a plan review, about a licence", m: matched(9, -5, "decided by the director: AGPL-3.0 licence for the server.", [], { event: { id: 9, at: NOW - 5 * MINUTE, task: "D1-6", text: "decided by the director: AGPL-3.0 licence for the server." }, task: null, review: REVIEW }), class: "legal", by: "director-1", task: null, summary: "Answered the open question on D1-6.", why: "AGPL-3.0 licence for the server." },
  { name: "a revised answer", m: matched(10, -5, "decision revised by the director: Customers get a day's notice.", [], { event: { id: 10, at: NOW - 5 * MINUTE, task: "D0-2", text: "decision revised by the director: Customers get a day's notice." }, task: null, review: REVIEW }), class: "promise", by: "director-1", task: null, summary: "Revised the decision on D0-2.", why: "Customers get a day's notice." },
  { name: "a change of direction, completed from the engine's own text", m: matched(11, -0.99, `new direction: 3 changes. ${LONG_REPORT.slice(0, 200)}`, [], { event: { id: 11, at: NOW - 0.99 * MINUTE, task: null, text: `new direction: 3 changes. ${LONG_REPORT.slice(0, 200)}` }, task: null, review: REVIEW }), snapshot: snapshot({ direction: { text: LONG_REPORT, at: NOW - MINUTE, asked: false, running: false } }), class: "direction", by: "director-1", task: null, summary: "Changed the plan: 3 changes.", why: LONG_REPORT },
  { name: "an older change of direction, whose full text is gone", m: matched(12, -0.99, `new direction: 1 changes. ${"z".repeat(200)}`, [], { event: { id: 12, at: NOW - 0.99 * MINUTE, task: null, text: `new direction: 1 changes. ${"z".repeat(200)}` }, task: null, review: REVIEW }), snapshot: snapshot({ direction: { text: LONG_REPORT, at: NOW, asked: false, running: false } }), class: "direction", by: "director-1", task: null, summary: "Changed the plan: 1 change.", why: `${"z".repeat(200)}…` },
  { name: "the architect's fix for the root cause", m: matched(13, -7.9, "every model failed; the architect found a cause and starts again: Keep the slot as an instant.", SOLVE), class: "engineering", by: "architect-2", task: "T1", summary: 'Found why "Title of T1" kept failing and started it again.', why: "Keep the slot as an instant." },
]

test.each(SETTLED)("a decision is recorded for $name", row => {
  const r = policy(context({ events: [row.m], snapshot: row.snapshot ?? snapshot() }))
  expect(r.attention).toEqual([])
  expect(r.decisions).toEqual([{ id: `w:d${row.m.event.id}`, workstream: "w", task: row.task, class: row.class, by: row.by, summary: row.summary, why: row.why, at: row.m.event.at }])
})

test("decisions name the real seat, keep one short sentence, and nothing else is a decision", () => {
  // The sign-off's own record is used when it says more than the log line.
  const full = [attempt(2, "sign", "director-3", -10, -8, "accepted", "signed", "Links expire after one hour and work once. Passwords are stored hashed.")]
  expect(policy(context({ events: [matched(1, -7.9, "signed off by the director: Links expire after one hour and work once.", full)] })).decisions[0]).toMatchObject({ by: "director-3", why: "Links expire after one hour and work once. Passwords are stored hashed." })
  // No record of who decided: the decision is still reported, by nobody in particular.
  expect(policy(context({ events: [matched(2, -7.9, "signed off by the director: Fine.")] })).decisions[0]).toMatchObject({ by: "system", why: "Fine." })
  // A plan item, a missing title and a very long title all give one short sentence.
  expect(policy(context({ events: [matched(3, -7.9, "dropped by the director: Not needed.", RESCUE, { task: null })] })).decisions[0]!.summary).toBe("Dropped T1.")
  const long = policy(context({ events: [matched(4, -7.9, "dropped by the director: Not needed.", RESCUE, { task: task("T1", { title: "A very long title ".repeat(20) }) })] })).decisions[0]!
  expect(long.summary.length).toBeLessThan(100)
  expect(long.summary).toMatch(/^Dropped "A very long title .*…"\.$/)
  // A private path in a reason does not travel.
  expect(policy(context({ events: [matched(5, -7.9, "repaired by the director: /Users/robin/work/harbor/plan/tasks/T1.yaml listed no tests.", RESCUE)] })).decisions[0]!.why).toBe("…/plan/tasks/T1.yaml listed no tests.")

  const quiet = [
    "tests, try 1/3: north/model-2 (runner)", "tests approved, coding can start", "refused (review): - no", "Handed up to senior",
    "passed everything, waits for the director's sign-off", "merged into main as 1a2b3c4d", "Architect started planning", "specified as 3 task(s)",
    "the architect asks the director", "needs you: May we promise customers a reply within a day?", "the director looks at the whole plan",
    "the director's repair did not succeed: no", "sign-off not finished: no", "Daychain wave 3 · T1", "something nobody knows",
  ]
  expect(policy(context({ events: quiet.map((text, i) => matched(i + 1, -7.9, text, [...SIGN, ...RESCUE])) }))).toEqual({ attention: [], decisions: [] })
  // The same context always gives the same answer.
  const c = context({ events: SETTLED.map(s => s.m), snapshot: snapshot({ questions: [PROMISE], spend: { today: 60, cap: 50, total: 99 } }) })
  expect(policy(c)).toEqual(policy(c))
  expect(policy(c).decisions.length).toBe(SETTLED.length)
})

// ── With sync: items open, stay one row, and close themselves ────────────────

/** The demo engine with a dial for spending and for whether it answers. */
function dialled() {
  const clock = testClock()
  const fixture = createFixture({ now: clock.now })
  const dial = { today: null as number | null, state: null as EngineSnapshot["state"] | null, questions: null as EngineQuestion[] | null }
  const adapter: EngineAdapter = {
    ...fixture,
    async snapshot() {
      const s = await fixture.snapshot()
      return {
        ...s,
        spend: { ...s.spend, cap: 50, today: dial.today ?? s.spend.today },
        state: dial.state ?? s.state,
        reason: dial.state === "unreachable" ? "The engine does not answer." : s.reason,
        questions: dial.questions ?? s.questions,
      }
    },
  }
  const store = openStore(":memory:")
  const rec = recordingBus()
  const sync = createSync({ store, bus: rec.bus, adapter, workstream: { id: "demo", name: "Demo" }, now: clock.now })
  const open = () => store.attention("demo", true).map(a => `${a.kind} ${a.class}`).sort()
  return { clock, dial, store, sync, open, ...rec }
}

test("on the demo engine only the promise question waits on a person", async () => {
  const { store, sync } = dialled()
  await sync.catchUp()
  const open = store.attention("demo", true)
  expect(open.map(a => [a.kind, a.class, a.task, a.title])).toEqual([["question", "promise", null, "A promise to customers"]])
  expect(open[0]!.body).toStartWith("Advice: Promise it for email only.")
  expect(store.workstream("demo")!.waiting).toBe(1)

  // The task that waits for sign-off and the task that is stuck are in their groups, and nobody is asked.
  const tasks = new Map(store.tasks("demo").map(t => [t.id, t]))
  expect(tasks.get("T2-03.1")).toMatchObject({ status: "in_review", stage: "sign-off", reason: "Waiting for the validator", waiting: false })
  expect(tasks.get("T1-04.3")).toMatchObject({ status: "in_progress", stage: "blocked", waiting: false })
  expect([...tasks.values()].filter(t => t.waiting)).toEqual([])

  // Every decision has the seat that made it, and the message about the same event has the same author.
  const decisions = store.decisions("demo")
  expect(decisions.length).toBeGreaterThan(5)
  const classes = new Set(decisions.map(d => d.class))
  expect([...classes].sort()).toEqual(["direction", "engineering", "scope", "sensitive_path"])
  for (const d of decisions) {
    expect(seatOf(d.by)!.role).toBe(d.class === "engineering" ? "architect" : "director")
    expect(store.message(d.id.replace(":d", ":e"))!.author).toBe(d.by)
    expect(d.summary).toMatch(/^[A-Z][^\n]{5,120}\.$/)
    expect(d.why.length).toBeGreaterThan(10)
  }
  store.close()
})

test("an item is one row across syncs and closes itself when its cause is gone", async () => {
  const { clock, dial, store, sync, open, take } = dialled()
  await sync.catchUp()
  expect(open()).toEqual(["question promise"])
  take()

  // The daily limit is reached: one more item, opened once.
  dial.today = 50
  clock.advance(3000)
  await sync.pass()
  expect(open()).toEqual(["limit spend_limit", "question promise"])
  const limit = store.attention("demo", true).find(a => a.kind === "limit")!
  expect(limit.opened).toBe(clock.now())
  dial.today = 57.25
  clock.advance(3000)
  expect((await sync.pass()).changes.attention).toBe(0)
  expect(store.attention("demo").length).toBe(2)
  expect(store.attentionItem(limit.id)!.opened).toBe(limit.opened)

  // The engine falls silent. Nothing is said for two minutes, then it is raised, and the rest stays as it was.
  dial.state = "unreachable"
  clock.advance(3000)
  await sync.pass()
  clock.advance(MINUTE)
  await sync.pass()
  expect(open()).toEqual(["limit spend_limit", "question promise"])
  clock.advance(MINUTE)
  await sync.pass()
  expect(open()).toEqual(["engine operations", "limit spend_limit", "question promise"])
  clock.advance(10 * MINUTE)
  expect((await sync.pass()).changes.attention).toBe(0)

  // It answers again, spending is under the limit again, and the question is withdrawn: each closes by itself,
  // once two reads in a row agree that its cause is gone.
  const twice = async () => {
    for (let i = 0; i < 2; i++) {
      clock.advance(3000)
      await sync.pass()
    }
  }
  dial.state = null
  clock.advance(3000)
  await sync.pass()
  expect(open()).toEqual(["engine operations", "limit spend_limit", "question promise"])
  clock.advance(3000)
  await sync.pass()
  expect(open()).toEqual(["limit spend_limit", "question promise"])
  dial.today = 12
  await twice()
  expect(open()).toEqual(["question promise"])
  dial.questions = []
  await twice()
  expect(open()).toEqual([])
  const closed = store.attention("demo")
  expect(closed.map(a => a.kind).sort()).toEqual(["engine", "limit", "question"])
  for (const a of closed) expect(a).toMatchObject({ resolvedBy: "system", answer: null })
  expect(store.workstream("demo")!.waiting).toBe(0)
  store.close()
})

test("an item a person answered stays answered, and a new wording of the question is asked again", async () => {
  const { clock, dial, store, sync, open } = dialled()
  await sync.catchUp()
  const first = store.attention("demo", true)[0]!
  store.resolveAttention(first.id, "Sam", "Promise it for email only", clock.now())
  clock.advance(3000)
  await sync.pass()
  expect(open()).toEqual([])
  expect(store.attentionItem(first.id)).toMatchObject({ resolvedBy: "Sam", answer: "Promise it for email only" })

  const asked = (await createFixture({ now: clock.now }).snapshot()).questions[0]!
  dial.questions = [{ ...asked, question: "May we promise customers a reminder two days ahead instead?" }]
  clock.advance(3000)
  await sync.pass()
  expect(open()).toEqual(["question promise"])
  expect(store.attention("demo", true)[0]!.id).not.toBe(first.id)
  store.close()
})

test("what the engine says about a question counts more than its words", () => {
  const said = (kind: EngineQuestion["class"], words: string) => policy(context({ snapshot: snapshot({ questions: [{ ...ask(words), class: kind }] }) })).attention
  expect(said("engineering", "Should customers pay by invoice?")).toEqual([])
  expect(said("legal", "Which way do we go on?")).toMatchObject([{ class: "legal", title: "Which way do we go on?", body: "" }])
  expect(said("something new" as never, "Should customers pay by invoice?")).toMatchObject([{ class: "spend_limit", title: "A question about money" }])
})

test("a day of the limit is one where the engine counts its days, and not where this computer stands", () => {
  // Half past eleven in the evening of the 15th in London is the morning of the 16th in Tokyo.
  const now = Date.UTC(2026, 0, 15, 23, 30), full = snapshot({ spend: { today: 50, cap: 50, total: 60 } }), at = (zone: string) => policy(context({ now, zone, snapshot: full })).attention.map(({ id }) => id)
  expect([at("Europe/London"), at("Asia/Tokyo")]).toEqual([["w:limit:2026-01-15:50"], ["w:limit:2026-01-16:50"]])
})
