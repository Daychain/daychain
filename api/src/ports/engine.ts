// A project with an engine of this repository, over its private socket. The engine keeps the record; nothing of it is kept here except what grows
// at the end and never changes afterwards, so that a long list does not come over the socket again for every call.

import type { AgentMessage, Attempt, Base, CheckRun, Contract, EngineAction, EngineDecision, EngineEvent, EngineSnapshot, Evidence, Finding, Goal, Handoff, MemoryWrite, Patch, Question, Remark, Task, TaskSpec, ToolCall, Usage, ValidationRun } from "../../../engine/src/contract"
import type { Lesson as EngineLesson } from "../../../engine/src/loop/lessons"
import type { Along, EventType, Id, PortEvent, ProjectPort } from "../../contract"
import type { Port } from "../kit"
import type { Input, Name, Output } from "../../operations"
import { refuse } from "../refuse"
import { count, cut, line, quote, upper } from "../words"
import { createLooks, LOOKS, type Looks } from "./look"
import { type Counts, countsOf, shownIn } from "./proven"
import * as shape from "./shape"
import { openSocket, shared } from "./socket"
import * as story from "./story"
import type { Told } from "./story"

type GoalAnswer = { goal: Goal; proposed?: Pick<Contract, "version" | "digest" | "assertions"> | null; contracts: Contract[]; findings: Finding[]; validations: ValidationRun[] }
type TaskAnswer = { task: Task; attempts: Attempt[]; handoffs: Handoff[]; messages: AgentMessage[]; findings: Finding[]; patches: { tests: Patch | null; code: Patch | null }; evidence: { run: Id; revision: string; results: unknown[]; files: Evidence[] } | null }
/** Only what was given. */
const given = <T extends object>(fields: T): { [K in keyof T]?: NonNullable<T[K]> } => Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as never
const PART = 1_000, OVER: readonly Goal["state"][] = ["done", "done_with_exceptions", "canceled"]

/** What came to the engine together with its knowledge of programs. */
const LATER = ["goals.change", "goals.move", "goals.pause", "goals.resume", "goals.finish", "contracts.propose", "contracts.agree", "tasks.change", "tasks.split", "tasks.depend", "tasks.assign", "changes.send_back", "changes.undo", "work.take", "work.return"] as const satisfies readonly Name[]
/** What came after that. */
const LATEST = ["questions.correct", "questions.withdraw", "findings.settle", "checks.run", "breakers.reset", "limits.give", "memory.adopt", "memory.dispute", "memory.restore"] as const satisfies readonly Name[]
const READS = ["projects.get", "goals.list", "goals.get", "contracts.get", "contracts.list", "plans.get", "tasks.list", "tasks.get", "attempts.list", "attempts.get", "agents.list", "agents.get", "changes.list", "changes.get", "changes.diff", "findings.list", "proof.list", "proof.get", "proof.verify", "validations.list",
  "decisions.list", "messages.list", "lessons.list", "limits.get", "spending.export"] as const satisfies readonly Name[]
const ACTS = ["work.pause", "work.resume", "work.hand_over", "goals.create", "goals.cancel", "plans.approve", "plans.reject", "tasks.create", "tasks.move", "tasks.retry", "tasks.cancel", "changes.approve", "merges.approve", ...LATER, ...LATEST, "agents.message", "agents.stop", "questions.answer", "limits.set", "autonomy.set", "validations.run", "memory.write", "memory.retire", "lessons.propose", "lessons.adopt", "lessons.measure", "lessons.retire"] as const satisfies readonly Name[]
const CAN: readonly Name[] = [...READS, ...LOOKS, ...ACTS]

export function createEnginePort({ id: project, name, socket: path }: { id: string; name: string; socket: string }): Omit<Required<Port>, "rests"> & ProjectPort {
  const socket = openSocket(name, path)

  /** A row that only grows. `again`: ids that may have changed since. */
  function growing<T>(route: string, idOf: (row: T) => number, open: (row: T) => boolean = () => false): { all(): Promise<readonly T[]>; clear(): void } {
    let rows = new Map<number, T>(), last = 0
    const grow = shared(async () => {
      for (;;) {
        const again = [...rows.values()].filter(open).map(idOf), found = await socket.get<T[]>(`${route}?after=${last}&limit=${PART}${again.length ? `&again=${again.join(",")}` : ""}`), before = last
        for (const row of found) { rows.set(idOf(row), row); last = Math.max(last, idOf(row)) }
        if (found.length < PART || last === before) return [...rows.values()].sort((a, b) => idOf(a) - idOf(b))
      }
    })
    return { all: grow, clear() { rows = new Map(); last = 0 } }
  }
  const attempts = growing<Attempt>("/attempts", row => row.id, row => row.ended === null), messages = growing<AgentMessage>("/messages", row => row.id), decisions = growing<EngineDecision>("/decisions", row => row.id)
  let cursor = 0
  async function now(): Promise<EngineSnapshot> {
    const seen = await socket.snapshot()
    // Its record begins anew: it was put back from a copy, or it is another one at the same place.
    if (seen.cursor < cursor) for (const row of [attempts, messages, decisions]) row.clear()
    cursor = seen.cursor
    return seen
  }

  const none = (what: string): never => refuse("not-found", `There is no such ${what} in "${name}".`)
  const goalAt = async (id: Id, signal?: AbortSignal): Promise<GoalAnswer> => await socket.find<GoalAnswer>(`/goals/${encodeURIComponent(id)}`, signal) ?? none("goal")
  const taskAt = async (id: Id, signal?: AbortSignal): Promise<TaskAnswer> => await socket.find<TaskAnswer>(`/tasks/${encodeURIComponent(id)}`, signal) ?? none("task")
  const spentOn = (rows: readonly Attempt[], goal: Id): number => shape.sum(rows.filter(row => row.goal === goal).map(row => row.cost))
  const waits = (questions: readonly Question[], task: Id): boolean => questions.some(question => question.task === task && question.state === "open")
  const seats = (rows: readonly Attempt[]) => (attempt: number): Id => rows.find(row => row.id === attempt)?.seat ?? "agent"
  const paged = <T>(items: readonly T[], input: { after?: string; limit?: number }, idOf: (item: T) => string | number) => shape.part(items, input, idOf) ?? refuse("gone", "What that place pointed at is not in this list any more. Begin again without `after`.", { at: "after" })
  /** In the order in which the engine takes them. */
  const inOrder = (tasks: readonly Task[]): Task[] => [...tasks].sort((a, b) => a.position - b.position || Number(a.id.slice(1)) - Number(b.id.slice(1)))

  /** How the points of a goal stood when the product was tried last. Asked once for each state of a goal, because a picture of the engine does not have it. */
  const stood = new Map<Id, { of: string; counts: Promise<Counts | null> }>()
  function standing(goal: Goal): Promise<Counts | null> {
    if (!["validating", "done", "done_with_exceptions", "running", "paused"].includes(goal.state)) return Promise.resolve(null)
    const of = JSON.stringify([goal.state, goal.reason, goal.created]), kept = stood.get(goal.id)
    if (kept?.of === of) return kept.counts
    const counts = goalAt(goal.id).then(({ validations }) => (validations.length ? countsOf(shownIn(validations, validations.length - 1)) : null))
    stood.set(goal.id, { of, counts })
    return counts.catch(() => { if (stood.get(goal.id)?.counts === counts) stood.delete(goal.id); return null })
  }
  async function goals(): Promise<shape.Shapes["goal"][]> {
    const [seen, rows] = await Promise.all([now(), attempts.all()]), counts = new Map(await Promise.all(seen.goals.map(async goal => [goal.id, await standing(goal)] as const)))
    const row = seen.goals.filter(goal => !OVER.includes(goal.state)).sort((a, b) => a.position - b.position || Number(a.id.slice(1)) - Number(b.id.slice(1))).map(goal => goal.id)
    return seen.goals.map(goal => shape.goalOf(project, goal, seen.tasks, spentOn(rows, goal.id), seen.questions.filter(question => question.goal === goal.id || seen.tasks.some(task => task.id === question.task && task.goal === goal.id)).length, rows, {
      place: seen.can?.includes("programs") && row.includes(goal.id) ? row.indexOf(goal.id) + 1 : null, taken: seen.taken?.find(one => one.piece === goal.id) ?? null, proposed: seen.proposed?.find(one => one.goal === goal.id) ?? null, points: counts.get(goal.id) ?? null,
    }))
  }
  async function tasks(): Promise<shape.Shapes["task"][]> {
    const [seen, rows] = await Promise.all([now(), attempts.all()])
    return inOrder(seen.tasks).map(task => shape.taskOf(project, task, { all: seen.tasks, attempts: rows, waiting: waits(seen.questions, task.id), taken: seen.taken }))
  }
  const changeState = (task: Pick<Task, "status" | "stage" | "id">, questions: readonly Question[]): shape.Shapes["change"]["state"] => (task.status === "done" ? "merged" : task.status === "canceled" ? "withdrawn" : task.stage === "merge" && waits(questions, task.id) ? "waits-for-yes" : "in_review")
  /** The stages at which a change is there to look at. */
  const HAS_CHANGE = ["check", "review", "sign", "merge", "merged"]
  async function change(id: Id, signal?: AbortSignal): Promise<{ change: shape.Shapes["change"]; patches: shape.Patches }> {
    const [seen, found] = await Promise.all([now(), taskAt(id, signal)]), task = shape.taskOf(project, found.task, { all: seen.tasks, attempts: found.attempts, waiting: waits(seen.questions, id) }), patches = { code: found.patches.code?.text ?? "", tests: found.patches.tests?.text ?? "" }
    if (!found.patches.code && !found.patches.tests) return refuse("not-found", `${id} has no change yet.`)
    const judges = shape.judgesOf(found.attempts, found.messages, found.findings), made = found.attempts.findLast(attempt => (attempt.role === "coder" || attempt.role === "senior") && attempt.outcome !== "infra"), says = found.handoffs.find(handoff => handoff.attempt === made?.id)?.says
    return {
      patches, change: shape.changeOf(task, patches, {
        state: changeState(found.task, seen.questions), by: found.attempts.findLast(attempt => attempt.role === "coder" || attempt.role === "senior")?.seat ?? null, judges, commit: found.task.commit, files: [...shape.patchFiles(found.patches.tests, "tests"), ...shape.patchFiles(found.patches.code, "code")],
        // The engine runs it on exactly these lines before anybody judges them, so a change that came further has passed it.
        summary: says ? shape.lineOf(says) : null, check: found.task.spec.check && found.patches.code ? { name: found.task.spec.check, passed: ["review", "sign", "merge", "merged"].includes(found.task.stage) } : null,
      }),
    }
  }
  async function evidence(run: Id, id: Id, signal: AbortSignal): Promise<{ proof: Output<"proof.get">; answer: Response }> {
    const seen = await now()
    for (const goal of seen.goals) {
      const found = (await goalAt(goal.id, signal)).validations.find(each => each.id === run), file = found?.evidence.find(each => each.id === id)
      if (!found) continue
      const answer = file && await socket.raw(`/evidence/${encodeURIComponent(run)}/${encodeURIComponent(id)}`, signal)
      return answer ? { proof: shape.proofOf(project, run, file), answer } : none("file of proof")
    }
    return none("check run")
  }
  async function usage(): Promise<readonly Usage[]> {
    // One attempt can have more than one line, so the place after which it goes on is the attempt, and the last one of a part comes again.
    const rows = new Map<string, Usage>()
    for (let after = 0; ;) {
      const found = await socket.get<Usage[]>(`/usage?after=${after}&limit=${PART}`)
      for (const row of found) rows.set(`${row.attempt}/${row.at}/${row.model}/${row.provider}/${row.billing}`, row)
      const last = found.at(-1)?.attempt ?? after
      if (found.length < PART || last - 1 <= after) return [...rows.values()].sort((a, b) => a.at - b.at || a.attempt - b.attempt)
      after = last - 1
    }
  }

  const reads: { [N in (typeof READS)[number]]: (input: Input<N>, signal: AbortSignal) => Promise<Output<N>> } & Looks = {
    ...createLooks({ project, name, socket, now }),
    async "projects.get"() {
      const seen = await now(), at = Date.now(), tasks = Object.fromEntries((["todo", "in_progress", "in_review", "done", "canceled"] as const).map(status => [status, seen.tasks.filter(task => task.status === status).length])) as Output<"projects.get">["counts"]
      const open = seen.goals.filter(goal => !OVER.includes(goal.state)), reason = line(seen.reason) || (seen.working ? `${upper(count(seen.working, "step runs", "steps run"))}.` : open.length ? `${upper(count(open.length, "goal is", "goals are"))} open, and nothing runs at the moment.` : "There is nothing to do. Give it a goal.")
      return { id: project, name, state: seen.goals.length || seen.state !== "running" ? seen.state : "new", reason, holds: seen.holds.map(hold => shape.holdOf(hold, at)), counts: tasks, waiting: seen.questions.length, working: seen.working, spend: { today: seen.spend.today, limit: seen.spend.cap, total: seen.spend.total }, branch: seen.branch ?? "", can: [...CAN], updated: at }
    },
    async "goals.list"(input) { return paged((await goals()).filter(goal => (!input.state?.length || input.state.includes(goal.state)) && shape.has(input.find, goal.id, goal.title, goal.text)).reverse(), input, goal => goal.id) },
    async "goals.get"({ goal: id }, signal) {
      const [found, all, mine, seen, rows] = await Promise.all([goalAt(id, signal), goals(), tasks(), now(), attempts.all()]), goal = all.find(each => each.id === id) ?? none("goal"), contract = found.contracts.at(-1)
      return {
        words: "", mark: "", goal, contract: contract ? shape.contractOf(contract) : null, tasks: mine.filter(task => task.goal === id), questions: seen.questions.filter(question => question.goal === id || mine.some(task => task.id === question.task && task.goal === id)).map(question => shape.questionOf(project, question)),
        findings: found.findings.filter(finding => finding.state === "open").map(finding => shape.findingOf(project, finding, seats(rows)(finding.by))), validation: found.validations.length ? shape.validationOf(project, id, found.validations, found.validations.length - 1, contract?.assertions) : null,
      }
    },
    async "contracts.get"({ goal, version }, signal) { const found = await agreed(goal, version, signal); return found ?? refuse("not-found", version === undefined ? `Nothing is agreed for ${goal} yet. A planner writes it down first.` : `There is no version ${version}.`) },
    async "contracts.list"(input, signal) { const { contracts, proposed } = await goalAt(input.goal, signal); return paged([...contracts.map(shape.contractOf), ...(proposed ? [shape.proposalOf(input.goal, proposed)] : [])].reverse(), input, contract => contract.version) },
    async "plans.get"({ goal: id }, signal) {
      const [found, seen] = await Promise.all([goalAt(id, signal), now()]), planned = (found.goal as Goal & { planned?: number | null }).planned ?? null, mine = inOrder(seen.tasks.filter(task => task.goal === id && (task.status !== "canceled" || planned !== null))).map(task => ({ task: task.id, spec: shape.specOf(task.spec) }))
      const state = planned !== null ? "approved" : found.goal.state === "planned" ? "waits-for-yes" : found.goal.reason.startsWith("The plan was sent back") ? "rejected" : "none"
      return { goal: id, state, tasks: mine, seen: mine.length || state === "waits-for-yes" ? shape.seenOf(id, { code: JSON.stringify(mine), tests: found.contracts.at(-1)?.digest ?? "" }) : null }
    },
    async "tasks.list"(input) { return paged((await tasks()).filter(task => (input.goal === undefined || task.goal === input.goal) && (!input.status?.length || input.status.includes(task.status)) && (input.waiting === undefined || task.waiting === input.waiting) && shape.has(input.find, task.id, task.title, task.reason)), input, task => task.id) },
    async "tasks.get"({ task: id }, signal) {
      const [found, all, rows, made] = await Promise.all([taskAt(id, signal), tasks(), attempts.all(), change(id, signal).then(it => it.change, () => null)])
      return {
        words: "", mark: "", task: all.find(each => each.id === id) ?? none("task"), spec: shape.specOf(found.task.spec), attempts: found.attempts.map(attempt => shape.attemptOf(project, attempt)).reverse(), handoffs: found.handoffs.map(shape.handoffOf).reverse(),
        messages: found.messages.map(message => shape.messageOf(project, message)), findings: found.findings.map(finding => shape.findingOf(project, finding, seats(rows)(finding.by))), change: made,
      }
    },
    async "attempts.list"(input) { return paged((await attempts.all()).filter(row => (input.task === undefined || row.task === input.task) && (input.agent === undefined || row.seat === input.agent)).map(row => shape.attemptOf(project, row)).filter(row => input.outcome === undefined || row.outcome === input.outcome).reverse(), input, row => row.id) },
    async "attempts.get"({ attempt: id }, signal) {
      const found = await socket.find<{ attempt: Attempt; handoff: Handoff | null; tools: ToolCall[] }>(`/attempts/${id}`, signal) ?? none("attempt")
      return { attempt: shape.attemptOf(project, found.attempt), handoff: found.handoff ? shape.handoffOf(found.handoff) : null, tools: found.tools.map(({ tool, ok, denied, ms, note }) => ({ tool, ok, denied, ms: Math.round(ms), note })) }
    },
    async "agents.list"(input) { await now(); return paged(shape.agentsOf(project, await attempts.all()).filter(agent => input.state === undefined || agent.state === input.state), input, agent => agent.id) },
    async "agents.get"({ agent: id }) {
      const rows = await attempts.all(), agent = shape.agentsOf(project, rows).find(each => each.id === id) ?? none("agent")
      return { agent, attempts: paged(rows.filter(row => row.seat === id).map(row => shape.attemptOf(project, row)).reverse(), { limit: 20 }, row => row.id) }
    },
    async "changes.list"(input, signal) {
      const seen = await now(), wanted = inOrder(seen.tasks).filter(task => HAS_CHANGE.includes(task.stage)).filter(task => !input.state?.length || input.state.includes(changeState(task, seen.questions))).sort((a, b) => b.updated - a.updated)
      const some = paged(wanted, input, task => task.id), items: Output<"changes.list">["items"] = []
      for (const task of some.items) { const found = await change(task.id, signal).catch(error => { if ((error as { code?: string }).code === "not-found") return null; throw error }); if (found) items.push(found.change) }
      return { ...some, items }
    },
    async "changes.get"({ change: id }, signal) { return (await change(id, signal)).change },
    async "changes.diff"({ change: id, part = "code", file, after }, signal) {
      const found = await change(id, signal), diff = shape.diffOf(id, found.patches, { part, file, after }, found.change.files)
      return diff === "changed" ? refuse("gone", "The change has other lines by now. Read it from the beginning.", { at: "after" }) : diff
    },
    async "findings.list"(input, signal) {
      const [seen, rows] = await Promise.all([now(), attempts.all()]), wanted = input.goal ?? (input.task === undefined ? undefined : seen.tasks.find(task => task.id === input.task)?.goal ?? none("task"))
      const found = (await Promise.all((wanted === undefined ? seen.goals.map(goal => goal.id) : [wanted]).map(id => goalAt(id, signal)))).flatMap(goal => goal.findings)
      return paged(found.filter(finding => (input.task === undefined || finding.task === input.task) && (input.state === undefined || finding.state === input.state)).map(finding => shape.findingOf(project, finding, seats(rows)(finding.by))).reverse(), input, finding => finding.id)
    },
    async "proof.list"(input, signal) {
      const seen = await now(), task = input.task === undefined ? null : seen.tasks.find(each => each.id === input.task) ?? none("task"), of = input.goal ?? task?.goal
      const runs = (await Promise.all((of === undefined ? seen.goals.map(goal => goal.id) : [of]).map(id => goalAt(id, signal)))).flatMap(goal => goal.validations).sort((a, b) => b.startedAt - a.startedAt)
      return paged(runs.filter(run => input.run === undefined || run.id === input.run).flatMap(run => run.evidence.filter(file => !task || (file.assertion !== null && task.spec.fulfils.includes(file.assertion))).map(file => shape.proofOf(project, run.id, file))), input, file => `${file.run}/${file.id}`)
    },
    async "proof.get"({ run, proof }, signal) { const found = await evidence(run, proof, signal); await found.answer.body?.cancel(); return found.proof },
    async "proof.verify"({ run, proof }, signal) {
      const found = await evidence(run, proof, signal), hash = new Bun.CryptoHasher("sha256")
      if (found.answer.body) for await (const chunk of found.answer.body as unknown as AsyncIterable<Uint8Array>) hash.update(chunk)
      const is = hash.digest("hex")
      return { same: is === found.proof.sha256, recorded: found.proof.sha256, now: is }
    },
    async "validations.list"(input, signal) { const { validations, contracts } = await goalAt(input.goal, signal); return paged(validations.map((_, at) => shape.validationOf(project, input.goal, validations, at, contracts.at(-1)?.assertions)).reverse(), input, run => run.id) },
    async "decisions.list"(input) { return paged((await decisions.all()).filter(row => (input.since === undefined || row.at >= input.since) && (input.task === undefined || row.task === input.task) && (input.class === undefined || row.class === input.class)).map(row => shape.decisionOf(project, row)).filter(row => input.routine || !row.routine).reverse(), input, row => row.id) },
    async "messages.list"(input) {
      const CHANNELS: Record<string, readonly string[]> = { reviews: ["finding", "objection"], decisions: ["decision"], blockers: ["question"] }
      if (input.channel !== undefined && input.channel !== "all" && !CHANNELS[input.channel]) refuse("not-found", `There is no channel ${quote(input.channel, 40)}. There are: all, reviews, decisions, blockers.`, { at: "channel" })
      return paged((await messages.all()).map(row => shape.messageOf(project, row)).filter(row => (input.thread === undefined || row.thread === input.thread) && (input.from === undefined || row.from.id === input.from || row.from.name === input.from) && (input.channel === undefined || input.channel === "all" || CHANNELS[input.channel]!.includes(row.kind)) && shape.has(input.find, row.body)).reverse(), input, row => row.id)
    },
    async "limits.get"() {
      const [seen, all] = await Promise.all([now(), goals()]), { unpriced } = seen.spend
      return { lines: [
        { of: "day", who: null, usd: seen.spend.cap, used: seen.spend.today }, ...all.filter(goal => !["done", "done_with_exceptions", "canceled"].includes(goal.state)).map(goal => ({ of: "goal", who: `${goal.id} ${goal.title}`, usd: goal.budget, used: goal.spent })),
        ...(seen.spend.people ?? []).map(({ person, usd, used }) => ({ of: "person a day", who: shape.actorOf(person).name, usd, used })),
        ...(unpriced.cap !== null || unpriced.minutes ? [{ of: "minutes of models without a known price", who: unpriced.cap === null ? null : `at most ${unpriced.cap} minutes a day`, usd: null, used: unpriced.minutes }] : []),
      ] }
    },
    async "lessons.list"(input) { return paged((await socket.get<EngineLesson[]>("/lessons")).map(lesson => shape.lessonOf(project, lesson)).filter(lesson => input.state === undefined || lesson.state === input.state), input, lesson => lesson.id) },
    async "spending.export"() { return { rows: (await usage()).length, form: "csv" as const } },
  }

  /** The one that counts, or one by its number. The highest can be one that was proposed and that nobody agreed to yet. */
  async function agreed(goal: Id, version: number | undefined, signal: AbortSignal): Promise<shape.Shapes["contract"] | null> {
    const { contracts, proposed } = await goalAt(goal, signal), found = version === undefined ? contracts.at(-1) : contracts.find(each => each.version === version)
    return found ? shape.contractOf(found) : version !== undefined && proposed?.version === version ? shape.proposalOf(goal, proposed) : null
  }

  /** From an operation to the engine's own command. */
  function actionOf(call: Name, input: Record<string, unknown>): EngineAction {
    const note = String(input.note ?? ""), goal = String(input.goal ?? ""), task = String(input.task ?? input.change ?? "")
    switch (call) {
      case "work.pause": return { kind: "pause" }
      case "work.resume": return { kind: "resume", ...(input.lifts ? { lifts: input.lifts as never } : {}) }
      case "goals.create": return { kind: "goal.create", title: String(input.title), body: String(input.text ?? ""), budgetUsd: (input.budgetUsd as number | undefined) ?? null, origin: null, base: (input.base as Base | undefined) ?? null }
      case "goals.change": return { kind: "goal.change", goal, ...given({ title: input.title as string | undefined, body: input.text as string | undefined, budgetUsd: input.budgetUsd as number | undefined }) }
      case "goals.move": return { kind: "goal.move", goal, position: Number(input.position) }
      case "goals.pause": return { kind: "goal.pause", goal, note }
      case "goals.resume": return { kind: "goal.resume", goal }
      case "goals.finish": return { kind: "goal.finish", goal, note }
      case "contracts.propose": return { kind: "contract.propose", goal, assertions: (input.assertions as shape.Shapes["contract"]["assertions"]).map(shape.assertionTo), note }
      case "contracts.agree": return { kind: "contract.agree", goal, digest: String(input.seen) }
      case "goals.cancel": return { kind: "goal.cancel", goal, note }
      case "plans.approve": return { kind: "plan.approve", goal, note }
      case "plans.reject": return { kind: "plan.reject", goal, note }
      case "tasks.create": return { kind: "task.create", goal, spec: input.spec as TaskSpec }
      case "tasks.change": return { kind: "task.change", task, spec: input.spec as TaskSpec }
      case "tasks.split": return { kind: "task.split", task, into: input.into as TaskSpec[] }
      case "tasks.depend": return { kind: "task.depend", task, on: input.on as Id[] }
      case "tasks.assign": return { kind: "task.assign", task, pick: input.pick ? shape.pickTo(input.pick as NonNullable<Input<"tasks.assign">["pick"]>) : null }
      case "tasks.move": return { kind: "task.move", task, position: Number(input.position) }
      case "tasks.retry": return { kind: "task.retry", task, note }
      case "tasks.cancel": return { kind: "task.cancel", task, note }
      case "changes.approve": return { kind: "change.approve", task, note }
      case "merges.approve": return { kind: "merge.approve", task, note }
      case "changes.send_back": return { kind: "change.refuse", task, note: String(input.text ?? ""), remarks: (input.notes as Remark[] | undefined) ?? [], ...given({ digest: input.digest as string | undefined }) }
      case "changes.undo": return { kind: "change.undo", task, note }
      case "work.take": return { kind: "work.take", piece: String(input.piece), until: Number(input.until), note }
      case "work.return": return { kind: "work.return", piece: String(input.piece), base: (input.base as Base | undefined) ?? null, note: String(input.text ?? "") }
      case "agents.message": return { kind: "agent.message", attempt: Number(input.attempt), text: String(input.text) }
      case "agents.stop": return { kind: "agent.stop", attempt: Number(input.attempt), note }
      case "questions.answer": return { kind: "question.answer", question: String(input.question), option: (input.option as string | undefined) ?? null, text: String(input.text ?? "") }
      case "questions.correct": return { kind: "question.correct", question: String(input.question), option: (input.option as string | undefined) ?? null, text: String(input.text ?? "") }
      case "questions.withdraw": return { kind: "question.withdraw", question: String(input.question), note }
      case "findings.settle": return { kind: "finding.settle", finding: String(input.finding), state: input.as as "fixed", note }
      case "checks.run": return { kind: "check.run", name: String(input.check), task: task || null }
      case "breakers.reset": return { kind: "breaker.reset", name: String(input.name) }
      case "limits.give": return { kind: "budget.person", person: shape.asOf(String(input.person), null) as `person:${string}`, dayUsd: input.dayUsd as number | null }
      case "limits.set": return { kind: "cap.set", dayUsd: Number(input.dayUsd) }
      case "autonomy.set": return { kind: "autonomy.set", checkpoint: input.step as "plan", mode: input.mode as "ask" }
      case "validations.run": return { kind: "validation.run", goal }
      case "memory.write": return { kind: "memory.write", doc: { kind: input.kind as MemoryWrite["kind"], title: String(input.title), body: String(input.body), scope: (input.scope as string[] | undefined) ?? [], evidence: (input.evidence as string[] | undefined) ?? [], supersedes: (input.replaces as string | undefined) ?? null } }
      case "memory.adopt": return { kind: "memory.adopt", id: String(input.memory) }
      case "memory.dispute": return { kind: "memory.dispute", id: String(input.memory), why: String(input.why) }
      case "memory.restore": return { kind: "memory.restore", id: String(input.memory), version: (input.version as string | null | undefined) ?? null }
      case "lessons.propose": return { kind: "lesson.propose" }
      case "lessons.measure": return { kind: "lesson.measure" }
      case "lessons.adopt": return { kind: "lesson.adopt", id: String(input.lesson) }
      case "memory.retire": case "lessons.retire": return { kind: "memory.retire", id: String(input.memory ?? input.lesson), note: note || "A person or a program took it out of use, without a reason." }
      default: return refuse("not-built", `The engine of "${name}" cannot do ${call}.`)
    }
  }

  /** In the engine's own words where the service has others, and the whole of what is asked for where the call names only what changes. */
  async function forEngine(call: Name, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const task = String(input.task ?? input.change ?? ""), specs = (all: unknown): TaskSpec[] => (all as Partial<shape.Shapes["spec"]>[]).map(spec => shape.specTo(spec, null))
    if (call === "tasks.move") return { ...input, position: await placeOf(task, Number(input.position)) }
    if (call === "tasks.create") return { ...input, spec: specs([input.spec])[0] }
    if (call === "tasks.change") return { ...input, spec: shape.specTo(input.spec as Partial<shape.Shapes["spec"]>, (await taskAt(task)).task.spec) }
    if (call === "tasks.split") { const { spec } = (await taskAt(task)).task; return { ...input, into: specs(input.into).map(part => ({ ...part, check: part.check || spec.check })) } }
    // Exactly the lines that were looked at. The engine compares once more in the moment in which it takes them back.
    if (call === "changes.send_back") { const { patches } = await taskAt(task), code = patches.code; if (code && shape.seenOf(task, { code: code.text, tests: patches.tests?.text ?? "" }) !== input.seen) refuse("changed", "The change has other lines than those you saw.", { at: "seen" }); return { ...input, ...given({ digest: code?.digest }) } }
    return input
  }
  /** It knows programs, does a call with a name only once, and can say what would come of something. An engine does not unlearn that. */
  const grown = new Set<string>()
  const knows = async (what: NonNullable<EngineSnapshot["can"]>[number] = "programs"): Promise<boolean> => { if (!grown.has(what)) for (const can of (await now()).can ?? []) grown.add(can); return grown.has(what) }
  async function send(call: Name, input: Record<string, unknown>, as: string, along: Along = {}) {
    const newer = await knows()
    if ((!newer && (as.startsWith("program:") || along.try || (LATER as readonly Name[]).includes(call))) || ((LATEST as readonly Name[]).includes(call) && !await knows("settle"))) refuse("not-built", `The engine of "${name}" is older than this service and cannot do that yet. It can when it was updated and started again.`)
    return socket.act(actionOf(call, await forEngine(call, input)), as, newer ? along : {})
  }

  /** A place in the list of what is still to do, as the number between two others by which the engine sorts. */
  async function placeOf(id: Id, place: number): Promise<number> {
    const open = inOrder((await now()).tasks).filter(task => task.id !== id && task.status !== "done" && task.status !== "canceled"), before = open[Math.min(place, open.length) - 1], next = open[place]
    return before && next ? (before.position + next.position) / 2 : next ? next.position - 1 : before ? before.position + 1 : 0
  }

  // ── What happens ───────────────────────────────────────────────────────────

  /** The number after which everything is newer than this moment. For a project that was known before its engine was. */
  async function before(since: number, last: number): Promise<number> {
    for (let at = 0; at < last;) {
      const some = await socket.get<EngineEvent[]>(`/events?after=${at}&limit=${PART}`), first = some.find(event => event.at > since)
      if (first) return first.id - 1
      if (!some.length) break
      at = some.at(-1)!.id
    }
    return last
  }
  /** What is over is told as such once. After that it is a change like others. */
  const told = new Set<Id>()
  async function eventOf(event: EngineEvent): Promise<Omit<PortEvent, "at">> {
    const { ref, text, type } = event, after = (words: string): string => cut(line(text.slice(words.length)), 300), is = (type: EventType, says: string | Told, data?: unknown, id: Id | null = ref) => ({ type, id, ...(typeof says === "string" ? { says } : says), ...(data === undefined ? {} : { data }) })
    const once = (id: Id): boolean => { if (told.has(id)) return false; told.add(id); return true }
    switch (type) {
      case "goal": {
        const goal = (await goals()).find(each => each.id === ref), data = goal && { ...goal, text: cut(goal.text, 500) }, on = story.named(ref, goal?.title), called = goal ? `${on},` : ref
        if (text.startsWith("New goal: ")) return is("goal.created", `New goal ${ref}: ${quote(text.slice(10))}`, data)
        if (goal?.state === "canceled" && story.isLast(text) && once(ref)) return is("goal.canceled", `Goal ${called} was cancelled.`, data)
        if ((goal?.state === "done" || goal?.state === "done_with_exceptions") && story.isLast(text) && once(ref)) return is("goal.done", goal.state === "done" ? `Goal ${called} is done.` : `Goal ${called} is done, except for what is not proven.`, data)
        if (goal && !["canceled", "done", "done_with_exceptions"].includes(goal.state)) told.delete(ref)
        return is("goal.changed", story.goalStory(on, text, goal?.state === "paused"), data)
      }
      case "task": {
        const task = (await tasks()).find(each => each.id === ref), on = story.named(ref, task?.title)
        if (text.startsWith("New task: ")) return is("task.changed", `New task ${ref}: ${quote(text.slice(10))}`, task)
        if (task?.status === "done" && story.isLast(text) && once(ref)) return is("task.merged", task ? `${on}, is done and in the project.` : `${on} is done and in the project.`, task)
        return is("task.changed", story.taskStory(on, text), task)
      }
      case "attempt": {
        const row = (await attempts.all()).find(each => each.id === Number(ref)), who = row ? shape.agentActor(row.seat).name : `Attempt ${ref}`, data = row && { ...shape.attemptOf(project, row), detail: cut(row.detail, 500) }
        const { goals: allGoals, tasks: allTasks } = await now(), goal = row && allGoals.find(({ id }) => id === row.goal), on = !row ? "its work" : row.task ? story.named(row.task, allTasks.find(({ id }) => id === row.task)?.spec.title) : story.named(row.goal, goal?.title)
        if (text.startsWith("Handoff: ")) return is("agent.changed", { says: `${who} left word on ${on}: ${quote(after("Handoff: "), 300)}`, small: true }, data)
        if (row && text.startsWith(`${row.seat} started on `)) return is("attempt.started", `${who} ${story.workOf(row.role, { on, whole: row.task === null, ...(goal ? story.planOf(goal) : {}) })[0]}.`, data)
        return is("attempt.ended", story.attemptEnd(who, on, text), data)
      }
      case "message": { const row = (await messages.all()).find(each => each.id === Number(ref)), data = row && shape.messageOf(project, row), says = data ? `${upper(data.from.name)} wrote in ${data.thread}: ${quote(data.body, 300)}` : `Somebody wrote: ${quote(text, 300)}`; return is("message.posted", data?.from.kind === "person" && !data.body.startsWith("The answer to ") ? says : { says, small: true }, data && { ...data, body: cut(data.body, 2_000) }, `m_${ref}`) }
      case "decision": { const row = (await decisions.all()).find(each => each.id === Number(ref)), by = row && shape.actorOf(row.by); return is("decision.made", story.decisionStory(by ? quote(by.name, 80) : "somebody", by ? by.kind === "agent" || by.kind === "service" : false, text), row && { ...shape.decisionOf(project, row), why: cut(row.why, 1_000) }, `d_${ref}`) }
      case "question": {
        // The engine puts the words of the person behind the answer that they chose, as a sentence of their own.
        if (text.startsWith("Answered: ")) return is("question.answered", `${ref} is answered: ${quote(after("Answered: ").replace(/^([A-Z][^.]{1,60})\. (?=\S)/, "$1: "), 300)}`)
        if (text.startsWith("Answered anew: ")) return is("question.answered", `${ref} has another answer now: ${quote(after("Answered anew: ").replace(/^([A-Z][^.]{1,60})\. (?=\S)/, "$1: "), 300)}`)
        if (text === "No longer needed") return is("question.answered", `Nobody needs an answer to ${ref} any more.`)
        const open = (await now()).questions.find(question => question.id === ref)
        return is("question.asked", `A question waits for an answer, ${ref}: ${quote(text, 500)}`, open && shape.questionOf(project, open))
      }
      case "finding": return is("finding.reported", story.findingStory(text))
      case "validation": return is("validation.ended", story.validationStory(text))
      // The service tells these itself, with its own ids, because only it knows who may read the room. Here only the place in the record moves on.
      case "turn": case "exchange": return { type: "log", id: null, says: "" }
      default: return is(/^(Paused|Stopped)/.test(text) ? "work.held" : /^Resumed|Work continues\.$/.test(text) ? "work.resumed" : "log", `The engine of ${quote(name, 80)} says: ${quote(text, 500)}`, undefined, null)
    }
  }

  return {
    id: project, kind: "engine", usage, can: call => CAN.includes(call),
    read: (call, input, signal) => { const read = Object.hasOwn(reads, call) ? reads[call as "projects.get"] : undefined; return read ? read(input as never, signal) as never : refuse("not-built", `The engine of "${name}" cannot do ${call}.`) },
    once: () => knows(),
    checked: (run, signal) => socket.find<CheckRun>(`/checks/${encodeURIComponent(run)}`, signal),
    async act(call, input, as, along) {
      const answer = await send(call, input, as, along), says = line(answer.note)
      return { ok: answer.ok && !answer.needsPerson, says, id: answer.id, ...given({ ids: answer.ids }), ...(!answer.ok && /\bis already (answered|withdrawn|done|canceled)\b|\b(by|with) the first answer\b|\bwas carried out at once\b/.test(says) ? { settled: true } : {}) }
    },
    // The sign-in of a person is no more than what a program has. What such a program would need them for is what they show themselves to be there for.
    async person(call, input, as) {
      if (!await knows()) return `The engine of "${name}" is older than this service, so nobody can say who may do this.`
      const answer = await send(call, input, as.startsWith("person:") ? `program:sign-in.for.${as.slice(7)}` : as, { try: true })
      return answer.needsPerson ? line(answer.note) : null
    },
    async file(run, id, signal) { const found = await evidence(run, id, signal); return { proof: found.proof, body: found.answer.body ?? new Blob([]).stream() } },
    async *events(after, signal) {
      const seen = await now(), since = after?.startsWith("@") ? Number(after.slice(1)) : null, known = after !== null && since === null && Number(after) <= seen.cursor, from = known ? Number(after) : since === null ? seen.cursor : await before(since, seen.cursor)
      // Never seen before, or another record: it begins with what comes now, and whoever wants the past reads the lists.
      if (!known) yield { at: String(from), type: "log", id: null, says: "" }
      const missed = new Set<Id>()
      for (let at = from; at < seen.cursor;) { const some = await socket.get<EngineEvent[]>(`/events?after=${at}&limit=${PART}`); if (!some.length) break; for (const event of some) missed.add(event.ref); at = some.at(-1)!.id }
      told.clear()
      for (const { id, state } of seen.goals) if (["done", "done_with_exceptions", "canceled"].includes(state) && !missed.has(id)) told.add(id)
      for (const { id, status } of seen.tasks) if (status === "done" && !missed.has(id)) told.add(id)
      for await (const event of socket.follow(from, signal)) yield { at: String(event.id), ...await eventOf(event) }
    },
  }
}
