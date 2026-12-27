// The judges and the rescuer. They get what the engine has on record, answer
// with text, and touch nothing. What they write goes into the thread of the
// task in their own words.

import type { Finding, Held, Id, ModelPick, Principal } from "../contract"
import { heldUnder, LeaseLost, type Lease, type Result } from "../core"
import { lostTests } from "../git/lost"
import { authorsOf, independent, pickName } from "../judges"
import { type Judged, type ReviewInput, reviewChange, signChange } from "../plan/review"
import { rescueTask } from "../plan/rescue"
import type { PlanStore, PlanTask } from "../plan/tasks"
import type { Asking } from "./sessions"
import { withMore } from "../text"
import { codeOf, judgedChange, onlyTests, post, refused, taskOf, type StepDeps } from "./shared"

export function createJudging(deps: StepDeps) {
  const { store, kernel, journal, profile, sources, sessions, clock } = deps

  /** Everything a judge may know. What the author said about the work is not in it. */
  function input(lease: Lease, role: "reviewer" | "signer"): ReviewInput {
    const { id, spec, goal } = taskOf(store, lease), tests = store.change(id, "tests")?.patch ?? null, code = codeOf(store, id), held = tests !== null && onlyTests(code), roles = new Map(store.attemptsOf(id).map(attempt => [attempt.id, attempt.role]))
    return {
      goal, task: id, spec, assertions: store.contract(goal)!.assertions.filter(assertion => spec.fulfils.includes(assertion.id)), stage: "code",
      ...(held ? { tests: null, change: tests, holds: JSON.parse(store.setting(heldUnder(id)) ?? "[]") as Held[] } : { tests, change: code.patch }),
      earlier: store.findings(goal).filter(finding => finding.task === id && roles.get(finding.by) === role),
      answers: answersOn(goal, id), assumed: store.contract(goal)!.assumed ?? [],
    }
  }

  const answersOn = (goal: Id, task: Id) => store.answers(goal, task).map(answer => answer.question)

  function settle(judged: Exclude<Judged, { result: "infra" }>, before: ReviewInput): Result {
    const known = new Map(before.earlier.map(finding => [finding.id, finding])), actor = sessions.actorOf(judged.attempt), fresh: Finding[] = []
    store.write(() => {
      for (const finding of judged.findings) {
        const old = known.get(finding.id)
        if (!old) {
          const id = store.addFinding(before.goal, finding)
          fresh.push(finding)
          if (finding.state !== "open") store.setFinding(id, finding.state, judged.why)
        }
        else if (old.state !== finding.state) store.setFinding(old.id, finding.state, judged.why)
      }
    })
    const open = [...judged.findings.filter(finding => known.has(finding.id)), ...fresh].filter(finding => finding.state === "open").map(finding => `${finding.where}: ${finding.what} ${finding.example}`)
    const said = [judged.why, ...open].join("\n\n")
    post(store, actor, before.task, judged.result === "refused" ? "finding" : "decision", withMore(judged.says, said))
    if (judged.result === "accepted") return { kind: "ok", note: judged.why }
    // With only tests before them, a finding about anything else is for somebody who writes code.
    const tests = new Set(before.holds ? before.change.files.map(file => file.path) : []), places = judged.findings.filter(finding => finding.state === "open").map(finding => finding.where.replace(/:\d.*$/, "").trim())
    // Nobody who writes code may bring back a test that whoever wrote the tests took away.
    const gone = new Set(before.holds ? [] : lostTests([before.tests]).map(({ path }) => path)), back = places.length > 0 && places.every(place => gone.has(place))
    // Whoever has to do something about it hears from whoever found it.
    const made = store.change(before.task, back ? "tests" : "code")
    if (made) deps.letter({ kind: "refused", from: store.attempt(judged.attempt)!.seat, to: store.attempt(made.attempt)!.seat, goal: before.goal, task: before.task, findings: said })
    return { kind: "refused", reason: "review", detail: said, ...(back ? { maker: "tests" as const } : before.holds && places.some(place => !tests.has(place)) ? { maker: "code" as const } : {}) }
  }

  /** Two colleagues did not agree, and another judge was asked to look at the same change. The judge is not told: the finding stands among the earlier ones. */
  async function again(lease: Lease, judge: () => Promise<Result>): Promise<Result> {
    const { seat, role } = store.attempt(lease.attempt!)!, look = store.looksAgain(lease.task!), asked = look?.between.some(one => one.startsWith(`${role}-`)) ? look : null
    if (asked) store.looksNow(asked.id, seat)
    const result = await judge()
    if (asked && (result.kind === "ok" || (result.kind === "refused" && !["no_handoff", "blocked"].includes(result.reason)))) store.lookedAt(asked.id, judgedChange(store, lease.task!).patch.digest)
    return result
  }

  /** Whether this model did none of the work, as far as its provider lets anybody know. */
  const apart = (pick: ModelPick, authors: ModelPick[]): boolean => { const as = store.knownAs(pick); return independent(as, authors).length === as.length }
  /** This one may not judge it. Somebody else is asked while there is one; otherwise nothing goes through. */
  const passOn = (role: "reviewer" | "signer", authors: ModelPick[], detail: string): Result =>
    authors.length && profile.roles[role].some(other => apart(other, authors)) ? { kind: "infra", detail, cause: "model" } : refused("blocked", `${detail} Add another ${role} model to the project profile.`, true)
  const allMade = (what: string, authors: ModelPick[]): string => `Every model that may ${what} also worked on this task (${[...new Set(authors.map(pickName))].join(", ")}).`

  async function review(lease: Lease, asking: Asking): Promise<Result> {
    await deps.head()
    const known = input(lease, "reviewer"), { pick } = store.attempt(lease.attempt!)!, authors = authorsOf(store.attemptsOf(known.task))
    if (profile.judges === "other-model" && !apart(pick, authors)) return passOn("reviewer", authors, allMade("review", authors))
    const judged = await reviewChange({ models: asking }, known, pick)
    if (judged.result === "infra") return unanswered(judged)
    // A provider may give a question to another model than was asked for. When that one also did the work, its verdict does not count.
    if (profile.judges === "other-model" && !independent([{ ...pick, model: judged.model }], authors).length) return passOn("reviewer", authors, `${pickName(pick)} was asked, but ${judged.model} answered, and that model also did the work. Its verdict does not count.`)
    return settle(judged, known)
  }

  async function sign(lease: Lease, asking: Asking): Promise<Result> {
    await deps.head()
    const known = input(lease, "signer"), { pick } = store.attempt(lease.attempt!)!, authors = authorsOf(store.attemptsOf(known.task))
    if (profile.judges === "other-model" && !apart(pick, authors)) return passOn("signer", authors, allMade("sign", authors))
    const judged = await signChange({ models: asking }, known, { authors, signers: [pick], judges: profile.judges })
    // Whoever answered in its place is on record by now, so this one is no longer among those who may.
    if (judged.result === "no_signer") return passOn("signer", authors, judged.detail)
    if (judged.result === "infra") return unanswered(judged)
    const settled = settle(judged, known)
    return settled.kind === "refused" ? { ...settled, reason: "sign" } : settled
  }
  const unanswered = (judged: Extract<Judged, { result: "infra" }>): Result =>
    judged.cause === "unusable" ? refused("no_handoff", judged.detail) : { kind: "infra", detail: judged.detail, cause: "model" }

  /** The plan as planning code sees it; every change still goes through the kernel. */
  const planStore = (lease: Lease, actor: Principal): PlanStore => ({
    plan: goal => store.tasks(goal).map(({ id, spec, status }): PlanTask => ({ id, spec, status })),
    change(goal, change, { summary, why, task }) {
      if (!journal.holds(lease)) throw new LeaseLost("This rescue was stopped.")
      const result = kernel.reshape(goal, { update: change.update.map(({ id, spec }) => ({ id, spec })), add: change.add.map(({ id, spec }) => ({ id, spec })), cancel: change.cancel }, { summary, why, task }, actor)
      if (result.ok) for (const added of change.add) post(store, actor, added.id, "kickoff", added.kickoff ?? "")
      return result
    },
  })

  async function rescue(lease: Lease, asking: Asking): Promise<Result> {
    const { id, goal, spec } = taskOf(store, lease), attempts = store.attemptsOf(id).filter(attempt => attempt.id !== lease.attempt), actor = sessions.actorOf(lease.attempt!)
    const revision = await deps.head()
    const { pick } = store.attempt(lease.attempt!)!
    const rescued = await rescueTask({ models: asking, store: planStore(lease, actor), correct: (of, changed, decision) => { if (!journal.holds(lease)) throw new LeaseLost("This rescue was stopped."); return kernel.correct(of, changed, decision, actor) }, newId: store.newTaskId, now: clock.now, actor }, {
      goal, task: id, attempts, handoffs: attempts.map(attempt => store.handoff(attempt.id)).filter(handoff => handoff !== null), findings: store.findings(goal).filter(finding => finding.task === id),
      output: attempts.findLast(attempt => attempt.outcome === "refused")?.detail ?? "", tests: store.change(id, "tests")?.patch ?? null, change: store.change(id, "code")?.patch ?? null,
      past: store.rescues(id), answers: answersOn(goal, id), rules: { contract: store.contract(goal)!, profile, files: sources.index.files(revision).map(file => file.path) }, rescuers: [pick],
      checkers: [...profile.roles.reviewer.filter(other => apart(other, [pick])), ...(profile.judges === "same-model" ? profile.roles.reviewer : [])], judges: profile.judges,
    })
    if (rescued.result === "infra") return { kind: "infra", detail: rescued.detail, cause: "model" }
    if (rescued.result === "not_applied") {
      // The rescuer did its work, so it counts as a round. The next one reads why its plan could not be carried out.
      store.addRescue(lease.attempt!, id, rescued.rescue)
      return refused("blocked", `The change to the plan could not be carried out: ${rescued.detail}`)
    }
    if (rescued.result === "parked") {
      post(store, rescued.own ? actor : "system", id, rescued.own ? "decision" : "notice", rescued.reason)
      return refused("blocked", rescued.reason, true)
    }
    store.addRescue(lease.attempt!, id, rescued.rescue)
    const maker = attempts.findLast(attempt => ["tester", "coder", "senior"].includes(attempt.role))
    if (maker) deps.letter({ kind: "rescued", from: store.attempt(lease.attempt!)!.seat, to: maker.seat, goal, task: id, findings: [rescued.rescue.cause, rescued.rescue.instruction].filter(text => text?.trim()).join("\n\n") })
    if (rescued.result === "new_approach") {
      store.addDecision(rescued.decision)
      post(store, actor, id, "decision", withMore(rescued.says, rescued.instruction))
      return { kind: "ok", note: rescued.rescue.cause, ...(rescued.newTests && spec.testPaths.length ? { restart: "tests" as const } : {}) }
    }
    post(store, actor, id, "decision", withMore(rescued.says, rescued.result === "correct" ? `${rescued.rescue.cause} ${rescued.rescue.instruction}` : rescued.rescue.cause))
    // The tests were written for something that could not be true.
    if (rescued.result === "correct") return { kind: "ok", note: rescued.rescue.cause, ...(store.task(id)!.spec.testPaths.length ? { restart: "tests" as const } : {}) }
    // Tests written for the old task may ask for what the new one no longer says.
    const now = store.task(id)!.spec, asksOther = (["goal", "accept", "testPaths", "fulfils", "check"] as const).some(field => JSON.stringify(now[field]) !== JSON.stringify(spec[field]))
    return { kind: "ok", note: rescued.rescue.cause, ...(asksOther && now.testPaths.length ? { restart: "tests" as const } : {}) }
  }

  return { review: (lease: Lease, asking: Asking) => again(lease, () => review(lease, asking)), sign: (lease: Lease, asking: Asking) => again(lease, () => sign(lease, asking)), rescue }
}
