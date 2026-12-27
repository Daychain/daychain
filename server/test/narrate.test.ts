import { expect, test } from "bun:test"
import type { EngineEvent } from "../src/adapters/adapter"
import { createFixture } from "../src/adapters/fixture"
import { content, narrate, phrase, pick, scrub, trim, type NarrateContext } from "../src/narrate"
import type { Attempt, AttemptOutcome, Message, MessageKind } from "../src/protocol"
import { openStore, type Store } from "../src/store"
import { createSync } from "../src/sync"
import { seatOf } from "../src/team"
import { recordingBus, testClock } from "./helpers"

const WS = "w"
const MINUTE = 60_000
const T = Date.UTC(2026, 0, 15, 12, 0, 0)
/** A time in minutes after the start of the scene. */
const at = (minutes: number) => T + Math.round(minutes * MINUTE)

/** One attempt of the scene. `agent` is "<role>-<n>"; times are minutes; `to` null means still running. */
function attempt(id: number, kind: string, agent: string, from: number, to: number | null, outcome: AttemptOutcome, reason = "", detail = "", task = "T1"): Attempt {
  const running = to === null
  return {
    id, task, kind, role: seatOf(agent)!.role, agent, model: "north/model-2", harness: "runner",
    started: at(from), ended: running ? null : at(to), outcome: running ? "running" : outcome, reason, detail, cost: 0, tokens: 0,
  }
}

const event = (id: number, minutes: number, text: string, task: string | null = "T1"): EngineEvent => ({ id, at: at(minutes), task, text })

/** Narrates events against a real store, the way sync does. Attempts are given oldest first. */
function scene(attempts: Attempt[], store: Store = openStore(":memory:")) {
  const newestFirst = [...attempts].reverse()
  const tell = (e: EngineEvent, review: Attempt | null = null): Message | null => {
    const ctx: NarrateContext = {
      workstream: WS,
      event: e,
      id: `${WS}:e${e.id}`,
      thread: e.task ?? "general",
      attempt: null,
      task: null,
      attempts: e.task === null ? [] : newestFirst.filter(a => a.task === e.task),
      review,
      seat: seatOf,
      previous: (author, thread) => store.lastMessage(WS, author, thread),
      latest: thread => store.lastInThread(WS, thread),
    }
    const m = narrate(ctx)
    if (m) store.upsertMessage(m)
    return m
  }
  return { store, tell }
}

// One task from its first tests to the merge, with every kind of attempt an engine records.
const REVIEW_TEXT =
  "The reviewer refused it:\n- test/list.test.ts:4: No test covers an empty list, although the task asks for it. An implementation that fails on an empty list passes every test. Add one case with no entries at all.\n- test/list.test.ts:9: The order is only checked for two entries."
const CHECK_TEXT = `bun test failed:\n  12 pass\n  error: expected the list to be sorted by start time but the second entry came before the first one in the output, see ${"x".repeat(60)} the end of the line\n  1 fail`
const STORY: Attempt[] = [
  attempt(1, "tests", "lead-1", 0, 3, "rejected", "review", REVIEW_TEXT),
  attempt(2, "review", "reviewer-1", 2, 2.9, "accepted", "refuse"),
  attempt(3, "tests", "architect-1", 4, 7, "accepted"),
  attempt(4, "review", "reviewer-2", 6, 6.9, "accepted", "accept"),
  attempt(5, "code", "worker-1", 8, 10, "rejected", "check", CHECK_TEXT),
  attempt(6, "code", "senior-1", 11, 13, "rejected", "gate", "The full check failed:\n\nrunning 8 tests\nlist_is_sorted --- FAILED\n\nfailures:\n"),
  attempt(7, "code", "senior-1", 14, 15, "rejected", "scope", "Nothing was changed."),
  attempt(8, "code", "senior-1", 16, 17, "rejected", "blocked", "The previous model said it could not be done: The helper this task builds on does not exist yet."),
  attempt(9, "code", "senior-1", 18, 19, "rejected", "conflict", "error: patch failed: src/list.ts:12\nerror: src/list.ts: patch does not apply"),
  attempt(10, "code", "senior-1", 20, 21, "rejected", "tests at fault", "The full check failed:\nwarning: unused import\nerror: test/list.test.ts does not compile\n"),
  attempt(11, "solve", "architect-1", 22, 24, "accepted", "fix"),
  attempt(12, "solve", "architect-2", 25, 26, "accepted", "to the director"),
  attempt(13, "rescue", "director-1", 27, 29, "accepted", "fix"),
  attempt(14, "code", "worker-2", 30, 34, "accepted", "waits for sign-off"),
  attempt(15, "review", "reviewer-1", 33, 33.9, "accepted", "accept"),
  attempt(16, "sign", "director-2", 36, 38, "accepted", "sent back"),
  attempt(17, "code", "worker-2", 40, 44, "accepted", "waits for sign-off"),
  attempt(18, "sign", "director-2", 46, 48, "accepted", "signed"),
]

const REVIEW = [attempt(30, "direct", "director-1", 50, 55, "accepted", "", "", "DIRECTION")]
const PLAN: Attempt[] = [
  attempt(20, "spec", "architect-3", 0, 2, "accepted", "question", "", "P1"),
  attempt(21, "rescue", "director-1", 3, 4, "accepted", "", "", "P1"),
  attempt(22, "spec", "architect-3", 5, 7, "rejected", "spec", "P1.2: the path src/pay.ts is locked", "P1"),
  attempt(23, "spec", "architect-3", 8, 10, "accepted", "", "", "P1"),
]

type Row = {
  name: string
  family: string
  text: string
  /** Minutes after the start of the scene. */
  when: number
  task?: string | null
  attempts?: Attempt[]
  review?: Attempt
  kind: MessageKind
  author: string
  to?: string[]
  body: RegExp | string
}

const LONG_FINDING = "- test/list.test.ts:4: No test covers an empty list, although the task asks for it. An implementation that fails on an empty list passes every test. Add one case w"
const ROWS: Row[] = [
  { name: "a first try at the tests", family: "try", text: "tests, try 1/3: north/model-2 (runner)", when: 0, kind: "progress", author: "lead-1", body: /^(Starting on the tests\.|I am writing the tests now\.|On the tests now\.) Try 1 of 3\.\nnorth\/model-2 \(runner\)$/ },
  { name: "a try at the code", family: "try", text: "code, try 2/4: north/model-2 (runner)", when: 11, kind: "progress", author: "senior-1", body: /^(Starting on the code\.|I am writing the code now\.|On the code now\.) Try 2 of 4\.\nnorth\/model-2 \(runner\)$/ },
  { name: "the review refuses, the log line was cut", family: "refused", text: `refused (review): ${LONG_FINDING}`, when: 3.01, kind: "finding", author: "reviewer-1", to: ["lead-1"], body: /^(Sending this back\.|Not yet\.|This needs changes before it goes on\.)\n- test\/list\.test\.ts:4: No test covers an empty list[^]*Add one case with no entries at all\.\n- test\/list\.test\.ts:9: The order is only checked for two entries\.$/ },
  { name: "the tests are approved", family: "tests approved", text: "tests approved, coding can start", when: 7.01, kind: "finding", author: "reviewer-2", to: ["architect-1"], body: /^(The tests are good|Approved the tests|These tests hold up)\. Coding can start\.$/ },
  { name: "the check fails", family: "refused", text: `refused (check): ${CHECK_TEXT.split("\n")[2]!.trim().slice(0, 160)}`, when: 10.01, kind: "objection", author: "worker-1", body: new RegExp(`^(My change did not pass the check\\.|The check failed on my change\\.|This did not get through the check\\.)\\nerror: expected the list to be sorted by start time[^\\n]*the end of the line$`) },
  { name: "the full check fails", family: "refused", text: "refused (gate): list_is_sorted --- FAILED", when: 13.01, kind: "objection", author: "senior-1", body: /^(The full check failed on my change\.|My change did not pass the full check\.|This did not get through the full check\.)\nlist_is_sorted --- FAILED$/ },
  { name: "refused on scope", family: "refused", text: "refused (scope): Nothing was changed.", when: 15.01, kind: "objection", author: "senior-1", body: /^(My attempt was turned down before review\.|This did not get as far as review\.|Refused before review\.) Nothing was changed\.$/ },
  { name: "the agent says it cannot be done", family: "refused", text: "refused (blocked): The previous model said it could not be done: The helper this task builds on does not exist yet.", when: 17.01, kind: "objection", author: "senior-1", body: /^(This could not be done\.) The helper this task builds on does not exist yet\.$/ },
  { name: "the change does not fit the latest code", family: "refused", text: "refused (conflict): error: patch failed: src/list.ts:12", when: 19.01, kind: "objection", author: "senior-1", body: /^(My change did not go in cleanly\.|My change clashed with newer work\.|This did not fit on the latest code\.)\nerror: patch failed: src\/list\.ts:12\nerror: src\/list\.ts: patch does not apply$/ },
  { name: "a refusal with a reason code nobody knows", family: "refused", text: "refused (lint): two warnings", when: 19.02, kind: "objection", author: "senior-1", body: /^(My attempt was refused\.|This one did not go through\.|That was turned down\.) two warnings$/ },
  { name: "the task itself is in the way", family: "task must change", text: "the task itself has to change (blocked): The previous model said it could not be done: The helper this task builds on does not exist yet.", when: 17.01, kind: "objection", author: "senior-1", to: ["director-1"], body: /^(The task itself has to change before anyone can finish it\.|I cannot finish this as the task is written\.|This cannot be done inside the task as it stands\.) The helper this task builds on does not exist yet\.$/ },
  { name: "the tests fail on their own", family: "tests at fault", text: "the tests themselves fail the full check: back to the test writer", when: 21.01, kind: "objection", author: "senior-1", to: ["architect-1"], body: /(Back to the test writer\.|They go back to the test writer\.)\nerror: test\/list\.test\.ts does not compile$/ },
  { name: "a hand-up to the next seat", family: "handed up", text: "Handed up to senior", when: 10.9, kind: "handoff", author: "worker-1", to: ["senior-1"], body: /^(All tries are used\. The senior takes it from here\.)$/ },
  { name: "the work waits for sign-off", family: "awaits sign-off", text: "passed everything, waits for the director's sign-off", when: 34.01, kind: "done", author: "worker-2", to: ["director-2"], body: /sign-off/ },
  { name: "the older wording for a sign-off by a person", family: "awaits sign-off", text: "passed everything, waits for Robin's approval", when: 34.01, kind: "done", author: "worker-2", to: ["director-2"], body: /sign-off/ },
  { name: "the director sends it back", family: "sent back", text: "sent back by the director: The reset link never expires.", when: 38.01, kind: "decision", author: "director-2", to: ["worker-2"], body: /^(Sending this back\.|Not signing this yet\.|This is not ready to go in\.) The reset link never expires\.$/ },
  { name: "the director signs off", family: "signed", text: "signed off by the director: Reset links now expire after one hour.", when: 48.01, kind: "decision", author: "director-2", body: /^(Signed off\.|Approved\.|This can go in\.) Reset links now expire after one hour\.$/ },
  { name: "the director refuses a third time", family: "refused thrice", text: "refused three times by the director: Still no expiry.", when: 48.01, kind: "decision", author: "director-2", body: /^(I have refused this three times now\.|Third refusal from me\.|Refused for the third time\.) Still no expiry\.$/ },
  { name: "the director repairs the task", family: "rescued", text: "repaired by the director: The brief forbade the one thing the goal asks for.", when: 29.01, kind: "decision", author: "director-1", body: /^(I repaired the task\.|I changed the task so work can go on\.|Task repaired\.) The brief forbade the one thing the goal asks for\.$/ },
  { name: "the director splits the task", family: "rescued", text: "split into smaller tasks by the director: Three interfaces in one task.", when: 29.01, kind: "decision", author: "director-1", body: /^(I split this into smaller tasks\.|Splitting this one up\.|This is now several smaller tasks\.) Three interfaces in one task\.$/ },
  { name: "the director drops the task", family: "rescued", text: "dropped by the director: The fault it repairs does not exist.", when: 29.01, kind: "decision", author: "director-1", body: /^(I dropped this task\.|Dropping this one\.|This task is off the plan\.) The fault it repairs does not exist\.$/ },
  { name: "the architect finds the cause", family: "cause", text: "every model failed; the architect found a cause and starts again: Keep the slot as an instant.", when: 24.01, kind: "decision", author: "architect-1", body: /^(I found why this kept failing\.|Found the cause of the failures\.|I looked into the failures and found a cause\.) Keep the slot as an instant\.$/ },
  { name: "the architect passes it to the director", family: "to director", text: "goes to the director", when: 26.01, kind: "handoff", author: "architect-2", to: ["director-1"], body: /^(This goes to the director\.|Passing this one to the director\.|I am handing this to the director\.)$/ },
  { name: "nobody found a way", family: "ladder failed", text: "every model on the ladder failed: goes to the director", when: 26.01, kind: "handoff", author: "system", to: ["director-1"], body: "Every model on the ladder failed. This goes to the director." },
  { name: "nobody found a way, older wording", family: "ladder failed", text: "every model on the ladder failed: Robin has to look", when: 26.01, kind: "handoff", author: "system", to: ["director-1"], body: "every model on the ladder failed: Robin has to look" },
  { name: "a question in the owner form", family: "needs you", text: "needs you: May we promise customers a reply within a day?", when: 26.5, kind: "question", author: "architect-2", body: /^(I need an answer before this can go on\.|One question before this goes on\.|This needs an answer first\.) May we promise customers a reply within a day\?$/ },
  { name: "the merge", family: "merged", text: "merged into main as 1a2b3c4d", when: 48.2, kind: "done", author: "worker-2", body: /^(Merged into main as 1a2b3c4d\.|This is in: merged into main as 1a2b3c4d\.|Done\. Merged into main as 1a2b3c4d\.)$/ },
  { name: "planning starts, logged a moment before the attempt", family: "planning", text: "Architect started planning", when: -0.0001, task: "P1", attempts: PLAN, kind: "kickoff", author: "architect-3", body: /^(Planning this now\.|I am planning this item\.|Starting on the plan for this\.)$/ },
  { name: "the architect asks the director", family: "architect asks", text: "the architect asks the director", when: 2.01, task: "P1", attempts: PLAN, kind: "question", author: "architect-3", to: ["director-1"], body: /director/ },
  { name: "the older wording of an architect's question", family: "architect needs", text: "the architect needs a decision: One page or three?", when: 2.01, task: "P1", attempts: PLAN, kind: "question", author: "architect-3", body: /^(One question before the plan\.|This needs an answer first\.) One page or three\?$/ },
  { name: "the director answers one item", family: "decided", text: "decided by the director: One page with steps.", when: 4.01, task: "P1", attempts: PLAN, kind: "decision", author: "director-1", body: /^(Decided\.|My decision on this\.|Here is my call\.) One page with steps\.$/ },
  { name: "an answer out of a review of the whole plan", family: "decided", text: "decided by the director: Yes. Keys live in their own store.", when: 52, task: "D1", attempts: [], review: REVIEW[0], kind: "decision", author: "director-1", body: /^(Decided\.|My decision on this\.|Here is my call\.) Yes\. Keys live in their own store\.$/ },
  { name: "a revised answer", family: "decided", text: "decision revised by the director: Two pages after all.", when: 52, task: "D1", attempts: [], review: REVIEW[0], kind: "decision", author: "director-1", body: /^(I revised this decision\.|I changed my earlier decision\.|Decision revised\.) Two pages after all\.$/ },
  { name: "a plan that was refused", family: "plan failed", text: "specification failed: P1.2: the path src/pay.ts is locked", when: 7.01, task: "P1", attempts: PLAN, kind: "objection", author: "architect-3", body: /^(The plan was not usable\.) P1\.2: the path src\/pay\.ts is locked$/ },
  { name: "the plan as one task", family: "planned", text: "specified as 1 task(s)", when: 10.01, task: "P1", attempts: PLAN, kind: "kickoff", author: "architect-3", body: /^(The plan is ready: 1 task\.|Planned\. It is 1 task\.|I wrote this up as 1 task\.)$/ },
  { name: "the plan as several tasks", family: "planned", text: "specified as 4 task(s)", when: 10.01, task: "P1", attempts: PLAN, kind: "kickoff", author: "architect-3", body: /^(The plan is ready: 4 tasks\.|Planned\. It is 4 tasks\.|I wrote this up as 4 tasks\.)$/ },
  { name: "the director starts on the whole plan", family: "plan review", text: "the director looks at the whole plan", when: 50, task: null, review: REVIEW[0], kind: "progress", author: "director-1", body: /^(I am looking at the whole plan\.|Going through the whole plan now\.|Reviewing the whole plan\.)$/ },
  { name: "a new direction", family: "direction", text: "new direction: 3 changes. Booking works end to end. Reminders come next.", when: 55.001, task: null, review: REVIEW[0], kind: "decision", author: "director-1", body: /^(The whole plan was looked at\.) 3 changes\. Booking works end to end\. Reminders come next\.$/ },
  { name: "a new direction with one change", family: "direction", text: "new direction: 1 changes. Invoices wait.", when: 55.001, task: null, review: REVIEW[0], kind: "decision", author: "director-1", body: / 1 change\. Invoices wait\.$/ },
  { name: "a review of the plan that was refused", family: "review failed", text: "the review of the plan did not succeed: T9: requirement R-1 does not exist", when: 55.001, task: null, review: { ...REVIEW[0]!, outcome: "rejected" }, kind: "objection", author: "director-1", body: /^(The changes to the plan were refused\.) T9: requirement R-1 does not exist$/ },
  { name: "a repair that was refused", family: "repair failed", text: "the director's repair did not succeed: the task depends on itself", when: 29.01, attempts: [attempt(13, "rescue", "director-1", 27, 29, "rejected", "rescue", "the task depends on itself")], kind: "objection", author: "director-1", body: /^(The repair did not go through\.) the task depends on itself$/ },
  { name: "an answer that was refused", family: "answer failed", text: "the director gave no usable answer: no clear answer", when: 4.01, task: "P1", attempts: [attempt(21, "settle", "director-1", 3, 4, "rejected", "settle", "no clear answer", "P1")], kind: "objection", author: "director-1", body: /^(The answer was not usable\.) no clear answer$/ },
  { name: "a sign-off that could not be finished", family: "sign failed", text: "sign-off not finished: no clear answer", when: 38.01, attempts: [attempt(16, "sign", "director-2", 36, 38, "rejected", "sign", "no clear answer")], kind: "objection", author: "director-2", body: /^(I could not finish the sign-off\.|The sign-off did not go through\.|Sign-off is not finished\.) no clear answer$/ },
  { name: "a plan lost to an outage is nobody's words", family: "plan failed", text: "specification failed: runner failed: ", when: 2.01, task: "P1", attempts: [attempt(20, "spec", "architect-3", 0, 2, "infra", "spec", "", "P1")], kind: "notice", author: "system", body: "specification failed: runner failed: " },
  { name: "a gateway error with a readable answer", family: "gateway", text: 'Harbor Gate answered 503 for north/model-2: {"error":{"type":"overloaded","message":"The model cannot answer right now. Try again."}}', when: 9, kind: "notice", author: "system", body: "Harbor Gate answered 503 for north/model-2: The model cannot answer right now. Try again." },
  { name: "a gateway error whose answer was cut", family: "gateway", text: 'Relay answered 400 for m: {"error":{"type":"invalid_request","mess', when: 9, kind: "notice", author: "system", body: 'Relay answered 400 for m: {"error":{"type":"invalid_request","mess' },
  { name: "an outage that is not the task's fault", family: "outage", text: "no fault of the task: no model answered. Trying again in 60 s", when: 9, kind: "notice", author: "system", body: "no fault of the task: no model answered. Trying again in 60 s" },
  { name: "a model that stays silent", family: "outage", text: "north/model-2 did not answer. Trying another model.", when: 9, kind: "notice", author: "system", body: "north/model-2 did not answer. Trying another model." },
  { name: "a model that loses the conversation", family: "outage", text: "north/model-2 does not receive tool results: set aside for a day, the other model takes over", when: 9, kind: "notice", author: "system", body: "north/model-2 does not receive tool results: set aside for a day, the other model takes over" },
]

// Lines an engine writes about itself. Each is shown as it is, by the system.
const ENGINE_LINES = [
  "Daychain wave 12 · T1, T2-03.1",
  "Daychain project engine online · 7f3c · 9d1e",
  "Daychain held new admissions: database is locked",
  "Paused Daychain admissions",
  "Resumed Daychain admissions",
  "Paused by Robin",
  "PAUSED: north/model-2 does not receive tool results through Harbor Gate. Choose another model for this role, then press Start",
  "Queued for the architect",
  "Queue action · cancel",
  "Dispatch held for reconciliation. No automatic replay.",
  "Invalid task specification held for repair",
  "Existing test patch conflicts with current integration. Sent for independent repair.",
  "Migrated to director repair. The imported tests conflict.",
  "Draining the project before shutdown.",
  "Review of the whole plan requested",
  "Decision recorded",
  "Answer sent to the next attempt",
  "Updated settings",
  "Price refresh failed. Retained last verified prices.",
  "prices for 343 models",
  "price list not refreshed: the price service did not answer",
  "Could not record version history.",
  "Could not record change history.",
  "overnight until 08:00, at most 150 subscription runs",
  "overnight is over: 12 merged, $3.10, 40 subscription runs",
  "Overnight changed by Robin",
  "could not download left-pad: not found",
  "open-source parts ready: zod, hono",
  "day limit set to $50",
  "ready: http://localhost:4140, meter on 4141",
  "stopping, 2 job(s) cut off and tried again next time",
  "main is not updated: another branch is open in the repository",
  "main could not take in the finished work: merge conflict in README.md",
]

test.each(ROWS)("$name", row => {
  expect(phrase(row.text)?.family).toBe(row.family)
  const e = event(100, row.when, row.text, row.task === undefined ? "T1" : row.task)
  const m = scene(row.attempts ?? STORY).tell(e, row.review ?? null)!
  expect(m).toMatchObject({ id: "w:e100", workstream: WS, thread: e.task ?? "general", kind: row.kind, author: row.author, to: row.to ?? [], at: e.at })
  if (typeof row.body === "string") expect(m.body).toBe(row.body)
  else expect(m.body).toMatch(row.body)
  expect(m.evidence.at(-1)).toEqual({ kind: "event", ref: "100" })
  // The voice of a colleague: nothing shouted, nothing drawn.
  expect(m.body).not.toMatch(/!|\p{Extended_Pictographic}/u)
})

test.each(ENGINE_LINES)("engine line: %s", text => {
  expect(phrase(text)?.family).toBe("engine")
  const e = event(7, 1, text, null)
  expect(scene([]).tell(e)).toEqual({ id: "w:e7", workstream: WS, thread: "general", kind: "notice", author: "system", to: [], body: text, evidence: [{ kind: "event", ref: "7" }], at: e.at })
})

test("a line no family knows becomes a notice with the text unchanged", () => {
  for (const text of ["compacting the journal: 3 of 9 segments", "Tests, try 1/3", "", "refused"]) {
    expect(phrase(text)).toBeNull()
    expect(scene(STORY).tell(event(5, 1, text))).toMatchObject({ kind: "notice", author: "system", to: [], body: text, thread: "T1" })
  }
})

test("a line whose author the records do not show stays a plain notice", () => {
  const { tell } = scene([])
  const lines = [
    "tests, try 1/3: north/model-2 (runner)",
    "tests approved, coding can start",
    "refused (review): - nothing checks the empty list",
    "refused (check): error: no such file",
    "Handed up to senior",
    "signed off by the director: fine",
    "repaired by the director: fixed",
    "decided by the director: yes",
    "every model failed; the architect found a cause and starts again: this",
    "merged into main as 1a2b3c4d",
    "new direction: 2 changes. Onwards.",
    "the director looks at the whole plan",
    "Architect started planning",
  ]
  lines.forEach((text, i) => expect(tell(event(i + 1, 1, text))).toMatchObject({ kind: "notice", author: "system", body: text }))
  // The right kind of attempt, but another model than the line names: not the attempt the line announces.
  const other = scene([attempt(1, "tests", "lead-1", 0, null, "running")])
  expect(other.tell(event(1, 0, "tests, try 1/3: south/other (runner)"))).toMatchObject({ kind: "notice", author: "system" })
  // A verdict on work that has no review of its own on record is not given to an earlier reviewer.
  const unreviewed = scene([attempt(1, "tests", "lead-1", 0, 3, "rejected", "review"), attempt(2, "review", "reviewer-1", 2, 2.9, "accepted", "refuse"), attempt(3, "tests", "lead-1", 4, 7, "accepted")])
  expect(unreviewed.tell(event(2, 7.01, "tests approved, coding can start"))).toMatchObject({ kind: "notice", author: "system", body: "tests approved, coding can start" })
  expect(unreviewed.tell(event(3, 7.01, "refused (review): - no"))).toMatchObject({ kind: "notice", author: "system" })
})

test("a review finding names the reviewer, the author of the work and both attempts", () => {
  const m = scene(STORY).tell(event(9, 3.01, `refused (review): ${LONG_FINDING}`))!
  expect(m.evidence).toEqual([{ kind: "attempt", ref: "2" }, { kind: "attempt", ref: "1" }, { kind: "event", ref: "9" }])
  // The reviewer's own record is used when the work's record has no text.
  const bare = [attempt(1, "tests", "lead-1", 0, 3, "rejected", "review"), attempt(2, "review", "reviewer-1", 2, 2.9, "accepted", "refuse", "- one\n- two")]
  expect(scene(bare).tell(event(9, 3.01, "refused (review): - one"))!.body).toMatch(/\n- one\n- two$/)
  // One finding on record reads as one thing to fix; without the record nobody knows how many there are.
  const single = [attempt(1, "tests", "lead-1", 0, 3, "rejected", "review", "The reviewer refused it:\n- only this"), attempt(2, "review", "reviewer-1", 2, 2.9, "accepted", "refuse")]
  const leads = new Set(Array.from({ length: 40 }, (_, i) => scene(single).tell(event(i + 1, 3.01, "refused (review): - only this"))!.body.split("\n")[0]))
  expect([...leads].sort()).toEqual(["Not yet.", "One thing to fix before this goes on.", "Sending this back."])
  const unknown = [attempt(1, "tests", "lead-1", 0, null, "running"), attempt(2, "review", "reviewer-1", 2, 2.9, "accepted", "refuse")]
  const careful = new Set(Array.from({ length: 40 }, (_, i) => scene(unknown).tell(event(i + 1, 3.01, "refused (review): - only this"))!.body.split("\n")[0]))
  expect([...careful].sort()).toEqual(["Not yet.", "Sending this back.", "This needs changes before it goes on."])
})

test("a merge carries its commit, and a hand-up names the next seat only when it is on record", () => {
  expect(scene(STORY).tell(event(3, 48.2, "merged into main as 1a2b3c4d"))!.evidence).toEqual([{ kind: "attempt", ref: "17" }, { kind: "commit", ref: "1a2b3c4d" }, { kind: "event", ref: "3" }])
  const early = scene(STORY.slice(0, 5)).tell(event(4, 10.9, "Handed up to senior"))!
  expect(early).toMatchObject({ kind: "handoff", author: "worker-1", to: [] })
  // The next attempt is by another role than the line names: nobody is addressed.
  expect(scene(STORY).tell(event(4, 10.9, "Handed up to lead"))!.to).toEqual([])
})

test("a try started again with nothing said in between moves its message along; anything else is a new message", () => {
  const attempts = [
    attempt(1, "tests", "architect-1", 0, 2, "rejected", "review", "- no"),
    attempt(2, "review", "reviewer-1", 1, 1.9, "accepted", "refuse"),
    attempt(3, "tests", "architect-1", 3, 5, "infra", "no model answer"),
    attempt(4, "tests", "architect-1", 6, 8, "rejected", "check", "The new tests pass without any implementation."),
    attempt(5, "tests", "lead-1", 9, null, "running"),
  ]
  const { store, tell } = scene(attempts)
  const first = tell(event(1, 0, "tests, try 1/3: north/model-2 (runner)"))!
  expect(first.id).toBe("w:e1")
  tell(event(2, 2.01, "refused (review): - no"))
  // The reviewer spoke in between: the next try is a message of its own, and the first one stays as it was.
  const second = tell(event(3, 3, "tests, try 2/3: north/model-2 (runner)"))!
  expect(second).toMatchObject({ id: "w:e3", kind: "progress", author: "architect-1", at: at(3) })
  expect(store.message("w:e1")).toEqual(first)
  // That try broke off without a word, and the same work starts again: one message that moves along and keeps both records.
  const third = tell(event(4, 6, "tests, try 2/3: north/model-2 (runner)"))!
  expect(third).toMatchObject({ id: "w:e3", at: at(6) })
  expect(third.body).toContain("Try 2 of 3.")
  expect(third.evidence).toEqual([{ kind: "attempt", ref: "3" }, { kind: "event", ref: "3" }, { kind: "attempt", ref: "4" }, { kind: "event", ref: "4" }])
  expect(store.messages(WS, { thread: "T1", limit: 50 }).items.map(m => `${m.id} ${m.author} ${m.kind}`)).toEqual(["w:e1 architect-1 progress", "w:e2 reviewer-1 finding", "w:e3 architect-1 progress"])

  // After the agent said something else, progress starts a new message. Another agent always has its own.
  tell(event(5, 8.01, "refused (check): The new tests pass without any implementation."))
  expect(tell(event(6, 9, "tests, try 3/3: north/model-2 (runner)"))).toMatchObject({ id: "w:e6", author: "lead-1" })
  // The same agent on another task does not fold into this one.
  const elsewhere = scene([attempt(1, "tests", "lead-1", 0, 1, "accepted"), attempt(2, "tests", "lead-1", 2, null, "running", "", "", "T2")])
  elsewhere.tell(event(1, 0, "tests, try 1/3: north/model-2 (runner)"))
  expect(elsewhere.tell(event(2, 2, "tests, try 1/3: north/model-2 (runner)", "T2"))!.id).toBe("w:e2")
})

test("progress is not folded across another kind of work or a long time", () => {
  // Tests, then code, by one seat with nothing said in between: two messages.
  const mixed = scene([attempt(1, "tests", "lead-1", 0, 1, "infra", "no model answer"), attempt(2, "code", "lead-1", 2, null, "running")])
  expect(mixed.tell(event(1, 0, "tests, try 1/4: north/model-2 (runner)"))!.id).toBe("w:e1")
  expect(mixed.tell(event(2, 2, "code, try 2/4: north/model-2 (runner)"))).toMatchObject({ id: "w:e2", evidence: [{ kind: "attempt", ref: "2" }, { kind: "event", ref: "2" }] })
  // The same work again, but hours later: a new message, and the first keeps its time.
  const late = scene([attempt(1, "code", "worker-1", 0, 1, "infra", "no model answer"), attempt(2, "code", "worker-1", 291, null, "running")])
  late.tell(event(1, 0, "code, try 1/4: north/model-2 (runner)"))
  expect(late.tell(event(2, 291, "code, try 2/4: north/model-2 (runner)"))!.id).toBe("w:e2")
  expect(late.store.message("w:e1")!.at).toBe(at(0))
  // Just inside ten minutes it still moves along.
  const soon = scene([attempt(1, "code", "worker-1", 0, 1, "infra", "no model answer"), attempt(2, "code", "worker-1", 9.9, null, "running")])
  soon.tell(event(1, 0, "code, try 1/4: north/model-2 (runner)"))
  expect(soon.tell(event(2, 9.9, "code, try 2/4: north/model-2 (runner)"))!.id).toBe("w:e1")
})

test("a cut never leaves code open, and a private path keeps its last part", () => {
  const prose = "The check failed in the parser. ".repeat(12)
  const span = trim(`${prose}Look at \`${"parse_reminder_window_".repeat(8)}\` again.`, 400)
  expect(span.endsWith("…")).toBe(true)
  expect((span.match(/`/g) ?? []).length % 2).toBe(0)
  const fenced = trim(`Output:\n\`\`\`\n${"error: expected a sorted list\n".repeat(40)}\`\`\`\nEnd.`, 300)
  expect((fenced.match(/^```/gm) ?? []).length).toBe(2)
  expect(fenced).toMatch(/\n```\s?…$/)
  // Text without code is cut as before.
  expect(trim(prose, 100)).toBe("The check failed in the parser. The check failed in the parser. The check failed in the parser. …")

  expect(scrub("see /Users/sam/harbor/src/list.ts for it")).toBe("see …/harbor/src/list.ts for it")
  expect(scrub("see /home/sam/notes.txt")).toBe("see …/notes.txt")
  expect(scrub("open ~/plan.md")).toBe("open …/plan.md")
  // Only the two parts that name the machine and the person: nothing of it is left, and nothing empty is shown.
  expect(scrub("under /Users/sam/ and on")).toBe("under a private folder and on")
  expect(scrub("under /Volumes/disk")).toBe("under a private folder")
  // A file directly in a system folder is still named.
  expect(scrub("wrote /tmp/build.log")).toBe("wrote …/build.log")
})

test("a hand-up the engine repeats after an outage is said once", () => {
  const attempts = [
    attempt(1, "code", "worker-1", 0, 2, "rejected", "check", "error: no"),
    attempt(2, "code", "senior-1", 3, 4, "infra", "no model answer"),
    attempt(3, "code", "senior-1", 6, 8, "rejected", "check", "error: still no"),
    attempt(4, "code", "architect-1", 9, null, "running"),
  ]
  const { tell } = scene(attempts)
  expect(tell(event(1, 2.9, "Handed up to senior"))).toMatchObject({ author: "worker-1", to: ["senior-1"] })
  expect(tell(event(2, 5.9, "Handed up to senior"))).toBeNull()
  // A later hand-up after a new refusal is a new one, by the seat that was refused.
  expect(tell(event(3, 8.9, "Handed up to architect"))).toMatchObject({ author: "senior-1", to: ["architect-1"] })
})

test("gateway and outage lines are told once per task per ten minutes", () => {
  const { tell, store } = scene([])
  const line = (model: string) => `Harbor Gate answered 503 for ${model}: {"error":{"message":"Busy."}}`
  expect(tell(event(1, 0, line("a")))).toMatchObject({ kind: "notice", author: "system", body: "Harbor Gate answered 503 for a: Busy." })
  expect(tell(event(2, 1, line("b")))).toBeNull()
  expect(tell(event(3, 2, "no fault of the task: no model answered. Trying again in 60 s"))).toBeNull()
  expect(tell(event(4, 9.99, "Other Gateway Name answered 429 for c: slow down"))).toBeNull()
  // Another task has its own quiet period.
  expect(tell(event(5, 3, line("a"), "T2"))).not.toBeNull()
  expect(tell(event(6, 4, "a did not answer. Trying another model.", "T2"))).toBeNull()
  // Ten minutes after the notice that was shown, the next one is shown again.
  expect(tell(event(7, 10, "no fault of the task: no model answered. Trying again in 120 s"))).toMatchObject({ id: "w:e7", body: "no fault of the task: no model answered. Trying again in 120 s" })
  expect(tell(event(8, 19.9, line("a")))).toBeNull()
  expect(tell(event(9, 20, line("a")))).not.toBeNull()
  expect(store.messages(WS, { thread: "T1", limit: 50 }).items.map(m => m.id)).toEqual(["w:e1", "w:e7", "w:e9"])
  // Another notice in between ends the quiet: only trouble right after trouble is a repeat.
  expect(tell(event(10, 21, "Answer sent to the next attempt"))).not.toBeNull()
  expect(tell(event(11, 22, line("a")))).not.toBeNull()
})

test("the same event always reads the same, and every variant is used", () => {
  const variants = ["a", "b", "c"]
  // Fixed values: a change to the hash would reword messages that were already shown.
  expect(Array.from({ length: 12 }, (_, i) => pick(variants, i + 1)).join("")).toBe("bbbcbbbcabbc")
  const counts = { a: 0, b: 0, c: 0 }
  for (let id = 1; id <= 3000; id++) counts[pick(variants, id) as "a" | "b" | "c"]++
  for (const n of Object.values(counts)) expect(n).toBeGreaterThan(900)

  const e = event(4711, 48.01, "signed off by the director: Fine.")
  expect(scene(STORY).tell(e)).toEqual(scene(STORY).tell(e))
  const leads = new Set(Array.from({ length: 30 }, (_, i) => scene(STORY).tell(event(i + 1, 48.01, "signed off by the director: Fine."))!.body))
  expect([...leads].sort()).toEqual(["Approved. Fine.", "Signed off. Fine.", "This can go in. Fine."])
})

test("long text is cut at the end of a sentence, with an ellipsis only when cut", () => {
  expect(trim("Short and whole.")).toBe("Short and whole.")
  expect(trim("  One.\n\n\n\nTwo.  ")).toBe("One.\n\nTwo.")
  const sentence = "This sentence is exactly forty characters. "
  const long = sentence.repeat(30).trim()
  const cut = trim(long)
  expect(cut.length).toBeLessThanOrEqual(602)
  expect(cut.length).toBeGreaterThan(500)
  expect(cut.endsWith("characters. …")).toBe(true)
  expect(long.startsWith(cut.slice(0, -2))).toBe(true)
  // A little over the limit is kept whole.
  const near = sentence.repeat(15).trim()
  expect(near.length).toBeGreaterThan(600)
  expect(trim(near)).toBe(near)
  // No sentence end in reach: cut at a word, and if there is none, at the limit.
  expect(trim("word ".repeat(200))).toMatch(/word…$/)
  expect(trim("x".repeat(900))).toBe(`${"x".repeat(600)}…`)
  expect(trim("One. Two. Three. Four.", 12)).toBe("One. Two. …")
})

test("content is completed from the attempt, and a cut line without fuller text says so", () => {
  const detail = "Header:\n  first line of the output that goes on and on\n  second line"
  // The line it stands on, or everything from there on.
  expect(content("first line of the output", [24], detail)).toBe("first line of the output that goes on and on")
  expect(content("first line of the output", [24], detail, true)).toBe("first line of the output that goes on and on\n  second line")
  // Cut at the engine's length and nothing fuller on record: an ellipsis. Any other length is taken as whole.
  expect(content("x".repeat(160), [160])).toBe(`${"x".repeat(160)}…`)
  expect(content("x".repeat(159), [160])).toBe("x".repeat(159))
  expect(content("not in the record", [], detail, true)).toBe("not in the record")
  expect(content("  spaced  ", [])).toBe("spaced")
})

test("private paths and key shapes never travel with a message", () => {
  expect(scrub("Diff in /Users/robin/work/harbor/src/booking/slots.ts:12:")).toBe("Diff in …/src/booking/slots.ts:12:")
  expect(scrub("open ~/notes/plan.md and /Volumes/Disk/Projects/harbor/gate/a.rs")).toBe("open …/plan.md and …/harbor/gate/a.rs")
  expect(scrub("C:\\Users\\robin\\harbor\\a.ts failed and /Users/robin/a.ts too")).toBe("…/harbor/a.ts failed and …/a.ts too")
  expect(scrub("used sk-abcdefghijklmnop1234 and Bearer abcdefghijkl.mnop and ghp_abcdefghijklmnopqrstuvwx")).toBe("used [hidden] and [hidden] and [hidden]")
  expect(scrub('api_key="9f8e7d6c5b4a39281716" token: abcd1234abcd1234abcd')).toBe('api_key="[hidden]" token: [hidden]')
  // Ordinary text, repository paths, addresses and commits are left alone.
  for (const text of ["src/booking/slots.ts:12 and test/a.test.ts", "see http://localhost:4140/home/page", "merged as 1a2b3c4d5e6f7a8b9c0d1a2b3c4d5e6f7a8b9c0d", "token: Option<String>", "the password: String field"])
    expect(scrub(text)).toBe(text)
  // It applies to every body, also to a line no family knows.
  expect(scene([]).tell(event(1, 0, "cannot read /Users/robin/work/harbor/plan/tasks/T1.yaml"))!.body).toBe("cannot read …/plan/tasks/T1.yaml")
  const work = [attempt(1, "code", "worker-1", 0, 2, "rejected", "gate", "The full check failed:\nerror: Diff in /Users/robin/work/harbor/src/a.ts:3:")]
  expect(scene(work).tell(event(2, 2.01, "refused (gate): error: Diff in /Users/robin/work/harbor/src/a.ts:3:"))!.body).toMatch(/\nerror: Diff in …\/harbor\/src\/a\.ts:3:$/)
})

test("the demo engine: every line has a family, every author is a real seat, and reviews reach the author of the work", async () => {
  const clock = testClock()
  const store = openStore(":memory:")
  const adapter = createFixture({ now: clock.now })
  await createSync({ store, bus: recordingBus().bus, adapter, workstream: { id: "demo", name: "Demo" }, now: clock.now }).catchUp()
  const events = await adapter.events(0, 100_000)
  for (const e of events) expect(phrase(e.text)).not.toBeNull()

  const messages = store.messages("demo", { limit: 500 }).items
  const agents = new Set(store.agents("demo").map(a => a.id))
  const kinds = new Set(messages.map(m => m.kind))
  expect([...kinds].sort()).toEqual(["decision", "done", "finding", "handoff", "kickoff", "notice", "objection", "progress", "question"])
  for (const m of messages) {
    if (m.author !== "system") expect(agents.has(m.author)).toBe(true)
    for (const to of m.to) expect(agents.has(to)).toBe(true)
    // Only the engine's own lines, trouble with models and a question out of the plan are left to the system.
    if (m.author === "system") expect(["engine", "gateway", "outage", "ladder failed", "needs you"]).toContain(phrase(events.find(e => `demo:e${e.id}` === m.id)!.text)!.family)
  }
  const attempts = new Map((await adapter.attempts(0, [], 100_000)).map(a => [String(a.id), a]))
  const findings = messages.filter(m => m.kind === "finding")
  expect(findings.length).toBeGreaterThan(30)
  for (const m of findings) {
    expect(seatOf(m.author)!.role).toBe("reviewer")
    const [review, work] = m.evidence.filter(e => e.kind === "attempt").map(e => attempts.get(e.ref)!)
    expect(review!.kind).toBe("review")
    expect(["tests", "code"]).toContain(work!.kind)
    expect(m.to).toEqual([store.attempt("demo", work!.id)!.agent])
  }
  const merges = store.messages("demo", { channel: "merges", limit: 500 }).items
  expect(merges.length).toBe(events.filter(e => e.text.startsWith("merged into ")).length)
  for (const m of merges) expect(seatOf(m.author)!.role).toMatch(/worker|senior|lead|architect/)
  // Fewer messages than events: progress folds and repeated trouble is told once.
  expect(messages.length).toBeLessThan(events.length)
  store.close()
})
