// An engine of Daychain, in the shapes that sync, the routes of today and the Orchestrator's chat read. The calls of api/ have a port of their own
// that shows more. Both read the same socket, and nothing is written twice.

import type { Attempt, EngineEvent, EngineSnapshot, Goal, Role, Task } from "../../../engine/src/contract"
import type { EngineAdapter, EngineAttempt, EngineTask, EngineTaskState } from "../adapters/adapter"
import type { AttemptOutcome, Millis, Spend } from "../protocol"
import { EngineSaidNo, type EngineSocket } from "./socket"

const KIND: Record<Role, string> = { planner: "spec", tester: "tests", coder: "code", senior: "code", reviewer: "review", signer: "sign", user_tester: "review", rescuer: "rescue", explorer: "solve", orchestrator: "direct" }
/** Seats have names in the words of server/src/team.ts. */
const SEAT: Record<Role, string> = { planner: "architect", tester: "worker", coder: "worker", senior: "senior", reviewer: "reviewer", signer: "lead", user_tester: "designer", rescuer: "lead", explorer: "architect", orchestrator: "director" }
const OUTCOME: Record<Attempt["outcome"], AttemptOutcome> = { running: "running", accepted: "accepted", refused: "rejected", infra: "infra", stopped: "infra" }

export type AdapterOptions = {
  socket: EngineSocket
  /** Names this record. It stays the same for as long as the numbers in it go on. */
  epoch: () => string
  repo: () => string
  branch: () => string
  /** What it does and why, when it does not answer. stopped: it is not meant to run now. resting: no process of it runs, so nobody works. */
  silent: () => { state: "stopped" | "unreachable"; reason: string; resting?: boolean }
  /** What whoever watches this engine heard last, while it is known to run. It counts when the engine takes too long for an answer. */
  heard?: () => EngineSnapshot | null
  now?: () => Millis
  /** Where the engine counts its days. Left out: as this computer does. */
  zone?: () => string
}

export function engineAdapter({ socket, epoch, repo, branch, silent, heard, zone, now = Date.now }: AdapterOptions): EngineAdapter {
  let last: EngineSnapshot | null = null
  /** Whether it answered just now. One that is off has nothing new, and that is not a fault to report every other second. */
  let there = false
  const dayOf = (at: Millis): string => new Date(at).toLocaleDateString("sv-SE", zone ? { timeZone: zone() } : {})
  /** What each attempt cost. Read once, and again while it runs. */
  const seen = new Map<number, Pick<Attempt, "id" | "task" | "role" | "pick" | "outcome" | "started" | "cost"> & { tokens: number }>()

  async function attempts(): Promise<typeof seen> {
    for (let after = Math.max(0, ...seen.keys()), again = [...seen.values()].filter(row => row.outcome === "running").map(row => row.id); ; again = []) {
      const rows = await socket.get<Attempt[]>(`/attempts?after=${after}&again=${again.join(",")}&limit=500`)
      for (const row of rows) seen.set(row.id, { id: row.id, task: row.task, role: row.role, pick: row.pick, outcome: row.outcome, started: row.started, cost: row.cost, tokens: tokensOf(row) })
      const fresh = rows.filter(row => row.id > after)
      if (fresh.length < 500) return seen
      after = Math.max(...fresh.map(row => row.id))
    }
  }

  return {
    kind: "daychain",
    async snapshot() {
      const answer = await socket.look(), found = answer ?? heard?.() ?? null, snapshot = found ?? last
      there = answer !== null
      // Before the first answer there is nothing to show, and that is no fault of the record.
      if (!snapshot) return { at: now(), epoch: epoch(), ...silent(), repo: repo(), branch: branch(), spend: { today: 0, cap: null, total: 0 }, direction: { text: "", at: 0, asked: false, running: false }, tasks: [], questions: [], held: null }
      last = snapshot
      if (answer) await attempts().catch(() => {})
      const spent = byTask([...seen.values()]), done = new Set(snapshot.tasks.filter(task => task.status === "done").map(task => task.id))
      const asked = new Set(snapshot.questions.filter(question => question.state === "open").map(question => question.task))
      return {
        at: now(), epoch: epoch(), repo: repo(), branch: branch(), ...(found ? { state: snapshot.state, reason: snapshot.reason || work(snapshot) } : silent()),
        spend: { today: snapshot.spend.today, cap: snapshot.spend.cap, total: snapshot.spend.total },
        direction: { text: goals(snapshot.goals), at: Math.max(0, ...snapshot.goals.map(goal => goal.created)), asked: false, running: snapshot.goals.some(goal => goal.state === "draft" || goal.state === "contract") },
        tasks: snapshot.tasks.map(task => taskOf(task, done, asked.has(task.id), spent.get(task.id))),
        questions: snapshot.questions.filter(question => question.state === "open").map(({ id, task, class: kind, question, advice, options, card, at }) => ({
          id, task, class: kind, question, background: advice, options: options.map(({ label, leadsTo }) => ({ answer: label, result: leadsTo })), for: "owner" as const, asked: String(at), ...(card ? { card } : {}),
        })),
        held: null,
      }
    },
    async attempts(after, also, limit) {
      if (!there) return []
      const rows = await socket.get<Attempt[]>(`/attempts?after=${after}&again=${also.join(",")}&limit=${limit}`)
      return rows.sort((a, b) => a.id - b.id).map((row): EngineAttempt => ({
        id: row.id, task: row.task ?? row.goal, kind: KIND[row.role] ?? "code", role: SEAT[row.role] ?? "worker", model: modelOf(row.pick), harness: row.pick.provider ? `${row.pick.harness}, ${row.pick.provider}` : row.pick.harness,
        started: row.started, ended: row.ended, outcome: OUTCOME[row.outcome] ?? "infra", reason: row.reason ?? "", detail: row.detail, cost: row.cost, tokens: tokensOf(row),
      }))
    },
    async events(after, limit) {
      if (!there) return []
      const rows = await socket.get<EngineEvent[]>(`/events?after=${after}&limit=${limit}`)
      return rows.map(({ id, at, ref, text }) => ({ id, at, task: /^[TG]\d+$/.test(ref) ? ref : null, text }))
    },
    async patch(task) {
      if (!/^T\d{1,15}$/.test(task)) return { patch: "", tests: "" }
      const found = await socket.get<{ patches?: { code?: { text?: string } | null; tests?: { text?: string } | null } }>(`/tasks/${task}`).catch((error: unknown) => { if (error instanceof EngineSaidNo && error.status === 404) return {}; throw error })
      return { patch: ("patches" in found && found.patches?.code?.text) || "", tests: ("patches" in found && found.patches?.tests?.text) || "" }
    },
    async spend() {
      const rows = [...(await attempts()).values()], days = new Map<string, { day: string; cost: number; merged: number }>()
      for (let at = now() - 13 * DAY; at <= now(); at += DAY) days.set(dayOf(at), { day: dayOf(at), cost: 0, merged: 0 })
      for (const row of rows) { const day = days.get(dayOf(row.started)); if (day) day.cost += row.cost }
      for (const task of last?.tasks ?? []) { const day = days.get(dayOf(task.updated)); if (day && task.status === "done") day.merged++ }
      const roles = new Map<string, Spend["roles"][number]>()
      for (const row of rows) {
        const role = SEAT[row.role] ?? "worker", model = modelOf(row.pick), sum = roles.get(`${role} ${model}`) ?? { role, model, cost: 0, tokens: 0, attempts: 0, accepted: 0 }
        roles.set(`${role} ${model}`, { ...sum, cost: sum.cost + row.cost, tokens: sum.tokens + row.tokens, attempts: sum.attempts + 1, accepted: sum.accepted + Number(row.outcome === "accepted") })
      }
      const { today = 0, cap = null, total = 0 } = last?.spend ?? {}
      return { today, cap, total, days: [...days.values()], roles: [...roles.values()].sort((a, b) => b.cost - a.cost), wasted: rows.filter(row => ["refused", "infra", "stopped"].includes(row.outcome)).reduce((sum, row) => sum + row.cost, 0) }
    },
    async act(action, actor) {
      try {
        if (action.kind === "pause") return answered(await socket.act({ kind: "pause" }, actor))
        if (action.kind === "resume") return answered(await socket.act({ kind: "resume", ...(last?.holds.length ? { lifts: last.holds.filter(hold => hold.lifts === "owner").map(hold => hold.reason) } : {}) }, actor))
        const text = action.text.trim()
        return answered(await socket.act({ kind: "goal.create", title: text.split("\n")[0]!.slice(0, 200), body: text, origin: null }, actor))
      } catch (error) {
        return { ok: false, note: error instanceof EngineSaidNo ? error.message : "The engine does not answer, so nothing was changed." }
      }
    },
    close() {},
  }
}

const DAY = 86_400_000
const modelOf = (pick: Attempt["pick"]): string => pick.model || `${pick.harness}, its usual model`
function byTask(rows: { task: string | null; cost: number; tokens: number }[]): Map<string, { cost: number; tokens: number; tries: number }> {
  const all = new Map<string, { cost: number; tokens: number; tries: number }>()
  for (const { task, cost, tokens } of rows) if (task) {
    const sum = all.get(task) ?? { cost: 0, tokens: 0, tries: 0 }
    all.set(task, { cost: sum.cost + cost, tokens: sum.tokens + tokens, tries: sum.tries + 1 })
  }
  return all
}
const tokensOf = ({ tokens }: Attempt): number => tokens.fresh + tokens.cached + tokens.output
const answered = ({ ok, note }: { ok: boolean; note: string }) => ({ ok, note })
/** The same words as projects.get of api/ says about the same moment: api/src/ports/engine.ts. */
function work({ working, goals }: EngineSnapshot): string {
  const open = goals.filter(goal => !OVER.includes(goal.state)).length
  return working ? `${working} ${working === 1 ? "step runs" : "steps run"}.` : open ? `${open} ${open === 1 ? "goal is" : "goals are"} open, and nothing runs at the moment.` : "There is nothing to do. Give it a goal."
}
const OVER: Goal["state"][] = ["done", "done_with_exceptions", "canceled"]
const goals = (all: Goal[]): string => all.filter(goal => !OVER.includes(goal.state)).map(goal => `${goal.title}: ${goal.reason || goal.state}`).join("\n")

function taskOf(task: Task, done: ReadonlySet<string>, asked: boolean, spent: { cost: number; tokens: number; tries: number } | undefined): EngineTask {
  const blocked = task.spec.depends.filter(id => !done.has(id))
  const state: EngineTaskState = task.status === "done" ? "done" : task.status === "canceled" ? "cancelled" : asked ? "approval" : task.held ? "stuck" : task.status === "in_progress" || task.status === "in_review" ? "running" : blocked.length ? "waiting" : "ready"
  return {
    id: task.id, title: task.spec.title, state, phase: PHASE[task.stage] ?? task.stage, blocked, goal: task.spec.goal, accept: task.spec.accept, paths: task.spec.paths, approve: false, lastFail: task.held?.why ?? (state === "stuck" ? task.reason : ""), commit: task.commit ?? "",
    hasPatch: ["check", "review", "sign", "merge", "merged"].includes(task.stage), hasTests: !["ready", "tests"].includes(task.stage), changed: task.updated, cost: spent?.cost ?? 0, tokens: spent?.tokens ?? 0, tries: spent?.tries ?? 0,
  }
}
const PHASE: Partial<Record<Task["stage"], string>> = { ready: "tests", sign: "review", rescue: "solve", merged: "done" }
