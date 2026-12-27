// How work moves. Every step a task or goal can take is decided here, from what
// a step reported, and written in one transaction. The live engine, the kernel
// and recovery after a crash all go through settle(), so they cannot disagree.
//
// An engineering failure never becomes a question. It goes back to a coder, then
// to a rescuer, and at last the task is set aside while other work continues.

import { createHash } from "node:crypto"
import type { ActionResult, Principal, Assertion, Attempt, Checkpoint, Contract, DecisionClass, EngineAction, EngineDecision, Held, Id, Millis, ModelPick, Patch, Profile, RefusalReason, Role, TaskSpec, ValidationRun, Told } from "../contract"
import { lostTests, type Lost } from "../git/lost"
import { authorsOf, independent, judgedItself } from "../judges"
import { redact } from "../secrets"
import { oneLine } from "../text"
import { changeFault, cycle, isPerson, nameOf, personal, isTaskFault, numberless, results, sameTwice, specFaults, TASK_FAULT_LIMIT, touches, uncovered } from "./rules"
import { isTheirs, plainly, sentence } from "./said"
import { LONGEST_HOLD_MS, type JobStage, type Lease, type NewHold, type Part, type Store, type TaskRow } from "./store"
import { heldWork } from "../talk/held"

/** Work that ended before anybody could judge it, on the commit it was made on. Whoever takes over goes on from it. */
export type Left = { patch: Patch; base: string }

export type Result =
  /** The step did its work. Which extra field is needed depends on the step: a patch for tests and code, a commit for a merge, a run for a validation. */
  | { kind: "ok"; patch?: Patch; /** The commit a patch was made on, or the one where it passed the gate. */ base?: string; commit?: string; run?: ValidationRun; /** Instead of a run: what is wrong between the finished parts and has to be repaired before anybody uses the product. */ flaws?: Flaw[]; /** After a rescue: write the tests again first. */ restart?: Part; /** With tests: the product does all of it already, and the tests failed once each of these was taken away. */ holds?: Held[]; note?: string }
  /**
   * The work was judged and is not good enough. `final` when nothing more can be tried, so the task is set aside at once. `whole` is
   * all of what was sent back, for whoever looks why. Nobody goes on from that. `tell` is for whoever goes on, and not for people.
   * `maker`: who has to put it right when that is not to be seen from the step.
   */
  | { kind: "refused"; reason: RefusalReason; detail: string; tell?: string; maker?: Part; final?: boolean; left?: Left; whole?: Left }
  /**
   * Something outside the task failed. A model that cannot be reached comes back; a computer that cannot be made keeps failing the
   * same way. An outage concerns all work alike: the engine waits for its end, and it counts against nobody.
   */
  | { kind: "infra"; detail: string; cause: "model" | "environment" | "outage"; left?: Left }
  | { kind: "stopped"; detail: string; /** The engine itself ends. Nothing went wrong, so the step starts again right away at the next start. */ closing?: true }

/** Something wrong in the finished work as a whole. `author` is the merged task whose repair it becomes. */
export type Flaw = { author: Id; where: string; what: string; example: string; /** Files that the repair may write besides those of its author. */ paths?: string[] }

export type NewTask = { /** An id from newTaskId, or null to let the store choose. */ id: Id | null; spec: TaskSpec; stage?: "ready" | "rescue" }
/** One change to a plan, applied as a whole or not at all. */
export type Reshape = { update: { id: Id; spec: TaskSpec }[]; add: NewTask[]; cancel: Id[] }
export type NewDecision = Omit<EngineDecision, "id" | "at">

/** What a person's answer sets in motion. */
export type Effect =
  | EngineAction
  | { kind: "goal.grow"; goal: Id; change: Reshape; decision: NewDecision }
  | { kind: "goal.close"; goal: Id }
  | { kind: "goal.extend"; goal: Id; budgetUsd: number }
  | { kind: "change.reject"; task: Id; note: string }
  | { kind: "outside.settle"; call: Id; answer: "yes" | "goal" | "no" }
  | { kind: "contract.freeze"; contract: Pick<Contract, "goal" | "version" | "assertions" | "digest"> & Told; decisions: NewDecision[] }


/** How a decision begins that fills in what a goal left open. */
export const ASSUMED = "Assumed: "
/** The same fault in the surroundings this many times in a row will not go away by waiting. */
const SAME_FAULT_LIMIT = 3
/** The setting that names the last commit this engine merged. The branch has to contain it for as long as finished tasks count as finished. */
export const MERGED = "branch.merged"
/** Under this name stands what the last run of a goal was made under, for as long as what it showed may be taken over. */
/** Where it stands what a task found the product doing already. */
export const heldUnder = (task: Id): string => `holds:${task}`
/** The code of a task that needed none. */
const NOTHING: Patch = { text: "", files: [], digest: createHash("sha256").update("").digest("hex") }

/** Where it stands what the planner still has to make tasks of, when more was agreed for a goal that had begun already. */
export const moreUnder = (goal: Id): string => `more:${goal}`
/** `tasks` stay as they are. `open` are the agreed behaviours that nobody works on yet. `failed`: they were planned before, and this came of it. */
export type More = { tasks: Id[]; open: Id[]; failed?: string }
/** Where it stands that a goal was planned once more by itself, with the newest merge of that moment. */
const againUnder = (goal: Id): string => `again:${goal}`
export const triedUnder = (goal: Id): string => `tried:${goal}`
/** After this many pauses in a row the work goes on without the model, also when nothing shows that the model works for others. */
const FAULT_LIMIT = 8
/** Waits 30 seconds, then twice as long each time, up to half an hour. */
export const backoff = (tries: number): Millis => Math.min(LONGEST_HOLD_MS, 30_000 * 2 ** Math.max(0, tries - 1))

export const done = (note: string, id: Id | null = null): ActionResult => ({ ok: true, note, needsPerson: false, id })
export const refuse = (note: string): ActionResult => ({ ok: false, note, needsPerson: false, id: null })
export const asked = (question: Id, note: string): ActionResult => ({ ok: false, note, needsPerson: true, id: question })
/** A person decides it, and nobody was asked yet. */
export const onlyPerson = (note: string): ActionResult => ({ ok: false, note, needsPerson: true, id: null })

const short = (text: string, max = 300): string => oneLine(text, max)
/** How a question names what a change is about, and what approving it means. */
const ABOUT: Partial<Record<DecisionClass, string>> = { promise: " to what customers are promised", legal: " to a licence or legal text", security_lowered: " to how work is checked", release: " to how the product is released", direction: " to the instructions every agent follows" }
const WANTED: Partial<Record<DecisionClass, string>> = { promise: "to keep that promise", legal: "those terms to apply", security_lowered: "work to be judged that way from now on", release: "it to be released that way", direction: "all later work to be done that way" }
/** What came of the last try, for people who do not program. What a machine or a judge said about it stands with the attempt. */
const CAME: Record<RefusalReason, string> = {
  review: "a reviewer still found something wrong", check: "it still failed its tests", gate: "the project still failed its own checks with it", scope: "it needed more than its task allowed", too_large: "it became too large to be judged",
  tests: "its tests could not be met", blocked: "whoever worked on it saw no way to do it", no_handoff: "nobody handed over anything usable", budget: "its money was used up", sign: "whoever looks after what is sensitive refused it", user_test: "it did not work for somebody who used it",
  nothing_agreed: "nothing of it could be agreed in a way that somebody can try",
}
/** A judge that gave no usable verdict. That says nothing about the work it looked at. */
const JUDGE_FAILED: readonly RefusalReason[] = ["no_handoff", "blocked", "budget"]

export function createFlow({ store, profile, now, able = () => true }: { store: Store; profile: Profile; now: () => Millis; /** Whether a model can be used on this machine at all. */ able?(pick: ModelPick): boolean }) {
  const limits = profile.limits
  const capUsd = (): number => Number(store.setting("cap") ?? profile.budgets.dayUsd)
  const mode = (checkpoint: Checkpoint): "ask" | "auto" => (store.setting(`autonomy.${checkpoint}`) as "ask" | "auto" | null) ?? profile.autonomy[checkpoint]

  /** Refused work goes to a senior when every coder model had its tries, and to a rescuer when the seniors had theirs. */
  const coderTries = limits.attemptsPerModel * profile.roles.coder.length, codeTries = coderTries + limits.attemptsPerModel * profile.roles.senior.length
  /** Null for steps that need no model. After enough refusals the work goes to a senior. */
  const roleOf = (task: Pick<TaskRow, "tries">, stage: JobStage): Role | null => {
    if (stage === "code") return task.tries >= coderTries && profile.roles.senior.length ? "senior" : "coder"
    return ({ plan: "planner", validate: "user_tester", tests: "tester", review: "reviewer", sign: "signer", rescue: "rescuer" } as Partial<Record<JobStage, Role>>)[stage] ?? null
  }

  const live = (goal: Id): TaskRow[] => store.tasks(goal).filter(task => task.status !== "canceled")
  const goalOf = (id: Id) => { const goal = store.goal(id); if (!goal) throw new Error(`There is no goal ${id}.`); return goal }
  const taskOf = (id: Id) => { const task = store.task(id); if (!task) throw new Error(`There is no task ${id}.`); return task }
  const withdraw = (...topics: string[]): void => { for (const topic of topics) { const question = store.questionAbout(topic); if (question) store.closeQuestion(question, "withdrawn", null) } }
  const withdrawAll = (about: { goal: Id } | { task: Id }): void => {
    for (const question of store.questions()) if ("task" in about ? question.task === about.task : question.goal === about.goal) store.closeQuestion(question.id, "withdrawn", null)
  }

  /** Where the making of a task starts again: with the tests when it needs some and has none yet. */
  const makerOf = (task: Pick<TaskRow, "id" | "spec">): Part => (task.spec.testPaths.length && (!store.change(task.id, "tests") || needsNoCode(task.id)) ? "tests" : "code")
  /** Whether the product did it already, so that the tests are the whole change and only whoever writes tests can repair it. */
  const needsNoCode = (task: Id): boolean => store.change(task, "code")?.patch.files.length === 0

  // ── Tasks ──────────────────────────────────────────────────────────────────

  /** Waits longer after each failure. `same` counts how often this exact reason came back, so numbers and times in it do not matter. */
  const hold = (row: { heldTries: number; heldWhy: string | null; heldSame: number }, why: string): NewHold => {
    const tries = row.heldTries + 1
    return { why: short(why), retryAt: now() + backoff(tries), tries, same: row.heldWhy !== null && numberless(row.heldWhy) === numberless(short(why)) ? row.heldSame + 1 : 1 }
  }

  /** Whether this many failures in a row are the work's own: the model did other work in the meantime, or it has been too often. */
  const wornOut = (tries: number, own: Attempt[]): boolean => {
    if (tries < SAME_FAULT_LIMIT) return false
    const row = own.slice(own.findLastIndex(attempt => attempt.outcome !== "infra") + 1)
    return tries > FAULT_LIMIT || (row.length >= SAME_FAULT_LIMIT && row.some(attempt => store.workedSince(attempt.pick, row[0]!.started)))
  }

  const holdTask = (task: TaskRow, stage: JobStage, raw: string, cause: "model" | "environment" | "outage"): void => {
    const why = plainly(raw)
    if (cause === "outage") return store.setTask(task.id, { reason: `Waiting: ${short(why)}` }, `Waiting: ${short(why)}`)
    const held = hold(task, why), wait = held.retryAt - now()
    if (cause === "environment" && held.same >= SAME_FAULT_LIMIT) return park(task, `The same problem outside this task came back ${held.same} times: ${why}`)
    if (cause === "model" && !isTheirs(raw) && wornOut(held.tries, store.attemptsOf(task.id))) {
      const often = `This step failed ${held.tries} times in a row: ${why}`
      // Another model cannot help a merge or a check, and a rescue that keeps failing cannot rescue itself.
      return ["rescue", "merge", "check"].includes(stage) ? park(task, often) : rescue(task, often)
    }
    store.setTask(task.id, { held, reason: `${sentence(short(why))} Trying again in ${Math.round(wait / 1000)} seconds.` }, `On hold: ${short(why)}`)
  }

  const park = (task: TaskRow, why: string): void => {
    const reason = `Set aside. ${short(why, 600)}`
    store.setTask(task.id, { stage: "rescue", status: "todo", parked: true, held: null, reason }, reason)
    store.addDecision({ class: "engineering", by: "system", summary: `${task.id} is set aside; other work continues`, why: short(why), task: task.id })
  }

  const rescue = (task: TaskRow, why: string): void => {
    if (task.rescues >= limits.rescueRounds) return park(task, `Every try and rescue failed. Last problem: ${why}`)
    store.setTask(task.id, { stage: "rescue", status: "in_progress", held: null, reason: `Needs a rescue: ${short(why)}` }, `Sent to a rescuer: ${short(why)}`)
  }

  /** What it may cost is used up. The part for judging is kept apart, so this is not found out with a finished change in hand. */
  function outOfTaskBudget(taskId: Id): void {
    const task = taskOf(taskId)
    if (task.parked || task.status === "done" || task.status === "canceled") return
    park(task, `It used up its budget: $${store.spentOnTask(taskId).toFixed(2)} of $${profile.budgets.taskUsd} is spent. Trying it again gives it a new one.`)
    goalProgress(task.goal)
  }

  /** The work itself was refused: back to whoever makes it, or on to a rescuer when the tries are used up. */
  const sendBack = (task: TaskRow, maker: "tests" | "code", reason: RefusalReason, detail: string): void => {
    const all = store.attemptsOf(task.id), rescued = all.findLastIndex(attempt => attempt.role === "rescuer"), failed = all.slice(rescued + 1).filter(attempt => attempt.outcome === "refused")
    const refused = failed.map(attempt => attempt.reason), last = refused.slice(-TASK_FAULT_LIMIT), again = sameTwice(failed.filter(({ role }) => (maker === "tests" ? role === "tester" : role === "coder" || role === "senior")))
    // Whoever writes code and fails twice in the same way makes room for a stronger model at once.
    const tries = again && maker === "code" ? Math.ceil((task.tries + 1) / limits.attemptsPerModel) * limits.attemptsPerModel : task.tries + 1
    // New tests start the coder's tries again, so wrong tests are counted over the whole stretch.
    const stuck = (last.length === TASK_FAULT_LIMIT && last.every(isTaskFault)) || (reason === "tests" && refused.filter(why => why === "tests").length >= TASK_FAULT_LIMIT) || (again && maker === "tests")
    store.setTask(task.id, { stage: maker, status: "in_progress", tries, held: null, reason: `Sent back (${reason}): ${short(detail)}` }, `Sent back (${reason}): ${short(detail)}`)
    if (stuck || tries >= (maker === "tests" ? limits.attemptsPerModel : codeTries)) rescue({ ...task, tries }, detail)
  }

  /**
   * A person's answer counts for work that was made without it. A change that was begun before the answer goes back to whoever
   * writes the code; tests are written again only when the question came from their own session.
   */
  function heard(taskId: Id): void {
    const task = taskOf(taskId), tests = store.change(taskId, "tests"), code = store.change(taskId, "code"), answers = store.answers(task.goal, taskId).filter(answer => answer.question.task === taskId)
    // Work that is being looked at right now ends first; settle() comes back here.
    if (!answers.length || store.leaseOf(taskId) || !["code", "check", "review", "sign", "merge"].includes(task.stage)) return
    const session = (attempt: number) => store.attempt(attempt)!
    const testsAsked = tests && answers.some(({ question }) => question.at >= session(tests.attempt).started && question.at <= session(tests.attempt).ended!)
    const codeUnaware = code && task.stage !== "code" && answers.some(answer => answer.at >= session(code.attempt).started)
    if (!testsAsked && !codeUnaware) return
    withdraw(`change:${taskId}`, `merge:${taskId}`)
    const tested = testsAsked || needsNoCode(taskId), news = `A person answered a question about this task. The ${tested ? "tests are" : "change is"} made again with that answer.`
    store.setTask(taskId, { stage: tested ? "tests" : "code", status: "in_progress", held: null, reason: news }, news)
  }

  /** Tests that were there before and that a change takes away or lets check less. */
  const lostIn = (task: Id): Lost[] => lostTests([store.change(task, "tests")?.patch, store.change(task, "code")?.patch])
  const lostText = (lost: Lost[]): string => lost.map(({ says }) => says).join("; ")
  /** Whether a model that made none of a task can look at it beside the reviewer. */
  const signable = (task: Id): boolean => {
    const signers = profile.roles.signer.filter(able), authors = authorsOf(store.attemptsOf(task))
    return authors.length > 0 && signers.some(pick => profile.judges === "same-model" || independent(store.knownAs(pick), authors).length === store.knownAs(pick).length)
  }

  /** After the checks and the review: who still has to agree, in this order: signer, person, merge. `unsigned` when nobody could be found who may sign what is not sensitive. */
  function proceed(taskId: Id, unsigned = false): Id | null {
    const task = taskOf(taskId), change = store.change(taskId, "code")
    if (!change) throw new Error(`${taskId} has no change to approve.`)
    const patches = [store.change(taskId, "tests")?.patch, change.patch]
    const sensitive = touches(patches, profile.paths.sensitive)
    // By now the work was judged as ordinary engineering. Only the fixed rules can still make it a person's decision.
    const decisions = personal(patches, profile), first = decisions[0]
    const to = (stage: "sign" | "merge", reason: string): void => store.setTask(taskId, { stage, status: "in_review", held: null, reason }, reason)
    if (sensitive.length && !change.signed) { to("sign", `Waiting for the signer, because it changes ${short(sensitive.join(", "), 200)}.`); return null }
    const lost = lostIn(taskId)
    if (lost.length && !change.signed && !unsigned && signable(taskId)) { to("sign", `Waiting for the signer, because a test that was there is taken away or checks less: ${short(lostText(lost), 400)}.`); return null }
    if ((first || mode("change") === "ask") && !change.approved) {
      to("merge", "Passed every check. Waiting for a person to approve the change.")
      return store.addQuestion({
        class: first?.class ?? "direction", task: taskId, goal: task.goal,
        question: `Do you approve this change${decisions.map(item => ABOUT[item.class] ?? "").join(" and")}: ${short(task.spec.title, 200)}?`,
        // Every protected file is named, however many there are: a person approves nothing they were not told about.
        advice: first ? `${decisions.map(item => `Read the change to ${item.paths.join(", ")} first, and approve it only if you want ${WANTED[item.class] ?? "it"}.`).join(" ")} The technical checks and the review passed.` : "Approve it. The technical checks and the review passed.",
        options: [{ key: "yes", label: "Approve", leadsTo: "The change goes on to the merge." }, { key: "no", label: "Send back", leadsTo: "Nothing is merged. The coder gets your note and tries again." }],
      }, `change:${taskId}`, { yes: { kind: "change.approve", task: taskId, note: "" }, no: { kind: "change.reject", task: taskId, note: "" } } satisfies Record<string, Effect>)
    }
    if (mode("merge") === "ask" && !change.cleared) {
      to("merge", "Passed every check. Waiting for a person to approve the merge.")
      return store.addQuestion({
        class: "release", task: taskId, goal: task.goal, question: `May this be merged: ${short(task.spec.title, 200)}?`, advice: `Merge it. Every check and the review passed. It goes to the branch ${profile.branch}.`,
        options: [{ key: "yes", label: "Merge", leadsTo: `It becomes part of ${profile.branch}.` }, { key: "no", label: "Send back", leadsTo: "Nothing is merged. The coder gets your note and tries again." }],
      }, `merge:${taskId}`, { yes: { kind: "merge.approve", task: taskId, note: "" }, no: { kind: "change.reject", task: taskId, note: "" } } satisfies Record<string, Effect>)
    }
    if (!change.cleared) store.approveChange(taskId, "cleared", "system")
    withdraw(`change:${taskId}`, `merge:${taskId}`)
    to("merge", "Ready to merge.")
    return null
  }

  function settleTask(lease: Lease, task: TaskRow, result: Result): void {
    const stage = lease.stage, judge = stage === "review" || stage === "sign"
    let own = result
    if (result.kind === "ok" && (stage === "tests" || stage === "code")) {
      if (!result.patch || !result.base) throw new Error(`The ${stage} step ended without a change or the commit it was made on.`)
      const fault = changeFault(task.spec, stage, result.patch, profile)
      if (fault) own = { kind: "refused", ...fault }
    }
    if (result.kind === "ok" && stage === "check" && !result.base) throw new Error("The check step ended without the commit it checked.")
    if (result.kind === "ok" && stage === "merge" && !result.commit) throw new Error("The merge step ended without a commit.")

    if (lease.attempt !== null) {
      const { patch, base } = (result.kind === "ok" ? result : result.kind === "refused" ? result.whole ?? result.left : result.kind === "infra" ? result.left : null) ?? {}
      if ((stage === "tests" || stage === "code") && patch && base) store.keepMade(lease.attempt, stage, patch, base)
      const told = own.kind === "ok" ? own.note ?? "" : own.kind === "refused" && own.tell ? `${own.detail} ${own.tell}` : own.detail
      if (own.kind === "refused" && judge && !JUDGE_FAILED.includes(own.reason)) store.endAttempt(lease.attempt, "accepted", null, told)
      else store.endAttempt(lease.attempt, own.kind === "ok" ? "accepted" : own.kind, own.kind === "refused" ? own.reason : null, told)
    }
    if (task.status === "canceled") return
    if (stage === "code" && (own.kind === "refused" || own.kind === "infra") && own.left) store.setChange(task.id, "code", lease.attempt!, own.left.patch, own.left.base)
    if (own.kind === "infra") return holdTask(task, stage, own.detail, own.cause)
    if (own.kind === "stopped") return store.setTask(task.id, { reason: `Stopped: ${short(own.detail).replace(/\.$/, "")}. It starts again when there is room.` }, `Stopped: ${short(own.detail)}`)

    if (own.kind === "refused") {
      // A sensitive change waits for its signer. Any other one had its review, and the record says that nobody else looked.
      if (own.final && stage === "sign" && !touches([store.change(task.id, "tests")?.patch, store.change(task.id, "code")?.patch], profile.paths.sensitive).length) return void proceed(task.id, true)
      if (own.final) return park(task, own.detail)
      // Nobody who writes code may repair the tests, so those go back to a tester. What the product does already may still need something
      // beside it that no tester may write. Then somebody writes code after all, and their tries begin there.
      const none = stage !== "code" && needsNoCode(task.id), begins = none && own.maker === "code" && task.spec.paths.length > 0
      const maker: Part = own.reason === "tests" || own.maker === "tests" || stage === "tests" || (none && !begins) ? "tests" : "code"
      if (stage === "tests" || stage === "code") return sendBack(task, maker, own.reason, own.detail)
      if (stage === "rescue") {
        const after = { ...task, rescues: task.rescues + 1 }
        store.setTask(task.id, { rescues: after.rescues }, `The rescue did not help: ${short(own.detail)}`)
        return rescue(after, own.detail)
      }
      if (judge && JUDGE_FAILED.includes(own.reason)) {
        const useless = store.attemptsOf(task.id).filter(attempt => attempt.id > store.change(task.id, "code")!.attempt && attempt.outcome === "refused").length
        return useless >= limits.attemptsPerModel ? rescue(task, own.detail) : holdTask(task, stage, own.detail, "model")
      }
      // The work was judged and refused, so the attempt that made it was not a success after all.
      const made = store.change(task.id, "code")
      if (made) store.endAttempt(made.attempt, "refused", own.reason, own.detail)
      return sendBack(begins ? { ...task, tries: 0 } : task, maker, own.reason, own.detail)
    }

    const move = (to: Omit<Partial<TaskRow>, "held" | "id">, reason: string): void => store.setTask(task.id, { held: null, reason, ...to }, reason)
    switch (stage) {
      case "tests":
        store.setChange(task.id, "tests", lease.attempt!, own.patch!, own.base!)
        store.goneOnFrom(task.id)
        if (!own.holds?.length) return move({ stage: "code", tries: 0 }, "The tests are written. Waiting for a coder.")
        // Its tries go on counting, or tests that are sent back again and again would never reach a rescuer.
        withdraw(`change:${task.id}`, `merge:${task.id}`)
        store.setChange(task.id, "code", lease.attempt!, NOTHING, own.base!)
        store.setSetting(heldUnder(task.id), JSON.stringify(own.holds))
        return move({ stage: "check" }, "It does this already. The new tests show it, and they fail once it is taken away. Waiting for the checks.")
      case "code":
        withdraw(`change:${task.id}`, `merge:${task.id}`)
        store.setChange(task.id, "code", lease.attempt!, own.patch!, own.base!)
        return move({ stage: "check" }, "The code is written. Waiting for the checks.")
      case "check":
        store.checkedOn(task.id, own.base!)
        return move({ stage: "review", status: "in_review" }, "The checks passed. Waiting for a reviewer.")
      case "review": return void proceed(task.id)
      case "sign":
        store.approveChange(task.id, "signed", signerOf(lease))
        {
          const lost = lostIn(task.id), sensitive = touches([store.change(task.id, "tests")?.patch, store.change(task.id, "code")?.patch], profile.paths.sensitive).length > 0
          if (sensitive || !lost.length) store.addDecision({ class: "sensitive_path", by: signerOf(lease), summary: `Signed off ${task.id}: ${task.spec.title}`, why: own.note || "No objection.", task: task.id })
          if (lost.length) store.addDecision({ class: "engineering", by: signerOf(lease), summary: `${task.id} may take away tests that were there`, why: `${sentence(lostText(lost))} The signer agreed: ${own.note || "No objection."}`, task: task.id })
        }
        return void proceed(task.id)
      case "merge":
        store.setSetting(MERGED, own.commit!)
        {
          const itself = judgedItself(store.attemptsOf(task.id))
          if (itself) store.addDecision({ class: "engineering", by: "system", summary: `${task.id} was judged by the model that made it`, why: `Judged by ${itself}. This factory allows that, and no other model was free.`, task: task.id })
          const already = needsNoCode(task.id), lost = lostIn(task.id)
          if (lost.length && !store.change(task.id, "code")?.signed) store.addDecision({ class: "engineering", by: "system", summary: `${task.id} takes away tests that were there`, why: `${sentence(lostText(lost))} Only its reviewer looked at that, because no other model may sign here.`, task: task.id })
          if (already) store.addDecision({ class: "engineering", by: "system", summary: `Nothing was built for ${task.id}: it does this already`, why: `New tests show it: ${task.spec.title}. They passed at once, and each failed when the machine took the behaviour away.`, task: task.id })
          return move({ stage: "merged", status: "done", commit: own.commit!, tries: 0 }, already ? `It does this already, so nothing was built. The tests that show it are merged into ${profile.branch} as ${own.commit!.slice(0, 8)}.${itself ? ` Judged by ${itself}.` : ""}` : `Merged into ${profile.branch} as ${own.commit!.slice(0, 8)}.${itself ? ` Judged by ${itself}.` : ""}`)
        }
      case "rescue": {
        const maker = own.restart ?? makerOf(task)
        return move({ stage: maker, status: "in_progress", tries: 0, rescues: task.rescues + 1 }, `A rescuer found a way forward. ${short(own.note ?? "")}`.trim())
      }
      default: throw new Error(`A task has no step called ${stage}.`)
    }
  }
  const signerOf = (lease: Lease): Principal => (lease.attempt === null ? "system" : `agent:${store.attempt(lease.attempt)!.seat}`)

  // ── Goals ──────────────────────────────────────────────────────────────────

  const merged = (goal: Id): TaskRow[] => live(goal).filter(task => task.status === "done")
  /** What was tried for a goal of which nothing was merged. Null when nobody began. */
  const triedFor = (goal: Id): string | null => {
    const made = store.tasks(goal).flatMap(task => store.attemptsOf(task.id)).filter(attempt => ["tester", "coder", "senior"].includes(attempt.role)).toSorted((a, b) => a.id - b.id), last = made.findLast(attempt => attempt.outcome === "refused" && attempt.reason)
    return made.length ? `It was planned ${store.setting(againUnder(goal)) === null ? "once" : "twice, in two different ways,"} and tried ${made.length === 1 ? "once" : `${made.length} times`}${last ? `. The last time ${CAME[last.reason!]}` : ""}.` : null
  }

  /** Every test that was there before a goal and is gone or checks less after it, for whoever wished for the goal. */
  const lostBy = (goal: Id): string => {
    const lost = merged(goal).flatMap(task => lostIn(task.id).map(({ says }) => `${says} (${task.id})`))
    return lost.length ? ` Tests that were there before were taken away or check less: ${short(lost.join("; "), 800)}.` : ""
  }

  /** Whatever stopped the goal: every behaviour that is not confirmed and every task that was set aside is named first and in full. What was seen comes after it and may be cut. */
  const finishWithExceptions = (goal: Id, what: string): void => {
    withdrawAll({ goal })
    const contract = store.contract(goal), run = store.validations(goal).at(-1), seen: { assertion: Assertion; result: string; cannot?: string }[] = !contract ? [] : run ? results(contract, run) : contract.assertions.map(assertion => ({ assertion, result: "unproven" }))
    const listed = (title: string, all: { id: Id; title: string }[]): string => (all.length ? `${title}: ${all.map(item => `"${short(item.title, 100)}" (${item.id})`).join(", ")}. ` : ""), named = (result: string, tried = true) => seen.filter(item => item.result === result && (item.cannot === undefined) === tried).map(item => item.assertion)
    const tried = merged(goal).length ? null : triedFor(goal)
    const why = `${tried ? `Nothing was changed. ${tried} ` : ""}${listed("Does not hold", named("fail"))}${listed("Not proven", named("unproven"))}${listed("Nobody can try", named("unproven", false))}${listed("Set aside", live(goal).filter(task => task.parked).map(task => ({ id: task.id, title: task.spec.title })))}${short(what, 1200)}${lostBy(goal)}`
    store.setGoal(goal, { state: "done_with_exceptions", held: null, reason: `Finished with exceptions. ${why}` }, `Finished with exceptions: ${short(why)}`)
  }

  /** Moves a goal on when nothing in it can still run. A task that was set aside does not hold up the rest. */
  function goalProgress(goalId: Id): void {
    const goal = goalOf(goalId), tasks = live(goalId)
    if (goal.state !== "running") return
    const dead = new Set(tasks.filter(task => task.parked).map(task => task.id))
    for (let size = -1; size !== dead.size;) { size = dead.size; for (const task of tasks) if (task.status !== "done" && task.spec.depends.some(id => dead.has(id))) dead.add(task.id) }
    if (tasks.some(task => task.status !== "done" && !dead.has(task.id))) return
    if (!tasks.length) {
      const reason = "Every task was canceled. Add tasks or cancel the goal."
      return store.setGoal(goalId, { state: "paused", reason }, reason)
    }
    if (!tasks.some(task => task.status === "done")) {
      // Tried before, planned once more, and nothing was merged since: another look would see the same.
      if (store.setting(againUnder(goalId)) === (store.setting(MERGED) ?? "") && store.validations(goalId).length) return finishWithExceptions(goalId, "")
      // The tasks may be wrong about what is missing, so nobody is told that it failed before the product itself was tried.
      return store.setGoal(goalId, { state: "validating", held: null, tries: 0, reason: "None of its tasks could be finished. Checking whether the product does it already." }, "Checking whether the product does it already")
    }
    store.setGoal(goalId, { state: "validating", held: null, tries: 0, reason: "The work is merged. Checking the agreed behaviours in the running product." }, "Checking the agreed behaviours")
  }

  /** A person said yes to exactly these behaviours. */
  const agreed = (contract: Pick<Contract, "goal" | "digest">): void => store.setSetting(`agreed:${contract.goal}`, contract.digest)
  /** Whether a person still has to say yes to what the goal promises, before anybody cuts it into tasks. */
  const mustAgree = (goalId: Id): boolean => { const contract = store.contract(goalId); return contract !== null && mode("plan") === "ask" && store.setting(`agreed:${goalId}`) !== contract.digest }
  /** What a person said when they sent back the present version of the agreement, or before there was one. Null when nobody did. */
  const sentBack = (goalId: Id): string | null => {
    const kept = JSON.parse(store.setting(`sentback:${goalId}`) ?? "null") as { version: number; note: string } | null
    return kept && kept.version === (store.contract(goalId)?.version ?? 0) ? kept.note : null
  }

  /** The points by who does it. Whoever asked for the goal comes last: what others can do is what it is for. */
  function grouped(assertions: Assertion[]): string[] {
    const groups = new Map<string, string[]>()
    for (const { who = "", title } of assertions) groups.set(who.toLowerCase(), [...(groups.get(who.toLowerCase()) ?? []), `- ${short(title, 100)}`])
    return [...groups].sort(([a], [b]) => Number(a === "you") - Number(b === "you")).flatMap(([who, titles]) => [...(who ? [`${who.charAt(0).toUpperCase()}${who.slice(1)}:`] : []), ...titles])
  }

  /**
   * The one question about a goal: what it will do, before anything is planned or built. What changes for people comes first, then how
   * what they left open was read, which they are most likely to see differently, then what they will not get, and the whole list last.
   * An app reads its lists off it: before "What it will do:" a line with "- " was assumed, and after it that is a point.
   */
  function askAgreement(goalId: Id): void {
    const goal = goalOf(goalId), { assertions, says, assumed = [], absent = [], left = [] } = store.contract(goalId)!, more = assertions.length - 40, day = capUsd()
    const money = `It may cost up to $${goal.budgetUsd}.${day < goal.budgetUsd ? ` The whole factory may spend $${day} a day, so ${day ? "this can take more than one day" : "nothing starts until somebody raises that"}.` : ""}`
    const listed = (title: string, lines: string[]): string[] => (lines.length ? [title, ...lines] : [])
    store.setGoal(goalId, { state: "planned", held: null, reason: "What done means is written down. Waiting for a person to agree." }, "What done means is ready for approval")
    store.addQuestion({
      class: "direction", goal: goalId, task: null, question: `Is this what you want: ${short(goal.title, 200).replace(/[.?!]+$/, "")}?`,
      advice: [
        `Agree if these ${assertions.length} points are what you want. Nothing is made before you agree. ${money}`, ...(says ? [short(says, 800)] : []),
        ...listed("You left this open, and it was read as follows:", assumed.map(item => `- ${short(item, 400)}`)),
        ...listed("This will not be there:", absent.map(item => `· ${short(item, 200)}`)),
        ...listed("This is not promised:", left.map(({ title, why }) => `· ${short(title.replace(/[.\s]+$/, ""), 120)}. ${short(why, 240)}`)),
        "What it will do:", ...grouped(assertions.slice(0, 40)), ...(more > 0 ? [`- and ${more} more`] : []),
      ].join("\n"),
      options: [{ key: "yes", label: "That is what I want", leadsTo: "It is cut into tasks, and work starts." }, { key: "no", label: "Send it back", leadsTo: "The planner gets your note and writes a new list. Nothing is built yet." }],
    }, `plan:${goalId}`, { yes: { kind: "plan.approve", goal: goalId, note: "" }, no: { kind: "plan.reject", goal: goalId, note: "" } } satisfies Record<string, Effect>)
  }

  /** Two models found not one point that can be shown. Another try would be the same, so whoever wished it is asked, once. */
  function askAgain(goalId: Id): void {
    const goal = goalOf(goalId), reason = "Nobody could turn this wish into points that can be shown. Waiting for a person to say more."
    store.setGoal(goalId, { state: "paused", held: null, reason }, reason)
    store.addQuestion({
      class: "direction", goal: goalId, task: null, question: `What should somebody be able to do when this is finished: ${short(goal.title, 200)}?`,
      advice: "We could not turn this wish into points that can be shown. Say in one or two sentences what somebody should be able to do when it is finished.",
      options: [{ key: "again", label: "Write the list again", leadsTo: "The planner gets your note and writes a new list." }, { key: "cancel", label: "Drop the wish", leadsTo: "Nothing is made." }],
    }, `plan:${goalId}`, { again: { kind: "plan.reject", goal: goalId, note: "" }, cancel: { kind: "goal.cancel", goal: goalId, note: "" } } satisfies Record<string, Effect>)
  }

  function agree(goalId: Id, contract: Contract, by: Principal, note: string): ActionResult {
    if (isPerson(by)) agreed(contract)
    else if (mustAgree(goalId)) {
      const open = store.questionAbout(`plan:${goalId}`)
      return open ? asked(open, "Only a person can agree to what the goal does. The question is open.") : onlyPerson("Only a person can agree to what the goal does.")
    }
    withdraw(`plan:${goalId}`)
    store.setGoal(goalId, { state: "contract", tries: 0, held: null, reason: "What done means is agreed. Making the tasks." }, "What done means is agreed")
    store.addDecision({ class: "direction", by, summary: `Agreed to what ${goalId} does: ${contract.assertions.length} behaviours`, why: note || "No remarks.", task: null })
    return done(`What ${goalId} does is agreed. The planner makes the tasks.`, goalId)
  }

  function approvePlan(goalId: Id, by: Principal, note: string): ActionResult {
    const goal = store.goal(goalId), contract = store.contract(goalId)
    if (!goal || !contract) return refuse(goal ? `${goalId} has no frozen contract yet.` : `There is no goal ${goalId}.`)
    if (goal.state !== "contract" && goal.state !== "planned") return refuse(`${goalId} has no plan waiting for approval.`)
    const tasks = live(goalId), missing = uncovered(contract, tasks)
    if (!tasks.length && goal.state === "planned") return agree(goalId, contract, by, note)
    if (!tasks.length) return refuse("The plan has no tasks.")
    if (missing.length) return refuse(`No task makes these agreed behaviours true: ${missing.map(assertion => assertion.id).join(", ")}.`)
    // What is merged was right under the rules of its day.
    for (const task of tasks) if (task.status !== "done") {
      const faults = specFaults(task.spec, contract, id => tasks.some(other => other.id === id), profile)
      if (faults.length) return refuse(`${task.id}: ${faults.join(" ")}`)
    }
    const loop = cycle(tasks.map(task => ({ id: task.id, depends: task.spec.depends })))
    if (loop) return refuse(`These tasks wait for each other in a circle: ${loop.join(", ")}.`)

    // What a goal promises is a person's decision. How the work is cut up is not, so an agreement that a person has seen is not asked again.
    if (isPerson(by)) agreed(contract)
    else if (mustAgree(goalId)) {
      store.setGoal(goalId, { state: "planned", held: null, reason: "The plan is ready. Waiting for a person to approve it." }, "The plan is ready for approval")
      return asked(store.addQuestion({
        class: "direction", goal: goalId, task: null, question: `Is this the right plan for: ${short(goal.title, 200)}?`,
        advice: `Approve it if these ${contract.assertions.length} behaviours are what you want. The plan covers each of them with ${tasks.length} tasks and may spend at most $${goal.budgetUsd}.`,
        options: [{ key: "yes", label: "Approve the plan", leadsTo: "Work starts." }, { key: "no", label: "Send it back", leadsTo: "The planner gets your note and makes a new plan. Nothing is built yet." }],
      }, `plan:${goalId}`, { yes: { kind: "plan.approve", goal: goalId, note: "" }, no: { kind: "plan.reject", goal: goalId, note: "" } } satisfies Record<string, Effect>), "The plan is ready and waits for a person.")
    }
    withdraw(`plan:${goalId}`)
    store.setSetting(moreUnder(goalId), null)
    store.setGoal(goalId, { state: "running", planned: tasks.length, tries: 0, held: null, reason: "" }, `The plan is approved with ${tasks.length} tasks`)
    store.addDecision({ class: "direction", by, summary: `Approved the plan for ${goalId} with ${tasks.length} tasks`, why: note || "Every agreed behaviour has a task.", task: null })
    return done(`The plan for ${goalId} is approved. Work can start.`, goalId)
  }

  /** What is still to be planned for a goal that had begun when more was agreed, or null. */
  const more = (goal: Id): More | null => JSON.parse(store.setting(moreUnder(goal)) ?? "null") as More | null
  /** Tasks of a plan that was never approved. A new planning session starts from the frozen contract without them. Those of an earlier plan that was approved stay. */
  const dropDraftTasks = (goal: Id, why: string): void => { const kept = more(goal)?.tasks ?? []; for (const task of live(goal)) if (!kept.includes(task.id)) store.setTask(task.id, { status: "canceled", held: null, reason: why }, why) }

  function rejectPlan(goalId: Id, by: Principal, note: string): ActionResult {
    const goal = store.goal(goalId)
    if (!goal) return refuse(`There is no goal ${goalId}.`)
    const parked = goal.state === "paused" && (goal.planned === null || more(goalId) !== null)
    if (!parked && goal.state !== "planned" && goal.state !== "contract") return refuse(`${goalId} has no plan that can be sent back.`)
    withdraw(`plan:${goalId}`)
    // Nobody made tasks yet, so it is the list itself that has to change.
    const contract = store.contract(goalId)
    if ((!contract || goal.state === "planned" || mustAgree(goalId)) && !live(goalId).length) store.setSetting(`sentback:${goalId}`, JSON.stringify({ version: contract?.version ?? 0, note: [sentBack(goalId), redact(note)].filter(Boolean).join("\n\n") }))
    dropDraftTasks(goalId, "Its plan was sent back.")
    store.setGoal(goalId, { state: contract ? "contract" : "draft", tries: 0, held: null, reason: `The plan was sent back: ${short(note, 1000) || "no reason given"}` }, `The plan was sent back: ${short(note)}`)
    store.addDecision({ class: "direction", by, summary: `Sent back the plan for ${goalId}`, why: note || "No reason given.", task: null })
    return done("The planner makes a new plan.", goalId)
  }

  function settleGoal(lease: Lease, result: Result): void {
    const goal = goalOf(lease.goal), stage = lease.stage
    let own = result
    if (own.kind === "ok" && stage === "plan" && goal.state !== "canceled") {
      const waits = goal.state === "contract" && !live(goal.id).length && mustAgree(goal.id)
      if (waits) askAgreement(goal.id)
      const plan = waits || goal.state === "running" || goal.state === "planned" ? done("") : approvePlan(goal.id, "system", own.note ?? "")
      if (!plan.ok && !plan.needsPerson) own = { kind: "refused", reason: "no_handoff", detail: plan.note }
    }
    if (own.kind === "ok" && stage === "validate" && !own.run && !own.flaws?.length) throw new Error("The validation step ended without a run.")
    if (lease.attempt !== null) store.endAttempt(lease.attempt, own.kind === "ok" ? "accepted" : own.kind, own.kind === "refused" ? own.reason : null, own.kind === "ok" ? own.note ?? "" : own.kind === "refused" && own.tell ? `${own.detail} ${own.tell}` : own.detail)

    if (stage === "plan" ? !["draft", "contract"].includes(goal.state) : goal.state !== "validating") return
    if (own.kind === "ok") { if (own.flaws) repairWhole(goal.id, own.flaws); else if (own.run) validated(goal.id, own.run, lease.attempt ?? 0); return }
    if (stage === "plan") dropDraftTasks(goal.id, "Its planning session did not finish.")
    if (own.kind === "infra" && own.cause === "outage") return store.setGoal(goal.id, { reason: `Waiting: ${short(own.detail)}` }, `Waiting: ${short(own.detail)}`)
    if (own.kind === "stopped" && own.closing) return store.setGoal(goal.id, { reason: "The engine was stopped. This step starts again when it goes on." }, "Waiting for the engine to go on")
    if (own.kind === "refused" && own.reason === "nothing_agreed") return askAgain(goal.id)
    const said = plainly(own.detail), held = hold(goal, said)
    if (own.kind === "infra" && (own.cause === "environment" ? held.same >= SAME_FAULT_LIMIT : !isTheirs(own.detail) && wornOut(held.tries, store.attemptsOn(goal.id, stage)))) {
      const often = own.cause === "environment" ? held.same : held.tries
      if (stage === "validate") return finishWithExceptions(goal.id, `Nobody could check the agreed behaviours. This failed ${often} times: ${own.detail}`)
      const reason = `The same problem outside this goal came back ${often} times: ${sentence(short(said))} Nothing was changed. Once that is put right, send the plan back and it is made again.`
      return store.setGoal(goal.id, { state: "paused", held: null, reason }, reason)
    }
    // Nothing here can be tried again before a person changed something in the project.
    if (own.kind === "refused" && own.final && stage === "plan") {
      const reason = `${short(own.detail, 600)} Then send the plan back to go on.`
      return store.setGoal(goal.id, { state: "paused", tries: goal.tries + 1, held: null, reason }, reason)
    }
    if (own.kind === "refused" && goal.tries + 1 >= limits.attemptsPerModel) {
      if (stage === "validate") return finishWithExceptions(goal.id, `Nobody managed to check the agreed behaviours: ${own.detail}`)
      // The way before did not get there and nobody finds another one, so it ends with what there is.
      if (more(goal.id)?.failed) return finishWithExceptions(goal.id, "Nobody found another way to do it.")
      const reason = `No usable plan after ${goal.tries + 1} tries: ${short(own.detail)} Nothing was changed. Send it back and say in other words what you want, or ask for less at once. Or cancel it.`
      return store.setGoal(goal.id, { state: "paused", tries: goal.tries + 1, held: null, reason }, reason)
    }
    // An answer that could not be used is no reason to wait: nothing outside has to get better first, and the tries are counted.
    if (own.kind === "refused") return store.setGoal(goal.id, { tries: goal.tries + 1, held: null, reason: short(own.detail) }, `${stage === "plan" ? "Planning again" : "Trying again"}: ${short(own.detail)}`)
    store.setGoal(goal.id, { held, reason: short(said) }, `On hold: ${short(said)}`)
  }

  /** One repair per task that made one of the flaws, before anybody uses the product. How often is up to whoever reviews. */
  function repairWhole(goalId: Id, flaws: Flaw[]): void {
    // Nothing is wrong between the parts when all that is missing stands in what the product tells its owner.
    const told = flaws.every(flaw => flaw.paths)
    const add = [...new Set(flaws.map(flaw => flaw.author))].map((author): NewTask => {
      const { spec } = store.task(author)!, own = flaws.filter(flaw => flaw.author === author), fix = spec.fulfils.length > 0
      return { id: null, spec: {
        ...spec, kind: fix ? "fix" : "chore", fixOf: fix ? author : null, depends: [], title: short(`Repair: ${own.map(flaw => flaw.what).join("; ")}`, 200),
        goal: `${told ? "Somebody who only has the finished product and what it tells its owner got stuck. The tests read there how it is done, do exactly that, and see that it was done; they fail while it does not stand there." : "Every part was right by itself, and this is wrong when they are read together."}\n${own.map(flaw => `- ${flaw.where}: ${short(flaw.what, 900)}\n  Example: ${short(flaw.example, 900)}`).join("\n")}`.slice(0, 8000),
        accept: own.map(flaw => short(`This no longer happens: ${flaw.example}`, 1000)), paths: [...new Set([...spec.paths, ...own.flatMap(flaw => flaw.paths ?? [])])],
      } }
    })
    store.setGoal(goalId, { state: "running", tries: 0, held: null, reason: told ? "The product does not say yet how its owner does something. That is added before it is tried." : "The finished parts do not fit together yet." }, `Repairing what ${told ? "the product does not tell its owner" : "is wrong between the parts"}: ${short(flaws.map(flaw => flaw.what).join(" "))}`)
    const added = reshape(goalId, { update: [], add, cancel: [] }, { class: "scope", by: "system", summary: `Added ${add.length} repair tasks to ${goalId}`, why: short(flaws.map(flaw => flaw.what).join(" "), 1000), task: null })
    if (!added.ok && !added.needsPerson) finishWithExceptions(goalId, `Its parts do not fit together, and that cannot be repaired within the rules: ${added.note}`)
  }

  /** Turns what a validation run saw into the end of the goal, or into repair tasks for what does not hold. */
  function validated(goalId: Id, run: ValidationRun, by: number): void {
    const goal = goalOf(goalId), contract = store.contract(goalId)!, seen = results(contract, run)
    const shown = new Set(store.validations(goalId).flatMap(earlier => results(contract, earlier).filter(item => item.by === "tests").map(item => item.assertion.id)))
    store.addValidation(goalId, run)
    const open = store.findings(goalId, "open"), byTests = seen.filter(item => item.by === "tests")
    // Agreed as something a person tries, and shown by tests in the end. That is less, so it is on record.
    for (const { assertion, observed } of byTests) if (assertion.surface !== "check" && !shown.has(assertion.id)) store.addDecision({ class: "engineering", by: "system", summary: `The project's own tests show ${assertion.id} of ${goalId}`, why: short(observed, 600), task: null })
    // What the user met besides the agreement does not hold up the goal, but it is on record and named.
    for (const what of run.discovered) if (!open.some(finding => finding.what === what)) store.addFinding(goalId, { task: null, assertion: null, by, severity: "minor", where: "the running product", what, example: "" })
    for (const { assertion, result, observed } of seen) {
      const known = open.filter(finding => finding.assertion === assertion.id)
      if (result === "pass") for (const finding of known) store.setFinding(finding.id, "fixed", observed)
      else if (result === "fail" && !known.length) store.addFinding(goalId, { task: null, assertion: assertion.id, by, severity: "blocker", where: assertion.surface, what: `${assertion.id} does not hold: ${assertion.title}`, example: observed })
    }
    const failed = seen.filter(item => item.result === "fail"), unproven = seen.filter(item => item.result === "unproven")
    const repairs = repairTasks(goalId, failed)
    if (repairs.length && !goal.closed) {
      store.setGoal(goalId, { state: "running", tries: 0, held: null, reason: `${failed.length} agreed behaviours do not hold yet.` }, `Repairing ${failed.map(item => item.assertion.id).join(", ")}`)
      const added = reshape(goalId, { update: [], add: repairs, cancel: [] }, { class: "scope", by: "system", summary: `Added ${repairs.length} repair tasks to ${goalId}`, why: failed.map(item => `${item.assertion.id}: ${short(item.observed)}`).join(" "), task: null })
      return added.ok || added.needsPerson ? undefined : finishWithExceptions(goalId, `Not right yet, and it cannot be repaired within the rules: ${added.note}`)
    }
    // What nobody can try stays so with the same means. Only what was not seen yet is tried again.
    const unseen = unproven.filter(item => item.cannot === undefined)
    if (!failed.length && unseen.length && goal.tries + 1 < limits.attemptsPerModel) {
      const why = `Not proven yet: ${unseen.map(item => item.assertion.id).join(", ")}.`
      return store.setGoal(goalId, { tries: goal.tries + 1, held: hold(goal, why), reason: why }, why)
    }
    const aside = live(goalId).filter(task => task.status !== "done"), left = [...failed, ...unproven], kept = merged(goalId)
    if (!left.length && !kept.length) {
      for (const task of aside) cancelTask(task, "Not needed: the product did this already.")
      return store.setGoal(goalId, { state: "done", held: null, reason: `The product did this already, so nothing was changed. All ${seen.length} agreed behaviours were tried in it and hold.${run.discovered.length ? ` The user also met: ${short(run.discovered.join(" "), 1000)}` : ""}` }, "Done: the product did this already")
    }
    // What nobody got done is planned once more, by somebody who knows what came of it. When only the surroundings failed, nothing is wrong with the plan.
    const nobody = new Set(uncovered(contract, kept).map(assertion => assertion.id)), missing = left.filter(item => nobody.has(item.assertion.id))
    if (!goal.closed && missing.length && aside.some(task => wasTried(task.id)) && store.setting(againUnder(goalId)) === null) return planAgain(goalId, kept, [...nobody], missing)
    // Found in the work as a whole, and still there after the last repair round.
    const apart = standing(goalId)
    if (left.length || aside.length || apart.length) return finishWithExceptions(goalId, [...apart.map(finding => `Still wrong in ${finding.where}: ${short(finding.what)}`), ...left.map(item => `${item.assertion.id} (${item.result === "fail" ? "does not hold" : item.cannot === undefined ? "not proven" : "nobody can try it, and no test of the project shows it"}): ${short(item.observed)}`), ...aside.map(task => `${task.id} was set aside: ${task.spec.title}.${task.parked && !wasTried(task.id) ? ` ${sentence(short(task.reason.replace(/^Set aside\. /, "")))}` : ""}`)].join(" "))
    store.setGoal(goalId, { state: "done", held: null, reason: `All ${seen.length} agreed behaviours are confirmed.${byTests.length ? ` The project's own tests show ${byTests.map(item => item.assertion.id).join(", ")}, because nobody can try that here.` : ""}${lostBy(goalId)}${run.discovered.length ? ` The user also met: ${short(run.discovered.join(" "), 1000)}` : ""}` }, "Done: every agreed behaviour is confirmed")
  }

  /** What was found in the work as a whole and nobody has dealt with. */
  const standing = (goalId: Id) => store.findings(goalId, "open").filter(finding => finding.task === null && finding.assertion === null && finding.severity !== "minor")
  /** Somebody settled what was found in the work as a whole. When nothing else stood against the goal, it is done after all. */
  function cleared(goalId: Id): boolean {
    const contract = store.contract(goalId), run = store.validations(goalId).at(-1), seen = contract && run ? results(contract, run) : []
    if (goalOf(goalId).state !== "done_with_exceptions" || store.setting(`finished:${goalId}`) !== null || standing(goalId).length || live(goalId).some(task => task.status !== "done")) return false
    if (!seen.length || seen.some(item => item.result !== "pass")) return false
    store.setGoal(goalId, { state: "done", held: null, reason: `All ${seen.length} agreed behaviours are confirmed, and what was found besides them is settled.${lostBy(goalId)}` }, "Done: what stood against it is settled")
    return true
  }

  /** Whether somebody's work on it was judged, or ran out of money or time. Otherwise only the surroundings failed. */
  const wasTried = (task: Id): boolean => store.attemptsOf(task).some(attempt => attempt.outcome === "refused" || attempt.outcome === "stopped")

  /** The tasks that were set aside make room for others. What is merged stays, and whoever plans hears what was tried and why it did not get there. */
  function planAgain(goalId: Id, kept: TaskRow[], open: Id[], left: { assertion: Assertion; observed: string }[]): void {
    const dropped = live(goalId).filter(task => task.status !== "done"), after = dropped.map(task => {
      const refused = [...new Set(store.attemptsOf(task.id).filter(attempt => attempt.outcome === "refused").map(attempt => `${attempt.role}: ${short(attempt.detail, 400)}`))].slice(-4), found = store.rescues(task.id).at(-1)?.cause
      return `- "${task.spec.title}", which wrote ${[...task.spec.paths, ...task.spec.testPaths].join(", ")}. ${short(task.reason, 300)}${refused.map(text => `\n  ${text}`).join("")}${found ? `\n  A rescuer found: ${short(found, 400)}` : ""}`
    })
    store.setSetting(againUnder(goalId), store.setting(MERGED) ?? "")
    store.setSetting(moreUnder(goalId), JSON.stringify({ tasks: kept.map(task => task.id), open, failed: `${after.join("\n")}\n\nWhat somebody saw who used the product after that:\n${left.map(item => `- ${item.assertion.id}: ${short(item.observed, 300)}`).join("\n")}`.slice(0, 12_000) } satisfies More))
    for (const task of dropped) cancelTask(task, `Planned anew, because this did not get there. ${short(task.reason, 300)}`)
    store.addDecision({ class: "scope", by: "system", summary: `Plans ${goalId} once more`, why: `Nobody could finish ${dropped.map(task => task.id).join(", ")}.`, task: null })
    store.setGoal(goalId, { state: "contract", tries: 0, held: null, reason: "The first plan did not get there. The planner makes another one." }, "Planned once more, because the first plan did not get there")
  }

  /** One repair per task whose behaviours failed. After the repair rounds a rescuer looks first; after those, nothing more is tried. */
  function repairTasks(goalId: Id, failed: { assertion: Assertion; observed: string }[]): NewTask[] {
    const tasks = store.tasks(goalId), groups = new Map<Id, { author: TaskRow; rounds: number; items: typeof failed }>()
    for (const item of failed) {
      const makers = tasks.filter(task => task.spec.fulfils.includes(item.assertion.id)), author = makers.findLast(task => task.status === "done")
      const rounds = makers.filter(task => task.spec.kind === "fix").length
      if (!author || rounds >= limits.fixRounds + limits.rescueRounds) continue
      const group = groups.get(author.id) ?? { author, rounds: 0, items: [] }
      groups.set(author.id, { ...group, rounds: Math.max(group.rounds, rounds), items: [...group.items, item] })
    }
    return [...groups.values()].map(({ author, rounds, items }) => ({
      id: null, stage: rounds >= limits.fixRounds ? "rescue" : "ready",
      spec: {
        ...author.spec, kind: "fix", fixOf: author.id, depends: [], fulfils: items.map(item => item.assertion.id),
        title: short(`Repair: ${items.map(item => item.assertion.title).join("; ")}`, 200),
        goal: `These agreed behaviours do not hold in the running product.\n${items.map(item => `- ${item.assertion.id}: ${short(item.assertion.behaviour, 500)}\n  Seen: ${short(item.observed, 500)}`).join("\n")}`.slice(0, 8000),
        accept: items.map(item => short(item.assertion.behaviour, 1000)),
      },
    }))
  }

  /** Changes a plan as a whole. Growth past the limit pauses the goal and asks once which way to go; the change waits in the question. */
  function reshape(goalId: Id, change: Reshape, decision: NewDecision, allowed = false): ActionResult {
    const goal = store.goal(goalId), contract = store.contract(goalId)
    if (!goal) return refuse(`There is no goal ${goalId}.`)
    if (!contract) return refuse(`${goalId} has no frozen contract yet. Agree what done means before making tasks.`)
    if (goal.state === "planned") return refuse(`The plan of ${goalId} waits for approval. Send it back to change it.`)
    if (goal.state === "paused" && !allowed) return refuse(`${goalId} is paused: ${goal.reason}`)
    if (!["contract", "running", "validating", "paused"].includes(goal.state)) return refuse(`${goalId} is ${goal.state.replaceAll("_", " ")}, so its tasks cannot change.`)
    if (change.add.length && goal.closed) return refuse(`A person decided that nothing more is added to ${goalId}.`)

    const before = live(goalId), byId = new Map(before.map(task => [task.id, task])), gone = new Set(change.cancel)
    for (const id of [...change.cancel, ...change.update.map(item => item.id)]) {
      const task = byId.get(id), lease = store.leaseOf(id)
      if (!task || task.status === "done") return refuse(task ? `${id} is already merged. Repair it with a new task.` : `${id} is not an open task of ${goalId}.`)
      if (lease && lease.stage !== "rescue") return refuse(`${id} is being worked on.`)
    }
    const updated = new Map(change.update.map(item => [item.id, item.spec])), names = change.add.map((item, index) => item.id ?? `new task ${index + 1}`)
    const next = [...before.filter(task => !gone.has(task.id)).map(task => ({ id: task.id, spec: updated.get(task.id) ?? task.spec })), ...change.add.map((item, index) => ({ id: names[index]!, spec: item.spec }))]
    const ids = new Set(next.map(task => task.id))
    if (ids.size !== next.length || names.some(name => store.task(name))) return refuse("Two tasks have the same id.")
    const faults = [...change.update, ...change.add.map((item, index) => ({ id: names[index]!, spec: item.spec }))]
      .flatMap(item => specFaults(item.spec, contract, id => ids.has(id) || (id !== item.id && store.task(id)?.goal === goalId), profile).map(fault => (names.length + updated.size > 1 ? `${item.id}: ${fault}` : fault)))
    if (faults.length) return refuse(faults.join(" "))
    const loop = cycle(next.map(task => ({ id: task.id, depends: task.spec.depends })))
    if (loop) return refuse(`These tasks wait for each other in a circle: ${loop.join(", ")}.`)
    const covered = uncovered(contract, before).map(assertion => assertion.id), missing = uncovered(contract, next).filter(assertion => !covered.includes(assertion.id))
    if (goal.planned !== null && missing.length) return refuse(`No task would be left for ${missing.map(assertion => assertion.id).join(", ")}. Add a replacement in the same change.`)

    // While the plan is being made, the agreement is its only limit.
    const limit = goal.planned === null || goal.state === "contract" ? Infinity : Math.ceil(goal.planned * (1 + limits.scopeGrowth)), grows = change.add.length > 0 && next.length > limit
    // Repairs after a failed user test are the engine's own and end after a fixed number of rounds, so nobody is asked about them. A person who adds work has decided that it grows.
    if (grows && !allowed && decision.by !== "system" && !isPerson(decision.by)) {
      const reason = `The work grew from ${goal.planned} to ${next.length} tasks. Waiting for a person to choose.`
      store.setGoal(goalId, { state: "paused", held: null, reason }, reason)
      return asked(store.addQuestion({
        class: "direction", goal: goalId, task: null, question: `This work is growing beyond its plan. Go on with: ${short(goal.title, 200)}?`,
        advice: `Go on only if the goal is still worth it. The plan had ${goal.planned} tasks and would now have ${next.length}. $${store.spentOnGoal(goalId).toFixed(2)} of $${goal.budgetUsd} is spent.`,
        options: [
          { key: "grow", label: "Go on with the extra work", leadsTo: "The new tasks are added and work continues. You are asked again if it grows as much once more." },
          { key: "keep", label: "Finish without it", leadsTo: "The planned tasks are finished and nothing is added. What does not work is listed at the end." },
          { key: "cancel", label: "Cancel the goal", leadsTo: "Open work stops. What is merged stays." },
        ],
      }, `growth:${goalId}`, { grow: { kind: "goal.grow", goal: goalId, change, decision }, keep: { kind: "goal.close", goal: goalId }, cancel: { kind: "goal.cancel", goal: goalId, note: "" } } satisfies Record<string, Effect>),
      `${goalId} would have ${next.length} tasks then, and its plan had ${goal.planned}. A person chooses whether it grows.`)
    }

    for (const item of change.update) {
      const task = byId.get(item.id)!, news = `The task changed: ${short(decision.why)}`
      // Work that was checked and approved for the old task does not count for the new one. A rescuer decides itself where its task goes on.
      const restart = task.stage !== "ready" && !store.leaseOf(item.id)
      if (restart) startOver(item.id, item.spec, news)
      else store.setTask(item.id, { spec: item.spec }, news)
    }
    const made = change.add.map(item => store.addTask(goalId, item.spec, item.stage, item.id)), first = made[0] ?? null
    for (const id of change.cancel) cancelTask(byId.get(id)!, decision.why)
    if (allowed) store.setGoal(goalId, { state: "running", planned: next.length, reason: "" }, "Work continues")
    else if (grows && isPerson(decision.by)) store.setGoal(goalId, { planned: next.length }, `The plan has ${next.length} tasks now`)
    else if (goal.state === "validating" && change.add.length) store.setGoal(goalId, { state: "running", held: null, reason: "" }, "Work continues")
    if (goal.planned !== null) store.addDecision(decision)
    goalProgress(goalId)
    return { ...done(change.add.length === 1 && !change.cancel.length ? `${first} is created.` : "The plan is changed.", first), ids: made }
  }

  /** Goes back to whoever makes it. `anew`: with the tests, because it is measured by something else now. */
  function startOver(taskId: Id, spec: TaskSpec, news: string, anew = false): void {
    const task = taskOf(taskId)
    withdraw(`change:${taskId}`, `merge:${taskId}`)
    store.setTask(taskId, { spec, stage: anew && spec.testPaths.length ? "tests" : makerOf({ ...task, spec }), status: "in_progress", parked: false, tries: 0, rescues: task.parked ? 0 : task.rescues, held: null, reason: news }, news)
  }

  const cancelTask = (task: TaskRow, why: string): void => {
    withdrawAll({ task: task.id })
    store.setTask(task.id, { status: "canceled", parked: false, held: null, reason: short(why) || "Canceled." }, `Canceled: ${short(why)}`)
  }

  /** The goal's own budget is used up. Only a person can add money. */
  function outOfBudget(goalId: Id): void {
    const goal = goalOf(goalId)
    if (["done", "done_with_exceptions", "canceled", "paused"].includes(goal.state)) return
    const reason = `Its budget of $${goal.budgetUsd} is used up ($${store.spentOnGoal(goalId).toFixed(2)} spent). Waiting for a person to choose.`
    // Remembered so that the goal continues where it was.
    store.setSetting(`paused:${goalId}`, goal.state)
    store.setGoal(goalId, { state: "paused", held: null, reason }, reason)
    const merged = live(goalId).filter(task => task.status === "done").length
    store.addQuestion({
      class: "spend_limit", goal: goalId, task: null, question: `Spend another $${goal.budgetUsd} on: ${short(goal.title, 200)}?`,
      advice: merged ? `Add the money if the goal is still worth it: ${merged} of ${live(goalId).length} tasks are finished.` : "Stop here. Nothing was finished with the money spent so far.",
      options: [{ key: "more", label: `Add $${goal.budgetUsd}`, leadsTo: "Work continues. Today's overall limit still applies." }, { key: "stop", label: "Stop here", leadsTo: "Nothing more is spent. What is merged stays, and what is missing is listed." }],
    }, `budget:${goalId}`, { more: { kind: "goal.extend", goal: goalId, budgetUsd: goal.budgetUsd * 2 }, stop: { kind: "goal.finish", goal: goalId } } satisfies Record<string, Effect>)
  }

  /** Ends a lease with its result. Task, goal, attempt and lease change together. */
  function settle(lease: Lease, given: Result): void {
    // What a check printed or a model said becomes a reason that people and later agents read.
    const result = "detail" in given ? { ...given, detail: redact(given.detail) } : given.note ? { ...given, note: redact(given.note) } : given
    store.write(() => {
      store.closeStep(lease.id, result.kind === "infra" || result.kind === "stopped" ? "void" : "done")
      store.endLease(lease.id, result.kind)
      if (lease.task) { settleTask(lease, taskOf(lease.task), result); heard(lease.task) }
      else settleGoal(lease, result)
      goalProgress(lease.goal)
      if (lease.attempt !== null && store.spentOnGoal(lease.goal) >= goalOf(lease.goal).budgetUsd) outOfBudget(lease.goal)
    })
  }

  /** Why nobody of the factory begins on this goal or task although it is there to be done: somebody holds the goal, or does the work themselves. */
  function reserved(): Map<Id, string> {
    const reasons = new Map<Id, string>()
    for (const { id, paused } of store.goals()) if (paused) reasons.set(id, `${nameOf(paused.by)} holds ${id}.${paused.why ? ` ${paused.why}` : ""}`)
    for (const { piece, by, note } of store.taken()) reasons.set(piece, `${nameOf(by)} has taken ${piece} and works on it.${note ? ` ${note}` : ""}`)
    return reasons
  }

  /** What may not start now, and why. Holds with a time and unfinished dependencies are the scheduler's own business. */
  function blocked(): Map<Id, string> {
    const own = reserved(), reasons = new Map([...own].filter(([id]) => id.startsWith("G"))), states = new Map(store.goals().map(goal => [goal.id, goal])), waiting = new Map(store.questions().filter(question => question.task).map(question => [question.task!, question.id])), held = heldWork(store)
    // Whoever has it for themselves comes first: nobody of the factory held that.
    for (const [subject, why] of held) if (states.has(subject) && !reasons.has(subject)) reasons.set(subject, why)
    for (const task of store.tasks()) {
      if (task.status === "done" || task.status === "canceled") continue
      const goal = states.get(task.goal)!, question = waiting.get(task.id)
      const kept = own.get(task.id) ?? own.get(goal.id)
      if (task.parked) reasons.set(task.id, task.reason)
      else if (kept) reasons.set(task.id, kept)
      else if (held.has(task.id)) reasons.set(task.id, held.get(task.id)!)
      else if (goal.state !== "running") reasons.set(task.id, goal.state === "paused" ? `${goal.id} is paused: ${goal.reason}` : `${goal.id} is not running yet.`)
      else if (question) reasons.set(task.id, `Waiting for a person to answer ${question}.`)
      else if (task.stage === "merge" && !store.change(task.id, "code")?.cleared) reasons.set(task.id, "Waiting for approval.")
    }
    return reasons
  }

  return { capUsd, mode, roleOf, makerOf, settle, proceed, sendBack, rescue, goalProgress, approvePlan, rejectPlan, agreed, mustAgree, sentBack, reshape, cancelTask, withdraw, withdrawAll, outOfBudget, outOfTaskBudget, finishWithExceptions, cleared, blocked, reserved, heard, needsNoCode, more, dropDraftTasks, startOver }
}
export type Flow = ReturnType<typeof createFlow>
