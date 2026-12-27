// The engine's memory: one SQLite file, one writer. Everything a person could
// care about is written together with an event, in one transaction, so the
// record and the news about it can never disagree.
//
// Whatever a model says is read by others for as long as the file exists, so it
// is stored without anything that looks like a key or a password.
//
// The store keeps facts. Whether a change is allowed is decided in kernel.ts and flow.ts.

import { Database } from "bun:sqlite"
import type {
  AgentMessage, Assertion, Attempt, Billing, CheckRun, Contract, EngineDecision, EngineEvent, Evidence, Finding, Goal, GoalState, Handoff, Id, Millis, ModelPick, Outcome,
  ActionResult, Patch, Principal, Question, Ref, RefusalReason, Role, Route, Stage, Taken, Task, TaskSpec, TaskStatus, ToolCall, Usage, ValidationRun, Told,
} from "../contract"
import { pickName, workedAs } from "../judges"
import { redact, redactAll } from "../secrets"
import { talkReader, talkWriter } from "../talk/record"
import { nameOf } from "./rules"
import { migrate } from "./schema"

/** Characters of a change that are kept of each try. Nobody compares more than this. */
const MADE_TEXT = 1_000_000
/** So many of the checks that somebody ran by themselves stay on record. */
const KEPT_CHECKS = 500

export type Hold = NonNullable<Task["held"]>
/** What a new hold says. `same` counts the ones in a row with the same reason. */
export type NewHold = Hold & { same: number }
/** A hold ends by itself, so `held` is null once its time has come. `heldTries` still counts the failures in a row, and `heldWhy` keeps the last reason. */
export type GoalRow = Goal & { /** Tasks in the plan when it was approved. Null before that. */ planned: number | null; /** A person decided that nothing more is added. */ closed: boolean; tries: number; held: Hold | null; heldTries: number; heldWhy: string | null; heldSame: number }
export type TaskRow = Task & { /** Refusals since the last good step or rescue. */ tries: number; rescues: number; heldTries: number; heldWhy: string | null; heldSame: number }

/** "grow" is work of the factory for itself. It has a goal, so that its money and its attempts are on record, and never a task. */
export type JobStage = Stage | "plan" | "validate" | "grow"
export type Lease = { id: number; goal: Id; task: Id | null; stage: JobStage; attempt: number | null; writes: string[]; /** Set aside for it by the scheduler. */ reservedUsd: number; started: Millis }
export type Step = "prepare" | "session" | "collect" | "check" | "gate" | "land"
export type StepEntry = { lease: number; seq: number; step: Step; state: "intent" | "done" | "void"; data: unknown; at: Millis }

export type Part = "tests" | "code"
/** `signed` by the signer, `approved` by a person, `cleared` to merge. All three belong to this exact patch. */
export type Change = { task: Id; part: Part; attempt: number; patch: Patch; /** The commit it was made on. */ base: string; /** The commit where it passed the gate. */ checked: string | null; signed: Principal | null; approved: Principal | null; cleared: Principal | null }
/** `usd` is by the price list, also on a subscription. Zero means that no price is known (yet). */
export type Used = { billing: Billing; fresh: number; cached: number; output: number; usd: number }
export type Answer = { question: Question; at: Millis }
export type PastRescue = { way: string; cause: string; instruction: string }
export type BreakerRow = { key: string; failures: number; /** How often it opened in a row; the wait doubles each time. */ trips: number; openUntil: Millis | null; /** Set while one trial attempt is out. */ trialUntil: Millis | null; why: string }
/** Work from outside that the makers go on from. `task` null: of the whole goal. */
export type Begun = { goal: Id; task: Id | null; by: Principal; base: string; patch: Patch }
export type Command = { id: number; at: Millis; actor: Principal; kind: string; body: string; ok: boolean; note: string }

/** The database is damaged. Nothing can be trusted until a person has restored it. */
export class IntegrityError extends Error {}

/** No hold is longer. One that ends later than this was written while the clock was wrong, and is over. */
export const LONGEST_HOLD_MS = 30 * 60_000

type Row = Record<string, any>
type Letter = "G" | "T" | "Q" | "F" | "C"

const num = (letter: Letter, id: Id | null): number | null => {
  if (id === null) return null
  const found = new RegExp(`^${letter}([1-9]\\d{0,14})$`).exec(id)
  return found ? Number(found[1]) : 0
}
const id = (letter: Letter, n: number): Id => `${letter}${n}`
const idOrNull = (letter: Letter, n: number | null): Id | null => (n === null ? null : id(letter, n))

/** Midnight in the owner's time zone. Daily limits follow the owner's day, also when the machine is set to another zone. */
function dayStart(at: Millis, clock: Intl.DateTimeFormat): Millis {
  const past = (time: Millis): Millis => { const part = Object.fromEntries(clock.formatToParts(time).map(({ type, value }) => [type, Number(value)])); return ((part.hour! * 60 + part.minute!) * 60 + part.second!) * 1000 + (time % 1000) }
  const near = at - past(at), off = past(near)
  // Where the clock changed since midnight, the first guess is an hour off to one side or the other.
  return near + (off > 12 * 3_600_000 ? 24 * 3_600_000 - off : -off)
}

/** The billing stays unknown until a session has said what it used. */
const USAGE = "MAX(CASE WHEN s.assumed = 0 OR s.fresh + s.cached + s.output > 0 THEN s.billing END) billing, COALESCE(SUM(s.fresh),0) fresh, COALESCE(SUM(s.cached),0) cached, COALESCE(SUM(s.output),0) output, COALESCE(SUM(s.cost),0) cost, SUM(s.shadow) shadow, COALESCE(SUM(s.ms),0) ms"
/** What limits count: money really charged, on a subscription what it would have cost, and a guess for a session that never said. */
const COUNTED = "COALESCE(SUM(s.cost + COALESCE(s.shadow, 0) + s.assumed), 0)"
/** Whether a row or an attempt used something without a known price. */
const isUnpriced = (row: Row): boolean => row.ms > 0 || (row.billing === "subscription" && row.shadow === null)
/** A pick is only the same when it goes to the same provider. */
const SAME_PICK = "harness = ? AND model = ? AND provider IS ?"
type Same = Pick<ModelPick, "harness" | "model" | "provider">
const samePick = ({ harness, model, provider }: Same): [string, string, string | null] => [harness, model, provider ?? null]

function createReader(db: Database, now: () => Millis, today: () => Millis) {
  const all = (sql: string, ...values: any[]): Row[] => db.query(sql).all(...values) as Row[]
  const one = (sql: string, ...values: any[]): Row | null => db.query(sql).get(...values) as Row | null

  const hold = (row: Row): Hold | null => (row.held_until !== null && row.held_until > now() && row.held_until <= now() + LONGEST_HOLD_MS ? { why: row.held_why, retryAt: row.held_until, tries: row.held_tries } : null)
  const goal = (row: Row): GoalRow => ({
    id: id("G", row.n), title: row.title, body: row.body, state: row.state as GoalState, reason: row.reason, budgetUsd: row.budget, by: row.by, origin: row.origin && (JSON.parse(row.origin) as Ref), created: row.created,
    position: row.position, paused: row.paused && (JSON.parse(row.paused) as Goal["paused"]),
    planned: row.planned, closed: !!row.closed, tries: row.tries, held: hold(row), heldTries: row.held_tries, heldWhy: row.held_why, heldSame: row.held_same,
  })
  const task = (row: Row): TaskRow => ({
    id: id("T", row.n), goal: id("G", row.goal), spec: JSON.parse(row.spec) as TaskSpec, status: row.status as TaskStatus, stage: row.stage as Stage, reason: row.reason,
    held: hold(row), position: row.position, commit: row.commit_id, updated: row.updated, tries: row.tries, rescues: row.rescues, parked: !!row.parked, pick: row.pick && (JSON.parse(row.pick) as ModelPick), heldTries: row.held_tries, heldWhy: row.held_why, heldSame: row.held_same,
  })
  const attempt = (row: Row): Attempt => ({
    id: row.id, goal: id("G", row.goal), task: idOrNull("T", row.task), role: row.role as Role, seat: row.seat, pick: { harness: row.harness, model: row.model, effort: row.effort, ...(row.provider === null ? {} : { provider: row.provider }) }, answered: row.answered, route: JSON.parse(row.route) as Route,
    outcome: row.outcome as Outcome, reason: row.reason as RefusalReason | null, detail: row.detail, started: row.started, ended: row.ended,
    billing: row.billing as Billing | null, cost: row.cost, shadow: row.shadow, tokens: { fresh: row.fresh, cached: row.cached, output: row.output }, unpriced: isUnpriced(row), factory: row.factory,
  })
  const question = (row: Row): Question => ({
    id: id("Q", row.n), class: row.class, task: idOrNull("T", row.task), goal: idOrNull("G", row.goal), question: row.question, advice: row.advice,
    options: JSON.parse(row.options), card: row.card ? JSON.parse(row.card) : null, state: row.state, answer: row.answer, at: row.at,
  })
  const finding = (row: Row): Finding => ({ id: id("F", row.n), task: idOrNull("T", row.task), assertion: row.assertion, by: row.by_attempt, severity: row.severity, where: row.place, what: row.what, example: row.example, state: row.state })
  const checkRun = (row: Row): CheckRun => ({ id: id("C", row.n), name: row.name, task: idOrNull("T", row.task), by: row.by, at: row.at, state: row.state, revision: row.revision, change: row.digest, started: row.started, ended: row.ended, output: row.output })
  const taken = (row: Row): Taken => ({ piece: row.task === null ? id("G", row.goal) : id("T", row.task), by: row.by, note: row.note, at: row.at, until: row.until, branch: row.branch, commit: row.commit_id })
  const begun = (row: Row | null): Begun | null => row && { goal: id("G", row.goal), task: idOrNull("T", row.task), by: row.by, base: row.base, patch: JSON.parse(new TextDecoder().decode(Bun.gunzipSync(row.patch))) as Patch }
  const lease = (row: Row): Lease => ({ id: row.id, goal: id("G", row.goal), task: idOrNull("T", row.task), stage: row.stage as JobStage, attempt: row.attempt, writes: JSON.parse(row.writes), reservedUsd: row.reserved, started: row.started })
  const message = (row: Row): AgentMessage => ({ id: row.id, from: row.sender, to: JSON.parse(row.receivers), task: idOrNull("T", row.task), kind: row.kind, body: row.body, at: row.at, origin: row.origin, turn: row.turn, exchange: row.exchange, about: row.about })
  const contract = (row: Row): Contract => ({ goal: id("G", row.goal), version: row.version, frozenAt: row.frozen_at, digest: row.digest, assertions: JSON.parse(row.assertions) as Assertion[], ...(row.beside && (JSON.parse(row.beside) as Told)) })
  const attempts = (where: string, ...values: any[]): Attempt[] =>
    all(`SELECT a.*, ${USAGE} FROM attempt a LEFT JOIN spend s ON s.attempt = a.id WHERE ${where} GROUP BY a.id ORDER BY a.id`, ...values).map(attempt)
  const talk = talkReader(db, today)
  const spent = (where: string, ...values: any[]): number => one(`SELECT ${COUNTED} cost FROM spend s JOIN attempt a ON a.id = s.attempt WHERE ${where}`, ...values)!.cost

  return {
    goals: (): GoalRow[] => all("SELECT * FROM goal ORDER BY n").map(goal),
    goal: (goalId: Id): GoalRow | null => { const row = one("SELECT * FROM goal WHERE n = ?", num("G", goalId)); return row && goal(row) },
    /** The goal that was made with this pointer. */
    goalFrom: ({ kind, ref }: Ref): GoalRow | null => { const row = one("SELECT * FROM goal WHERE origin IS NOT NULL AND json_extract(origin, '$.kind') = ? AND json_extract(origin, '$.ref') = ? ORDER BY n LIMIT 1", kind, ref); return row && goal(row) },
    /** What somebody has taken now. One whose time is over is free again, also when nobody came back with it. */
    taken: (): Taken[] => all("SELECT * FROM taken WHERE ended IS NULL AND until > ? ORDER BY id", now()).map(taken),
    /** Who had this piece last, also when that is over. */
    lastTaken: (piece: Id): (Taken & { ended: Millis | null }) | null => {
      const row = piece.startsWith("G") ? one("SELECT * FROM taken WHERE goal = ? AND task IS NULL ORDER BY id DESC LIMIT 1", num("G", piece)) : one("SELECT * FROM taken WHERE task = ? ORDER BY id DESC LIMIT 1", num("T", piece))
      return row && { ...taken(row), ended: row.ended }
    },
    begun: (goalId: Id, taskId: Id | null = null): Begun | null => begun(taskId === null ? one("SELECT * FROM begun WHERE goal = ? AND task IS NULL", num("G", goalId)) : one("SELECT * FROM begun WHERE task = ?", num("T", taskId))),
    /** The version in force, or null before the freeze. */
    contract: (goalId: Id): Contract | null => { const row = one("SELECT * FROM contract WHERE goal = ? ORDER BY version DESC LIMIT 1", num("G", goalId)); return row && contract(row) },
    contracts: (goalId: Id): Contract[] => all("SELECT * FROM contract WHERE goal = ? ORDER BY version", num("G", goalId)).map(contract),
    tasks: (goalId?: Id): TaskRow[] => (goalId === undefined ? all("SELECT * FROM task ORDER BY position, n") : all("SELECT * FROM task WHERE goal = ? ORDER BY position, n", num("G", goalId))).map(task),
    task: (taskId: Id): TaskRow | null => { const row = one("SELECT * FROM task WHERE n = ?", num("T", taskId)); return row && task(row) },
    change: (taskId: Id, part: Part): Change | null => {
      const row = one("SELECT * FROM change WHERE task = ? AND part = ?", num("T", taskId), part)
      return row && { task: taskId, part, attempt: row.attempt, patch: JSON.parse(row.patch) as Patch, base: row.base, checked: row.checked, signed: row.signed, approved: row.approved, cleared: row.cleared }
    },

    /** Attempts after a cursor, plus the listed ones again: an attempt changes until it ends, and once more when its work is refused later. */
    attempts: (after: number, again: number[] = [], limit = 1000): Attempt[] =>
      attempts("a.id IN (SELECT id FROM (SELECT id FROM attempt WHERE id > ? ORDER BY id LIMIT ?) UNION SELECT value FROM json_each(?))", after, limit, JSON.stringify(again)),
    attempt: (attemptId: number): Attempt | null => attempts("a.id = ?", attemptId)[0] ?? null,
    attemptsOf: (taskId: Id): Attempt[] => attempts("a.task = ?", num("T", taskId)),
    /** Attempts of one of a goal's own steps, such as its plan. */
    attemptsOn: (goalId: Id, stage: JobStage): Attempt[] => attempts("a.goal = ? AND a.task IS NULL AND a.stage = ?", num("G", goalId), stage),
    /** Attempts at tasks that ended in this time with a word about the work: accepted or refused. */
    judgedIn: (from: Millis, to: Millis): Attempt[] => attempts("a.task IS NOT NULL AND a.outcome IN ('accepted','refused') AND a.ended >= ? AND a.ended < ?", from, to),
    /** Whether this model finished anything since then. */
    workedSince: (pick: Same, since: Millis): boolean => one(`SELECT 1 FROM attempt WHERE ${SAME_PICK} AND outcome IN ('accepted','refused') AND ended > ? LIMIT 1`, ...samePick(pick), since) !== null,
    /** This model, and the one that answered in its place the last time its provider said who did. */
    knownAs: (pick: ModelPick): ModelPick[] => workedAs({ pick, answered: one(`SELECT answered FROM attempt WHERE ${SAME_PICK} AND answered IS NOT NULL ORDER BY id DESC LIMIT 1`, ...samePick(pick))?.answered ?? null }),
    /** The latest attempts of a role, for the router. */
    lately: (role: Role, since: Millis, limit: number): Attempt[] => attempts("a.id IN (SELECT id FROM attempt WHERE role = ? AND started >= ? AND stage <> 'grow' ORDER BY id DESC LIMIT ?)", role, since, limit),
    running: (): Attempt[] => attempts("a.outcome = 'running'"),
    /** The latest attempts of one colleague, the newest first. */
    attemptsBy: (seat: Id, limit: number): Attempt[] => attempts("a.id IN (SELECT id FROM attempt WHERE seat = ? ORDER BY id DESC LIMIT ?)", seat, limit).reverse(),
    handoff: (attemptId: number): Handoff | null => { const row = one("SELECT body FROM handoff WHERE attempt = ?", attemptId); return row && (JSON.parse(row.body) as Handoff) },
    messages: (after: number, limit = 500): AgentMessage[] => all("SELECT * FROM message WHERE id > ? ORDER BY id LIMIT ?", after, limit).map(message),
    message: (messageId: number): AgentMessage | null => { const row = one("SELECT * FROM message WHERE id = ?", messageId); return row && message(row) },
    messagesOn: (taskId: Id): AgentMessage[] => all("SELECT * FROM message WHERE task = ? ORDER BY id", num("T", taskId)).map(message),
    decisions: (after: number, limit = 500): EngineDecision[] => all("SELECT * FROM decision WHERE id > ? ORDER BY id LIMIT ?", after, limit)
      .map(row => ({ id: row.id, class: row.class, by: row.by, summary: row.summary, why: row.why, task: idOrNull("T", row.task), at: row.at })),
    events: (after: number, limit = 500): EngineEvent[] => all("SELECT * FROM event WHERE id > ? ORDER BY id LIMIT ?", after, limit) as EngineEvent[],
    cursor: (): number => one("SELECT COALESCE(MAX(id),0) id FROM event")!.id,
    /** What was answered to the call of this name, when it worked. */
    answerTo: (once: string): ActionResult | null => { const row = one("SELECT answer FROM command WHERE once = ?", once); return row && (JSON.parse(row.answer) as ActionResult) },
    commands: (after: number, limit = 500): Command[] => all("SELECT * FROM command WHERE id > ? ORDER BY id LIMIT ?", after, limit).map(row => ({ ...row, ok: !!row.ok }) as Command),

    questions: (state: Question["state"] = "open"): Question[] => all("SELECT * FROM question WHERE state = ? ORDER BY n", state).map(question),
    question: (questionId: Id): Question | null => { const row = one("SELECT * FROM question WHERE n = ?", num("Q", questionId)); return row && question(row) },
    questionAbout: (topic: string): Id | null => { const row = one("SELECT n FROM question WHERE topic = ? AND state = 'open'", topic); return row && id("Q", row.n) },
    /** What people decided about a goal or one of its tasks, when that is more than a yes to a command. */
    answers: (goalId: Id, taskId: Id | null): Answer[] => all("SELECT * FROM question WHERE state = 'answered' AND effects = '{}' AND goal = ? AND (task IS NULL OR task = ?) ORDER BY n", num("G", goalId), num("T", taskId))
      .map(row => ({ question: question(row), at: row.answered ?? row.at })),
    /** The answer that was already given on this topic. */
    answered: (topic: string): Question | null => { const row = one("SELECT * FROM question WHERE topic = ? AND state = 'answered' ORDER BY n DESC LIMIT 1", topic); return row && question(row) },
    checkRun: (runId: Id): CheckRun | null => { const row = one("SELECT * FROM checked WHERE n = ?", num("C", runId)); return row && checkRun(row) },
    /** The newest first. */
    checkRuns: (most: number): CheckRun[] => all("SELECT * FROM checked ORDER BY n DESC LIMIT ?", most).map(checkRun),
    /** Those that are not over, in the order in which they were asked for. */
    openChecks: (): CheckRun[] => all("SELECT * FROM checked WHERE ended IS NULL ORDER BY n").map(checkRun),
    /** One that somebody took back by hand, with the words that went with it. What the engine itself needed no longer has none. */
    takenBack: (topic: string): Question | null => { const row = one("SELECT * FROM question WHERE topic = ? AND state = 'withdrawn' AND answer IS NOT NULL ORDER BY n DESC LIMIT 1", topic); return row && question(row) },
    settledAt: (questionId: Id): Millis | null => one("SELECT answered FROM question WHERE n = ?", num("Q", questionId))?.answered ?? null,
    /** Whether a step of this task, or of this goal or one of its tasks, began at this moment or later. */
    begunSince: (piece: Id, at: Millis): boolean => { const of = piece.startsWith("T") ? "task" : "goal", n = num(of === "task" ? "T" : "G", piece); return one(`SELECT 1 FROM attempt WHERE ${of} = ? AND started >= ? UNION ALL SELECT 1 FROM lease WHERE ${of} = ? AND started >= ? LIMIT 1`, n, at, n, at) !== null },
    /** The command behind an answer. Null when the answer is only kept as text. */
    effect: (questionId: Id, option: string): unknown => { const row = one("SELECT effects FROM question WHERE n = ?", num("Q", questionId)); return row ? (JSON.parse(row.effects) as Row)[option] ?? null : null },

    findings: (goalId: Id, state?: Finding["state"]): Finding[] => all("SELECT * FROM finding WHERE goal = ? ORDER BY n", num("G", goalId)).filter(row => !state || row.state === state).map(finding),
    finding: (findingId: Id): (Finding & { goal: Id }) | null => { const row = one("SELECT * FROM finding WHERE n = ?", num("F", findingId)); return row && { ...finding(row), goal: id("G", row.goal) } },
    validations: (goalId: Id): ValidationRun[] => all("SELECT * FROM validation WHERE goal = ? ORDER BY ended, rowid", num("G", goalId)).map(row => ({
      id: row.id, revision: row.revision, startedAt: row.started, endedAt: row.ended, model: row.model, cost: row.cost, verdicts: JSON.parse(row.verdicts), discovered: JSON.parse(row.discovered),
      evidence: all("SELECT id, kind, assertion, file, sha256, bytes, at, note FROM evidence WHERE run = ? ORDER BY rowid", row.id) as Evidence[],
    })),
    evidence: (run: string, evidenceId: string): Evidence | null => one("SELECT id, kind, assertion, file, sha256, bytes, at, note FROM evidence WHERE run = ? AND id = ?", run, evidenceId) as Evidence | null,
    toolCalls: (attemptId: number): ToolCall[] => all("SELECT * FROM tool_call WHERE attempt = ? ORDER BY id", attemptId).map(row => ({ ...row, ok: !!row.ok, denied: !!row.denied }) as ToolCall),

    /** A day ahead of today was written while the clock was wrong. It counts as today, so no money goes unseen. */
    spentToday: (): number => one(`SELECT ${COUNTED} cost FROM spend s WHERE s.day >= ?`, today())!.cost + talk.talkToday().usd,
    /** The same for each goal that cost something today. */
    spentTodayByGoal: (): Map<Id, number> => new Map(all(`SELECT a.goal, ${COUNTED} cost FROM spend s JOIN attempt a ON a.id = s.attempt WHERE s.day >= ? GROUP BY a.goal`, today()).map(row => [id("G", row.goal), row.cost])),
    /** What models without a known price did today. Nobody knows what that costs, so their time is limited instead. */
    unpricedToday: (): { sessions: number; ms: number } => { const row = one("SELECT COUNT(DISTINCT attempt) sessions, COALESCE(SUM(ms), 0) ms FROM spend WHERE ms > 0 AND day >= ?", today())!; return { sessions: row.sessions, ms: row.ms } },
    spentTotal: (): number => one(`SELECT ${COUNTED} cost FROM spend s`)!.cost + talk.talkTotal(),
    spentOnGoal: (goalId: Id): number => spent("a.goal = ?", num("G", goalId)),
    /** Since a person last had it tried again. */
    spentOnTask: (taskId: Id): number => spent("a.task = ? AND a.id > (SELECT paid_until FROM task WHERE n = a.task)", num("T", taskId)),
    spentBy: (attemptId: number): number => spent("a.id = ?", attemptId),
    /** What each running step may still spend. `limited` once its session has been given a limit; until then only what was set aside counts. */
    promises: (): { lease: number; goal: Id; usd: number; limited: boolean }[] =>
      all(`SELECT l.id, l.goal, l.allowed, MAX(l.reserved, l.allowed) most, ${COUNTED} cost FROM lease l LEFT JOIN attempt a ON a.lease = l.id LEFT JOIN spend s ON s.attempt = a.id WHERE l.ended IS NULL GROUP BY l.id ORDER BY l.id`)
        .map(row => ({ lease: row.id, goal: id("G", row.goal), usd: Math.max(0, row.most - row.cost), limited: row.allowed > 0 })),
    spentInLease: (leaseId: number): number => spent("a.lease = ?", leaseId),
    /** The step an attempt belongs to, whether it is the step's own or an extra one. */
    leaseOfAttempt: (attemptId: number): number | null => one("SELECT lease FROM attempt WHERE id = ?", attemptId)?.lease ?? null,
    /** One row per attempt and day, after a cursor on the attempt. */
    usage: (after: number, limit = 1000): Usage[] => all("SELECT s.*, a.model, a.provider FROM spend s JOIN attempt a ON a.id = s.attempt WHERE s.attempt > ? AND (s.assumed = 0 OR s.fresh + s.cached + s.output > 0) ORDER BY s.attempt, s.day LIMIT ?", after, limit)
      .map(row => ({ attempt: row.attempt, at: row.day, model: row.model, provider: row.provider, billing: row.billing, fresh: row.fresh, cached: row.cached, output: row.output, cost: row.cost, shadow: row.shadow, unpriced: isUnpriced(row) })),
    /** How many of the last sessions of this harness and model ended by calling finish themselves. */
    finishing: (pick: Same, sessions: number): { n: number; rate: number } => {
      const row = one(`SELECT COUNT(*) n, COALESCE(AVG(finished), 0) rate FROM (SELECT finished FROM attempt WHERE ${SAME_PICK} AND finished IS NOT NULL ORDER BY id DESC LIMIT ?)`, ...samePick(pick), sessions)!
      return { n: row.n, rate: row.rate }
    },
    rescues: (taskId: Id): PastRescue[] => all("SELECT way, cause, instruction FROM rescue WHERE task = ? ORDER BY attempt", num("T", taskId)) as PastRescue[],
    breakers: (): BreakerRow[] => all("SELECT body FROM breaker").map(row => JSON.parse(row.body) as BreakerRow),
    /** What finished sessions of this role and model count for, latest first. */
    costs: (role: Role, model: string, provider: string | null = null, limit = 200): number[] =>
      all(`SELECT ${COUNTED} cost FROM attempt a LEFT JOIN spend s ON s.attempt = a.id WHERE a.role = ? AND a.model = ? AND a.provider IS ? AND a.stage <> 'grow' AND a.outcome IN ('accepted','refused') GROUP BY a.id ORDER BY a.id DESC LIMIT ?`, role, model, provider, limit).map(row => row.cost),

    leases: (): Lease[] => all("SELECT * FROM lease WHERE ended IS NULL ORDER BY id").map(lease),
    leaseOf: (taskId: Id): Lease | null => { const row = one("SELECT * FROM lease WHERE ended IS NULL AND task = ?", num("T", taskId)); return row && lease(row) },
    steps: (leaseId: number): StepEntry[] => all("SELECT * FROM journal WHERE lease = ? ORDER BY seq", leaseId).map(row => ({ ...row, data: JSON.parse(row.data) }) as StepEntry),
    /** The commits that merges of this task were about to make, the newest first. */
    landings: (taskId: Id): string[] => all("SELECT data FROM journal WHERE step = 'land' AND lease IN (SELECT id FROM lease WHERE task = ?) ORDER BY at DESC, seq DESC", num("T", taskId)).flatMap(row => JSON.parse(row.data)?.commit ?? []),
    setting: (name: string): string | null => one("SELECT value FROM setting WHERE name = ?", name)?.value ?? null,
    ...talk,
  }
}

function createWriter(db: Database, now: () => Millis, today: () => Millis, read: ReturnType<typeof createReader>) {
  const run = (sql: string, ...values: any[]): number => Number(db.query(sql).run(...values).lastInsertRowid)
  /** Everything inside happens, or nothing does. Calls may be nested. */
  const write = <T>(work: () => T): T => db.transaction(work).immediate()
  const event = (type: EngineEvent["type"], ref: string | number, text: string): void => { run("INSERT INTO event(at, type, ref, text) VALUES(?,?,?,?)", now(), type, String(ref), text) }
  const change = (table: "goal" | "task", n: number | null, columns: Row): void => {
    const names = Object.keys(columns).filter(name => columns[name] !== undefined)
    if (names.length) run(`UPDATE ${table} SET ${names.map(name => `${name} = ?`).join(", ")} WHERE n = ?`, ...names.map(name => columns[name]), n)
  }
  const flag = (value: boolean | undefined): number | undefined => (value === undefined ? undefined : Number(value))
  const holdColumns = (held: NewHold | null | undefined): Row =>
    held === undefined ? {} : held === null ? { held_why: null, held_until: null, held_tries: 0, held_same: 0 } : { held_why: held.why, held_until: held.retryAt, held_tries: held.tries, held_same: held.same }

  return {
    write, event,

    addGoal: (goal: { title: string; body: string; budgetUsd: number; by: Principal; origin: Ref | null }): Id => write(() => {
      const goalId = id("G", run("INSERT INTO goal(title, body, state, budget, by, origin, created, position) SELECT ?,?,'draft',?,?,?,?,COALESCE(MAX(position), 0) + 1 FROM goal", goal.title, goal.body, goal.budgetUsd, goal.by, goal.origin && JSON.stringify(goal.origin), now()))
      event("goal", goalId, `New goal: ${goal.title}`)
      return goalId
    }),
    setGoal: (goalId: Id, to: Partial<Pick<GoalRow, "state" | "reason" | "budgetUsd" | "planned" | "closed" | "tries" | "title" | "body" | "position" | "paused">> & { held?: NewHold | null }, news: string): void => write(() => {
      change("goal", num("G", goalId), { state: to.state, title: to.title, body: to.body, position: to.position, paused: to.paused && JSON.stringify(redactAll(to.paused)), reason: to.reason, budget: to.budgetUsd, planned: to.planned, closed: flag(to.closed), tries: to.tries, ...holdColumns(to.held) })
      event("goal", goalId, news)
    }),
    addContract: (goalId: Id, digest: string, assertions: Assertion[], { says, assumed, absent, left }: Told = {}): number => write(() => {
      const version = (read.contract(goalId)?.version ?? 0) + 1
      run("INSERT INTO contract(goal, version, frozen_at, digest, assertions, beside) VALUES(?,?,?,?,?,?)", num("G", goalId), version, now(), digest, JSON.stringify(assertions), says || assumed?.length || absent?.length || left?.length ? JSON.stringify({ says, assumed, absent, left }) : null)
      event("goal", goalId, `Contract version ${version} is frozen with ${assertions.length} behaviours`)
      return version
    }),

    /** Sets an id aside for a task that will be added later. It is never given out twice, also when the task never comes. */
    newTaskId: (): Id => write(() => {
      if (!db.query("SELECT 1 FROM sqlite_sequence WHERE name = 'task'").get()) run("INSERT INTO sqlite_sequence(name, seq) VALUES('task', 0)")
      return id("T", (db.query("UPDATE sqlite_sequence SET seq = seq + 1 WHERE name = 'task' RETURNING seq").get() as Row).seq)
    }),
    addTask: (goalId: Id, spec: TaskSpec, stage: "ready" | "rescue" = "ready", reserved: Id | null = null): Id => write(() => {
      const last = db.query("SELECT COALESCE(MAX(position), 0) position FROM task").get() as Row
      const taskId = id("T", run("INSERT INTO task(n, goal, spec, status, stage, position, updated) VALUES(?,?,?,'todo',?,?,?)", num("T", reserved), num("G", goalId), JSON.stringify(spec), stage, last.position + 1, now()))
      event("task", taskId, `New task: ${spec.title}`)
      return taskId
    }),
    setTask: (taskId: Id, to: Partial<Pick<TaskRow, "status" | "stage" | "reason" | "position" | "commit" | "tries" | "rescues" | "parked" | "spec" | "pick">> & { held?: NewHold | null }, news: string): void => write(() => {
      change("task", num("T", taskId), {
        spec: to.spec && JSON.stringify(to.spec), status: to.status, stage: to.stage, reason: to.reason, position: to.position, commit_id: to.commit,
        tries: to.tries, rescues: to.rescues, parked: flag(to.parked), pick: to.pick && JSON.stringify(to.pick), ...holdColumns(to.held), updated: now(),
      })
      event("task", taskId, news)
    }),
    /** Keeps the newest change of a task. It starts without any approval. */
    setChange: (taskId: Id, part: Part, attempt: number, patch: Patch, base: string): void => {
      run("INSERT OR REPLACE INTO change(task, part, attempt, digest, patch, base) VALUES(?,?,?,?,?,?)", num("T", taskId), part, attempt, patch.digest, JSON.stringify(patch), base)
    },
    /** Every try stays, so that two of them can be compared. Of a text that is far too long for that, only the files are kept. */
    keepMade: (attempt: number, part: Part, patch: Patch, base: string): void => {
      run("INSERT OR REPLACE INTO made(attempt, part, base, patch) VALUES(?,?,?,?)", attempt, part, base, Bun.gzipSync(JSON.stringify(patch.text.length > MADE_TEXT ? { ...patch, text: "" } : patch)))
    },
    /** A step that asks its model several times keeps what it was told first. */
    keepBrief: (attempt: number, { revision, bytes, parts }: { revision: string; bytes: number; parts: object[] }): void => { run("INSERT OR IGNORE INTO brief(attempt, revision, bytes, parts) VALUES(?,?,?,?)", attempt, revision, bytes, JSON.stringify(parts)) },
    /** From a person or their program. A maker goes on from it, and nobody takes it for finished work. */
    begin: ({ goal, task, by, base, patch }: Begun): void => write(() => {
      run(task === null ? "DELETE FROM begun WHERE goal = ? AND task IS NULL" : "DELETE FROM begun WHERE task = ?", task === null ? num("G", goal) : num("T", task))
      run("INSERT INTO begun(goal, task, by, base, patch, at) VALUES(?,?,?,?,?,?)", num("G", goal), num("T", task), by, base, Bun.gzipSync(JSON.stringify(patch)), now())
    }),
    /** Somebody went on from it, so what they made counts. */
    goneOnFrom: (taskId: Id): void => { run("DELETE FROM begun WHERE task = ?", num("T", taskId)) },
    take: ({ piece, by, note, until, branch, commit }: Omit<Taken, "at">, goal: Id): void => write(() => {
      const task = piece.startsWith("T") ? piece : null
      // One that ran out is over for good, so that whoever takes it now cannot wake it.
      run(`UPDATE taken SET ended = until WHERE ended IS NULL AND ${task ? "task = ?" : "goal = ? AND task IS NULL"}`, num(task ? "T" : "G", piece))
      run("INSERT INTO taken(goal, task, by, note, at, until, branch, commit_id) VALUES(?,?,?,?,?,?,?,?)", num("G", goal), num("T", task), by, redact(note), now(), until, branch, commit)
      event(task ? "task" : "goal", piece, `Taken by ${by}`)
    }),
    /** Later or earlier, for whoever has it. */
    keepUntil: (piece: Id, until: Millis): void => { run(`UPDATE taken SET until = ? WHERE ended IS NULL AND ${piece.startsWith("G") ? "goal = ? AND task IS NULL" : "task = ?"}`, until, num(piece.startsWith("G") ? "G" : "T", piece)) },
    giveBack: (piece: Id, news: string): void => write(() => {
      const whole = piece.startsWith("G")
      run(`UPDATE taken SET ended = ? WHERE ended IS NULL AND ${whole ? "goal = ? AND task IS NULL" : "task = ?"}`, now(), num(whole ? "G" : "T", piece))
      event(whole ? "goal" : "task", piece, news)
    }),
    /** The change passed the gate on this commit. */
    checkedOn: (taskId: Id, commit: string): void => { run("UPDATE change SET checked = ? WHERE task = ? AND part = 'code'", commit, num("T", taskId)) },
    approveChange: (taskId: Id, as: "signed" | "approved" | "cleared", by: Principal | null): void => { run(`UPDATE change SET ${as} = ? WHERE task = ? AND part = 'code'`, by, num("T", taskId)) },

    addAttempt: (attempt: { /** The running step it is an extra session of. */ lease?: number; goal: Id; task: Id | null; stage: JobStage; role: Role; seat: Id; route: Route }): number => write(() => {
      const pick: ModelPick = attempt.route.pick
      const attemptId = run("INSERT INTO attempt(lease, goal, task, stage, role, seat, harness, model, effort, provider, route, started, factory) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,(SELECT value FROM setting WHERE name = 'factory')",
        attempt.lease ?? null, num("G", attempt.goal), num("T", attempt.task), attempt.stage, attempt.role, attempt.seat, pick.harness, pick.model, pick.effort, pick.provider ?? null, JSON.stringify(attempt.route), now())
      event("attempt", attemptId, `${attempt.seat} started on ${attempt.task ?? attempt.goal} with ${pickName(pick)}${pick.provider ? ` from ${pick.provider}` : ""}`)
      return attemptId
    }),
    /** Also used to refuse work later that its own session had finished well. The first end time stays. `at` is for one that ended before anybody wrote it down. */
    endAttempt: (attemptId: number, outcome: Exclude<Outcome, "running">, reason: RefusalReason | null, said: string, at: Millis = now()): void => write(() => {
      const detail = redact(said)
      run("UPDATE attempt SET outcome = ?, reason = ?, detail = ?, ended = COALESCE(ended, ?) WHERE id = ?", outcome, reason, detail, at, attemptId)
      event("attempt", attemptId, `${{ accepted: "Finished", refused: `Refused (${reason})`, infra: "Lost, not the work's fault", stopped: "Stopped" }[outcome]}${detail ? `: ${detail}` : ""}`)
    }),
    /** Which model answered. The first one that was not asked for stays. */
    setAnswered: (attemptId: number, name: string): void => { run("UPDATE attempt SET answered = ? WHERE id = ?", name, attemptId) },
    /** Whether a session that had to call finish did so. */
    setFinished: (attemptId: number, finished: boolean): void => { run("UPDATE attempt SET finished = ? WHERE id = ?", Number(finished), attemptId) },
    /** Adds to what an attempt used. Written as it happens, so a crash loses no spending. A subscription run is never written down as free. */
    spend: (attemptId: number, used: Used): void => {
      if ([used.fresh, used.cached, used.output, used.usd].some(value => !Number.isFinite(value) || value < 0)) throw new Error("Usage must be numbers of zero or more.")
      const metered = used.billing === "metered"
      run(`INSERT INTO spend(attempt, day, billing, fresh, cached, output, cost, shadow) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(attempt, day) DO UPDATE SET
        fresh = fresh + excluded.fresh, cached = cached + excluded.cached, output = output + excluded.output, cost = cost + excluded.cost,
        shadow = CASE WHEN shadow IS NULL AND excluded.shadow IS NULL THEN NULL ELSE COALESCE(shadow, 0) + COALESCE(excluded.shadow, 0) END`,
        attemptId, today(), used.billing, Math.round(used.fresh), Math.round(used.cached), Math.round(used.output), metered ? used.usd : 0, !metered && used.usd > 0 ? used.usd : null)
    },
    /** For a session that ended without saying what it used. It counts against the limits and is never shown as a price. */
    assume: (attemptId: number, billing: Billing, usd: number): void => {
      run("INSERT INTO spend(attempt, day, billing, fresh, cached, output, cost, shadow, assumed) VALUES(?,?,?,0,0,0,0,NULL,?) ON CONFLICT(attempt, day) DO UPDATE SET assumed = assumed + excluded.assumed", attemptId, today(), billing, usd)
    },
    /** Adds model time of a session whose price nobody knows. Written while it works, so a crash loses none of it. */
    addTime: (attemptId: number, billing: Billing, ms: number): void => {
      run("INSERT INTO spend(attempt, day, billing, fresh, cached, output, cost, shadow, ms) VALUES(?,?,?,0,0,0,0,NULL,?) ON CONFLICT(attempt, day) DO UPDATE SET ms = ms + excluded.ms", attemptId, today(), billing, Math.max(1, Math.round(ms)))
    },
    /** What was spent on this task so far does not count against its budget any more. */
    freshBudget: (taskId: Id): void => { run("UPDATE task SET paid_until = (SELECT COALESCE(MAX(id), 0) FROM attempt) WHERE n = ?", num("T", taskId)) },
    addRescue: (attemptId: number, taskId: Id, rescue: PastRescue): void => { run("INSERT INTO rescue(attempt, task, way, cause, instruction) VALUES(?,?,?,?,?)", attemptId, num("T", taskId), rescue.way, redact(rescue.cause), redact(rescue.instruction)) },
    saveBreaker: (row: BreakerRow): void => { run("INSERT OR REPLACE INTO breaker(key, body) VALUES(?,?)", row.key, JSON.stringify(row)) },
    addHandoff: (given: Handoff): void => write(() => {
      const handoff = redactAll(given)
      run("INSERT OR REPLACE INTO handoff(attempt, body) VALUES(?,?)", handoff.attempt, JSON.stringify(handoff))
      event("attempt", handoff.attempt, `Handoff: ${handoff.summary}`)
    }),
    addMessage: (given: Omit<AgentMessage, "id" | "at">): number => write(() => {
      const message = redactAll(given), talked = given.turn ?? given.exchange ?? null
      const messageId = run("INSERT INTO message(sender, receivers, task, kind, body, at, turn, exchange, about) VALUES(?,?,?,?,?,?,?,?,?)", message.from, JSON.stringify(message.to), num("T", message.task), message.kind, message.body, now(), given.turn ?? null, given.exchange ?? null, message.about ?? null)
      // What was said in a talk stands in one place, so that it can be removed.
      event("message", messageId, talked === null ? message.body : "")
      return messageId
    }),
    addDecision: (given: Omit<EngineDecision, "id" | "at">): number => write(() => {
      const decision = redactAll(given)
      const decisionId = run("INSERT INTO decision(class, by, summary, why, task, at) VALUES(?,?,?,?,?,?)", decision.class, decision.by, decision.summary, decision.why, num("T", decision.task), now())
      event("decision", decisionId, decision.summary)
      return decisionId
    }),
    addFinding: (goalId: Id, given: Omit<Finding, "id" | "state">): Id => write(() => {
      const finding = redactAll(given)
      const findingId = id("F", run("INSERT INTO finding(goal, task, assertion, by_attempt, severity, place, what, example) VALUES(?,?,?,?,?,?,?,?)",
        num("G", goalId), num("T", finding.task), finding.assertion, finding.by, finding.severity, finding.where, finding.what, finding.example))
      event("finding", findingId, finding.what)
      return findingId
    }),
    setFinding: (findingId: Id, state: Finding["state"], why: string): void => write(() => {
      run("UPDATE finding SET state = ? WHERE n = ?", state, num("F", findingId))
      event("finding", findingId, `${state === "fixed" ? "Fixed" : state === "rejected" ? "Rejected" : "Open again"}: ${why}`)
    }),
    /** One open question per topic: asking again gives the question that is already there. */
    addQuestion: (given: Pick<Question, "class" | "task" | "goal" | "question" | "advice" | "options"> & Partial<Pick<Question, "card">>, topic: string, effects: Record<string, unknown>): Id => write(() => {
      const open = read.questionAbout(topic), question = redactAll(given)
      if (open) return open
      const questionId = id("Q", run("INSERT INTO question(class, goal, task, question, advice, options, effects, topic, at, card) VALUES(?,?,?,?,?,?,?,?,?,?)", question.class,
        num("G", question.goal), num("T", question.task), question.question, question.advice, JSON.stringify(question.options), JSON.stringify(effects), topic, now(), question.card ? JSON.stringify(question.card) : null))
      event("question", questionId, question.question)
      return questionId
    }),
    askCheck: (name: string, task: Id | null, by: Principal): Id => write(() => {
      const n = run("INSERT INTO checked(name, task, by, at) VALUES(?,?,?,?)", name, task === null ? null : num("T", task), by, now())
      // They are looked at when they end. What counts for the work is kept with the work.
      run("DELETE FROM checked WHERE ended IS NOT NULL AND n <= ?", n - KEPT_CHECKS)
      return id("C", n)
    }),
    beginCheck: (runId: Id, revision: string, digest: string | null): void => { run("UPDATE checked SET state = 'running', revision = ?, digest = ?, started = ? WHERE n = ?", revision, digest, now(), num("C", runId)) },
    /** Whoever ran it is gone. It changes nothing, so it simply runs again. */
    againCheck: (runId: Id): void => { run("UPDATE checked SET state = 'waiting', revision = NULL, digest = NULL, started = NULL WHERE n = ? AND ended IS NULL", num("C", runId)) },
    endCheck: (runId: Id, state: "passed" | "failed" | "broken", output: string): void => write(() => {
      run("UPDATE checked SET state = ?, output = ?, ended = ? WHERE n = ? AND ended IS NULL", state, redact(output), now(), num("C", runId))
      const { name, task, by } = read.checkRun(runId)!
      event(task ? "task" : "engine", task ?? "engine", `The check "${name}" ${state === "broken" ? "could not be run" : state}, asked for by ${nameOf(by)}`)
    }),
    /** `anew`: it had another answer before. */
    closeQuestion: (questionId: Id, state: "answered" | "withdrawn", answer: string | null, anew = false): void => write(() => {
      run("UPDATE question SET state = ?, answer = ?, answered = ? WHERE n = ?", state, answer, now(), num("Q", questionId))
      event("question", questionId, state === "answered" ? `${anew ? "Answered anew" : "Answered"}: ${answer}` : "No longer needed")
    }),
    addValidation: (goalId: Id, result: ValidationRun): void => write(() => {
      run("INSERT INTO validation(id, goal, revision, started, ended, model, cost, verdicts, discovered) VALUES(?,?,?,?,?,?,?,?,?)", result.id, num("G", goalId), result.revision, result.startedAt, result.endedAt,
        result.model, result.cost, JSON.stringify(result.verdicts), JSON.stringify(result.discovered))
      for (const item of result.evidence) run("INSERT INTO evidence(run, id, kind, assertion, file, sha256, bytes, at, note) VALUES(?,?,?,?,?,?,?,?,?)", result.id, item.id, item.kind, item.assertion, item.file, item.sha256, item.bytes, item.at, item.note)
      event("validation", result.id, `${result.verdicts.filter(verdict => verdict.result === "pass").length} of ${result.verdicts.length} behaviours confirmed`)
    }),
    addToolCall: (call: Omit<ToolCall, "id" | "at">): number =>
      run("INSERT INTO tool_call(attempt, tool, ok, denied, bytes, ms, at, note, effect, connector, host) VALUES(?,?,?,?,?,?,?,?,?,?,?)", call.attempt, call.tool, Number(call.ok), Number(call.denied), call.bytes, Math.round(call.ms), now(), call.note, call.effect, call.connector, call.host),
    /** `once` is what the caller calls this very call. The answer stays with it, so that asking again gives it and changes nothing. */
    addCommand: (actor: Principal, kind: string, body: string, result: ActionResult, once: string | null = null): void => {
      const kept = result.ok ? once : null
      run("INSERT INTO command(at, actor, kind, body, ok, note, once, answer) VALUES(?,?,?,?,?,?,?,?)", now(), actor, kind, body, Number(result.ok), result.note, kept, kept === null ? null : JSON.stringify(result))
    },
    /** A null value removes the setting. */
    setSetting: (name: string, value: string | null): void => {
      if (value === null) run("DELETE FROM setting WHERE name = ?", name)
      else run("INSERT INTO setting(name, value) VALUES(?,?) ON CONFLICT(name) DO UPDATE SET value = excluded.value", name, value)
    },

    holder: (): { boot: string; pid: number; beat: Millis; started: string } | null => db.query("SELECT boot, pid, beat, started FROM holder").get() as { boot: string; pid: number; beat: Millis; started: string } | null,
    setHolder: (boot: string, pid: number, started = ""): void => { run("INSERT OR REPLACE INTO holder(one, boot, pid, beat, started) VALUES(1,?,?,?,?)", boot, pid, now(), started) },
    addLease: (boot: string, lease: Omit<Lease, "id" | "started">): Lease => {
      const leaseId = run("INSERT INTO lease(boot, goal, task, stage, attempt, writes, reserved, started) VALUES(?,?,?,?,?,?,?,?)", boot, num("G", lease.goal), num("T", lease.task), lease.stage, lease.attempt, JSON.stringify(lease.writes), lease.reservedUsd, now())
      if (lease.attempt !== null) run("UPDATE attempt SET lease = ? WHERE id = ?", leaseId, lease.attempt)
      return { ...lease, id: leaseId, started: now() }
    },
    leaseState: (leaseId: number): { boot: string; open: boolean } | null => { const row = db.query("SELECT boot, ended FROM lease WHERE id = ?").get(leaseId) as Row | null; return row && { boot: row.boot, open: row.ended === null } },
    /** What the step may have spent in all once its running session ends. Zero when none runs. */
    allow: (leaseId: number, usd: number): void => { run("UPDATE lease SET allowed = ? WHERE id = ?", usd, leaseId) },
    /** Gives up the place of the one engine that may write, so that the next one need not wait for this one to look dead. */
    dropHolder: (boot: string): void => { run("DELETE FROM holder WHERE boot = ?", boot) },
    moveLease: (leaseId: number, boot: string): void => { run("UPDATE lease SET boot = ? WHERE id = ?", boot, leaseId) },
    endLease: (leaseId: number, outcome: string): void => { run("UPDATE lease SET ended = ?, outcome = ? WHERE id = ?", now(), outcome, leaseId) },
    addStep: (leaseId: number, step: Step, data: unknown): void => { run("INSERT INTO journal(lease, seq, step, state, data, at) SELECT ?, COALESCE(MAX(seq), 0) + 1, ?, 'intent', ?, ? FROM journal WHERE lease = ?", leaseId, step, JSON.stringify(data ?? null), now(), leaseId) },
    noteStep: (leaseId: number, data: unknown): void => { run("UPDATE journal SET data = ? WHERE lease = ? AND state = 'intent'", JSON.stringify(data), leaseId) },
    ...talkWriter(db, now, event, read),
    closeStep: (leaseId: number, state: "done" | "void", data?: unknown): void => { run("UPDATE journal SET state = ?, data = COALESCE(?, data), at = ? WHERE lease = ? AND state = 'intent'", state, data === undefined ? null : JSON.stringify(data), now(), leaseId) },
  }
}

export type Reader = ReturnType<typeof createReader>
export type Store = Reader & ReturnType<typeof createWriter> & { close(): void }

/**
 * Opens the engine's database, creating or upgrading it. Throws an IntegrityError when the file is damaged. `zone` is the one whose
 * midnight starts a new day. Left out: the one the record already has, and at first the machine's.
 */
export function openStore(file: string, now: () => Millis, zone?: string): Store {
  let db: Database | undefined
  try {
    db = new Database(file, { create: true, strict: true })
    db.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON;")
    const faults = (db.query("PRAGMA quick_check(5)").all() as { quick_check: string }[]).map(row => row.quick_check).filter(line => line !== "ok")
    if (faults.length) throw new IntegrityError(faults.join("; "))
    migrate(db)
    if (db.query("PRAGMA foreign_key_check").get()) throw new IntegrityError("some records point at records that are gone")
  } catch (error) {
    db?.close()
    const why = error as Error & { code?: string }
    if (!(why instanceof IntegrityError) && !/^SQLITE_(CORRUPT|NOTADB)/.test(why.code ?? "")) throw error
    throw new IntegrityError(`The engine's database is damaged, so nothing was started (${why.message}). Restore a backup of ${file}, or move the file away to begin with an empty one, and start the engine again.`)
  }
  const open = db, own = Intl.DateTimeFormat().resolvedOptions().timeZone, kept = (open.query("SELECT value FROM setting WHERE name = 'zone'").get() as Row | null)?.value as string | undefined
  // Without a chosen one it is set once, at the first start: a machine that travels keeps the day its limit began with.
  const chosen = zone ?? kept ?? own, startIn = (timeZone: string): (() => Millis) => { const clock = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "numeric", minute: "numeric", second: "numeric", hourCycle: "h23" }); return () => dayStart(now(), clock) }
  const today = startIn(chosen)
  if (chosen !== kept) open.transaction(() => {
    // What was used on the day that runs now counts on the new one too, or another zone would begin a day with the limit unused.
    const before = kept === undefined ? null : startIn(kept)(), start = today()
    if (before !== null && before < start) open.query("UPDATE OR IGNORE spend SET day = ? WHERE day >= ? AND day < ?").run(start, before, start)
    open.query("INSERT INTO setting(name, value) VALUES('zone', ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value").run(chosen)
  })()
  const read = createReader(open, now, today)
  return { ...read, ...createWriter(open, now, today, read), close: () => open.close() }
}
