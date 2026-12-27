// The two ends of a goal: agreeing what done means and cutting it into tasks,
// and having somebody use the merged product to see whether it is true.

import type { Verdict } from "../computer/contract"
import type { Assertion, Computer, Id, ModelPick, ValidationRun } from "../contract"
import { type Flaw, LeaseLost, triedUnder, type Lease, type Result } from "../core"
import { matches } from "../core/globs"
import { alike, plannersWith } from "../judges"
import { type ContractStore, freeze, intact, surfacesOf, type Underway, writeContract } from "../plan/contract"
import { createTasks, planTasks } from "../plan/tasks"
import { type Known, type Missing, NoWay, type OwnTests } from "../validate/user-testing"
import { QUIN } from "../talk/names"
import { behind, withBegun, withFailed, withTasks } from "./begun"
import { together } from "./carried"
import { type Course, coursesOf, ownTests, underNow } from "./earlier"
import { freshComputers } from "./fresh"
import { proofFault } from "./proof"
import { createWholeReview } from "./whole"
import { type Asking, type Report, StoppedError } from "./sessions"
import { post, refused, type StepDeps } from "./shared"
import { EnvironmentError, ProjectError } from "./workshop"

/** Has the merged product used the way a person would. It gets the running place and the agreed behaviours, never a path to the source. */
export type UserTest = (o: { assertions: Assertion[]; computer: Computer; /** Call it after each behaviour with what came of it. When the product was used, the next one gets a fresh one, as soon as `computer` is started because it is not ready. */ tried(verdict: Verdict, used: boolean): void; /** What nobody could try in an earlier run. No model is asked about it again, only the project's own tests. */ beyond: Verdict[]; /** How what the goal left open was read when it was agreed. */ assumed: string[]; /** The project's own tests for each behaviour, for what nobody can try. */ shownBy: Record<string, OwnTests[]>; pick: ModelPick; /** Is asked as well when the first one says that nobody can try something. Null: there is no other, so the first is asked twice. */ second: ModelPick | null; /** The commit that is tested. */ revision: string; /** Folder for the proof. Each run keeps its files in a folder of its own there, named after its id. */ evidence: string
  /** Where the people of the product live. */ zone: string; /** What an earlier run found out about preparing the product for a trial. */ ways: { load(key: string): Known | null; keep(key: string, known: Known): void }
  /** Call it before anything is tried with what the product's own instructions give no way to do. True: end with NoWay, because that is repaired first. */ noWay(missing: Missing[]): boolean
  /** Call it when `computer` was made ready for one behaviour alone, so that the next start brings a fresh one. */ spent(): void
  /** Minutes and turns are for the check of one behaviour, the dollars for the whole run. Whoever runs it has to keep to it. */ limits: { minutes: number; turns: number; usd: number }
  /** Call it whenever the model has used something, so that the money counts at once and also when the run fails. `cost` of the run is the total. */ onUsage(use: Report): void
  /** Aborts when the run has to end. What it brings after that does not count. */ signal: AbortSignal }) => Promise<ValidationRun>

/** The model of the user tester fell away before it was done. `run` holds what it saw until then; the rest in it is unproven. */
export class BrokenOff extends Error { constructor(why: string, readonly run: ValidationRun) { super(why) } }

const PRODUCT_BYTES = 24_000
/** The setting that names the large files that were put on record last. */
const LARGE = "project.large"

/** What came of one behaviour, in the words that people read while the rest is still being tried. */
function outcome({ result, by, cannot }: Verdict): string {
  if (result === "fail") return "does not hold"
  if (result === "unproven") return cannot === undefined ? "not seen yet" : "nobody can try it here"
  return by === "tests" ? "shown by the project's own tests" : "holds"
}
function progress(seen: Verdict[], all: number): string {
  const count = (result: Verdict["result"]): number => seen.filter(verdict => verdict.result === result).length
  return `Checking the agreed behaviours in the running product: ${seen.length} of ${all} done, ${count("pass")} hold${count("fail") ? `, ${count("fail")} do not` : ""}${count("unproven") ? `, ${count("unproven")} not proven` : ""}.`
}

export function createGoalWork(deps: StepDeps) {
  const { store, kernel, journal, profile, sources, sessions, workshop, driver, clock } = deps

  async function plan(lease: Lease, asking: Asking): Promise<Result> {
    const row = store.goal(lease.goal)!, goal = withBegun(store, row), attempt = store.attempt(lease.attempt!)!, actor = sessions.actorOf(attempt.id), revision = await deps.head()
    // Before anybody is asked or paid: a project that fits into no computer would fail every task in the same way.
    const large = await workshop.tooLarge(revision).catch(error => { if (error instanceof ProjectError) return error.message; throw error })
    if (typeof large === "string") return refused("blocked", large, true)
    if (large.length && store.setting(LARGE) !== large.join()) {
      store.setSetting(LARGE, large.join())
      store.addDecision({ class: "engineering", by: "system", summary: `Left out of every computer: ${large.join(", ")}`, why: "A file above 100 MB is not copied. Everybody who works on the project is told. What needs it cannot be tried here.", task: null })
    }
    // The chosen model starts, and a correction may go to a stronger one.
    const planners = plannersWith(profile, attempt.pick), { reviewer } = profile.roles
    // One that cannot be reached now is only asked when nobody else can check it.
    const checkers = [...reviewer.filter(pick => sessions.blocked(pick) === null), ...reviewer.filter(pick => sessions.blocked(pick) !== null)]

    const sentBack = kernel.sentBack(goal.id)
    if (!store.contract(goal.id) || sentBack !== null) {
      /** Making the list takes minutes. Whoever waits for it reads what goes on. */
      const say = (text: string): void => { if (journal.holds(lease)) store.setGoal(goal.id, { reason: text }, text) }
      say(sentBack === null ? "What it has to do is written down in points." : "The list is written again with what you said.")
      const contracts: ContractStore = { contracts: id => store.contracts(id),
        freeze: (contract, decisions) => (journal.holds(lease) ? kernel.freeze(contract, decisions, actor) : { ok: false, note: "This planning was stopped.", needsPerson: false, id: null }),
        underway: { load: id => JSON.parse(store.setting(`underway:${id}`) ?? "null") as Underway | null, keep: (id, underway) => { if (journal.holds(lease)) store.setSetting(`underway:${id}`, underway && JSON.stringify(underway)) } } }
      const written = await writeContract({ models: asking, store: contracts, now: clock.now, actor, say }, { goal, zone: store.setting("zone")!, surfaces: surfacesOf(profile.recipe, driver.capabilities.has("desktop")), product: product(revision), files: sources.index.files(revision).map(file => file.path), planners, checkers, judges: profile.judges, sentBack })
      if (!written.ok) return failed(written.why, written.detail, "The model wrote no list of what this has to do that can be used.")
    }
    // The question about the list comes first. The tasks are made in a step of their own, once it is agreed.
    if (kernel.mustAgree(goal.id)) return { kind: "ok" }
    const files = sources.index.files(revision).map(file => file.path)
    // What a goal that has begun was given later is planned by itself. Its other tasks are being made, or are merged.
    const whole = store.contract(goal.id)!, later = kernel.more(goal.id), contract = later ? freeze(goal.id, whole.version, whole.assertions.filter(({ id }) => later.open.includes(id)), whole.frozenAt, whole) : whole, there = later ? store.tasks(goal.id).filter(task => later.tasks.includes(task.id)) : []
    const planned = await planTasks({ models: asking }, { goal: !later ? goal : later.failed ? withFailed(withTasks(goal, there, true), later.failed) : withTasks(goal, there), rules: { contract, profile, files }, planners })
    if (!planned.ok) return failed(planned.why, planned.detail, "The model wrote no plan that can be used.")
    if (!journal.holds(lease)) return { kind: "stopped", detail: "The planning was stopped" }
    const made = await createTasks({ run: (action, by) => { if (!journal.holds(lease)) throw new LeaseLost("This planning was stopped."); return kernel.run(action, by) } }, goal.id, behind(planned.tasks, there.filter(task => task.status !== "done")), actor)
    if (!made.ok) return refused("no_handoff", made.note)
    for (const task of planned.tasks) post(store, actor, made.ids[task.id]!, "kickoff", task.kickoff ?? "")
    return { kind: "ok" }
  }

  /** `plain` is for whoever made the wish. What a program found wrong with the answer stands at the attempt. */
  function failed(why: string, detail: string, plain: string): Result {
    if (why === "infra") return { kind: "infra", detail, cause: "model" }
    // No other model to check with is a gap in the profile, which another try does not close.
    if (why === "not_testable") return refused("nothing_agreed", detail)
    return why === "no_checker" || why === "not_frozen" ? { kind: "infra", detail, cause: "environment" } : why === "unusable" ? { kind: "refused", reason: "no_handoff", detail: plain, tell: detail } : refused("no_handoff", detail)
  }

  /** What the product already says about itself: its own documents, the likeliest first. */
  function product(revision: string): string {
    const names = [/^readme/i, /^agents\.md$/i], files = sources.index.files(revision).filter(file => file.kind === "doc" && file.readable && !file.path.includes("/"))
    const chosen = [...new Set([...names.flatMap(name => files.filter(file => name.test(file.path))), ...files])]
    let text = ""
    for (const file of chosen) if (text.length < PRODUCT_BYTES) text += `${file.path}\n${sources.index.text(revision, file.path) ?? ""}\n\n`
    return text.slice(0, PRODUCT_BYTES)
  }

  const readWhole = createWholeReview(deps)

  /** What the README gives no way to do becomes a repair of whoever made that behaviour, once. Null when that was tried before or nobody may change the README. */
  function unreadyFlaws(goal: Id, missing: Missing[]): Flaw[] | null {
    const tasks = store.tasks(goal), seen = new Set<string>(), closed = store.goal(goal)!.closed || matches("README.md", [...profile.paths.locked, ...profile.paths.promises])
    const flaws = closed ? [] : missing.flatMap(({ assertion, sentence, why }): Flaw[] => {
      const author = tasks.findLast(task => task.status === "done" && task.spec.fulfils.includes(assertion)), what = `The README does not tell the owner how this is done, or it does not work: "${sentence}"`
      if (!author || seen.has(what) || tasks.some(task => task.spec.goal.includes(what))) return []
      seen.add(what)
      return [{ author: author.id, where: "README.md", what, example: `Somebody who only has README.md wants to do this: "${sentence}" They got stuck: ${why} README.md has to say with which command, setting or request such a thing is done, spelled out so that it can be typed, for any value and without repeating this one, and doing it like that has to work.`, paths: ["README.md"] }]
    })
    return flaws.length ? flaws : null
  }

  async function validate(lease: Lease, asking: Asking): Promise<Result> {
    const contract = store.contract(lease.goal)!, { pick, id } = store.attempt(lease.attempt!)!, revision = await deps.head()
    if (!intact(contract)) {
      kernel.halt("integrity", `What was agreed for ${lease.goal} does not match its record any more.`)
      return { kind: "stopped", detail: "What was agreed was changed from outside" }
    }
    const whole = await readWhole(lease, asking, revision)
    if (whole) return "flaws" in whole ? { kind: "ok", ...whole } : whole
    if (asking.halted) return { kind: "stopped", detail: asking.halted }
    const courses = await coursesOf(deps, lease.goal, revision), last = store.validations(lease.goal).at(-1), are = (...which: Course[]) => new Set(contract.assertions.map(({ id }) => id).filter(id => which.includes(courses.get(id)!)))
    const taken = are("shown", "refused"), proven = last && taken.size ? { run: last, ids: taken } : null, assertions = contract.assertions.filter(({ id }) => !taken.has(id))
    journal.intent(lease, "prepare")
    const fresh = await freshComputers(() => workshop.open(deps.computerName(lease), revision, [], true), clock.now)
    try {
      journal.done(lease, "prepare")
      journal.intent(lease, "session")
      const titles = new Map(assertions.map(({ id, title }) => [id, title])), seen: Verdict[] = proven ? proven.run.verdicts.filter(({ assertion }) => proven.ids.has(assertion)) : []
      const tried = (verdict: Verdict, used: boolean): void => {
        if (used) fresh.tried()
        seen.push(verdict)
        if (journal.holds(lease)) store.setGoal(lease.goal, { reason: progress(seen, contract.assertions.length) }, `${verdict.assertion} ${outcome(verdict)}: ${titles.get(verdict.assertion) ?? ""}`)
      }
      const untried = are("beyond"), beyond = last?.verdicts.filter(({ assertion }) => untried.has(assertion)) ?? [], second = profile.roles.user_tester.find(other => !alike(other, pick) && sessions.blocked(other) === null) ?? null
      const shownBy = ownTests(deps, lease.goal, new Set(sources.index.files(revision).map(file => file.path)))
      const known = (): Record<string, Known> => JSON.parse(store.setting(`ways:${lease.goal}`) ?? "{}")
      const ways = { load: (key: string) => known()[key] ?? null, keep: (key: string, found: Known) => { if (journal.holds(lease)) store.setSetting(`ways:${lease.goal}`, JSON.stringify({ ...known(), [key]: found })) } }
      let run: ValidationRun
      try {
        run = await sessions.driven(lease, id, pick, (onUsage, signal) => deps.userTest({ assertions, assumed: contract.assumed ?? [], computer: fresh.computer, tried, beyond, shownBy, pick, second, revision, evidence: deps.evidence, limits: sessions.limits(lease, pick), onUsage, signal, zone: store.setting("zone")!, ways, noWay: missing => unreadyFlaws(lease.goal, missing) !== null, spent: fresh.tried }), done => done.cost)
        const fault = fresh.fault()
        if (fault) throw fault
      } catch (error) {
        if (error instanceof EnvironmentError) throw error
        const flaws = error instanceof NoWay && unreadyFlaws(lease.goal, error.missing)
        if (flaws) return { kind: "ok", flaws }
        // The model fell away halfway. What it proved until then is as good as ever, so the next try goes on from there.
        if (error instanceof BrokenOff && error.run.verdicts.some(({ result }) => result === "pass") && (await proofFault(error.run, revision, deps.evidence)) === null) {
          const all = proven ? await together(contract, error.run, proven, deps.evidence) : error.run
          if (journal.holds(lease)) { store.addValidation(lease.goal, all); store.setSetting(triedUnder(lease.goal), underNow(profile, all)) }
        }
        return error instanceof StoppedError ? { kind: "stopped", detail: error.message } : { kind: "infra", detail: `The product could not be tried out: ${(error as Error).message}`, cause: "model" }
      }
      const wrong = await proofFault(run, revision, deps.evidence)
      if (wrong) return refused("user_test", wrong)
      if (journal.holds(lease)) store.setSetting(triedUnder(lease.goal), underNow(profile, run))
      const broken = run.verdicts.filter(({ result }) => result === "fail").map(({ assertion, observed }) => `${titles.get(assertion) ?? assertion}: ${observed}`)
      if (broken.length && journal.holds(lease)) deps.letter({ kind: "tried", from: store.attempt(id)!.seat, to: QUIN, goal: lease.goal, task: null, findings: broken.join("\n") })
      return { kind: "ok", run: proven ? await together(contract, run, proven, deps.evidence) : run }
    } finally { await fresh.close() }
  }

  return { plan, validate }
}
