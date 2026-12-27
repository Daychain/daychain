// What the short codes of a project stand for, read from its record when somebody needs it. Nothing is asked for a text without codes, and what was
// read once is kept: a point that was agreed does not change, and a task keeps its title.

import type { ProjectPort } from "../../../api/contract"
import type { Input, Name, Output } from "../../../api/operations"
import { firstSentence } from "../../../engine/src/validate/met"
import type { Id, Millis } from "../protocol"
import { codesIn, type Look, spelled } from "./codes"

/** Titles can be changed by hand, and there are new tasks all the time. */
const FRESH_MS = 20_000, WAIT_MS = 5_000
const FILE: Record<string, string> = { screenshot: "picture", video: "recording", trace: "recording", network: "record of the network", command: "output", http: "answer", log: "log" }

type Of = {
  goals: Map<Id, string>; tasks: Map<Id, { title: string; goal: Id | null }>; points: Map<Id, Map<Id, { title: string; place: number }>>
  findings: Map<Id, { name: string; goal: Id | null }>; questions: Map<Id, string>; proofs: Map<Id, { is: string; goal: Id }>; attempts: Map<string, Id | null>
  /** When each part was read, and what was looked for in vain. */
  read: Map<string, Millis>
  /** Two answers at once ask the same. The second waits for what the first one learns. */
  last: Promise<unknown>
}
export type Things = ReturnType<typeof openThings>
export function openThings(o: { nameOf(project: Id, seat: Id): string; now(): Millis }) {
  const all = new Map<Id, Of>(), ports = new Map<Id, Pick<ProjectPort, "id" | "kind" | "read">>()
  const of = (project: Id): Of => { const known = all.get(project); if (known) return known; const it: Of = { goals: new Map(), tasks: new Map(), points: new Map(), findings: new Map(), questions: new Map(), proofs: new Map(), attempts: new Map(), read: new Map(), last: Promise.resolve() }; all.set(project, it); return it }

  /** The newest goal first: what is said without a goal is about the work of now. */
  const goalsWith = (it: Of, point: Id): Id[] => [...it.points].filter(([, points]) => points.has(point)).map(([goal]) => goal).sort((a, b) => Number(b.slice(1)) - Number(a.slice(1)))
  function look(project: Id): Look {
    const it = of(project)
    return (code, goal) => {
      if (/^VAL-/.test(code)) {
        const at = goal !== null && it.points.get(goal)?.has(code) ? goal : goalsWith(it, code)[0], point = at === undefined ? undefined : it.points.get(at)!.get(code)
        return point ? { kind: "point", id: code, goal: at!, name: point.title, place: point.place } : null
      }
      if (/^G\d/.test(code)) { const title = it.goals.get(code); return title === undefined ? null : { kind: "goal", id: code, goal: null, name: title } }
      if (/^T\d/.test(code)) { const task = it.tasks.get(code); return task ? { kind: "task", id: code, goal: task.goal, name: task.title } : null }
      if (/^F\d/.test(code)) { const finding = it.findings.get(code); return finding ? { kind: "finding", id: code, goal: finding.goal, name: finding.name } : null }
      if (/^Q\d/.test(code)) { const name = it.questions.get(code); return name === undefined ? null : { kind: "question", id: code, goal: null, name } }
      if (/^#\d/.test(code)) { const known = it.attempts.get(code); return known === undefined ? null : { kind: "attempt", id: code.slice(1), goal: known, name: "an earlier try" } }
      if (/^run-\d{14}-\w+$/.test(code)) return { kind: "run", id: code, goal, name: "an earlier check" }
      const proof = it.proofs.get(code)
      if (proof) return { kind: "proof", id: code, goal: proof.goal, name: proof.is, is: proof.is }
      return /-\d+$/.test(code) && !/^[0-9a-f]{8}$/.test(code) ? { kind: "agent", id: code, goal: null, name: o.nameOf(project, code) } : null
    }
  }

  /** Reads what these texts need and nobody knows yet. An engine that does not answer leaves the texts with "a point" and "a task". */
  async function learn(port: Pick<ProjectPort, "id" | "read">, texts: readonly { text: string; goal: Id | null }[], signal: AbortSignal = AbortSignal.timeout(WAIT_MS)): Promise<void> {
    if (!texts.some(({ text }) => codesIn(text).length > 0)) return
    const it = of(port.id), mine = it.last.then(() => learnNow(port, texts, signal))
    it.last = mine.catch(() => {})
    return mine
  }
  async function learnNow(port: Pick<ProjectPort, "id" | "read">, texts: readonly { text: string; goal: Id | null }[], signal: AbortSignal): Promise<void> {
    const wanted = texts.map(({ text, goal }) => ({ goal, codes: codesIn(text) })).filter(({ codes }) => codes.length > 0)
    if (!wanted.length) return
    const it = of(port.id), look_ = look(port.id), missing = (is: RegExp): { code: string; goal: Id | null }[] => wanted.flatMap(({ goal, codes }) => codes.filter(code => is.test(code)).map(code => ({ code, goal }))).filter(({ code, goal }) => look_(code, goal) === null)
    const old = (part: string, ms = FRESH_MS): boolean => o.now() - (it.read.get(part) ?? 0) >= ms
    const read = async <N extends Name>(name: N, input: Input<N>): Promise<Output<N> | null> => { try { return await port.read(name, input, signal) } catch { return null } }
    /** Every part of a list, twenty at most. */
    async function whole<N extends "goals.list" | "tasks.list" | "findings.list" | "proof.list">(name: N, input: Input<N>): Promise<Output<N>["items"] | null> {
      const items: unknown[] = []
      for (let after: string | undefined, n = 0; n < 20; n++) {
        const part = await read(name, { ...input, limit: 200, ...(after === undefined ? {} : { after }) } as Input<N>)
        if (part === null) return n === 0 ? null : items as Output<N>["items"]
        items.push(...part.items)
        if (part.next === null) break
        after = part.next
      }
      return items as Output<N>["items"]
    }
    const need = (part: string, ms: number, codes: readonly unknown[]): boolean => { const yes = codes.length > 0 && old(part, ms); if (yes) it.read.set(part, o.now()); return yes }
    const known = wanted.some(({ codes }) => codes.some(code => /^(?:VAL-|[TG]\d)/.test(code)))
    if (known && (old("work") || missing(/^[TG]\d/).length) && old("work", 1_000)) {
      it.read.set("work", o.now())
      const [goals, tasks] = await Promise.all([whole("goals.list", { project: port.id }), whole("tasks.list", { project: port.id })])
      // Its record begins anew. What the old numbers stood for is something else now.
      if (goals && [...it.goals.keys()].some(id => !goals.some(goal => goal.id === id))) for (const part of [it.goals, it.tasks, it.points, it.findings, it.questions, it.proofs, it.attempts]) part.clear()
      for (const { id, title } of goals ?? []) it.goals.set(id, title)
      for (const { id, title, goal } of tasks ?? []) it.tasks.set(id, { title, goal })
    }
    async function points(goal: Id): Promise<void> {
      if (!need(`goal:${goal}`, it.points.has(goal) ? FRESH_MS : 2_000, [goal])) return
      const contract = await read("contracts.get", { project: port.id, goal })
      if (contract) it.points.set(goal, new Map(contract.assertions.map(({ id, title }, i) => [id, { title, place: i + 1 }])))
    }
    // The same id can be there from another goal, so what its own goal says is asked first.
    for (const goal of new Set(wanted.flatMap(({ goal, codes }) => (goal !== null && codes.some(code => /^VAL-/.test(code) && !it.points.get(goal)?.has(code)) ? [goal] : [])))) await points(goal)
    // Said without a goal, or of a goal that has no such point: the newest one that has it.
    if (missing(/^VAL-/).length) for (const goal of [...it.goals.keys()].sort((a, b) => Number(b.slice(1)) - Number(a.slice(1))).slice(0, 30)) { if (!missing(/^VAL-/).length) break; await points(goal) }
    if (need("findings", 2_000, missing(/^F\d/))) for (const { id, what, task, assertion } of await whole("findings.list", { project: port.id }) ?? []) {
      const goal = task === null ? null : it.tasks.get(task)?.goal ?? null, about = assertion === null ? null : look_(assertion, goal)
      it.findings.set(id, { goal, name: about && what.startsWith(assertion!) ? about.name : spelled(firstSentence(what, 90), look_, goal).text })
    }
    for (const { code } of missing(/^Q\d/).slice(0, 10)) if (need(code, FRESH_MS, [code])) { const question = await read("questions.get", { project: port.id, question: code } as Input<"questions.get">); if (question) it.questions.set(code, question.title) }
    for (const { code } of missing(/^#\d/).slice(0, 20)) if (need(code, FRESH_MS, [code])) { const found = await read("attempts.get", { project: port.id, attempt: Number(code.slice(1)) }); if (found) it.attempts.set(code, found.attempt.task === null ? null : it.tasks.get(found.attempt.task)?.goal ?? null) }
    const files = missing(/^(?:run-[\w-]+\.)?[0-9a-f]{8}$/)
    for (const goal of new Set(files.map(({ goal }) => goal))) if (goal !== null && need(`proof:${goal}`, FRESH_MS, files)) for (const { id, kind } of await whole("proof.list", { project: port.id, goal }) ?? []) { const is = { is: FILE[kind] ?? "proof", goal }; it.proofs.set(id, is); it.proofs.set(id.slice(id.lastIndexOf(".") + 1), is) }
  }
  return {
    look, learn,
    /** Where a project is read from now on, before its answers got names. */
    from: (port: Pick<ProjectPort, "id" | "kind" | "read">): void => void ports.set(port.id, port),
    /** For texts that did not come through a port, such as messages that the service keeps. False: its engine rests, so more can be known later. */
    async known(project: Id, texts: readonly { text: string; goal: Id | null }[]): Promise<boolean> { const port = ports.get(project); if (port) await learn(port, texts); return port?.kind === "engine" },
    goalOf: (project: Id, task: Id | null): Id | null => (task === null ? null : of(project).tasks.get(task)?.goal ?? null), forget: (project: Id): void => { all.delete(project); ports.delete(project) },
  }
}
