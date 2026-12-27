// What a short session knows: her record, and what she may look up. Every result is material and stands in a marked block, and nobody sees more
// than the role reads at work: the one who tries the product never sees code, also not by asking the one who wrote it.

import type { Grant, Id, Role } from "../contract"
import type { SessionGrant, Store, TaskRow } from "../core"
import { isBlind, type Work } from "../context/access"
import type { BriefSources } from "../context/brief"
import { find, open } from "../context/tools"
import { findingsText, handoffText } from "../context/render"
import { readable } from "../git/patch"
import { fenced } from "../plan/text"
import { redact } from "../secrets"
import { oneLine, terms } from "../text"
import { type Names, roleOf } from "./names"
import { member } from "./words"
import type { LookAt } from "./tools"
import { said } from "./box"

const TASKS = 5, MOST = 12_000

export type LookDeps = { store: Store; names: Names; sources(): BriefSources | null; /** What a role may know about a goal or a task of it. Null before the project was read. */ work(role: Role, goal: Id, task: Id | null): Work | null }
export type Looks = ReturnType<typeof createLooks>

const DOING: Record<string, string> = { plan: "makes the plan", tests: "writes the tests", code: "writes the code", review: "judges the change", sign: "gives the last yes or no", rescue: "looks for the cause", validate: "tries the product" }
const OUTCOME = { running: "is working on it now", accepted: "it went on from there", refused: "it was sent back", infra: "the session was lost, which was not the fault of the work", stopped: "it was stopped" }
const STATUS: Record<string, string> = { todo: "not begun, or waiting", in_progress: "being worked on", in_review: "being checked", done: "in the project", canceled: "canceled" }
const clock = (at: number): string => new Date(at).toISOString().slice(0, 16).replace("T", " ")

export function createLooks({ store, names, sources, work }: LookDeps) {
  const title = (id: Id | null): string => { const task = id ? store.task(id) : null; return task ? `${task.id}, "${oneLine(task.spec.title, 120)}"` : id ?? "" }
  const state = (task: TaskRow): string => `${task.id}, "${oneLine(task.spec.title, 160)}": ${STATUS[task.status] ?? task.status}.${task.reason ? ` ${oneLine(redact(task.reason), 300)}` : ""}`

  /** What she is doing and her last five pieces of work, from what the engine saw. */
  function record(seat: Id): string {
    const tried = store.attemptsBy(seat, 25), now = tried.find(attempt => attempt.outcome === "running"), role = roleOf(seat), subjects = [...new Set(tried.map(attempt => attempt.task ?? attempt.goal))].slice(0, TASKS)
    const rows = subjects.map(subject => {
      const own = tried.filter(attempt => (attempt.task ?? attempt.goal) === subject), [last] = own, task = store.task(subject), goal = store.goal(last!.goal), handoff = own.map(attempt => store.handoff(attempt.id)).find(found => found && !found.derived)
      const others = task ? [...new Set(store.attemptsOf(task.id).filter(attempt => attempt.seat !== seat).map(attempt => `${names.of(attempt.seat)} (${attempt.role.replaceAll("_", " ")})`))] : []
      // Whoever judges has settled nothing until the verdict is there.
      const judging = last!.outcome === "running" && ["reviewer", "signer", "user_tester"].includes(role ?? "")
      return [
        task ? state(task) : `${goal!.id}, "${oneLine(goal!.title, 160)}"`,
        task && !judging ? `  What it is for: ${oneLine(task.spec.goal, 500)}` : "",
        `  You: ${own.length > 1 ? `${own.length} times, last ` : ""}${clock(last!.started)}. ${judging ? "You are judging it now, and nothing is settled yet." : `${OUTCOME[last!.outcome]}${last!.detail ? `: ${oneLine(last!.detail, 700)}` : ""}.`}`,
        handoff && !judging ? `  What you handed over: ${oneLine(handoff.summary, 700)}${handoff.notDone.length ? ` Not done: ${oneLine(handoff.notDone.join("; "), 300)}` : ""}` : "",
        others.length ? `  Others on it: ${others.join(", ")}` : "",
      ].filter(Boolean).join("\n")
    })
    return [now ? `Right now: ${DOING[role === "senior" ? "code" : { planner: "plan", tester: "tests", coder: "code", reviewer: "review", signer: "sign", rescuer: "rescue", user_tester: "validate" }[role as string] ?? ""] ?? "works"} for ${title(now.task) || now.goal}, since ${clock(now.started)}.` : "Right now: no task.", rows.length ? `Your last work, the newest first:\n${rows.map(row => `- ${row}`).join("\n")}` : "You have not worked on anything here yet."].join("\n\n")
  }

  /** Who else is there, and what they are doing. */
  function team(): string[] {
    const running = store.running(), seats = [...new Set([...running.map(attempt => attempt.seat), ...store.attempts(Math.max(0, (store.lastAttempt() ?? 0) - 60)).map(attempt => attempt.seat)])].sort()
    return [...seats.flatMap(seat => { const role = roleOf(seat), now = running.find(attempt => attempt.seat === seat); return role && role !== "orchestrator" ? [member(names.of(seat), role, now ? `works on ${title(now.task) || now.goal}` : "")] : [] }), "Quin, leads the team and takes up wishes"]
  }

  const taskIn = (goal: Id | null, words: string, own: Id | null): TaskRow | null => {
    const named = /\bT\d{1,15}\b/i.exec(words)?.[0]?.toUpperCase(), found = named ? store.task(named) : null
    if (found) return found
    const asked = terms(words), best = store.tasks(goal ?? undefined).map(task => { const has = new Set(terms(`${task.spec.title} ${task.spec.goal}`, 200)); return { task, score: asked.filter(word => has.has(word)).length } }).filter(item => item.score).sort((a, b) => b.score - a.score)[0]
    return best?.task ?? (own ? store.task(own) : null)
  }
  const lines = (items: string[], none: string): string => (items.length ? items.map(item => `- ${item}`).join("\n") : none)

  /** One look. The words are hers, so whatever they are, the answer is only ever what this role may read. */
  function look(seat: Id, grant: SessionGrant, about: { goal: Id | null; task: Id | null }, what: LookAt, words: string): string {
    // A judge never reads what the makers say about their own work, so nobody gets it by asking one either.
    const blind = isBlind(grant), role = grant.role, judge = blind || role === "reviewer" || role === "signer", task = taskIn(about.goal, words, about.task), named = /\bG\d{1,15}\b/i.exec(words)?.[0]?.toUpperCase(), goal = store.goal(named ?? about.goal ?? task?.goal ?? ""), nothing = "There is nothing on record about that."
    switch (what) {
      case "task": {
        if (!task) return nothing
        const tried = blind ? [] : store.attemptsOf(task.id).slice(-8).map(attempt => `${clock(attempt.started)} ${names.of(attempt.seat)}, ${attempt.role.replaceAll("_", " ")}: ${OUTCOME[attempt.outcome]}${attempt.detail ? `: ${oneLine(attempt.detail, 300)}` : ""}`)
        return `${state(task)}\n${blind ? "" : `${task.spec.goal}\nIt is accepted when:\n${lines(task.spec.accept, "- nothing was named")}\n\nWhat happened:\n${lines(tried, "- nothing yet")}`}`
      }
      case "goal": return goal ? `${goal.id}, "${goal.title}": ${goal.state.replaceAll("_", " ")}. ${goal.reason}\n${goal.body}\n\nWhat was agreed:\n${lines((store.contract(goal.id)?.assertions ?? []).map(item => `${item.id}: ${item.title}`), "- nothing yet")}${blind ? "" : `\n\nThe tasks:\n${lines(store.tasks(goal.id).map(state), "- none yet")}`}` : nothing
      case "change": {
        const parts = blind || !task ? [] : (["tests", "code"] as const).flatMap(part => { const change = store.change(task.id, part); return change ? [`The ${part} of ${task.id}:\n${readable(change.patch)}`] : [] })
        return parts.join("\n\n") || nothing
      }
      case "messages": {
        const thread = judge || !task ? [] : store.messagesOn(task.id).filter(item => item.body).slice(-20)
        return thread.map(item => `${clock(item.at)} ${said(names.ofActor(item.from), oneLine(item.body, 600))}`).join("\n") || nothing
      }
      case "decision": {
        const asked = terms(words), all = blind ? [] : store.decisions(0, 1_000).filter(item => (task && item.task === task.id) || asked.some(word => terms(`${item.summary} ${item.why}`, 200).includes(word)))
        return lines(all.slice(-10).map(item => `${clock(item.at)} ${names.ofActor(item.by)}: ${oneLine(item.summary, 300)}. ${oneLine(item.why, 400)}`), nothing)
      }
      case "checks": {
        if (blind) return nothing
        const runs = task && !judge ? store.attemptsOf(task.id).slice(-4).flatMap(attempt => { const handoff = store.handoff(attempt.id); return handoff ? [`${names.of(attempt.seat)}, ${clock(attempt.started)}:\n${handoffText(handoff, 8)}`] : [] }) : [], found = goal ? store.findings(goal.id).filter(item => !task || item.task === task.id) : [], last = goal ? store.validations(goal.id).at(-1) : undefined
        return [...runs, found.length ? `Findings:\n${findingsText(found.slice(-12))}` : "", last ? `The last time the product was tried, ${clock(last.endedAt)}:\n${lines(last.verdicts.map(item => `${item.assertion}: ${item.result}. ${oneLine(item.observed, 200)}`), "- nothing")}` : ""].filter(Boolean).join("\n\n") || nothing
      }
      case "file": case "memory": {
        const from = sources(), inside = from && (task ?? goal) ? work(role, (task?.goal ?? goal?.id)!, task?.id ?? null) : null
        if (!from || !inside) return nothing
        const reader: Grant = { ...grant, attempt: 0, actor: `agent:${seat}` }, path = words.trim().replace(/^(file|doc|memory):/, "")
        for (const ref of what === "file" ? [`file:${path}`, `doc:${path}`] : [`memory:${path}`]) { const loaded = open(from, reader, inside, ref); if (loaded.ok) return `${loaded.title}\n${loaded.text}` }
        const hits = terms(words).length ? find(from, reader, inside, words, new Set(what === "file" ? ["file", "symbol", "doc"] : ["memory"]), 8) : []
        const [first] = hits, best = first && open(from, reader, inside, first.ref)
        return hits.length ? `${lines(hits.map(hit => `${hit.ref} ${hit.hint}`), "")}${best?.ok ? `\n\n${best.title}\n${best.text}` : ""}` : nothing
      }
    }
  }

  return {
    record, team,
    look: (seat: Id, grant: SessionGrant, about: { goal: Id | null; task: Id | null }, what: LookAt, words: string): string => fenced(what, redact(look(seat, grant, about, what, words)), MOST),
    /** The file that a message names by its path, when this role may read it. */
    named(seat: Id, grant: SessionGrant, about: { goal: Id | null; task: Id | null }, words: string): { path: string; text: string } | null {
      const path = /(?:^|[\s"'`(])((?:[\w@.-]+\/)+[\w@.-]+\.\w{1,8})\b/.exec(words)?.[1], from = sources(), goal = about.goal ?? (about.task ? store.task(about.task)?.goal : null)
      const inside = path && from && goal ? work(grant.role, goal, about.task) : null
      if (!path || !from || !inside) return null
      const loaded = open(from, { ...grant, attempt: 0, actor: `agent:${seat}` }, inside, `file:${path}`)
      return loaded.ok ? { path, text: redact(loaded.text) } : null
    },
  }
}
