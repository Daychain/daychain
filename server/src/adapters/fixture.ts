// A self-contained demo engine: a made-up booking service being built by a team of agents.
// The whole story is written once as a timeline of small steps. The clock only decides how
// much of it has happened, so the same clock always shows the same engine.

import type { AttemptOutcome, Id, Millis, Spend } from "../protocol"
import type { EngineAdapter, EngineAttempt, EngineEvent, EngineQuestion, EngineSnapshot, EngineTask, EngineTaskState } from "./adapter"

export type FixtureOptions = {
  /** The clock. Defaults to Date.now. Tests pass their own so every run is the same. */
  now?: () => Millis
}

const SECOND = 1000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE
/** The story is anchored to the start of the ten-minute block the engine was created in, so a quick restart shows the same history. */
const ANCHOR_STEP = 10 * MINUTE
const DAILY_CAP = 25

type TaskRow = { state: Exclude<EngineTaskState, "waiting" | "held">; phase: string; lastFail: string; commit: string; hasPatch: boolean; hasTests: boolean; changed: Millis }

type Step =
  | { kind: "start"; key: number; task: Id; work: string; role: string; model: string; harness: string }
  | { kind: "end"; key: number; outcome: AttemptOutcome; reason: string; detail: string; cost: number; tokens: number }
  | { kind: "event"; task: Id | null; text: string }
  | { kind: "wave"; task: Id }
  | { kind: "task"; id: Id; patch: Partial<TaskRow> }
  | { kind: "direction"; text: string; asked: boolean; running: boolean }
type Timed = Step & { at: Millis }

type Plan = { id: Id; title: string; paths: string[]; depends: Id[]; goal: string; accept: string[]; approve?: boolean }

// Role → model and harness. Workers alternate between two small models.
const CREW: Record<string, [model: string, harness: string][]> = {
  worker: [["brook/flash-4", "pi"], ["tern/mini-2", "pi"]],
  senior: [["cedar/large-5", "pi"]],
  lead: [["alder/code-6", "codex-plan"]],
  reviewer: [["cedar/medium-5", "claude-plan"]],
  architect: [["cedar/large-5", "claude-plan"]],
  director: [["cedar/max-5", "claude-plan"]],
}
// Dollars and tokens per attempt, lowest and highest, by role.
const PRICE: Record<string, [cost: [number, number], tokens: [number, number]]> = {
  worker: [[0.004, 0.03], [150_000, 900_000]],
  senior: [[0.08, 0.34], [200_000, 1_200_000]],
  lead: [[0.03, 0.12], [100_000, 500_000]],
  reviewer: [[0.01, 0.05], [40_000, 200_000]],
  architect: [[0.1, 0.38], [120_000, 600_000]],
  director: [[0.12, 0.5], [150_000, 700_000]],
}
const TEST_LADDER = ["lead", "architect", "architect"]
const CODE_LADDER = ["worker", "senior", "senior"]

const PLAN: Plan[] = [
  { id: "T0-01.1", title: "Opening hours and time zones", paths: ["src/time/hours.ts"], depends: [], goal: "Model the opening hours of a location in its own time zone. A slot outside opening hours cannot be built.", accept: ["Hours are kept per weekday", "Daylight saving changes keep local times stable"] },
  { id: "T0-01.2", title: "Appointment ids and slots", paths: ["src/time/slot.ts"], depends: [], goal: "Give every appointment an id that sorts by time, and a slot type with a start and a length in minutes.", accept: ["Ids sort in creation order", "A slot of zero or negative length is refused"] },
  { id: "T0-02.1", title: "In-memory calendar model", paths: ["src/model/calendar.ts"], depends: ["T0-01.1", "T0-01.2"], goal: "A small calendar that answers book, cancel, move and list. It is the reference every later store is compared with.", accept: ["Every rule has a unit test", "Listing is ordered by start time"] },
  { id: "T0-02.2", title: "Calendar model: recurring slots", paths: ["src/model/recurring.ts"], depends: ["T0-02.1"], goal: "Add weekly recurring slots to the calendar model, with an end date and single exceptions.", accept: ["An exception removes exactly one occurrence", "A series never runs past its end date"] },
  { id: "T0-03.1", title: "Storage layer for bookings", paths: ["src/store/bookings.ts"], depends: ["T0-02.1"], goal: "Store bookings in the database behind the same interface as the calendar model.", accept: ["The model's tests pass against the store", "Two writers cannot book the same slot"] },
  { id: "T0-03.2", title: "Storage migrations", paths: ["src/store/migrate.ts", "migrations/**"], depends: ["T0-03.1"], goal: "Versioned migrations that run once, in order, inside a transaction.", accept: ["A failed migration leaves the database as it was", "Running twice changes nothing"] },
  { id: "T0-04.1", title: "Health and version endpoints", paths: ["src/http/health.ts"], depends: [], goal: "Serve /health and /version so a deploy can be checked from outside.", accept: ["Health fails when the database cannot be reached", "Version shows the commit"] },
  { id: "T0-04.2", title: "Metrics endpoint in two formats", paths: ["src/http/metrics.ts"], depends: ["T0-04.1"], goal: "Serve request counts and timings as plain text and as JSON.", accept: ["Both formats show the same numbers"] },
  { id: "T1-01.1", title: "Create a booking", paths: ["src/booking/create.ts"], depends: ["T0-03.1"], goal: "Book a free slot for a customer and return the confirmation.", accept: ["A slot outside opening hours is refused", "The confirmation carries the local time"] },
  { id: "T1-01.2", title: "Refuse overlapping bookings", paths: ["src/booking/overlap.ts"], depends: ["T1-01.1"], goal: "Two bookings for the same staff member may never overlap, also when they arrive at the same moment.", accept: ["A race between two requests books exactly one", "Back-to-back bookings are allowed"] },
  { id: "T1-01.3", title: "Cancel a booking", paths: ["src/booking/cancel.ts"], depends: ["T1-01.1"], goal: "Cancel a booking and free its slot. Cancelling twice is not an error.", accept: ["The slot can be booked again at once", "A second cancel returns the same answer"] },
  { id: "T1-02.1", title: "Waiting list", paths: ["src/waitlist/list.ts"], depends: ["T1-01.3"], goal: "Customers can queue for a full day. When a slot frees up, the first in line is offered it.", accept: ["Offers go out in queue order", "An offer expires after thirty minutes"] },
  { id: "T1-02.2", title: "Move a booking", paths: ["src/booking/move.ts"], depends: ["T1-01.2"], goal: "Move a booking to another free slot in one step, so the old slot is never lost when the new one is taken.", accept: ["A failed move keeps the old booking", "The customer gets one message, not two"] },
  { id: "T1-02.3", title: "Waiting list by text message", paths: ["src/waitlist/sms.ts"], depends: ["T1-02.1"], goal: "Offer a freed slot by text message as well as by email.", accept: ["A reply of YES books the slot"] },
  { id: "T1-03.1", title: "Staff calendars", paths: ["src/staff/calendar.ts"], depends: ["T1-01.1"], goal: "Each staff member has a calendar. A booking is always for one of them.", accept: ["A staff member only sees their own day", "Managers see everyone"] },
  { id: "T1-03.2", title: "Staff time off", paths: ["src/staff/timeoff.ts"], depends: ["T1-03.1"], goal: "Time off blocks new bookings. Existing bookings in that time are listed for the manager.", accept: ["Nothing is cancelled automatically", "The list is sorted by start time"] },
  { id: "T1-04.1", title: "Booking page: pick a slot", paths: ["web/booking/pick.tsx"], depends: ["T1-01.1"], goal: "A page that shows free slots for a day and lets a customer pick one.", accept: ["Works with the keyboard alone", "Shows times in the location's time zone"] },
  { id: "T1-04.2", title: "Booking page: confirm details", paths: ["web/booking/confirm.tsx"], depends: ["T1-04.1"], goal: "Ask for name and email, show a summary and confirm.", accept: ["A taken slot sends the customer back with a clear message", "Nothing is stored before confirming"] },
  { id: "T1-04.3", title: "Booking page: time zone switch", paths: ["web/booking/zone.tsx"], depends: ["T1-04.1"], goal: "Let a customer see the slots in their own time zone and keep the picked slot when they switch.", accept: ["Switching zone never changes which slot is picked", "The location's time is always shown next to it"] },
  { id: "T1-04.4", title: "Booking page: accessibility pass", paths: ["web/booking/**"], depends: ["T1-04.3"], goal: "Check the whole booking page with a screen reader and fix what is found.", accept: ["Every control has a name", "Errors are announced"] },
  { id: "T1-05.1", title: "Reminder schedule", paths: ["src/reminder/schedule.ts"], depends: ["T1-01.1"], goal: "Work out when the reminder for a booking is due: a day ahead, or at once when the booking is closer than that.", accept: ["A moved booking moves its reminder", "A cancelled booking has none"] },
  { id: "T1-05.2", title: "Reminder email template", paths: ["src/reminder/template.ts"], depends: ["T1-01.1"], goal: "The reminder email in plain text and HTML, with the local time and a cancel link.", accept: ["No customer text is put into HTML unescaped", "The cancel link works once"] },
  { id: "T1-05.3", title: "Reminder sending", paths: ["src/reminder/send.ts"], depends: ["T1-05.1", "T1-05.2"], goal: "Send due reminders, once each, and try again later when the mail service is down.", accept: ["A restart never sends a reminder twice", "A failure is tried again for a day"] },
  { id: "T1-05.4", title: "Reminder guarantee wording", paths: ["docs/promises.md"], depends: ["D1-1"], goal: "Write down what customers are promised about reminders, as decided by the owner.", accept: ["The text matches the decision word for word"] },
  { id: "T1-06.1", title: "Booking limits per customer", paths: ["src/booking/limits.ts"], depends: ["T1-01.1"], goal: "A customer may hold at most three open bookings at one location.", accept: ["The fourth booking is refused with a clear reason", "Cancelled bookings do not count"] },
  { id: "T1-06.2", title: "Booking limits: staff override", paths: ["src/booking/override.ts"], depends: ["T1-06.1"], goal: "Staff can book past the limit for a customer, and the override is recorded.", accept: ["Only staff can override", "The record names who did it"] },
  { id: "T1-07.1", title: "Public holidays calendar", paths: ["src/time/holidays.ts"], depends: ["T0-01.1"], goal: "Locations are closed on public holidays unless they say otherwise.", accept: ["A holiday removes the day's slots", "A location can open on a holiday"] },
  { id: "T2-01.1", title: "Customer accounts", paths: ["src/accounts/**"], depends: ["T0-03.2"], goal: "Customers can make an account to see and change their bookings.", accept: ["Passwords are never stored in readable form", "Reset links expire"], approve: true },
  { id: "T2-01.2", title: "Sign-in links by email", paths: ["src/accounts/link.ts"], depends: ["T2-01.1"], goal: "Sign in with a link sent by email, valid for fifteen minutes and one use.", accept: ["A used link is refused", "An expired link is refused"] },
  { id: "T2-02.1", title: "Export a customer's data", paths: ["src/privacy/export.ts"], depends: ["T2-01.1"], goal: "Collect everything stored about one customer into one file they can download.", accept: ["Bookings, messages and account details are all in it", "Nothing about other customers is"] },
  { id: "T2-02.2", title: "Delete a customer's data", paths: ["src/privacy/delete.ts"], depends: ["T2-01.1"], goal: "Remove a customer's personal details on request, keeping only what the books require.", accept: ["Past bookings stay, without the name", "The deletion is recorded"] },
  { id: "T2-02.3", title: "Data export download page", paths: ["web/privacy/export.tsx"], depends: ["T2-02.1"], goal: "A page where a signed-in customer asks for their data and downloads it.", accept: ["The download needs a fresh sign-in", "The file is removed after a day"] },
  { id: "T2-03.1", title: "Encrypt stored contact details", paths: ["src/crypto/**"], depends: ["T2-01.1"], goal: "Keep email addresses and phone numbers encrypted in the database.", accept: ["A database copy alone shows no contact details", "Search by email still works"], approve: true },
  { id: "T2-03.2", title: "Rotate encryption keys", paths: ["src/crypto/rotate.ts"], depends: ["T2-03.1"], goal: "Replace the encryption key without downtime.", accept: ["Old and new keys both read during the change", "A stopped rotation can be resumed"] },
  { id: "T2-04.1", title: "Invoice numbers", paths: ["src/billing/number.ts"], depends: [], goal: "Invoice numbers without gaps, per location and year.", accept: ["Two invoices never share a number", "A failed invoice does not use one up"] },
  { id: "T2-04.2", title: "Invoice PDF", paths: ["src/billing/pdf.ts"], depends: ["T2-04.1"], goal: "Render an invoice as a PDF with the location's details.", accept: ["Totals match the booking", "The file opens in common readers"] },
  { id: "T3-01.1", title: "Audit trail for staff actions", paths: ["src/audit/trail.ts"], depends: ["T1-03.1"], goal: "Record who changed or cancelled which booking, and when.", accept: ["Entries cannot be changed afterwards", "Each entry names the staff member"] },
  { id: "T3-01.2", title: "Audit trail export", paths: ["src/audit/export.ts"], depends: ["T3-01.1"], goal: "Export the audit trail for a period as a spreadsheet file.", accept: ["Times are in the location's time zone", "Large periods do not run out of memory"] },
  { id: "T3-02.1", title: "Daily backup job", paths: ["ops/backup.ts"], depends: ["T0-03.2"], goal: "Copy the database to a second place every night and keep thirty days.", accept: ["A failed backup is reported", "Old copies are removed"] },
  { id: "T3-02.2", title: "Restore from backup", paths: ["ops/restore.ts"], depends: ["T3-02.1"], goal: "Bring the service back from a backup, and prove it with a test restore every week.", accept: ["The restored data passes the same checks as live data", "The test restore never touches live data"] },
]

const QUESTION: EngineQuestion = {
  id: "D1-1",
  task: null,
  question: "May we promise customers that reminders always arrive at least a day ahead?",
  background:
    "Customers get a message before their appointment. If we put a time in writing, a late reminder becomes a broken promise we must make good. Without it we still aim for a day ahead, like a shop that usually calls back the same day but does not guarantee it.",
  options: [
    { answer: "Promise it for email only", result: "Customers can rely on it. A late email means an apology and a credit. Text messages stay best effort." },
    { answer: "Make no promise", result: "Nothing to make good when a reminder is late. The booking page says reminders are usually sent a day ahead." },
  ],
  for: "owner",
  asked: "",
}

function mulberry(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Writes the whole story around `anchor`: three days of history before it and about three quarters of an hour after it. */
function story(anchor: Millis): Timed[] {
  const rand = mulberry(7)
  const between = (lo: number, hi: number) => Math.round(lo + (hi - lo) * rand())
  const steps: Timed[] = []
  const put = (at: Millis, step: Step) => void steps.push({ ...step, at: Math.round(at) })
  const say = (at: Millis, task: Id | null, text: string) => put(at, { kind: "event", task, text })
  const set = (at: Millis, id: Id, patch: Partial<TaskRow>) => put(at, { kind: "task", id, patch })
  const sha = () => Array.from({ length: 40 }, () => "0123456789abcdef"[between(0, 15)]).join("")
  let keys = 0
  let turn = 0

  /** One attempt from `at` for `minutes`. Returns its key and end time; close() writes how it ended. */
  const open = (at: Millis, task: Id, work: string, role: string, minutes: number) => {
    const crew = CREW[role]!
    const [model, harness] = crew[turn++ % crew.length]!
    const key = ++keys
    put(at, { kind: "start", key, task, work, role, model, harness })
    return { key, role, model, harness, end: at + Math.round(minutes * MINUTE) }
  }
  const close = (at: Millis, a: { key: number; role: string }, outcome: AttemptOutcome, reason = "", detail = "") => {
    const [cost, tokens] = PRICE[a.role]!
    put(at, { kind: "end", key: a.key, outcome, reason, detail, cost: between(cost[0] * 1e4, cost[1] * 1e4) / 1e4, tokens: between(...tokens) })
  }
  /** A whole attempt that nobody reviews. Returns its end time. */
  const attempt = (at: Millis, task: Id, work: string, role: string, minutes: number, outcome: AttemptOutcome, reason = "", detail = "") => {
    const a = open(at, task, work, role, minutes)
    close(a.end, a, outcome, reason, detail)
    return a.end
  }

  /** The life of one task, written as a list of moves. Returns when the last move ends. */
  type Move =
    | ["tests" | "code", "ok", number?]
    | ["tests" | "code", "review", string, number?]
    | ["code", "check" | "gate" | "scope", string, number?]
    | ["code", "tests at fault"]
    | ["code", "outage", number]
    | ["merge"]
    | ["await sign-off"]
    | ["sign", "yes" | "no", string]
    | ["solve", string]
    | ["give up", string]
    | ["cannot", string]
    | ["rescue", "fix" | "split" | "drop", string]
    | ["wait", number]
  const life = (id: Id, start: Millis, moves: Move[]): Millis => {
    let t = start
    const tries = { tests: 0, code: 0 }
    let lastRole = ""
    for (const move of moves) {
      const [what, how] = move
      if (what === "wait") t += move[1] * MINUTE
      else if (what === "tests" || what === "code") {
        const ladder = what === "tests" ? TEST_LADDER : CODE_LADDER
        const role = ladder[Math.min(tries[what], ladder.length - 1)]!
        if (tries[what] && role !== lastRole) say(t, id, `Handed up to ${role}`)
        lastRole = role
        put((t += between(300, 900)), { kind: "wave", task: id })
        t += between(200, 700)
        set(t, id, { state: "running", phase: what })
        const minutes = (how === "ok" || how === "outage" ? move[2] : move[3]) as number | undefined
        const a = open(t, id, what, role, minutes ?? between(30, 80) / 10)
        say(t + 1, id, `${what}, try ${tries[what] + 1}/${ladder.length}: ${a.model} (${a.harness})`)
        t = a.end
        if (how === "outage") {
          // The model gateway fails under the attempt. Not the task's fault, so the try does not count.
          say(t - 70 * SECOND, id, `Gateway answered 503 for ${a.model}: {"error":{"type":"overloaded"}}`)
          say(t - 30 * SECOND, id, `Gateway answered 503 for ${a.model}: {"error":{"type":"overloaded"}}`)
          close(t, a, "infra", "no model answer", "The model gateway answered 503 three times in a row.")
          set(t, id, { state: "ready" })
          say(t + 2, id, "no fault of the task: the model gateway is overloaded. Trying again in 30 s")
          t += 30 * SECOND
          continue
        }
        tries[what]++
        if (how === "check" || how === "gate" || how === "scope") {
          const line = move[2]
          close(t, a, "rejected", how, `${line}\n\nThe change was not reviewed because it did not pass this step.`)
          set(t, id, { state: "ready", lastFail: line })
          say(t + 2, id, `refused (${how}): ${line}`)
          continue
        }
        if (how === "tests at fault") {
          close(t, a, "rejected", "tests at fault", "The accepted tests fail the full check before any code is added.")
          set(t, id, { state: "ready", hasTests: false })
          say(t + 2, id, "the tests themselves fail the full check: back to the test writer")
          tries.tests = 0
          continue
        }
        set(t, id, { phase: "check" })
        t += between(20, 40) * SECOND
        set(t, id, { phase: "review" })
        const review = open(t, id, "review", "reviewer", between(7, 16) / 10)
        t = review.end
        if (how === "review") {
          const finding = move[2]
          close(t, review, "accepted", "refuse", finding)
          close(t + 2, a, "rejected", "review", finding)
          set(t + 2, id, { state: "ready", lastFail: finding })
          say(t + 3, id, `refused (review): - ${finding}`)
        } else if (what === "tests") {
          close(t, review, "accepted", "accept")
          close(t + 2, a, "accepted")
          set(t + 2, id, { state: "ready", phase: "code", hasTests: true })
          say(t + 3, id, "tests approved, coding can start")
          lastRole = ""
        } else {
          close(t, review, "accepted", "accept")
          const next = moves[moves.indexOf(move) + 1]?.[0]
          close(t + 2, a, "accepted", next === "await sign-off" ? "waits for sign-off" : "")
          set(t + 2, id, { hasPatch: true })
        }
        t += 4
      } else if (what === "merge") {
        set(t, id, { state: "running", phase: "merge" })
        t += between(5, 15) * SECOND
        const commit = sha()
        set(t, id, { state: "done", phase: "done", commit, lastFail: "" })
        say(t + 1, id, `merged into main as ${commit.slice(0, 8)}`)
      } else if (what === "await sign-off") {
        set(t, id, { state: "approval", phase: "merge" })
        say(t + 1, id, "passed everything, waits for the director's sign-off")
        t += between(2, 6) * MINUTE
      } else if (what === "sign") {
        t = attempt(t, id, "sign", "director", between(10, 25) / 10, "accepted", how === "yes" ? "signed" : "sent back", move[2])
        if (how === "yes") say(t + 1, id, `signed off by the director: ${move[2]}`)
        else {
          set(t, id, { state: "ready", lastFail: `The director sent it back: ${move[2]}` })
          say(t + 1, id, `sent back by the director: ${move[2]}`)
          tries.code = 0
        }
      } else if (what === "solve") {
        set(t, id, { state: "running", phase: "solve" })
        t = attempt(t, id, "solve", "architect", between(20, 45) / 10, "accepted", "fix", how)
        set(t, id, { state: "ready", lastFail: `The architect looked into it: ${how}` })
        say(t + 1, id, `every model failed; the architect found a cause and starts again: ${how}`)
        tries.code = 0
        lastRole = ""
      } else if (what === "give up") {
        set(t, id, { state: "running", phase: "solve" })
        t = attempt(t, id, "solve", "architect", between(20, 40) / 10, "accepted", "to the director", how)
        set(t, id, { state: "stuck", lastFail: how })
        say(t + 1, id, "every model on the ladder failed: goes to the director")
      } else if (what === "cannot") {
        set(t, id, { state: "stuck", lastFail: how })
        say(t + 1, id, `the task itself has to change (blocked): ${how}`)
        t += between(1, 3) * MINUTE
      } else if (what === "rescue") {
        const why = move[2]
        t = attempt(t, id, "rescue", "director", between(15, 35) / 10, "accepted", how, why)
        const verb = how === "split" ? "split into smaller tasks" : how === "drop" ? "dropped" : "repaired"
        set(t, id, how === "fix" ? { state: "ready", lastFail: `The director repaired the task: ${why}` } : { state: "cancelled" })
        say(t + 1, id, `${verb} by the director: ${why}`)
        tries.tests = tries.code = 0
        lastRole = ""
      }
    }
    return t
  }

  /** The architect turns a plan item into tasks. */
  const plan = (item: Id, at: Millis, parts: number) => {
    say(at, item, "Architect started planning")
    const end = attempt(at + 1, item, "spec", "architect", between(20, 50) / 10, "accepted")
    say(end + 1, item, `specified as ${parts} task(s)`)
    return end
  }

  /** A working session: tasks start one after another on up to `lanes` lanes. */
  const session = (start: Millis, lanes: number, work: [Id, Move[]][]) => {
    const free = Array.from({ length: lanes }, (_, i) => start + i * 50 * SECOND)
    for (const [id, moves] of work) {
      const lane = free.indexOf(Math.min(...free))
      free[lane] = life(id, free[lane]! + between(1, 4) * MINUTE, moves)
    }
  }

  // Three days ago: the foundation.
  const first = anchor - 70 * HOUR
  say(first - 5 * MINUTE, null, "Daychain project engine online")
  plan("T0-01", first - 14 * MINUTE, 2)
  plan("T0-02", first - 7 * MINUTE, 2)
  plan("T0-03", first + 50 * MINUTE, 2)
  plan("T0-04", first + 57 * MINUTE, 2)
  session(first, 3, [
    ["T0-01.1", [["tests", "ok"], ["code", "ok"], ["merge"]]],
    ["T0-01.2", [["tests", "review", "The tests never build a slot of zero length, so the rule that refuses it is not checked."], ["tests", "ok"], ["code", "ok"], ["merge"]]],
    ["T0-04.1", [["tests", "ok"], ["code", "ok"], ["merge"]]],
    ["T0-02.1", [["tests", "ok"], ["code", "check", "FAIL test/model/calendar.test.ts > list is ordered by start time"], ["code", "ok"], ["merge"]]],
    ["T0-02.2", [["tests", "ok"], ["code", "review", "An exception on the last occurrence also removes the one before it: the loop stops one step early."], ["code", "ok"], ["merge"]]],
    ["T0-03.1", [["tests", "ok"], ["code", "gate", "test/store/bookings.test.ts > two writers cannot book the same slot --- FAILED"], ["code", "ok"], ["merge"]]],
    ["T0-03.2", [["tests", "ok"], ["code", "ok"], ["merge"]]],
    ["T0-04.2", [["tests", "ok"], ["code", "scope", "Changed src/http/health.ts, which this task may not touch."], ["code", "scope", "Changed src/http/health.ts, which this task may not touch."], ["code", "check", "FAIL test/http/metrics.test.ts > both formats show the same numbers"], ["give up", "FAIL test/http/metrics.test.ts > both formats show the same numbers"], ["wait", 3], ["rescue", "split", "The two formats share nothing but their numbers. Each becomes its own small task."]]],
  ])

  // Two days ago: booking.
  const second = anchor - 46 * HOUR
  plan("T1-01", second - 14 * MINUTE, 3)
  plan("T1-02", second - 7 * MINUTE, 3)
  session(second, 3, [
    ["T1-01.1", [["tests", "ok"], ["code", "ok"], ["merge"]]],
    ["T1-01.2", [["tests", "review", "Both requests in the race test run one after the other, so the test passes even without a lock."], ["tests", "ok"], ["code", "check", "FAIL test/booking/overlap.test.ts > a race between two requests books exactly one"], ["code", "review", "The lock is taken per location. Two staff members at one location now block each other for no reason."], ["code", "ok"], ["merge"]]],
    ["T1-01.3", [["tests", "ok"], ["code", "ok"], ["merge"]]],
    ["T1-02.1", [["tests", "ok"], ["code", "tests at fault"], ["tests", "ok"], ["code", "ok"], ["merge"]]],
    ["T1-02.2", [["tests", "ok"], ["code", "review", "When the new slot is taken, the customer still gets the message that the booking moved."], ["code", "ok"], ["merge"]]],
    ["T1-02.3", [["tests", "review", "The test sends a real text message. Tests may not reach the network."], ["cannot", "The previous model said it could not be done: sending text messages needs a provider account that the project does not have."], ["rescue", "drop", "No text message provider is approved. Email covers the waiting list for now."]]],
  ])

  // Yesterday: staff, the booking page and accounts.
  const third = anchor - 22 * HOUR
  plan("T1-03", third - 10 * MINUTE, 2)
  say(third - 2 * MINUTE, "T1-04", "Architect started planning")
  const asked = attempt(third - 2 * MINUTE + 1, "T1-04", "spec", "architect", 3, "accepted", "question")
  say(asked + 1, "T1-04", "the architect asks the director")
  const answered = attempt(asked + 20 * SECOND, "T1-04", "rescue", "director", 1.5, "accepted", "", "One page with steps, not three pages.")
  say(answered + 1, "T1-04", "decided by the director: One page with steps, not three pages. It keeps the picked slot on screen the whole time.")
  plan("T1-04", answered + 30 * SECOND, 4)
  plan("T2-01", third + 3 * HOUR + 10 * MINUTE, 2)
  session(third + 10 * MINUTE, 3, [
    ["T1-03.1", [["tests", "ok"], ["code", "ok"], ["merge"]]],
    ["T1-04.1", [["tests", "ok"], ["code", "review", "The arrow keys move through the slots, but Enter does nothing. The page cannot be used with the keyboard alone."], ["code", "ok"], ["merge"]]],
    ["T1-03.2", [["tests", "ok"], ["code", "outage", 5], ["code", "ok"], ["merge"]]],
    ["T2-01.1", [["tests", "ok"], ["code", "ok"], ["await sign-off"], ["sign", "no", "The reset link never expires. Anyone who finds an old email can take over the account."], ["code", "ok"], ["await sign-off"], ["sign", "yes", "Reset links now expire after one hour and work once. Passwords are stored hashed."], ["merge"]]],
    ["T1-04.2", [["tests", "review", "Nothing checks that no data is stored before the customer confirms."], ["tests", "ok"], ["code", "ok"], ["merge"]]],
    ["T2-01.2", [["tests", "ok"], ["code", "check", "FAIL test/accounts/link.test.ts > an expired link is refused"], ["code", "ok"], ["merge"]]],
  ])
  const review = open(third + 3 * HOUR, "DIRECTION", "direct", "director", 4)
  say(third + 3 * HOUR + 1, null, "the director looks at the whole plan")
  const direction =
    "Booking works end to end and the page is usable. Next come reminders and the privacy requests, because both are promised on the sign-up page. Invoices wait until the owner has decided about the reminder promise."
  close(review.end, review, "accepted")
  put(review.end, { kind: "direction", text: direction, asked: false, running: false })
  say(review.end + 1, null, `new direction: 2 changes. ${direction.slice(0, 200)}`)

  // Today, before the anchor: reminders are planned, one task gets stuck, one waits for sign-off.
  plan("T1-05", anchor - 110 * MINUTE, 4)
  plan("T2-02", anchor - 102 * MINUTE, 3)
  say(anchor - 50 * MINUTE, "D1-1", `needs you: ${QUESTION.question}`)
  life("T1-04.3", anchor - 88 * MINUTE, [
    ["tests", "ok", 4],
    ["code", "check", "FAIL test/booking/zone.test.ts > switching zone keeps the picked slot", 5],
    ["code", "gate", "test/booking/zone.test.ts > the location's time is always shown --- FAILED", 6],
    ["solve", "Keep the picked slot as an instant, not as a local time. Convert only when drawing."],
    ["code", "check", "FAIL test/booking/zone.test.ts > switching zone keeps the picked slot", 5],
    ["code", "check", "FAIL test/booking/zone.test.ts > switching zone keeps the picked slot", 6],
    ["code", "review", "On the night the clocks change, the picked slot jumps by an hour after switching zone twice.", 6],
    ["give up", "On the night the clocks change, the picked slot jumps by an hour after switching zone twice.\nThree models and one fix by the architect did not solve it."],
  ])
  life("T2-03.1", anchor - 34 * MINUTE, [["tests", "ok", 5], ["code", "ok", 9], ["await sign-off"]])

  // Running at the anchor, and the next three quarters of an hour.
  life("T2-02.2", anchor - 26 * MINUTE, [["tests", "ok", 4], ["code", "gate", "test/privacy/delete.test.ts > past bookings stay, without the name --- FAILED", 7], ["wait", 1.5], ["code", "ok", 11], ["merge"]])
  life("T2-02.1", anchor - 19 * MINUTE, [["tests", "ok", 4], ["code", "ok", 14.5], ["merge"]])
  life("T1-06.1", anchor - 15 * MINUTE, [["tests", "ok", 4], ["code", "outage", 10.5], ["code", "ok", 6], ["merge"]])
  life("T1-05.1", anchor - 12 * MINUTE, [["tests", "ok", 4], ["code", "check", "FAIL test/reminder/schedule.test.ts > a moved booking moves its reminder", 9.5], ["code", "ok", 6], ["merge"]])
  life("T3-01.1", anchor - 4 * MINUTE, [["tests", "review", "No test tries to change an entry after it is written, so the rule that entries cannot be changed is not checked.", 7], ["tests", "ok", 5], ["code", "ok", 8], ["merge"]])
  life("T1-05.2", anchor - 3 * MINUTE, [["tests", "ok", 6], ["code", "ok", 7], ["merge"]])
  life("T3-02.1", anchor + 6 * MINUTE, [["tests", "ok", 4], ["code", "ok", 8], ["merge"]])
  life("T2-02.3", anchor + 9 * MINUTE, [["tests", "ok", 4], ["code", "ok", 7], ["merge"]])
  life("T1-07.1", anchor + 15 * MINUTE, [["tests", "review", "The tests cover a holiday on a weekday only. A holiday on a day the location is closed anyway is not tried.", 4], ["tests", "ok", 4], ["code", "ok", 7], ["merge"]])
  life("T1-05.3", anchor + 18 * MINUTE, [["tests", "ok", 5], ["code", "scope", "Changed src/reminder/schedule.ts, which this task may not touch.", 6], ["code", "ok", 7], ["merge"]])
  life("T3-02.2", anchor + 25 * MINUTE, [["tests", "ok", 4], ["code", "review", "The test restore writes into the live database when the backup has no name.", 7], ["code", "ok", 6], ["merge"]])

  // Stable order: by time, then by the order written.
  return steps.map((s, i) => ({ s, i })).sort((a, b) => a.s.at - b.s.at || a.i - b.i).map(x => x.s)
}

/** The demo engine. Deterministic for a given clock; act() changes it like a real engine would. */
export function createFixture(o: FixtureOptions = {}): EngineAdapter {
  const clock = o.now ?? Date.now
  const anchor = Math.floor(clock() / ANCHOR_STEP) * ANCHOR_STEP
  const pending = story(anchor)
  const written = anchor - 74 * HOUR

  const attempts: EngineAttempt[] = []
  const byKey = new Map<number, EngineAttempt>()
  const events: EngineEvent[] = []
  const rows = new Map<Id, TaskRow>()
  let direction = { text: "", at: 0, asked: false, running: false }
  let waves = 0
  let next = 0
  let keys = 1_000_000
  let pausedAt: Millis | null = null
  /** How much later than written the rest of the story happens, after pauses. */
  let shift = 0

  const log = (at: Millis, task: Id | null, text: string) => void events.push({ id: events.length + 1, at, task, text })

  const apply = (step: Timed, at: Millis) => {
    switch (step.kind) {
      case "start": {
        const a: EngineAttempt = {
          id: attempts.length + 1, task: step.task, kind: step.work, role: step.role, model: step.model, harness: step.harness,
          started: at, ended: null, outcome: "running", reason: "", detail: "", cost: 0, tokens: 0,
        }
        attempts.push(a)
        byKey.set(step.key, a)
        break
      }
      case "end":
        Object.assign(byKey.get(step.key)!, { ended: at, outcome: step.outcome, reason: step.reason, detail: step.detail, cost: step.cost, tokens: step.tokens })
        break
      case "event":
        log(at, step.task, step.text)
        break
      case "wave":
        log(at, null, `Daychain wave ${++waves} · ${step.task}`)
        break
      case "task":
        rows.set(step.id, { ...(rows.get(step.id) ?? { state: "ready", phase: "tests", lastFail: "", commit: "", hasPatch: false, hasTests: false, changed: at }), ...step.patch, changed: at })
        break
      case "direction":
        direction = { text: step.text, at, asked: step.asked, running: step.running }
    }
  }

  /** Lets everything happen that is due by now. Nothing happens while paused. */
  const advance = () => {
    const now = clock()
    if (pausedAt !== null) return now
    while (next < pending.length && pending[next]!.at + shift <= now) apply(pending[next]!, pending[next++]!.at + shift)
    return now
  }

  /** Adds steps to the story, `delay` after now. */
  const schedule = (now: Millis, delay: Millis, ...steps: Step[]) => {
    const at = now - shift + delay
    let i = next
    while (i < pending.length && pending[i]!.at <= at) i++
    pending.splice(i, 0, ...steps.map(s => ({ ...s, at })))
  }

  const dayStart = (now: Millis) => new Date(now).setHours(0, 0, 0, 0)
  const day = (at: Millis) => {
    const d = new Date(at)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
  }
  const spent = (from: Millis) => attempts.reduce((sum, a) => sum + (a.ended !== null && a.ended >= from ? a.cost : 0), 0)

  return {
    kind: "fixture",

    async snapshot(): Promise<EngineSnapshot> {
      const now = advance()
      const done = new Set([...rows].filter(([, r]) => r.state === "done" || r.state === "cancelled").map(([id]) => id))
      const usage = new Map<Id, { cost: number; tokens: number; tries: number }>()
      for (const a of attempts) {
        const u = usage.get(a.task) ?? { cost: 0, tokens: 0, tries: 0 }
        u.cost += a.cost
        u.tokens += a.tokens
        if (a.kind === "tests" || a.kind === "code") u.tries++
        usage.set(a.task, u)
      }
      const tasks = PLAN.map((p, i): EngineTask => {
        const r = rows.get(p.id)
        const blocked = p.depends.filter(d => !done.has(d))
        const state = !r || r.state === "ready" ? (blocked.length ? "waiting" : "ready") : r.state
        const u = usage.get(p.id)
        return {
          id: p.id, title: p.title, state, phase: r?.phase ?? "tests", blocked, goal: p.goal, accept: p.accept,
          paths: p.paths, approve: !!p.approve, lastFail: r?.lastFail ?? "", commit: r?.commit ?? "", hasPatch: !!r?.hasPatch,
          hasTests: !!r?.hasTests, changed: r?.changed ?? written + i * MINUTE, cost: u?.cost ?? 0, tokens: u?.tokens ?? 0, tries: u?.tries ?? 0,
        }
      })
      const busy = tasks.filter(t => t.state === "running").length
      return {
        at: now,
        epoch: `fixture:${anchor}`,
        state: pausedAt !== null ? "paused" : "running",
        reason: pausedAt !== null ? "Paused. No new work starts." : busy ? `Working on ${busy} ${busy === 1 ? "task" : "tasks"}.` : "Waiting for a task.",
        repo: "harbor",
        branch: "main",
        spend: { today: spent(dayStart(now)), cap: DAILY_CAP, total: spent(0) },
        direction,
        tasks,
        questions: [QUESTION],
        held: null,
      }
    },

    async attempts(after, also, limit) {
      advance()
      const again = new Set(also)
      return [...attempts.filter(a => a.id <= after && again.has(a.id)), ...attempts.slice(after, after + limit)].map(a => ({ ...a }))
    },

    async events(after, limit) {
      advance()
      return events.slice(after, after + limit).map(e => ({ ...e }))
    },

    async patch(task) {
      advance()
      const p = PLAN.find(x => x.id === task)
      const r = rows.get(task)
      if (!p || !r) return { patch: "", tests: "" }
      const file = p.paths[0]!.replace("/**", "/index.ts")
      const diff = (path: string, line: string) => `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -0,0 +1,2 @@\n+// ${p.title}\n+${line}\n`
      return {
        patch: r.hasPatch ? diff(file, "export const ready = true") : "",
        tests: r.hasTests ? diff(file.replace(/^(src|web|ops)\//, "test/").replace(/\.tsx?$/, ".test.ts"), `test("${p.accept[0]}", () => {})`) : "",
      }
    },

    async spend(): Promise<Spend> {
      const now = advance()
      const days = new Map<string, { day: string; cost: number; merged: number }>()
      for (let i = 6; i >= 0; i--) {
        const key = day(now - i * 24 * HOUR)
        days.set(key, { day: key, cost: 0, merged: 0 })
      }
      const roles = new Map<string, Spend["roles"][number]>()
      let wasted = 0
      for (const a of attempts) {
        const d = days.get(day(a.ended ?? a.started))
        if (d) d.cost += a.cost
        const key = `${a.role} ${a.model}`
        const r = roles.get(key) ?? { role: a.role, model: a.model, cost: 0, tokens: 0, attempts: 0, accepted: 0 }
        r.cost += a.cost
        r.tokens += a.tokens
        r.attempts++
        if (a.outcome === "accepted") r.accepted++
        roles.set(key, r)
        if (a.outcome === "rejected" || a.outcome === "infra") wasted += a.cost
      }
      for (const e of events) if (e.text.startsWith("merged into ")) days.get(day(e.at))!.merged++
      return {
        today: spent(dayStart(now)),
        cap: DAILY_CAP,
        total: spent(0),
        days: [...days.values()],
        roles: [...roles.values()].sort((a, b) => b.cost - a.cost),
        wasted,
      }
    },

    async act(action) {
      const now = advance()
      switch (action.kind) {
        case "pause":
          if (pausedAt !== null) return { ok: true, note: "The engine was already paused." }
          pausedAt = now
          log(now, null, "Paused Daychain admissions")
          return { ok: true, note: "Paused. No new work starts." }
        case "resume":
          if (pausedAt === null) return { ok: true, note: "The engine was already running." }
          shift += now - pausedAt
          pausedAt = null
          log(now, null, "Resumed Daychain admissions")
          return { ok: true, note: "Resumed. Work starts again." }
        case "idea": {
          const text = action.text.trim()
          if (!text || text.length > 600) return { ok: false, note: "An idea needs a text of at most 600 characters." }
          log(now, `I-${now}`, "Queued for the architect")
          return { ok: true, note: "The idea is queued for the architect." }
        }
        case "direct": {
          const text = action.text.trim()
          if (!text || text.length > 4000) return { ok: false, note: "A note for the director needs a text of at most 4000 characters." }
          if (direction.asked || direction.running) return { ok: false, note: "The director is already asked to look at the plan." }
          const key = ++keys
          const [model, harness] = CREW.director![0]!
          const report = "Looked at the plan again after the owner's note. The order of work stays as it is. The note is kept for the architect."
          direction = { ...direction, asked: true }
          log(now, null, "Review of the whole plan requested")
          schedule(now, 4 * SECOND,
            { kind: "start", key, task: "DIRECTION", work: "direct", role: "director", model, harness },
            { kind: "direction", text: direction.text, asked: true, running: true },
            { kind: "event", task: null, text: "the director looks at the whole plan" })
          schedule(now, 40 * SECOND,
            { kind: "end", key, outcome: "accepted", reason: "", detail: "", cost: 0.21, tokens: 240_000 },
            { kind: "direction", text: report, asked: false, running: false },
            { kind: "event", task: null, text: `new direction: 0 changes. ${report}` })
          return { ok: true, note: "The director will look at the whole plan." }
        }
      }
    },

    close() {},
  }
}
