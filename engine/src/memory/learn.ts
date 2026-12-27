// Turns mistakes that keep coming back into lessons, and checks whether a lesson
// helped. Counting and wording are done here, without a model, so the same
// history always gives the same lessons. A lesson is advice in a brief: it can
// make someone look twice, and it can never switch a check off.

import type { ActionResult, Principal, Attempt, Finding, Id, Task } from "../contract"
import { isPerson } from "../core/rules"
import { oneLine, terms } from "../text"
import { isPersons, type MemoryEntry, type MemoryStore } from "./store"

export type History = { attempts: Attempt[]; findings: Finding[]; tasks: Pick<Task, "id" | "spec">[] }

export type Pattern = {
  /** The reason and the words that stay when names, paths and numbers are taken out. */
  signature: string
  reason: string
  times: number
  tasks: Id[]
  /** What the refused attempts cost. An attempt with two problems counts for both. */
  costUsd: number
  evidence: string[]
  /** The latest one, as it was reported. */
  example: string
}

export type Rate = { tasks: number; hit: number }
export type Measurement = {
  lesson: Id
  signature: string
  before: Rate
  after: Rate
  verdict: "too_early" | "helped" | "no_effect" | "unclear"
  /** True when this run took the lesson out of use. */
  retired: boolean
  note: string
}

export interface Learning {
  patterns(history: History): Pattern[]
  /** Writes a draft for each pattern that has none yet. */
  propose(history: History): Promise<{ drafts: MemoryEntry[]; skipped: { signature: string; why: string }[] }>
  /** Accepts a draft. What makes a check weaker is for a person, whatever the caller says it does. */
  adopt(id: Id, effect: "tightens" | "loosens", actor: Principal): Promise<ActionResult>
  /** Compares tasks before and after each lesson, and retires a lesson that changed nothing. */
  measure(history: History): Promise<Measurement[]>
  /** The same comparison for one of them, and nothing changes by it. Null: nobody took it over, or it is about no mistake that is counted. */
  measured(entry: MemoryEntry, all: Hit[], history: History): Measurement | null
  /** The mistake that a lesson is about, as `patterns` names it. */
  signatureOf(entry: MemoryEntry): string | null
  /** Whether it could make a check less strict. Then a person decides. */
  weakens(entry: MemoryEntry): boolean
}

/** Who lessons from the engine's own history are by. */
const LEARNING = "service:learning"
const TIMES = 3
const TASKS = 2
/** Tasks compared on each side. */
const WINDOW = 25
/** The share of tasks with the mistake has to drop by at least a quarter. Patterns are picked when they peak, so some drop is only chance. */
const MUST_DROP_TO = 0.75

export type Hit = { signature: string; reason: string; task: Id; at: number; cost: number; ref: string; what: string }

export function createLearning(memory: MemoryStore): Learning {
  const lessons = () => memory.all().filter(entry => entry.kind === "lesson" && !entry.problem)
  const signatureOf = (entry: MemoryEntry) => entry.evidence.find(ref => ref.startsWith("pattern:"))?.slice("pattern:".length)
  // Drafts written below only ever tell people to look for a known mistake.
  const weakens = (entry: MemoryEntry) => !(entry.by === LEARNING && signatureOf(entry) !== undefined) && loosens(`${entry.title}\n${entry.body}`)

  function measured(entry: MemoryEntry, all: Hit[], history: History): Measurement | null {
    const signature = signatureOf(entry)
    if (!entry.adopted || signature === undefined) return null
    const { before, after } = compare(history, all.filter(hit => hit.signature === signature), entry.adopted.at)
    const share = (rate: Rate) => rate.hit / rate.tasks
    const verdict =
      after.tasks < WINDOW ? "too_early"
      : before.hit === 0 && after.hit === 0 ? "unclear"
      : before.hit > 0 && share(after) <= share(before) * MUST_DROP_TO ? "helped"
      : "no_effect"
    const numbers = `It showed up in ${before.hit} of ${before.tasks} tasks before and ${after.hit} of ${after.tasks} after.`
    return { lesson: entry.id, signature, before, after, verdict, retired: false, note: numbers }
  }

  return {
    patterns,
    measured,
    weakens,
    signatureOf: entry => signatureOf(entry) ?? null,

    async propose(history) {
      const known = new Set(lessons().map(signatureOf))
      const drafts: MemoryEntry[] = []
      const skipped: { signature: string; why: string }[] = []
      for (const pattern of patterns(history)) {
        // Also when the earlier lesson was rejected or did not help: the same words will not work the second time.
        if (known.has(pattern.signature)) continue
        const scope = places(pattern.tasks, history)
        const evidence = [`pattern:${pattern.signature}`, ...pattern.evidence]
        const write = (what: string, quote: string) =>
          memory.write(
            {
              kind: "lesson",
              title: `${HEADLINE[pattern.reason] ?? "This keeps going wrong"}: ${oneLine(what, 110)}`,
              scope,
              evidence,
              supersedes: null,
              body: `This happened ${pattern.times} times on ${pattern.tasks.length} tasks. The refused attempts cost $${pattern.costUsd.toFixed(2)}.${quote}\n\nLook for it in your own work before you finish.`,
            },
            LEARNING,
          )
        let result = await write(pattern.example, `\n\nThe latest one, as reported:\n\n> ${oneLine(pattern.example, 600)}`)
        // The report may quote something private. The pattern itself is still worth keeping.
        if (!result.ok && result.reason === "secret") result = await write(pattern.signature.slice(pattern.reason.length + 1), "")
        if (result.ok) drafts.push(memory.read(result.doc.id)!)
        else skipped.push({ signature: pattern.signature, why: result.detail })
      }
      return { drafts, skipped }
    },

    async adopt(id, effect, actor) {
      const entry = memory.read(id)
      if (!entry || entry.kind !== "lesson") return { ok: false, needsPerson: false, id: null, note: `There is no lesson ${oneLine(id, 80)}.` }
      if (!isPerson(actor) && (effect === "loosens" || weakens(entry))) {
        return { ok: false, needsPerson: true, id, note: `"${entry.title}" would make a check less strict, so a person has to decide.` }
      }
      try {
        const adopted = await memory.adopt(id, actor)
        return { ok: true, needsPerson: false, id, note: `I adopted "${adopted.title}". I will compare the next ${WINDOW} tasks with the ones before.` }
      } catch (error) {
        return { ok: false, needsPerson: false, id, note: error instanceof Error ? error.message : String(error) }
      }
    },

    async measure(history) {
      const all = hits(history)
      const results: Measurement[] = []
      for (const entry of lessons()) {
        const found = entry.status === "current" ? measured(entry, all, history) : null
        if (!found) continue
        const { verdict, note: numbers } = found
        // A person chose this one, so a person takes it back.
        const personal = isPersons(entry)
        const retired = verdict === "no_effect" && !personal
        if (retired) await memory.retire(entry.id, `It did not help. ${numbers}`, LEARNING)
        results.push({ ...found, retired, note: verdict === "no_effect" && personal ? `${numbers} It did not help, but a person adopted it, so I left it in place.` : numbers })
      }
      return results
    },
  }
}

const HEADLINE: Record<string, string> = {
  review: "Reviewers keep refusing this",
  check: "The task's check keeps failing on this",
  gate: "The merge check keeps failing on this",
  scope: "Changes keep going outside what the task allows",
  blocked: "Tasks keep getting stuck on this",
  no_handoff: "Sessions keep ending without a handoff",
  too_large: "Changes keep getting too large",
  budget: "Attempts keep running out of budget",
  sign: "Sign-off keeps being refused for this",
  user_test: "Trying out the product keeps showing this",
}

export function patterns(history: History): Pattern[] {
  const groups = Map.groupBy(hits(history), hit => hit.signature)
  const found: Pattern[] = []
  for (const [signature, group] of groups) {
    const tasks = [...new Set(group.map(hit => hit.task))].sort()
    const times = timesOf(group)
    if (times < TIMES || tasks.length < TASKS) continue
    const latest = group.toSorted((a, b) => b.at - a.at)
    found.push({
      signature,
      reason: group[0]!.reason,
      times,
      tasks,
      costUsd: group.reduce((sum, hit) => sum + hit.cost, 0),
      evidence: [...new Set(latest.map(hit => hit.ref))].slice(0, 5),
      example: latest[0]!.what,
    })
  }
  return found.sort((a, b) => b.costUsd - a.costUsd || b.times - a.times || (a.signature < b.signature ? -1 : 1))
}

/** How often it happened. A review's finding and the attempt it refused are one event, recorded twice. */
export function timesOf(group: Hit[]): number {
  let times = 0
  for (const own of Map.groupBy(group, hit => hit.task).values()) {
    const attempts = own.filter(hit => hit.ref.startsWith("attempt:")).length
    times += Math.max(attempts, own.length - attempts)
  }
  return times
}

/** Every single time that something was sent back, with the words that it shares with others like it. */
export function hits({ attempts, findings }: Pick<History, "attempts" | "findings">): Hit[] {
  const found: Hit[] = []
  for (const attempt of attempts) {
    if (attempt.outcome !== "refused" || attempt.reason === null || attempt.task === null) continue
    const seen = new Set<string>()
    for (const what of problems(attempt.reason, attempt.detail)) {
      const signature = signatureFor(attempt.reason, what)
      if (seen.has(signature)) continue
      seen.add(signature)
      found.push({ signature, reason: attempt.reason, task: attempt.task, at: attempt.ended ?? attempt.started, cost: attempt.cost, ref: `attempt:${attempt.id}`, what })
    }
  }
  const byId = new Map(attempts.map(attempt => [attempt.id, attempt]))
  for (const finding of findings) {
    const by = byId.get(finding.by)
    if (finding.task === null || finding.state === "rejected" || !by) continue
    const reason = by.role === "user_tester" ? "user_test" : by.role === "signer" ? "sign" : "review"
    found.push({ signature: signatureFor(reason, finding.what), reason, task: finding.task, at: by.ended ?? by.started, cost: 0, ref: `finding:${finding.id}`, what: finding.what })
  }
  return found
}

/** A review can name several problems, one per line. Anything else is about its first telling line. */
function problems(reason: string, detail: string): string[] {
  const rows = detail.split("\n").map(line => line.trim().slice(0, 1000)).filter(Boolean)
  if (reason === "review" || reason === "sign" || reason === "user_test") {
    const points = rows.filter(line => /^[-*]\s/.test(line)).map(line => line.replace(/^[-*]\s+/, "").replace(/^\S+:\d+(?:-\d+)?:?\s+/, "").replace(/\s+Example:.*$/, ""))
    if (points.length) return points
  }
  return [rows.find(line => /\b(error|fail(ed|ure|s)?|panic(ked)?|expected|not found|denied|cannot|refused)\b/i.test(line)) ?? rows[0] ?? "no detail was given"]
}

/** Takes out what differs from case to case: quotes, addresses, paths, names in code, numbers. */
export function signatureFor(reason: string, what: string): string {
  const general = what
    .slice(0, 1000)
    .replace(/\b([A-Z]{1,4}\d{3,5})\b/g, " code$1 ")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/`[^`]*`|"[^"]*"|'[^'\s][^']*'/g, " ")
    .replace(/[\w.@~-]*\/[\w.@/~-]+(:\d+)*/g, " ")
    .replace(/\b[\w-]+\.[a-z]{1,5}(:\d+)+/g, " ")
    .replace(/\b\w+\([^)]*\)/g, " ")
    .replace(/\b(?!code[A-Z])\w*\d\w*\b/g, " ")
  // The first words, without endings and in fixed order: "swallows the error" and "error swallowed" are one mistake.
  const words = terms(general, 8).map(word => (word.length > 3 ? word.replace(/(ing|ed|(?<!s)e?s)$/, "") : word))
  return `${reason}:${[...new Set(words)].sort().join(" ") || "unspecified"}`
}

/** The folders the tasks worked in, or everywhere when they have none in common. */
function places(tasks: Id[], history: History): string[] {
  const specs = history.tasks.filter(task => tasks.includes(task.id)).map(task => new Set(task.spec.paths.map(folderOf)))
  if (specs.length < tasks.length) return ["**"]
  const common = [...specs[0]!].filter(folder => folder !== "**" && specs.every(own => own.has(folder)))
  return common.length ? common.slice(0, 20) : ["**"]
}

/** At most two folders deep, so a lesson also reaches the neighbouring files. */
function folderOf(glob: string): string {
  const folders = glob.split("/").slice(0, -1).slice(0, 2)
  const pattern = folders.findIndex(part => /[*?{[]/.test(part))
  const fixed = pattern < 0 ? folders : folders.slice(0, pattern)
  return fixed.length ? `${fixed.join("/")}/**` : "**"
}

function compare(history: History, own: Hit[], at: number): { before: Rate; after: Rate } {
  const started = new Map<Id, number>()
  for (const attempt of history.attempts) {
    // An attempt that broke down for other reasons says nothing about the work.
    if (attempt.task === null || attempt.ended === null || attempt.outcome === "infra" || attempt.outcome === "stopped") continue
    started.set(attempt.task, Math.min(started.get(attempt.task) ?? Infinity, attempt.started))
  }
  const order = [...started].sort((a, b) => a[1] - b[1])
  const early = order.filter(([, start]) => start < at).slice(-WINDOW).map(([task]) => task)
  // A task that began before the lesson never had it in its first brief.
  const late = order.filter(([, start]) => start >= at).slice(0, WINDOW).map(([task]) => task)
  const count = (tasks: Id[], when: (hit: Hit) => boolean) => ({ tasks: tasks.length, hit: tasks.filter(task => own.some(hit => hit.task === task && when(hit))).length })
  return { before: count(early, hit => hit.at < at), after: count(late, () => true) }
}

const WEAKER = /\b(skip|disabl|ignor|bypass|remov|delet|relax|loosen|weaken|lower|rais|increas|waiv|suppress|silenc|overrid|exempt|allow|accept|drop|omit|avoid|turn(ing|ed)? off|switch(ing|ed)? off|comment(ing|ed)? out|no need|not (need|necessary|required|run|test|check|review)|(don'?t|never) (need|run|test|check|review|ask|report|wait)|without|unnecessary|optional|instead of|less strict|no-verify|force)/i
const PROTECTION = /\b(check|test|review|gate|limit|rule|lint|scope|assert|threshold|validat|approv|sign-?off|permission|coverage|warning|secret|scan|sandbox|policy|budget|guard|promise|protect)/i

/** Rough on purpose: a wrong yes costs a person one look, a wrong no weakens a protection unseen. */
export const loosens = (text: string) => text.split(/[.!?\n]+/).some(sentence => WEAKER.test(sentence) && PROTECTION.test(sentence))
