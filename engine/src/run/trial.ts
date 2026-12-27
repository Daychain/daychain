// An earlier task once more, from the commit where it began, with the same model
// and the same tests, but with what the factory made for itself. It goes up to
// the gate and never further: nothing of it is stored as a change or merged.
//
// Two runs can only be compared when nothing else is different. So the second one
// gets what was known when the first one began: no later attempt, note or answer.

import { Database } from "bun:sqlite"
import type { ResolvedFactory } from "../../../factory/src/contract"
import type { Earlier, TrialRun, Workshop as GrowWorkshop } from "../../../extend/contract"
import type { Attempt, Id, Millis, ModelPick, Patch, SeatSkill } from "../contract"
import { writeGrant, type Lease, type TaskRow } from "../core"
import type { Work } from "../context/access"
import { buildBrief, type BriefSources } from "../context/brief"
import { toldBy } from "../look/brief"
import { createSkills } from "../memory/skills"
import type { MemoryStore } from "../memory/store"
import { TOOLS as TALKS } from "../talk/turns"
import { noted } from "../tools/ledger"
import { listFiles } from "./collect"
import { lacks, type Making, startOf } from "./make"
import type { Own } from "./own"
import type { Asking } from "./sessions"
import { carry, type StepDeps } from "./shared"

type Maker = "coder" | "senior"
type First = { attempt: Attempt & { role: Maker }; task: TaskRow; revision: string; tests: Patch | null; passed: boolean }

/** These tools would leave something behind in the record of a task that is long over. */
const LEAVES = new Set([...TALKS, "ask", "memory_propose", "memory_dispute"])
/** Whoever was refused by a person's or a model's judgement had passed the gate, and further than that the second run does not go. */
const AFTER_GATE = new Set(["review", "sign", "user_test"])

export type TrialDeps = {
  making: Pick<Making, "bring" | "handedIn" | "prove">
  /** Why this model cannot work here at all, or null. */
  gone(pick: ModelPick): string | null
  /** Why it cannot work just now, or null. */
  blocked(pick: ModelPick): string | null
  /** Keeps an old commit ready to be searched while this runs. */
  indexed<T>(revision: string, work: () => Promise<T>): Promise<T>
}

export function createTrial(deps: StepDeps, own: Own, { making, gone, blocked, indexed }: TrialDeps): Pick<GrowWorkshop, "again" | "earlier"> & { /** What one attempt has in the place of what everybody has. */ instead(attempt: number): Partial<BriefSources> } {
  const { store, journal, profile, repository, sources, sessions, workshop } = deps
  const inside = new Map<number, Partial<BriefSources>>()

  /** The first real try with the tests that still judge the task. A task that was asked differently since cannot be done again. */
  async function first(id: Id): Promise<First | null> {
    const task = store.task(id), tests = task && store.change(id, "tests"), change = task && store.change(id, "code")
    const attempt = store.attemptsOf(id).find((one): one is First["attempt"] => (one.role === "coder" || one.role === "senior") && one.id > (tests?.attempt ?? 0) && one.ended !== null && (one.outcome === "accepted" || (one.outcome === "refused" && one.reason !== "tests" && one.reason !== "too_large")))
    if (!task || !attempt) return null
    const start = stepsOf(attempt).find(step => step.step === "prepare")?.data as Partial<ReturnType<typeof startOf>> | null | undefined
    // One that went on from somebody else's work says nothing about beginning from nothing.
    if (!start?.revision || start.on || start.spec !== startOf("", task.spec, { on: false }).spec || !(await repository.holds(start.revision))) return null
    const passed = attempt.outcome === "accepted" ? change?.attempt === attempt.id && change.checked !== null : AFTER_GATE.has(attempt.reason ?? "")
    // It handed something in, and nobody has checked it yet.
    if (attempt.outcome === "accepted" && !passed) return null
    const then = tests && await carry(repository, tests, start.revision)
    return then && !then.ok ? null : { attempt, task, revision: start.revision, tests: then?.patch ?? null, passed }
  }
  const stepsOf = (attempt: Attempt) => { const lease = store.leaseOfAttempt(attempt.id); return lease === null ? [] : store.steps(lease) }

  /** What it took, counted in the same way for both runs: the session alone, because the computer and the checks take what they take. */
  function took(attempt: Attempt): Pick<TrialRun, "usd" | "minutes" | "turns"> {
    const steps = stepsOf(attempt), at = (name: string): Millis | undefined => steps.find(step => step.step === name)?.at, from = at("prepare") ?? attempt.started, to = at("session") ?? attempt.ended ?? from
    return { usd: store.spentInLease(store.leaseOfAttempt(attempt.id) ?? 0), minutes: Math.max(0, to - from) / 60_000, turns: store.toolCalls(attempt.id).length }
  }

  async function earlier(id: Id): Promise<Earlier | null> {
    const found = await first(id)
    // With a model that is gone it would be another task.
    if (!found || gone(found.attempt.pick)) return null
    const { attempt, passed } = found
    return { from: "record", attempt: attempt.id, passed, ...took(attempt), findings: store.findings(attempt.goal).filter(finding => finding.task === id && store.attempt(finding.by)?.role === "reviewer" && finding.by > attempt.id && finding.by < (nextOf(id, attempt) ?? Infinity)).length, used: false, pick: attempt.pick }
  }
  const nextOf = (id: Id, attempt: Attempt): number | undefined => store.attemptsOf(id).find(one => one.id > attempt.id && (one.role === "coder" || one.role === "senior"))?.id

  /** Everything as it was when the first run began. */
  function workThen({ attempt, task, revision, tests }: First): Work {
    const goal = store.goal(task.goal)!, attempts = store.attemptsOf(task.id).filter(one => one.id < attempt.id), known = new Set(attempts.map(one => one.id))
    return {
      revision, goal: { id: goal.id, title: goal.title, body: goal.body }, task, contract: store.contracts(goal.id).findLast(contract => contract.frozenAt <= attempt.started) ?? null, attempts,
      handoffs: attempts.map(one => store.handoff(one.id)).filter(handoff => handoff !== null), findings: store.findings(goal.id).filter(finding => known.has(finding.by)),
      tests, change: null, message: null, thread: store.messagesOn(task.id).filter(message => message.at < attempt.started), answers: store.answers(goal.id, task.id).filter(answer => answer.at < attempt.started).map(answer => answer.question),
    }
  }

  async function run(lease: Lease, asking: Asking, found: First, factory: ResolvedFactory): Promise<{ passed: boolean; detail: string; used: boolean } | { lost: string; model: boolean }> {
    const { attempt: before, task: { id, spec }, revision, tests } = found, attempt = store.attempt(lease.attempt!)!, { role } = before, work = workThen(found)
    const now = sources.crew?.seats[role].skills ?? [], fresh = new Set(factory.crew[role].skills.filter(skill => !now.some(other => sameSkill(skill, other))).map(skill => skill.name))
    const own = profile.recipe.checks, theirs = (factory.projects.find(project => project.profile.repo === profile.repo) ?? (factory.projects.length === 1 ? factory.projects[0] : undefined))?.profile.recipe.checks ?? own, freshChecks = Object.keys(theirs).filter(name => JSON.stringify(theirs[name]) !== JSON.stringify(own[name])).map(name => JSON.stringify(noted(theirs[name]!)))
    // Kept nowhere: this run says nothing about which skills of the factory are used.
    const loads = new Database(":memory:"), opened = new Set<string>(), crew = { ...sources.crew, seats: factory.crew, manner: factory.manner }
    const other: Partial<BriefSources> = {
      crew, memory: sources.memory && until(sources.memory, before.started), project: { ...sources.project, checks: theirs },
      skills: createSkills({ db: loads, crew, now: deps.clock.now, used: (skill, _attempt, what) => { if (what === "opened") opened.add(skill) } }),
    }
    inside.set(attempt.id, other)
    try {
      const brief = buildBrief({ ...sources, ...other }, role, work, deps.models.facts(attempt.pick).contextTokens)
      if (!brief.ok) return { passed: false, detail: brief.reason, used: false }
      const grant = writeGrant(role, id, spec, profile), large = await workshop.tooLarge(revision)
      journal.intent(lease, "prepare", startOf(revision, spec, { on: false }))
      const made = await workshop.withChecks(deps.computerName(lease), revision, tests ? [tests] : [], theirs, async place => {
        const files = await listFiles(place.computer)
        journal.done(lease, "prepare")
        journal.intent(lease, "session")
        const ended = await sessions.start({ lease, attempt: attempt.id, grant: { ...grant, tools: grant.tools.filter(tool => !LEAVES.has(tool)), sayTo: "none", memory: "read" }, pick: attempt.pick, computer: place.computer, system: brief.brief.system, brief: brief.brief.text + lacks(large), work, asking, told: toldBy(brief.brief, { role, work, memory: other.memory ?? null, skills: other.skills!.list(role) }) })
        journal.done(lease, "session")
        store.addHandoff(ended.handoff)
        if (ended.end === "crashed" || ended.end === "unavailable") return { lost: ended.detail, model: true }
        if (ended.end === "limit" || (ended.end === "stopped" && store.spentOnGoal(lease.goal) >= store.goal(lease.goal)!.budgetUsd)) return { failed: "It took much more than the first time." }
        if (ended.end === "stopped") return { lost: ended.detail, model: false }
        if (ended.end === "blocked") return { failed: ended.detail }
        journal.intent(lease, "collect")
        const found = await making.bring(place, revision, files), patch = "kind" in found ? found : making.handedIn(found, { revision, spec, part: "code", tests, earlier: null })
        journal.done(lease, "collect")
        return "kind" in patch ? { failed: patch.detail } : { patch }
      })
      if ("lost" in made) return { lost: made.lost!, model: made.model! }
      const used = [...fresh].some(name => opened.has(name)) || (store.handoff(attempt.id)?.commands ?? []).some(({ command }) => freshChecks.includes(JSON.stringify(command)))
      if (!made.patch) return { passed: false, detail: made.failed!, used }
      journal.intent(lease, "check")
      const fault = await making.prove(lease, revision, [...(tests ? [tests] : []), made.patch], spec)
      journal.done(lease, "check")
      return { passed: !fault, detail: fault?.detail ?? "", used }
    } finally { inside.delete(attempt.id); loads.close() }
  }

  return {
    earlier,
    instead: attempt => inside.get(attempt) ?? {},
    async again({ task, factory, usd }) {
      const found = await first(task), pick = found?.attempt.pick
      if (!found || !pick) throw new Error(`${task} cannot be done again: how it began is not known any more.`)
      return own.order<TrialRun>({
        role: found.attempt.role, usd, choose: () => blocked(pick) ?? { pick, p: 0, n: 0, source: "only", why: "The same model as the first time." },
        async work(lease, asking) {
          const ran = await indexed(found.revision, () => run(lease, asking, found, factory))
          if ("lost" in ran) return { result: ran.model ? { kind: "infra", detail: ran.lost, cause: "model" } : { kind: "stopped", detail: ran.lost } }
          const attempt = store.attempt(lease.attempt!)!, { passed, detail, used } = ran
          return { result: passed ? { kind: "ok", note: `${task} went well when it was done again.` } : { kind: "refused", reason: "gate", detail }, value: { from: "new", attempt: attempt.id, passed, ...took(attempt), findings: 0, used } }
        },
      })
    },
  }
}

/** Where a skill came from says nothing about what it says. */
const sameSkill = (a: SeatSkill, b: SeatSkill): boolean => JSON.stringify([a.name, a.description, a.body, a.files.map(({ path, text }) => [path, text])]) === JSON.stringify([b.name, b.description, b.body, b.files.map(({ path, text }) => [path, text])])

/** The notes that were there at a moment. A lesson from the very task that is done again would help it more than anything new. */
function until(memory: MemoryStore, at: Millis): MemoryStore {
  const known = <T extends { at: Millis }>(entries: T[]): T[] => entries.filter(entry => entry.at < at), read: MemoryStore["read"] = id => { const entry = memory.read(id); return entry && entry.at < at ? entry : null }
  return { ...memory, read, all: () => known(memory.all()), search: (text, options) => known(memory.search(text, options)) }
}
