// From the words of an engine and of the service's own store to the shapes of the catalogue. One place for both, so that nobody has to know
// afterwards which kind of project it came from.

import type { Agent as StoreAgent, Attempt as StoreAttempt, Attention, Decision as StoreDecision, Message as StoreMessage, Role, Task as StoreTask, TaskDetail } from "../../../server/src/protocol"
import type { Assertion, Contract, Evidence, Finding, AgentMessage, Attempt, EngineDecision, EngineHold, EngineSnapshot, Goal, Handoff, ModelPick, Patch, Question, Taken, TaskSpec, ValidationRun } from "../../../engine/src/contract"
import { authorsOf, independent, workedAs } from "../../../engine/src/judges"
import type { Note } from "../../../engine/src/look/memory"
import type { Asked } from "../../../engine/src/look/questions"
import type { Lesson } from "../../../engine/src/loop/lessons"
import { givenText } from "../../../engine/src/plan/given"
import type { Id, Millis } from "../../contract"
import type { Output } from "../../operations"
import { digest, versionOf } from "../fit"
import { cut, line, quote, upper } from "../words"
import { alsoIn, type Counts, countsOf, countsSay, goalSays, metShape, runSays, shownIn, untriedOf } from "./proven"

export type Shapes = {
  actor: Output<"asks.get">["by"]; project: Output<"projects.get">; hold: Output<"projects.get">["holds"][number]; goal: Output<"goals.create">; contract: Output<"contracts.get">
  task: Output<"tasks.create">; spec: Output<"tasks.get">["spec"]; attempt: Output<"attempts.get">["attempt"]; handoff: NonNullable<Output<"attempts.get">["handoff"]>; agent: Output<"agents.get">["agent"]
  message: Output<"messages.list">["items"][number]; decision: Output<"decisions.list">["items"][number]; question: Output<"questions.get">; finding: Output<"findings.list">["items"][number]
  change: Output<"changes.get">; lesson: Output<"lessons.adopt">; memory: Output<"memory.write">; proof: Output<"proof.get">; validation: Output<"validations.list">["items"][number]
}
type Actor = Shapes["actor"]

const nameFor = (seat: string): string => upper(seat.replaceAll(/[-_]/g, " "))
export const SERVICE: Actor = { kind: "service", id: "daychain", name: "Daychain", for: null, through: "factory" }
export const agentActor = (seat: Id): Actor => ({ kind: "agent", id: seat || "agent", name: nameFor(seat || "agent"), for: null, through: "factory" })
export const personActor = (id: string): Actor => {
  // Before the engine knew programs, one stood in its record as a person, with both names. What was written then stays readable.
  const at = id.indexOf(".for.")
  return at > 0 ? { kind: "program", id: id.slice(0, at), name: id.slice(0, at), for: id.slice(at + 5), through: "agent" } : { kind: "person", id: id || "somebody", name: id || "Somebody", for: null, through: "factory" }
}
/** From the engine's names for whoever did something: "person:anna", "agent:coder-2", "service:learning", "system". */
export function actorOf(principal: string): Actor {
  const at = principal.indexOf(":"), kind = principal.slice(0, at), id = principal.slice(at + 1)
  return kind === "person" || kind === "program" ? personActor(id) : kind === "agent" ? agentActor(id) : kind === "service" ? { ...SERVICE, id, name: `Daychain, ${line(id)}` } : kind === "forge" ? { kind: "person", id, name: `${id} (from outside)`, for: null, through: "webhook" } : SERVICE
}
/** What the engine's record shows of a caller, "person:anna" or "program:desk.for.anna". Its door takes letters, digits and . @ - _ only, 100 at most. */
export function asOf(person: string, program: string | null): string {
  const slug = (name: string, most: number): string => { const clean = name.normalize("NFKD").replace(/[^\w@-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, most); return clean === name ? clean : `${clean.slice(0, most - 7) || "person"}-${digest(name).replace(/[^A-Za-z0-9]/g, "").slice(0, 6)}` }
  return program === null ? `person:${slug(person, 48)}` : `program:${slug(program, 46)}.for.${slug(person, 48)}`
}

const LIFTS = { owner: "owner", itself: "itself", "server:update": "administrator", nobody: "nobody" } as const
export const holdOf = (hold: EngineHold, fallback: Millis): Shapes["hold"] => ({ reason: hold.reason, says: line(hold.why), since: hold.since ?? fallback, liftedBy: LIFTS[hold.lifts] })

/** Why something is where it is can have words of an agent in it, and the field is one of the service's own. So it stands in quotation marks. */
const engineSays = (text: string): string => (line(text) ? `The engine says: ${quote(text, 1_500)}` : "")

// ── Goals, tasks, attempts ───────────────────────────────────────────────────

const GOAL_WORDS: Record<Shapes["goal"]["state"], string> = {
  draft: "A planner writes down what will be true.", contract: "It is agreed what will be true. Now it is planned.", planned: "The plan waits for a yes.", running: "Its tasks are being done.", validating: "The finished product is being checked.",
  done: "It is done.", done_with_exceptions: "It is done, except for what the last check shows.", paused: "It is paused.", canceled: "It was cancelled.",
}
/** What somebody changes by hand comes first, and the rest after the point. So a call that is only about the words does not stumble over a task that was merged meanwhile. */
const versionIn = (byHand: unknown, rest: unknown): string => `${versionOf(byHand)}.${versionOf(rest)}`
export const byHandIn = (version: string): string => version.split(".")[0]!
/** `more`: what only an engine that can do it says. */
export function goalOf(project: Id, goal: Goal, tasks: readonly { id: Id; goal: Id; status: string; updated: Millis }[], spent: number, questions: number, attempts: readonly Pick<Attempt, "goal" | "started" | "ended">[] = [], more: { place: number | null; taken: Taken | null; proposed: EngineSnapshot["proposed"][number] | null; points?: Counts | null } = { place: null, taken: null, proposed: null }): Shapes["goal"] {
  const mine = tasks.filter(task => task.goal === goal.id && task.status !== "canceled"), done = mine.filter(task => task.status === "done").length
  const shape = {
    id: goal.id, project, title: goal.title, text: goal.body, state: goal.state, reason: goalSays(goal.state, more.points ?? null) || engineSays(goal.reason) || (goal.state === "running" && mine.length ? `${done} of ${mine.length} tasks are merged.` : GOAL_WORDS[goal.state]),
    budget: goal.budgetUsd, spent, tasks: { all: mine.length, done }, questions, by: actorOf(goal.by), place: more.place, held: goal.paused ? { by: actorOf(goal.paused.by), why: line(goal.paused.why), since: goal.paused.at } : null, taken: takenOf(more.taken),
    proposed: more.proposed && { by: actorOf(more.proposed.by), says: `Compared with what counts now: ${more.proposed.what}.`, note: more.proposed.note, seen: more.proposed.digest, since: more.proposed.at },
  }
  return { ...shape, version: versionIn([goal.title, goal.body, goal.budgetUsd], [goal.state, mine.map(task => [task.id, task.status === "done"])]), created: goal.created, points: more.points ? { ...more.points, says: countsSay(more.points) } : null,
    // A goal without tasks moves only with those who plan it. When the last of them ended it stood still, and not when it was made.
    updated: Math.max(goal.created, ...tasks.filter(task => task.goal === goal.id).map(task => task.updated), ...attempts.filter(attempt => attempt.goal === goal.id).map(attempt => attempt.ended ?? attempt.started)) }
}
const assertionOf = ({ id, title, behaviour, surface, requires, who, given }: Assertion): Shapes["contract"]["assertions"][number] => ({ id, title, behaviour, surface, requires, ...(who ? { who: upper(who) } : {}), ...(given ? { given: givenText(given) } : {}) })
/** How the world is goes out as a sentence and cannot come back as one. The engine keeps what it knows of that point. */
export const assertionTo = ({ given, ...rest }: Shapes["contract"]["assertions"][number]): Assertion => ({ ...rest, requires: rest.requires as Assertion["requires"] })
export const contractOf = ({ goal, version, digest, frozenAt, assertions, says, assumed, absent, left }: Contract): Shapes["contract"] => ({ goal, version, digest, frozen: frozenAt, assertions: assertions.map(assertionOf), ...(says ? { says } : {}), ...(assumed?.length ? { assumed: assumed.map(one => lineOf(one)) } : {}), ...(absent?.length ? { absent: absent.map(one => lineOf(one)) } : {}), ...(left?.length ? { left: left.map(({ title, why }) => ({ title: lineOf(title), why: lineOf(why) })) } : {}) })
export const specOf = ({ title, goal, accept, paths, testPaths, read, check, fulfils, depends, kind, difficulty, fixOf }: TaskSpec): Shapes["spec"] => ({ title, goal, accept, paths, testPaths, read, check, fulfils, depends, kind, difficulty, ...(fixOf === null ? {} : { repairs: fixOf }) })
/** What is left out stays as it was, and in a new task it is what is usual. */
export const specTo = (given: Partial<Shapes["spec"]>, was: TaskSpec | null): TaskSpec => {
  const { repairs, difficulty, ...more } = given
  return { ...(was ?? NEW_TASK), ...more, ...(difficulty === undefined ? {} : { difficulty: difficulty as 1 | 2 | 3 }), ...(repairs === undefined ? {} : { fixOf: repairs }) }
}
const NEW_TASK: TaskSpec = { title: "", goal: "", accept: [], paths: [], testPaths: [], read: [], check: "", fulfils: [], depends: [], kind: "feature", difficulty: 2, fixOf: null }

/** Of an agreement that was only proposed, nothing is fixed yet. */
export const proposalOf = (goal: Id, { version, digest, assertions }: Pick<Contract, "version" | "digest" | "assertions">): Shapes["contract"] => ({ goal, version, digest, frozen: null, assertions: assertions.map(assertionOf) })
const takenOf = (taken: Taken | null): Shapes["task"]["taken"] => taken && { by: actorOf(taken.by), note: taken.note, branch: taken.branch, commit: taken.commit, ends: taken.until }
type Choice = NonNullable<Shapes["task"]["pick"]>
export const pickOf = ({ harness, model, effort, provider = null }: ModelPick): Choice => ({ program: harness, provider, model, effort })
export const pickTo = ({ program, provider, model, effort }: Choice): ModelPick => ({ harness: program, provider, model, effort })

/** The words that stay the same from one engine to the other. */
const OUTCOME = { running: "running", accepted: "accepted", refused: "rejected", rejected: "rejected", infra: "infra", stopped: "stopped" } as const
export const attemptOf = (project: Id, attempt: Attempt): Shapes["attempt"] => ({
  id: attempt.id, project, task: attempt.task, step: attempt.role, agent: attempt.seat, model: attempt.pick.model, program: attempt.pick.harness, outcome: OUTCOME[attempt.outcome], reason: attempt.reason ?? "", detail: attempt.detail,
  started: attempt.started, ended: attempt.ended, cost: attempt.cost, tokens: attempt.tokens.fresh + attempt.tokens.cached + attempt.tokens.output,
})
export const storeAttemptOf = (project: Id, attempt: StoreAttempt): Shapes["attempt"] => ({
  id: attempt.id, project, task: attempt.task || null, step: attempt.kind, agent: attempt.agent, model: attempt.model, program: attempt.harness, outcome: OUTCOME[attempt.outcome], reason: attempt.reason, detail: attempt.detail, started: attempt.started, ended: attempt.ended, cost: attempt.cost, tokens: attempt.tokens,
})
export const handoffOf = (handoff: Handoff): Shapes["handoff"] => ({ summary: handoff.summary, done: handoff.done, notDone: handoff.notDone, commands: handoff.commands.map(({ command, exitCode }) => ({ command: command.join(" "), exit: exitCode === null || exitCode < 0 ? null : exitCode })), next: handoff.next, says: handoff.says ? cut(line(handoff.says), 1_000) : null })

export type EngineTask = { id: Id; goal: Id; spec: TaskSpec; status: StoreTask["status"]; stage: string; reason: string; held: { why: string } | null; position: number; commit: string | null; updated: Millis; tries?: number; parked?: boolean; pick?: ModelPick | null }
/** What the engine writes about a task for itself, in words for whoever owns the product. Everything else is quoted as it is. */
function taskSays(task: EngineTask): string {
  if (task.held?.why) return engineSays(task.held.why)
  if (task.status === "done" && /^Merged into \S+ as \w+\.?$/.test(task.reason)) return "It is in the project."
  if (/^(?:On hold|Waiting)\b[^:]*: /.test(task.reason) || task.parked) return engineSays(task.reason.replace(/^(?:On hold|Waiting)\b[^:]*: /, "").replace(/\s*Seen in attempts? [\d, ]+\.?\s*$/, ""))
  return engineSays(task.reason)
}
/** Where a task is, as people say it. One that nobody goes on with is not "not started". */
const standsOf = (task: EngineTask, blocked: boolean, works: boolean): NonNullable<Shapes["task"]["stands"]> =>
  (task.status === "done" ? "done" : task.status === "canceled" ? "dropped" : task.held ? "on-hold" : task.parked ? "set-aside" : task.status === "in_review" ? "being-checked" : works || task.status === "in_progress" ? "at-work" : blocked ? "waits" : "not-started")
export function taskOf(project: Id, task: EngineTask, o: { all: readonly EngineTask[]; attempts: readonly Attempt[]; waiting: boolean; taken?: readonly Taken[] }): Shapes["task"] {
  const mine = o.attempts.filter(attempt => attempt.task === task.id), agents = [...new Set(mine.toSorted((a, b) => b.id - a.id).map(attempt => attempt.seat))], blockedBy = task.spec.depends.filter(id => o.all.find(other => other.id === id)?.status !== "done")
  const reason = taskSays(task) || (task.status === "done" ? "It is in the project." : blockedBy.length ? `It waits for ${blockedBy.join(", ")}.` : agents.length && mine.some(attempt => attempt.outcome === "running") ? `${nameFor(agents[0]!)} works on it.` : "It waits for its turn.")
  return {
    id: task.id, project, goal: task.goal, title: task.spec.title, status: task.status, stage: task.stage, reason, waiting: o.waiting, blockedBy, agents, cost: sum(mine.map(attempt => attempt.cost)), tokens: sum(mine.map(attempt => attempt.tokens.fresh + attempt.tokens.cached + attempt.tokens.output)),
    tries: mine.filter(attempt => ["coder", "tester", "senior"].includes(attempt.role)).length, version: versionIn([task.spec, task.pick ?? null], [task.status, task.stage, task.reason, task.position, task.held?.why ?? null]), updated: task.updated,
    stands: standsOf(task, blockedBy.length > 0, mine.some(attempt => attempt.outcome === "running")), stuck: task.parked ?? false, pick: task.pick ? pickOf(task.pick) : null, taken: takenOf(o.taken?.find(one => one.piece === task.id || one.piece === task.goal) ?? null),
  }
}
export const storeTaskOf = (task: StoreTask): Shapes["task"] => ({
  id: task.id, project: task.workstream, goal: null, title: task.title, status: task.status, stage: task.stage, reason: engineSays(task.reason), waiting: task.waiting, blockedBy: task.blockedBy, agents: task.agents, cost: task.cost, tokens: task.tokens, tries: task.tries,
  version: versionOf([task.status, task.stage, task.reason, task.title]), updated: task.updated,
})
export const storeSpecOf = (detail: TaskDetail): Shapes["spec"] => ({ title: detail.task.title, goal: detail.goal, accept: detail.accept, paths: detail.paths })
/** Money that was added up, without the crumbs that computers make of cents: 0.11 and not 0.10999999999999999. */
export const sum = (numbers: readonly number[]): number => Math.round(numbers.reduce((all, one) => all + one, 0) * 1e6) / 1e6

// ── Agents ───────────────────────────────────────────────────────────────────

const DOING: Record<string, string> = { planner: "Plans", tester: "Writes the tests of", coder: "Writes the code of", senior: "Takes over", reviewer: "Reviews", signer: "Checks the sensitive part of", user_tester: "Tries out the product for", rescuer: "Looks for the reason in", explorer: "Looks into" }
/** The seats of an engine are not on a list of their own. They are known from what they did. */
export function agentsOf(project: Id, attempts: readonly Attempt[]): Shapes["agent"][] {
  const seats = new Map<Id, Attempt[]>()
  for (const attempt of attempts) seats.set(attempt.seat, [...(seats.get(attempt.seat) ?? []), attempt])
  return [...seats].map(([seat, mine]) => {
    const last = mine.reduce((a, b) => (b.id > a.id ? b : a)), works = last.outcome === "running", about = last.task ?? last.goal
    return {
      id: seat, project, name: nameFor(seat), role: last.role, model: last.pick.model, program: last.pick.harness, state: works ? "working" as const : "idle" as const,
      activity: works ? `${DOING[last.role] ?? "Works on"} ${about}` : `${about}: ${last.outcome === "accepted" ? "accepted" : last.outcome === "refused" ? `refused. ${cut(line(last.detail), 200)}` : cut(line(last.detail) || last.outcome, 200)}`,
      task: works ? last.task : null, goal: works ? last.goal : null, attempt: works ? last.id : null, since: last.ended ?? last.started, done: mine.filter(attempt => attempt.outcome === "accepted").length, refused: mine.filter(attempt => attempt.outcome === "refused").length,
    }
  }).sort((a, b) => Number(b.state === "working") - Number(a.state === "working") || (a.id < b.id ? -1 : 1))
}
export const storeAgentOf = (agent: StoreAgent, attempt: number | null): Shapes["agent"] => ({ id: agent.id, project: agent.workstream, name: agent.name, role: agent.role, model: agent.model, program: agent.harness, state: agent.state, activity: line(agent.activity), task: agent.task, attempt, since: agent.since, done: agent.done, refused: agent.refused })

// ── What was said and decided ────────────────────────────────────────────────

export const messageOf = (project: Id, message: AgentMessage): Shapes["message"] => ({ id: `m_${message.id}`, project, thread: message.task ?? "general", channel: null, kind: message.from.startsWith("person:") && message.kind === "notice" ? "word" : message.kind, from: actorOf(message.from), to: message.to.map(to => actorOf(to).id), body: message.body, evidence: [], at: message.at })
export const storeMessageOf = (message: StoreMessage): Shapes["message"] => ({ id: message.id, project: message.workstream, thread: message.thread, channel: null, kind: message.kind, from: message.author === "system" ? SERVICE : agentActor(message.author), to: message.to, body: message.body, evidence: message.evidence, at: message.at })
/** What the engine writes down as decided and is only its bookkeeping: what was agreed, planned, sent back, dropped or changed stands with the thing itself. */
const ROUTINE = /^(?:Agreed (?:what|to what)|Assumed: |Approved the plan|Sent back the plan|Changed [A-Z]\d+: |Canceled [A-Z]\d+: |Added \d+ (?:repair )?tasks?|Dropped [A-Z]\d+: |[A-Z]\d+ is set aside)/
export const decisionOf = (project: Id, decision: EngineDecision): Shapes["decision"] => ({ id: `d_${decision.id}`, project, task: decision.task, class: decision.class, by: actorOf(decision.by), summary: decision.summary, why: decision.why, at: decision.at, ...(ROUTINE.test(decision.summary) ? { routine: true } : {}) })
export const storeDecisionOf = (decision: StoreDecision): Shapes["decision"] => ({ id: decision.id, project: decision.workstream, task: decision.task, class: decision.class, by: decision.by === "system" ? SERVICE : agentActor(decision.by), summary: decision.summary, why: decision.why, at: decision.at })
export const findingOf = (project: Id, finding: Finding, seat: Id): Shapes["finding"] => ({ id: finding.id, project, task: finding.task, assertion: finding.assertion, severity: finding.severity, where: finding.where, what: finding.what, example: finding.example, state: finding.state, by: agentActor(seat) })

type Class = Shapes["question"]["class"]
const CLASSES: readonly string[] = ["spend_limit", "legal", "promise", "data_policy", "security_lowered", "release", "direction"]
/** Direction is for whoever may work here. Everything else that a person decides is for an owner. */
export const needsFor = (kind: string): Role => (kind === "direction" ? "member" : "owner")
/** A question can be long. The line above it ends with a sentence and not in the middle of a word, and the whole of it stands beside it. */
function headOf(text: string, most = 300): string {
  if (text.length <= most) return text
  const asks = /[^.!?\n]*\?(?=\s|$)/.exec(text)?.[0].trim(), first = text.slice(0, most).match(/^[\s\S]*[.!?](?=\s)/)?.[0].trim()
  if (asks && asks.length <= most) return asks
  return first || `${text.slice(0, most - 1).replace(/\s+\S*$/, "")}…`
}
const KINDS: Partial<Record<Class, Shapes["question"]["kind"]>> = { spend_limit: "limit", release: "approval", security_lowered: "approval" }
export function questionOf(project: Id, question: Question & Partial<Pick<Asked, "answered" | "withdrawn" | "back">>): Shapes["question"] {
  const kind = (CLASSES.includes(question.class) ? question.class : "direction") as Class, options = question.options.map(({ key, label, leadsTo }) => ({ id: key, label, leadsTo })), needs = question.card?.needs ?? needsFor(kind), answered = settledOf(question)
  return {
    id: question.id, project, kind: KINDS[kind] ?? "question", class: kind, about: question.task ? { kind: "task", id: question.task } : question.goal ? { kind: "goal", id: question.goal } : null, title: headOf(question.question), question: question.question, body: question.advice, options, ...(question.card ? { card: question.card } : {}), needs,
    waitsOn: needs === "owner" ? "an owner" : "a member or an owner", opened: question.at,
    // Whoever changes an answer has seen the one that counts, and not one from before.
    seen: digest([question.id, question.question, question.advice, options, ...(answered ? [answered.option, answered.words] : [])]), answered,
  }
}
/** How a question was settled. One that nobody needs any more has no answer, and is over all the same. */
function settledOf({ state, answer, at, answered, withdrawn, back }: Parameters<typeof questionOf>[1]): Shapes["question"]["answered"] {
  if (state === "withdrawn") return { by: back?.by ? actorOf(back.by) : SERVICE, option: null, words: back ? `Taken back: ${back.words}` : "Nobody needs the answer any more.", at: withdrawn ?? at, state: "continued" }
  if (state !== "answered") return null
  return { by: answered?.by ? actorOf(answered.by) : personActor(""), option: answered?.option ?? null, words: answered?.words ?? answer ?? "", at: answered?.at ?? at, state: answered?.state ?? "received" }
}
export function storeQuestionOf(item: Attention): Shapes["question"] {
  const kind = (CLASSES.includes(item.class) ? item.class : "direction") as Class, options = item.options.map(({ id, label, detail }) => ({ id, label, leadsTo: detail })), needs = item.needs ?? needsFor(kind)
  return {
    id: item.id, project: item.workstream, kind: item.kind === "engine" ? "question" : item.kind, class: kind, about: item.task ? { kind: "task", id: item.task } : null, title: headOf(item.title), question: item.title, body: item.body, options, ...(item.card ? { card: item.card } : {}), needs, waitsOn: needs === "owner" ? "an owner" : "a member or an owner",
    seen: digest([item.id, item.title, item.body, options]), opened: item.opened, answered: item.resolved === null ? null : { by: item.resolvedBy === null || item.resolvedBy === "system" ? SERVICE : personActor(item.resolvedBy), option: null, words: item.answer ?? "", at: item.resolved, state: "saved" },
  }
}

// ── Changes and proof ────────────────────────────────────────────────────────

/** The parts of a diff by file, without running anything. Used where nobody gives a list of files. */
export function filesOf(text: string, part: "code" | "tests"): Shapes["change"]["files"] {
  return text.split(/^(?=diff --git )/m).filter(piece => piece.startsWith("diff --git ")).map(piece => {
    const lines = piece.split("\n"), body = lines.slice(lines.findIndex(each => each.startsWith("@@")) >= 0 ? lines.findIndex(each => each.startsWith("@@")) : lines.length)
    return { path: pathOf(piece), added: body.filter(each => each.startsWith("+")).length, removed: body.filter(each => each.startsWith("-")).length, part }
  })
}
const pathOf = (piece: string): string => /^\+\+\+ b\/(.+?)\t?$/m.exec(piece)?.[1] ?? /^--- a\/(.+?)\t?$/m.exec(piece)?.[1] ?? /^diff --git a\/(.+) b\/\1$/m.exec(piece)?.[1] ?? /^rename to (.+)$/m.exec(piece)?.[1] ?? "?"
export type Patches = { code: string; tests: string }
/** What an approval is about: exactly these lines, and nothing that came later. */
export const seenOf = (task: Id, patches: Patches): string => digest([task, patches.code, patches.tests])
export function changeOf(task: Shapes["task"], patches: Patches, o: { state: Shapes["change"]["state"]; by: Id | null; judges: Shapes["change"]["judges"]; commit: string | null; files?: Shapes["change"]["files"]; summary?: string | null; check?: Shapes["change"]["check"] }): Shapes["change"] {
  return { id: task.id, project: task.project, task: task.id, title: task.title, state: o.state, by: o.by ? agentActor(o.by) : null, judges: o.judges, summary: o.summary ?? null, check: o.check ?? null, files: o.files ?? [...filesOf(patches.tests, "tests"), ...filesOf(patches.code, "code")], commit: o.commit, url: null, seen: seenOf(task.id, patches), updated: task.updated }
}
/**
 * What each judge said of the change. How their own work ended is something else: a review that sends a change back is a good review, and one whose answer
 * nobody could read is none. A judge's verdict stands on the record as a message, of the one kind when it goes on and of the other when it does not.
 */
export function judgesOf(attempts: readonly Attempt[], messages: readonly AgentMessage[], findings: readonly Finding[]): Shapes["change"]["judges"] {
  return attempts.flatMap((attempt, i) => {
    if ((attempt.role !== "reviewer" && attempt.role !== "signer") || (attempt.outcome !== "running" && attempt.outcome !== "accepted")) return []
    const said = messages.findLast(({ from, kind, at }) => from === `agent:${attempt.seat}` && (kind === "finding" || kind === "decision") && at >= attempt.started && at <= (attempt.ended ?? Infinity) + 2_000), authors = authorsOf(attempts.slice(0, i))
    const refused = said ? said.kind === "finding" : findings.some(({ by, severity }) => by === attempt.id && severity !== "minor"), judge = workedAs(attempt)
    return [{ who: agentActor(attempt.seat), verdict: attempt.outcome === "running" ? "running" as const : refused ? "rejected" as const : "accepted" as const, words: attempt.detail, at: attempt.ended, independent: independent(judge, authors).length === judge.length }]
  })
}
export const lineOf = (text: string, most = 1_000): string => cut(line(text), most)
export const patchFiles = (patch: Patch | null, part: "code" | "tests"): Shapes["change"]["files"] => (patch?.files ?? []).map(({ path, added, removed }) => ({ path, added, removed, part }))

const PART = 100_000
/** One part of a long diff. It ends at the end of a line. `after`: where the last one ended, and of which diff. */
export function diffOf(change: Id, patches: Patches, o: { part: "code" | "tests"; file?: string; after?: string }, files: Shapes["change"]["files"]): Output<"changes.diff"> | "changed" {
  const whole = patches[o.part], text = o.file === undefined ? whole : whole.split(/^(?=diff --git )/m).filter(piece => pathOf(piece) === o.file).join(""), mark = digest(text).slice(0, 8), found = o.after === undefined ? null : /^p_([\w-]{8})_(\d{1,12})$/.exec(o.after)
  if (o.after !== undefined && found?.[1] !== mark) return "changed"
  const from = Number(found?.[2] ?? 0), rest = text.slice(from, from + PART), line = rest.lastIndexOf("\n"), part = from + PART >= text.length || line < PART / 2 ? rest : rest.slice(0, line + 1), next = from + part.length
  return { change, part: o.part, text: part, files, next: next < text.length ? `p_${mark}_${next}` : null }
}
export const proofOf = (project: Id, run: Id, evidence: Evidence): Shapes["proof"] => ({ id: evidence.id, run, kind: evidence.kind, assertion: evidence.assertion, note: evidence.note, bytes: evidence.bytes, sha256: evidence.sha256, at: evidence.at, url: `/api/v1/projects/${encodeURIComponent(project)}/proof/${encodeURIComponent(run)}/${encodeURIComponent(evidence.id)}/file` })
/** One run among all of its goal, the oldest first. A run takes over what the ones before it showed, so only all of them say when a point was seen. */
export function validationOf(project: Id, goal: Id, runs: readonly ValidationRun[], at: number, points: readonly Assertion[] = []): Shapes["validation"] {
  const run = runs[at]!, shown = shownIn(runs, at), also = alsoIn(run, points), counts = countsOf(shown)
  return {
    id: run.id, project, goal, revision: run.revision, started: run.startedAt, ended: run.endedAt, cost: run.cost, verdicts: run.verdicts.map(({ assertion, result, observed, evidence }) => ({ assertion, result, observed, proof: evidence, ...shown.get(assertion)! })),
    also: also.map(({ what }) => what), met: also.map(metShape), points: { ...counts, says: countsSay(counts) }, says: runSays(shown), untried: untriedOf(shown),
  }
}

const NOTE = 20_000
/** A file that cannot be read as a note, and one that somebody doubts, say so: agents are not told the first, and the second with the doubt. */
export function memoryOf(project: Id, { id, kind, title, body, status, scope, by, evidence, at, version, problem, dispute }: Note): Shapes["memory"] {
  return {
    id, project, kind, title: cut(line(title), 300), body: cut(body, NOTE), status: status === "current" && dispute ? "disputed" : status, scope: scope.map(where => cut(where, 500)), by: actorOf(by), evidence: evidence.map(where => cut(line(where), 500)), at, version,
    objection: problem !== null ? cut(line(problem), 1_000) : dispute ? cut(`${actorOf(dispute.by).name}: ${line(dispute.why)}`, 1_000) : null,
  }
}
/** One that another took the place of, or that somebody doubts, is told to nobody either. */
export const lessonOf = (project: Id, { id, title, body, example, times, costUsd, status, person, measured }: Lesson): Shapes["lesson"] => ({ id, project, title: cut(line(title), 300), body, reason: example ?? "", times, cost: sum([costUsd]), state: status === "draft" || status === "current" ? status : "retired", person, measured })

// ── Lists ────────────────────────────────────────────────────────────────────

/** One part of a list, after the thing whose id the last part ended with. Things that came or went in between change nothing about that. */
export function part<T>(items: readonly T[], input: { after?: string; limit?: number }, idOf: (item: T) => string | number): { items: T[]; next: string | null; mark: null } | null {
  let from = 0
  if (input.after !== undefined) {
    const id = Buffer.from(/^p_([\w-]+)$/.exec(input.after)?.[1] ?? "", "base64url").toString(), at = id ? items.findIndex(item => String(idOf(item)) === id) : -1
    if (at < 0) return null
    from = at + 1
  }
  const some = items.slice(from, from + (input.limit ?? 50))
  return { items: some, next: some.length && from + some.length < items.length ? `p_${Buffer.from(String(idOf(some.at(-1)!))).toString("base64url")}` : null, mark: null }
}
/** Words that somebody looks for, anywhere in these texts. */
export const has = (find: string | undefined, ...texts: string[]): boolean => find === undefined || find.toLowerCase().split(/\s+/).filter(Boolean).every(word => texts.some(text => text.toLowerCase().includes(word)))
