// A project whose engine is read by an adapter of the service into server/src/store.ts: the demo and the older engine. It knows tasks, agents,
// messages and questions, and no goals. What it cannot do is not on its list, and is answered so.

import type { EngineAdapter } from "../../../server/src/adapters/adapter"
import type { Attention, Spend } from "../../../server/src/protocol"
import type { Store } from "../../../server/src/store"
import type { Id, Millis, PortEvent, ProjectPort } from "../../contract"
import type { Input, Name, Output } from "../../operations"
import { pause } from "../events"
import { digest } from "../fit"
import { refuse } from "../refuse"
import { cut, line, quote } from "../words"
import * as shape from "./shape"

const READS = ["projects.get", "tasks.list", "tasks.get", "attempts.list", "attempts.get", "agents.list", "agents.get", "changes.list", "changes.get", "changes.diff", "questions.list", "questions.get", "decisions.list", "messages.list", "limits.get", "spending.get"] as const satisfies readonly Name[]
const ACTS = ["work.pause", "work.resume", "questions.answer"] as const satisfies readonly Name[]
const CAN: readonly Name[] = [...READS, ...ACTS]
const MANY = 500, SEEN_MS = 4_000

export function createStorePort({ id: project, store, adapter, now = Date.now, answered = () => {}, pollMs = 2_000 }: {
  id: string; store: Store; adapter: EngineAdapter; now?: () => Millis
  /** Tells the others who look at the service: `bus.publish({ type: "attention", ... })`. */
  answered?: (item: Attention) => void
  pollMs?: number
}): ProjectPort {
  const none = (what: string): never => refuse("not-found", `There is no such ${what} in this project.`)
  const place = () => store.workstream(project) ?? refuse("engine-silent", "This project was not read yet.", { retry: 5 })
  const paged = <T>(items: readonly T[], input: { after?: string; limit?: number }, idOf: (item: T) => string | number) => shape.part(items, input, idOf) ?? refuse("gone", "What that place pointed at is not in this list any more. Begin again without `after`.", { at: "after" })
  const attempts = (task: Id): shape.Shapes["attempt"][] => store.attempts(project, task).map(row => shape.storeAttemptOf(project, row))
  const everyAttempt = (): shape.Shapes["attempt"][] => store.seatRows(project).toReversed().flatMap(({ id }) => { const row = store.attempt(project, id); return row ? [shape.storeAttemptOf(project, row)] : [] })
  const running = (agent: Id): number | null => store.seatRows(project).findLast(row => row.agent === agent && row.ended === null)?.id ?? null
  const spend = async (): Promise<Spend> => adapter.spend().catch(() => refuse("engine-silent", "The engine of this project does not say what it spent.", { retry: 10 }))

  async function change(id: Id): Promise<{ change: shape.Shapes["change"]; patches: shape.Patches }> {
    const detail = store.taskDetail(project, id) ?? none("task")
    if (!detail.hasPatch && !detail.hasTests) return refuse("not-found", `${id} has no change yet.`)
    const { patch, tests } = await adapter.patch(id).catch(() => refuse("engine-silent", "The engine of this project does not give the lines of this change.", { retry: 10 })), task = detail.task, patches = { code: patch, tests }
    const judges = detail.attempts.filter(attempt => attempt.kind === "review" || attempt.kind === "sign").flatMap(attempt => (attempt.outcome === "infra" ? [] : [{ who: shape.agentActor(attempt.agent), verdict: attempt.outcome, words: attempt.detail }]))
    return { patches, change: shape.changeOf(shape.storeTaskOf(task), patches, { state: task.status === "done" ? "merged" : task.status === "canceled" ? "withdrawn" : task.waiting ? "waits-for-yes" : "in_review", by: detail.attempts.find(attempt => attempt.kind === "code")?.agent ?? null, judges, commit: detail.commit || null }) }
  }

  const reads: { [N in (typeof READS)[number]]: (input: Input<N>) => Promise<Output<N>> } = {
    async "projects.get"() {
      const it = place(), since = store.workstreamExtra(project).stateSince
      return {
        id: project, name: it.name, state: it.state, reason: line(it.reason), holds: it.state === "paused" || it.state === "stopped" ? [{ reason: it.state === "paused" ? "person" as const : "environment" as const, says: line(it.reason), since, liftedBy: it.state === "paused" ? "owner" as const : "itself" as const }] : [],
        counts: it.counts, waiting: it.waiting, working: it.working, spend: { today: it.spend.today, limit: it.spend.cap, total: it.spend.total }, branch: it.branch, can: [...CAN], updated: it.synced,
      }
    },
    async "tasks.list"(input) {
      if (input.goal !== undefined) refuse("not-built", "This project's engine knows no goals.", { at: "goal" })
      return paged(store.tasks(project).filter(task => (!input.status?.length || input.status.includes(task.status)) && (input.waiting === undefined || task.waiting === input.waiting) && shape.has(input.find, task.id, task.title, task.reason)).map(shape.storeTaskOf), input, task => task.id)
    },
    async "tasks.get"({ task: id }) {
      const detail = store.taskDetail(project, id) ?? none("task"), said = store.messages(project, { thread: id, limit: MANY }).items
      return { words: "", mark: "", task: shape.storeTaskOf(detail.task), spec: shape.storeSpecOf(detail), attempts: detail.attempts.map(row => shape.storeAttemptOf(project, row)), handoffs: [], messages: said.map(shape.storeMessageOf), findings: [], change: await change(id).then(it => it.change, () => null) }
    },
    async "attempts.list"(input) { return paged((input.task === undefined ? everyAttempt() : attempts(input.task)).filter(row => (input.agent === undefined || row.agent === input.agent) && (input.outcome === undefined || row.outcome === input.outcome)), input, row => row.id) },
    async "attempts.get"({ attempt: id }) { return { attempt: shape.storeAttemptOf(project, store.attempt(project, id) ?? none("attempt")), handoff: null, tools: [] } },
    async "agents.list"(input) { return paged(store.agents(project).filter(agent => input.state === undefined || agent.state === input.state).map(agent => shape.storeAgentOf(agent, running(agent.id))), input, agent => agent.id) },
    async "agents.get"({ agent: id }) { return { agent: shape.storeAgentOf(store.agent(project, id) ?? none("agent"), running(id)), attempts: paged(everyAttempt().filter(row => row.agent === id), { limit: 20 }, row => row.id) } },
    async "changes.list"(input) {
      const wanted = store.tasks(project).filter(task => { const detail = store.taskDetail(project, task.id); return detail !== null && (detail.hasPatch || detail.hasTests) }).filter(task => !input.state?.length || input.state.includes(task.status === "done" ? "merged" : task.status === "canceled" ? "withdrawn" : task.waiting ? "waits-for-yes" : "in_review")).sort((a, b) => b.updated - a.updated)
      const some = paged(wanted, input, task => task.id), items: Output<"changes.list">["items"] = []
      for (const task of some.items) items.push((await change(task.id)).change)
      return { ...some, items }
    },
    async "changes.get"({ change: id }) { return (await change(id)).change },
    async "changes.diff"({ change: id, part = "code", file, after }) { const found = await change(id), diff = shape.diffOf(id, found.patches, { part, file, after }, found.change.files); return diff === "changed" ? refuse("gone", "The change has other lines by now. Read it from the beginning.", { at: "after" }) : diff },
    async "questions.list"(input) {
      if (input.goal !== undefined) refuse("not-built", "This project's engine knows no goals.", { at: "goal" })
      return paged(store.attention(project, input.state === undefined || input.state === "open").filter(item => input.state !== "answered" || item.resolved !== null).sort((a, b) => Number(a.resolved !== null) - Number(b.resolved !== null)).map(shape.storeQuestionOf), input, question => question.id)
    },
    async "questions.get"({ question: id }) { const item = store.attentionItem(id); return item?.workstream === project ? shape.storeQuestionOf(item) : none("question") },
    async "decisions.list"(input) { return paged(store.decisions(project, input.since).filter(row => (input.task === undefined || row.task === input.task) && (input.class === undefined || row.class === input.class)).map(shape.storeDecisionOf), input, row => row.id) },
    async "messages.list"(input) {
      const before = input.after === undefined ? undefined : Buffer.from(/^p_([\w-]+)$/.exec(input.after)?.[1] ?? "", "base64url").toString(), limit = input.limit ?? 50, CHANNELS = ["all", "reviews", "decisions", "merges", "blockers"]
      if (before !== undefined && !store.message(before)) refuse("gone", "What that place pointed at is not in this list any more. Begin again without `after`.", { at: "after" })
      if (input.channel !== undefined && !CHANNELS.includes(input.channel)) refuse("not-found", `There is no channel ${quote(input.channel, 40)}. There are: ${CHANNELS.join(", ")}.`, { at: "channel" })
      const found = store.messages(project, { ...(input.thread === undefined ? {} : { thread: input.thread }), ...(input.channel === undefined ? {} : { channel: input.channel as "all" }), ...(input.from === undefined ? {} : { agent: input.from }), ...(input.find === undefined ? {} : { text: input.find }), ...(before === undefined ? {} : { before }), limit }), items = found.items.toReversed()
      return { items: items.filter(row => input.from === undefined || row.author === input.from).map(shape.storeMessageOf), next: found.more && items.length ? `p_${Buffer.from(items.at(-1)!.id).toString("base64url")}` : null, mark: null }
    },
    async "limits.get"() { const { spend } = place(); return { lines: [{ of: "day", who: null, usd: spend.cap, used: spend.today }] } },
    async "spending.get"(input) {
      const all = await spend(), parts = new Map<string, Output<"spending.get">["parts"][number]>()
      if ((input.by === "role" || input.by === "model") && (input.from !== undefined || input.to !== undefined)) refuse("wrong", "This project's engine tells roles and models only for the whole time. Leave out `from` and `to`, or split by day.", { at: input.from === undefined ? "to" : "from" })
      const add = (by: string, cost: number, tokens: number, tries: number, accepted: number): void => { const one = parts.get(by) ?? { by, cost: 0, tokens: 0, attempts: 0, accepted: 0 }; parts.set(by, { by, cost: one.cost + cost, tokens: one.tokens + tokens, attempts: one.attempts + tries, accepted: one.accepted + accepted }) }
      if (input.by === "role" || input.by === "model") for (const row of all.roles) add(input.by === "role" ? row.role : row.model, row.cost, row.tokens, row.attempts, row.accepted)
      else for (const { day, cost, merged } of all.days) { const at = new Date(`${day}T12:00:00`).getTime(); if ((input.from === undefined || at >= input.from) && (input.to === undefined || at <= input.to)) add(day, cost, 0, 0, merged) }
      return { today: all.today, limit: all.cap, total: all.total, unpriced: { sessions: 0, minutes: 0 }, wasted: all.wasted, parts: [...parts.values()].sort((a, b) => (input.by === "role" || input.by === "model" ? b.cost - a.cost : a.by < b.by ? 1 : -1)) }
    },
  }

  return {
    id: project, kind: "store", can: call => CAN.includes(call),
    read: (call, input) => { const read = Object.hasOwn(reads, call) ? reads[call as "projects.get"] : undefined; return read ? read(input as never) as never : refuse("not-built", `The engine of this project cannot do ${call}.`) },
    /** This record knows no rules of its own, so what every engine asks a person stands here. */
    async person(call, input) {
      if (call === "work.resume") return "Somebody or something stopped the work for a reason."
      const item = call === "questions.answer" ? store.attentionItem(String(input.question)) : null, question = item && shape.storeQuestionOf(item)
      return question && question.class === "direction" && question.needs !== "owner" ? "It belongs to work that this program did not begin." : "Only an owner decides this."
    },
    async act(call, input, as, along) {
      if (along?.try) return { ok: true, says: "", id: null }
      const who = shape.actorOf(as), by = who.kind === "program" ? `${who.name} for ${who.for}` : who.name
      if (call === "work.pause" || call === "work.resume") {
        const answer = await adapter.act({ kind: call === "work.pause" ? "pause" : "resume" }, by)
        // The service reads the engine every few seconds. Whoever asks right after this has to see what they did.
        for (const end = Date.now() + SEEN_MS; answer.ok && (store.workstream(project)?.state === "paused") !== (call === "work.pause") && Date.now() < end;) await pause(50)
        return { ok: answer.ok, says: line(answer.note), id: null }
      }
      if (call !== "questions.answer") return refuse("not-built", `The engine of this project cannot do ${call}.`)
      const item = store.attentionItem(String(input.question)), option = item?.options.find(each => each.id === input.option)
      if (!item || item.workstream !== project) return none("question")
      if (item.resolved !== null) return { ok: false, says: `It was answered already${item.resolvedBy ? ` by ${quote(item.resolvedBy, 80)}` : ""}.`, id: item.id, settled: true }
      if (input.option !== undefined && !option) return { ok: false, says: `Choose one of: ${item.options.map(each => each.id).join(", ")}.`, id: item.id }
      const answer = [option?.label, input.text].filter(Boolean).join(": ")
      if (!answer) return { ok: false, says: item.options.length ? "Choose one, or write an answer." : "The answer is empty.", id: item.id }
      const done = store.resolveAttention(item.id, by, answer, now())
      if (!done) return { ok: false, says: "Somebody else answered it at the same moment.", id: item.id, settled: true }
      answered(done)
      return { ok: true, says: "The answer is saved.", id: item.id }
    },
    /** This store tells no changes in a row, so two pictures are compared. Its place is the time of the last one. */
    async *events(after, signal) {
      const began = after === null ? now() : Number(after) || now(), tasks = new Map<Id, string>(), merged = new Set<Id>(), said = new Set<Id>(), decided = new Set<Id>(), asked = new Map<Id, boolean>()
      let state: string | null = null, first = true
      if (after === null) yield { at: String(began), type: "log", id: null, says: "" }
      while (!signal.aborted) {
        const at = String(now()), news: Omit<PortEvent, "at">[] = [], is = (fresh: boolean): boolean => (first ? fresh : true), it = store.workstream(project)
        for (const task of it ? store.tasks(project) : []) {
          const seen = digest([task.status, task.stage, task.title, task.waiting]), before = tasks.get(task.id)
          const over = task.status === "done", already = merged.has(task.id)
          tasks.set(task.id, seen)
          if (over) merged.add(task.id)
          else merged.delete(task.id)
          if (before === seen || !is(task.updated > began)) continue
          const data = shape.storeTaskOf(task), called = `${task.id}, ${quote(task.title)},`
          // Merged is said when it becomes so. A merged task whose title or reason changes later is a change like others.
          news.push(over && !already ? { type: "task.merged", id: task.id, says: `${called} is done and in the project.`, data } : { type: "task.changed", id: task.id, says: `${task.id}, ${quote(task.title)}: ${quote(task.reason, 300)}`, data })
        }
        for (const row of it ? store.messages(project, { limit: 200 }).items : []) if (!said.has(row.id)) { said.add(row.id); if (is(row.at > began)) { const data = shape.storeMessageOf(row); news.push({ type: "message.posted", id: row.id, says: `${data.from.name} wrote in ${row.thread}: ${quote(row.body, 300)}`, data: { ...data, body: cut(data.body, 2_000) } }) } }
        for (const row of it ? store.decisions(project, began).toReversed() : []) if (!decided.has(row.id)) { decided.add(row.id); if (is(row.at > began)) news.push({ type: "decision.made", id: row.id, says: `Decided by ${quote(row.by, 80)}: ${quote(row.summary, 300)}`, data: shape.storeDecisionOf(row) }) }
        for (const item of it ? store.attention(project).toReversed() : []) {
          const before = asked.get(item.id), over = item.resolved !== null
          asked.set(item.id, over)
          if (before === over) continue
          if (!over && is(item.opened > began)) news.push({ type: "question.asked", id: item.id, says: `A question waits for an answer: ${quote(item.title, 500)}`, data: shape.storeQuestionOf(item) })
          else if (over && (before === false || is(item.resolved! > began))) news.push({ type: "question.answered", id: item.id, says: item.answer !== null ? `The question ${quote(item.title)} was answered: ${quote(item.answer, 300)}` : item.resolvedBy && item.resolvedBy !== "system" ? `The question ${quote(item.title)} was answered by ${quote(item.resolvedBy, 80)}.` : `The question ${quote(item.title)} is no longer needed.`, data: shape.storeQuestionOf(item) })
        }
        if (it && state !== null && it.state !== state) news.push(it.state === "running" ? { type: "work.resumed", id: null, says: "Work goes on." } : it.state === "unreachable" ? /^Its engine is starting/.test(it.reason) ? { type: "log", id: null, says: "The factory begins to work on this project." } : { type: "trouble.began", id: null, says: "The engine of this project does not answer." } : { type: "work.held", id: null, says: `Nothing new is started: ${quote(it.reason, 300)}` })
        if (it) { state = it.state; first = false }
        for (const one of news) yield { at, ...one }
        await pause(pollMs, signal)
      }
    },
  }
}
