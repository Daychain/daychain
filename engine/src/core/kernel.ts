// Every command goes through here. The kernel checks who gives it, what the
// rules allow and what a person has to decide, carries it out in one
// transaction, and writes down who did what. It never calls a model, and a
// refusal always says in plain words what is wrong.

import type { Card, OutsideCall } from "../../../extend/contract"
import type { ActionResult, Assertion, Attempt, Principal, Contract, EngineAction, Id, Kernel, Millis, ModelPick, Profile, Question, TalkAction, Told } from "../contract"
import { createAgreement } from "./agreement"
import { createAnswers, without } from "./answers"
import { createBack } from "./back"
import { createClaims } from "./claims"
import { asked, done, MERGED, onlyPerson, refuse, triedUnder, type Effect, type Flow, type More, type NewDecision, type Reshape } from "./flow"
import { createChecks } from "./checks"
import { createFindings } from "./findings"
import { createGoals } from "./goals"
import { bodyOf, CLOSED, createHands, noteOf, Undo, type Later, type Prepared } from "./hands"
import { createPeople } from "./people"
import { createTaskEdits } from "./tasks"
import { engineHolds, stopName, wayOn, type StopCause } from "./state"
import { isReason, LIFTED_BY, nothingOutside, type Outside } from "./holds"
import { classify, contractDigest, contractFaults, forPerson, IMPROVEMENTS, isAmount, isPerson, isText, nameOf, personal, QUESTION, refFault, sameActor, uncovered, whoIs, type Who } from "./rules"
import { sha256 } from "../text"
import type { GoalRow, Store, TaskRow } from "./store"

/** Sends what a person said yes to, or drops it. The vault and the connectors are in the service. */
export type SettleOutside = (call: Id, answer: "yes" | "goal" | "no", by: Principal) => Promise<unknown>
/** Reaches the sessions that run right now. */
export type LiveSessions = { send(attempt: number, text: string): Promise<void>; stop(attempt: number, why: string): Promise<void> }
/** Models that are left alone after faults: see route/breaker.ts. */
export type Rested = {
  /** Lets one of them be tried again at once. It is written down here, in the same step as the command. */
  wake(name: string): { ok: boolean; note: string; /** Whether this is the model whose last fault is no reason to wait any more. Null: nothing was changed. */ woken: ((pick: ModelPick) => boolean) | null }
  /** Takes over what was written down, once that is certain. */
  reread(name: string): void
}
const NONE: Rested = { wake: name => ({ ok: false, note: `There is no model called ${name} here.`, woken: null }), reread() {} }

/** What becomes of words. Left out: this engine carries none. */
export type Talk = { act(action: TalkAction, actor: Principal, later: Later): ActionResult; message(attempt: { id: number; seat: Id; goal: Id; task: Id | null }, text: string, actor: Principal, later: Later): ActionResult }
/** What goes along with a command. */
export type Along = {
  /** The person who said yes to exactly this. Then it counts as theirs, and the record names both. */
  yes?: Principal | null
  /** What the caller calls this very call. When it worked before, that answer is given again and nothing happens twice. */
  once?: string | null
  /** What the engine looked up in the repository for it. */
  prepared?: Prepared
}

/** Besides the commands: steps that belong to the engine's own code. No model is offered these as a tool. */
export type CoreKernel = Kernel & {
  run(action: EngineAction, actor: Principal, along?: Along): Promise<ActionResult>
  /** What `run` would answer now. Nothing changes and nobody is asked: not even that somebody looked is on record. */
  would(action: EngineAction, actor: Principal, prepared?: Prepared, yes?: Principal | null): ActionResult
  /** Stores a contract version. The first one opens the goal for tasks. Weakening a later one needs a person. */
  freeze(contract: Pick<Contract, "goal" | "version" | "assertions" | "digest"> & Told, decisions: NewDecision[], actor: Principal): ActionResult
  /** Puts right how a behaviour was written down that could not be true together with the rest. What a person saw and agreed to, its title, stays, and each one is corrected once at most. Whoever calls this had it confirmed by somebody else. */
  correct(goal: Id, changed: Pick<Assertion, "id" | "behaviour">[], decision: NewDecision, actor: Principal): ActionResult
  /** Changes, adds and cancels tasks together. This is how a plan is split or repaired. */
  reshape(goal: Id, change: Reshape, why: { summary: string; why: string; task: Id | null }, actor: Principal): ActionResult
  /** A call that changes something outside waits for a person, with exactly what it sends. */
  outside(call: Pick<OutsideCall, "id" | "about" | "task" | "goal">, card: Card): Id
  /** An agent's question. Only the subjects that belong to a person get through. */
  ask(question: Pick<Question, "class" | "task" | "goal" | "question" | "advice" | "options">, actor: Principal): ActionResult
  /** The scheduler found that a goal cannot pay for its next step. */
  outOfBudget(goal: Id): void
  /** The scheduler found that a task used up what it may cost. It is set aside. */
  outOfTaskBudget(task: Id): void
  /** Ends a step that a person held for too long. It begins again when they let it go on. */
  putDown(attempt: number, why: string): void
  /** One step usually costs more than a whole day may, so it would never start. */
  capTooLow(usd: number): void
  /** Stops all new work for one of the few reasons that concern the whole engine. */
  halt(cause: Exclude<StopCause, "person">, why: string): void
  /** What stopped the engine is over by itself. */
  recovered(cause: Exclude<StopCause, "person" | "integrity">): void
  /** Whether a person still has to say yes to what is written down for this goal, before anybody makes tasks of it. */
  mustAgree(goal: Id): boolean
  /** What a person said when they sent back the present version, or null. */
  sentBack(goal: Id): string | null
  /** What is still to be planned for a goal that had begun when more was agreed, or null when it is all of it. */
  more(goal: Id): More | null
}

/** Who may give a command besides a person. Whether it is then allowed is decided per command. A program that is not named here is told that a person decides it. */
const MAY: Record<EngineAction["kind"], readonly Who[]> = {
  "pause": ["program"], "resume": ["program"], "question.answer": ["program"], "question.correct": [], "question.withdraw": ["program"], "check.run": ["program"], "finding.settle": ["program"],
  "goal.create": ["system", "orchestrator", "improvements", "program"], "goal.cancel": ["system", "orchestrator", "program"],
  "goal.change": ["program"], "goal.move": ["program"], "goal.pause": ["program"], "goal.resume": ["program"], "goal.finish": [],
  "contract.propose": ["program"], "contract.agree": [],
  "plan.approve": ["system", "planner", "orchestrator", "program"], "plan.reject": ["system", "orchestrator", "program"],
  "task.create": ["system", "planner", "orchestrator", "program"], "task.move": ["system", "orchestrator", "program"], "task.retry": ["system", "orchestrator", "program"], "task.cancel": ["system", "planner", "orchestrator", "rescuer", "program"],
  "task.change": ["program"], "task.split": ["program"], "task.depend": ["program"], "task.assign": ["program"],
  "change.approve": ["system", "signer", "program"], "merge.approve": ["system", "orchestrator", "program"], "change.refuse": ["program"], "change.undo": [],
  "work.take": ["program"], "work.return": ["program"],
  "agent.message": ["system", "orchestrator", "program"], "agent.stop": ["system", "orchestrator", "program"],
  "cap.set": ["system", "orchestrator", "program"], "budget.person": ["program"], "breaker.reset": ["program"], "autonomy.set": ["system", "orchestrator", "program"], "validation.run": ["system", "orchestrator", "program"],
  // Carried out by the memory module; engine.ts takes these before they reach the kernel.
  "memory.write": ["program"], "memory.retire": ["program"], "memory.adopt": ["program"], "memory.dispute": ["program"], "memory.restore": ["program"], "lesson.propose": ["program"], "lesson.adopt": ["program"], "lesson.measure": ["program"],
  // Talking. No agent holds another one, or writes in the name of a person.
  "turn.deliver": ["program"], "turn.drop": ["program"], "names.set": [], "work.hold": ["program"], "work.release": ["program"], "exchange.stop": ["program"], "exchange.allow": ["program"], "message.forget": ["program"],
}
/** What a program is told of a command that is a person's from the start. */
const ONLY: Partial<Record<string, string>> = {
  "goal.finish": "Only a person can accept work of which not everything was proven.",
  "question.correct": "Only a person changes what a person decided.",
  "contract.agree": "Only a person can agree to what a goal does.", "change.undo": "Only a person can take finished work out of the product.",
}
/** What may begin without a person: so many in a day, one at a time, and at most this part of what a goal and a day may cost. The service has the same limits. These hold when it is wrong. */
const BY_ITSELF = { aDay: 3, ofGoal: 1 / 2, ofDay: 1 / 4 }, DAY = 24 * 3_600_000

/** The contract gives these two one shape together with two others, so Extract cannot single them out. */
type ApproveAction = { kind: "change.approve" | "merge.approve"; task: Id; note: string }

/** The end of a note when a question was made of it. A program's wish makes none, so there it is left out. */
const OPEN = " The question is open."

export function createKernel({ store, profile, flow, now, sessions, rested = NONE, outside = nothingOutside, settleOutside = () => Promise.reject(new Error("This engine has no connectors.")), talk = () => null }: { store: Store; profile: Profile; flow: Flow; now: () => Millis; sessions: LiveSessions; rested?: Rested; outside?: Outside; settleOutside?: SettleOutside; talk?: () => Talk | null }): CoreKernel {
  const hands = createHands({ store, flow, profile, now, tellSession: (attempt, why) => sessions.stop(attempt, why) }), { landing, stop: stopLease, openTask, tell } = hands
  const goals = createGoals(hands), agreement = createAgreement(hands), edits = createTaskEdits(hands), back = createBack(hands), claims = createClaims(hands, back)
  const live = { send: (attempt: number, text: string) => sessions.send(attempt, text) }, answers = createAnswers(hands, { ...live, decided }), findings = createFindings(hands, live), people = createPeople(hands), checks = createChecks(hands, { profile, outside })
  /** While somebody only asks what would happen, nothing outside the record may change either. */
  let trying = false

  /** Why an improvement may not begin by itself now, or null. */
  function tooMuch(named: boolean, budgetUsd: number): string | null {
    const theirs = store.goals().filter(goal => goal.by === IMPROVEMENTS), most = Math.min((profile.budgets.goalUsd ?? Infinity) * BY_ITSELF.ofGoal, flow.capUsd() * BY_ITSELF.ofDay), open = theirs.find(goal => !CLOSED.includes(goal.state))
    if (!named) return "An improvement that begins by itself has to say which one it is."
    if (budgetUsd > most) return `An improvement that begins by itself may cost at most $${most}.`
    if (open) return `${open.id} began by itself and is not finished yet.`
    return theirs.filter(goal => goal.created > now() - DAY).length >= BY_ITSELF.aDay ? `${BY_ITSELF.aDay} improvements began by themselves in the last day. That is the most.` : null
  }

  function apply(action: Effect, actor: Principal, later: Later, prepared: Prepared = {}): ActionResult {
    const who = whoIs(actor), person = who === "person", program = who === "program"
    switch (action.kind) {
      case "pause":
        // Whoever pauses what is paused already changes nothing of it: the first one had a reason.
        if (store.setting(stopName("person"))) return done("It is paused already. Steps that are running finish; nothing new starts.")
        store.setSetting(stopName("person"), JSON.stringify({ why: `Paused by ${nameOf(actor)}.`, at: now(), by: actor }))
        store.event("engine", "engine", `Paused by ${actor}`)
        return done("Paused. Steps that are running finish; nothing new starts.")
      case "resume": return resume(action.lifts, actor)

      case "goal.create": {
        if (!isText(action.title, 200)) return refuse("The goal needs a title of at most 200 characters.")
        if (typeof action.body !== "string" || action.body.length > 20_000) return refuse("The description of the goal must be text of at most 20,000 characters.")
        const budgetUsd = action.budgetUsd ?? profile.budgets.goalUsd
        if (!isAmount(budgetUsd)) return refuse("The goal needs a budget above $0.")
        const origin = action.origin ?? null, fault = refFault(origin)
        if (fault) return refuse(fault)
        // Whoever did not hear the answer asks again with the same pointer, and must not get a second goal.
        const before = origin && store.goalFrom(origin)
        if (before) return done(`${before.id} is on it already.`, before.id)
        const over = who === "improvements" ? tooMuch(origin?.kind === "signal", budgetUsd) : null
        if (over) return refuse(over)
        if (action.base && !prepared.begun) return refuse("The engine could not read the work that was begun already.")
        const by = prepared.asker ?? actor, made = store.addGoal({ title: action.title.trim(), body: action.body, budgetUsd, by, origin })
        if (prepared.begun) store.begin({ goal: made, task: null, by, ...prepared.begun })
        return done(`The goal is created. First a planner writes down what done means.${prepared.begun ? " Those who do it go on from the work that is there." : ""}`, made)
      }
      case "goal.change": return goals.change(action, actor, later)
      case "goal.move": return goals.move(action, actor)
      case "goal.pause": return goals.pause(action, actor)
      case "goal.resume": return goals.resume(action, actor)
      case "contract.propose": return agreement.propose(action, actor)
      case "contract.agree": return agreement.agree(action, actor, later)
      case "task.change": return edits.change(action, actor, later)
      case "task.split": return edits.split(action, actor, later)
      case "task.depend": return edits.depend(action, actor)
      case "task.assign": return edits.assign(action, actor)
      case "change.refuse": return back.sendBack(action, actor, later)
      case "change.undo": return back.undo(action, prepared.reverse, actor)
      case "work.take": return claims.take(action, prepared.taken, prepared.asker ?? actor, later)
      case "work.return": return claims.giveBack(action, prepared.begun, actor, later)
      case "goal.cancel": {
        const goal = store.goal(action.goal)
        if (!goal) return refuse(`There is no goal ${action.goal}.`)
        if (CLOSED.includes(goal.state)) return refuse(`${goal.id} is already ${goal.state.replaceAll("_", " ")}.`)
        // What a program began it may end. The work of others is not its to lose.
        if (!person && !(program && sameActor(goal.by, actor))) return asked(store.addQuestion({
          class: "direction", goal: goal.id, task: null, question: `Cancel this goal: ${goal.title}?`, advice: noteOf(action.note) || "Keep it, unless you no longer want the result.",
          options: [{ key: "yes", label: "Cancel it", leadsTo: "Open work stops. What is merged stays." }, { key: "no", label: "Keep it", leadsTo: "Work continues." }],
        }, `cancel:${goal.id}`, { yes: { kind: "goal.cancel", goal: goal.id, note: noteOf(action.note) } satisfies Effect }), "Only a person can cancel a goal. The question is open.")
        const leases = store.leases().filter(lease => lease.goal === goal.id)
        if (leases.some(landing)) return refuse("One of its changes is being merged right now. Try again in a moment.")
        const why = `The goal was canceled. ${noteOf(action.note)}`.trim()
        store.setGoal(goal.id, { state: "canceled", held: null, paused: null, reason: why }, why)
        for (const task of store.tasks(goal.id)) if (task.status !== "done" && task.status !== "canceled") flow.cancelTask(task, why)
        for (const lease of leases) stopLease(lease, why, later)
        flow.withdrawAll({ goal: goal.id })
        store.addDecision({ class: "direction", by: actor, summary: `Canceled ${goal.id}: ${goal.title}`, why, task: null })
        return done(`${goal.id} is canceled.`, goal.id)
      }
      case "goal.grow": return flow.reshape(action.goal, action.change, { ...action.decision, by: actor }, true)
      case "goal.close":
        store.setGoal(action.goal, { closed: true, state: "running", reason: "A person decided that nothing more is added." }, "Nothing more is added to this goal")
        flow.goalProgress(action.goal)
        return done("The planned work is finished without additions.", action.goal)
      case "goal.extend": goals.extend(action.goal, action.budgetUsd, actor, "Answered in the question about its budget."); return done(`${action.goal} continues.`, action.goal)
      case "goal.finish": return goals.finish(action, actor, later)

      case "plan.approve": return flow.approvePlan(action.goal, actor, noteOf(action.note))
      case "plan.reject": return flow.rejectPlan(action.goal, actor, noteOf(action.note))

      case "task.create": {
        const spec = action.spec, tasks = store.tasks(action.goal)
        const rounds = (id: Id): number => tasks.filter(task => task.spec.kind === "fix" && task.spec.fulfils.includes(id)).length
        const worn = spec?.kind === "fix" && !person && Array.isArray(spec.fulfils) ? spec.fulfils.find(id => rounds(id) >= profile.limits.fixRounds) : undefined
        if (worn) return (program ? onlyPerson : refuse)(`${worn} has been repaired ${rounds(worn)} times already. A rescuer has to find the cause first.`)
        return flow.reshape(action.goal, { update: [], add: [{ id: null, spec }], cancel: [] }, { class: "scope", by: actor, summary: `Added a task to ${action.goal}`, why: isText(spec?.title, 200) ? spec.title : "", task: null })
      }
      case "task.move": {
        const task = openTask(action.task)
        if (typeof task === "string") return refuse(task)
        if (typeof action.position !== "number" || !Number.isFinite(action.position)) return refuse("The position must be a number.")
        store.setTask(task.id, { position: action.position }, `Moved by ${actor}`)
        // The order of the goals comes first, so moving a task past those of another goal is not done here.
        const goal = store.goal(task.goal)!, before = store.goals().filter(other => other.position < goal.position && !CLOSED.includes(other.state) && store.tasks(other.id).some(item => item.status === "todo" && item.position > action.position))
        return done(`${task.id} is moved.${before.length ? ` ${before.map(other => other.id).join(", ")} ${before.length === 1 ? "comes" : "come"} before ${goal.id} all the same. Move the goal to change that.` : ""}`, task.id)
      }
      case "task.retry": {
        const task = openTask(action.task)
        if (typeof task === "string") return refuse(task)
        if (store.leaseOf(task.id)) return refuse(`${task.id} is being worked on.`)
        if (task.parked && !person) return (program ? onlyPerson : refuse)(`Every try and rescue of ${task.id} failed. Change the task or replace it; only a person can have the same work tried again.`)
        const byHand = store.setting(`finished:${task.goal}`) !== null
        if (byHand && !person) return (program ? onlyPerson : refuse)(`${task.goal} was finished by hand, with what is there. Only a person opens it again.`)
        const goal = store.goal(task.goal)!, choosing = store.questions().some(question => question.goal === goal.id && question.task === null)
        if (goal.state === "done" || goal.state === "canceled") return refuse(`${goal.id} is ${goal.state}.`)
        if (goal.state === "paused" && choosing) return refuse(`${goal.id} is paused: ${goal.reason}`)
        const note = noteOf(action.note), again = task.stage === "rescue"
        store.setTask(task.id, {
          held: null, parked: false, tries: 0, rescues: person ? 0 : task.rescues, reason: note ? `Try again: ${note}` : "Waiting for another try.",
          ...(again ? { status: "in_progress" as const, stage: flow.makerOf(task) } : {}),
        }, `${actor} asked for another try${note ? `: ${note}` : ""}`)
        if (person) store.freshBudget(task.id)
        tell(actor, task.id, note)
        if (["paused", "validating", "done_with_exceptions"].includes(goal.state) && goal.planned !== null) {
          for (const lease of store.leases()) if (lease.goal === goal.id && lease.task === null) stopLease(lease, "More work was started first.", later)
          store.setGoal(goal.id, { state: "running", held: null, tries: 0, reason: "" }, "Work continues")
          if (byHand) store.setSetting(`finished:${goal.id}`, null)
        }
        return done(`${task.id} is tried again.`, task.id)
      }
      case "task.cancel": {
        const task = openTask(action.task)
        if (typeof task === "string") return refuse(task)
        const goal = store.goal(task.goal)!, lease = store.leaseOf(task.id), rest = store.tasks(goal.id).filter(other => other.id !== task.id && other.status !== "canceled")
        if (who === "planner" && goal.planned !== null) return refuse("The plan is approved. Only the orchestrator or a person can cancel its tasks.")
        if (landing(lease)) return refuse(`${task.id} is being merged right now. Try again in a moment.`)
        const lost = goal.planned === null || person ? [] : uncovered(store.contract(goal.id)!, rest).filter(assertion => task.spec.fulfils.includes(assertion.id))
        if (lost.length) return (program ? onlyPerson : refuse)(`No task would be left for ${lost.map(assertion => assertion.id).join(", ")}. Replace the task instead of canceling it.`)
        const why = noteOf(action.note) || "Not needed."
        flow.cancelTask(task, why)
        if (lease) stopLease(lease, why, later)
        if (goal.planned !== null) store.addDecision({ class: "scope", by: actor, summary: `Canceled ${task.id}: ${task.spec.title}`, why, task: task.id })
        flow.goalProgress(goal.id)
        return done(`${task.id} is canceled.`, task.id)
      }

      case "change.approve": case "merge.approve": return approve({ kind: action.kind, task: action.task, note: action.note }, actor)
      case "change.reject": {
        const task = openTask(action.task)
        if (typeof task === "string") return refuse(task)
        if (task.stage !== "merge" || store.leaseOf(task.id)) return refuse(`${task.id} is not waiting for approval.`)
        back.again(task, noteOf(action.note), actor)
        return done("It goes back to the coder.", task.id)
      }

      case "agent.stop": {
        const step = store.leaseOfAttempt(action.attempt), lease = step === null ? undefined : store.leases().find(item => item.id === step)
        if (!lease) return refuse(`Attempt ${action.attempt} is not running.`)
        stopLease(lease, `${actor}: ${noteOf(action.note) || "no reason given"}`, later)
        return done("The agent is stopped. Its work goes back to the queue.")
      }
      case "agent.message": throw new Error("Messages are sent outside a transaction.")

      case "question.answer": return answer(action, actor, later)
      case "question.correct": return answers.correct(action, actor, later)
      case "question.withdraw": return answers.withdraw(action, actor, later)
      case "check.run": return checks.run(action, actor)
      case "finding.settle": return findings.settle(action, actor, later)
      case "budget.person": return people.set(action, actor, later)
      case "breaker.reset": return wake(action.name, actor, later)
      case "outside.settle": {
        if (!person) return (program ? onlyPerson : refuse)("Only a person answers this.")
        // Outside the transaction, because it can take a while. How it went is in the record of the connector and in the next brief.
        later.push(async () => { await settleOutside(action.call, action.answer, actor) })
        return done(action.answer === "no" ? "It is not sent." : "It is sent now, once, exactly as it was shown.")
      }
      case "cap.set": {
        const before = flow.capUsd(), to = action.dayUsd
        if (typeof to !== "number" || !Number.isFinite(to) || to < 0) return refuse("The daily limit must be an amount of $0 or more.")
        if (to > before && !person) return asked(store.addQuestion({
          class: "spend_limit", goal: null, task: null, question: `Raise the daily spending limit from $${before} to $${to}?`, advice: `Leave it as it is, unless today's work is worth more. $${store.spentToday().toFixed(2)} of $${before} is used today.`,
          options: [{ key: "yes", label: `Raise it to $${to}`, leadsTo: "It counts from now on, every day." }, { key: "no", label: `Keep $${before}`, leadsTo: "Work stops when the limit is reached and goes on the next day." }],
        }, "cap", { yes: { kind: "cap.set", dayUsd: to } satisfies Effect }), "Only a person can raise the spending limit. The question is open.")
        if (!person && to < store.spentToday()) return (program ? onlyPerson : refuse)("That is less than what is spent today and would stop all work. Only a person can do that.")
        store.setSetting("cap", String(to))
        if (person) flow.withdraw("cap", `cap:${before}`)
        // Nothing starts any more by itself, but what already runs would go on spending. A merge costs nothing.
        if (store.spentToday() >= to) for (const lease of store.leases()) if (lease.attempt !== null) stopLease(lease, "The daily limit was lowered and is used up.", later)
        store.addDecision({ class: "spend_limit", by: actor, summary: `The daily limit is $${to}`, why: `It was $${before}.`, task: null })
        store.event("engine", "engine", `The daily limit is $${to}, set by ${actor}`)
        return done(`The daily limit is $${to}.`)
      }
      case "autonomy.set": {
        const { checkpoint, mode } = action
        if (checkpoint === "intake") return refuse("What comes in is approved in the control plane, not here.")
        if (checkpoint === "publish" || checkpoint === "lesson") return refuse(`This is not available yet: nothing in this engine ${checkpoint === "publish" ? "publishes" : "adopts lessons"} by itself, so the setting would change nothing.`)
        if (!["plan", "change", "merge"].includes(checkpoint) || !["ask", "auto"].includes(mode)) return refuse('Choose "ask" or "auto" for "plan", "change" or "merge".')
        if (flow.mode(checkpoint) === mode) return done(`It already is "${mode}" for each ${checkpoint}.`)
        if (mode === "auto" && !person) return asked(store.addQuestion({
          class: "security_lowered", goal: null, task: null, question: `Stop asking a person to approve each ${checkpoint}?`, advice: "Keep approving, unless you have seen enough good results to trust this step without looking.",
          options: [{ key: "yes", label: "Stop asking", leadsTo: `Every ${checkpoint} that passes the checks goes on without a person. Changes to promises still ask.` }, { key: "no", label: "Keep asking", leadsTo: "Nothing changes." }],
        }, `autonomy:${checkpoint}`, { yes: { kind: "autonomy.set", checkpoint, mode } satisfies Effect }), "Only a person can remove an approval step. The question is open.")
        store.setSetting(`autonomy.${checkpoint}`, mode)
        flow.withdraw(`autonomy:${checkpoint}`)
        store.addDecision({ class: "security_lowered", by: actor, summary: mode === "ask" ? `A person approves each ${checkpoint}` : `A ${checkpoint} no longer waits for a person`, why: `Set to "${mode}".`, task: null })
        reconsider(checkpoint, mode)
        return done(mode === "ask" ? `From now on a person approves each ${checkpoint}.` : `A ${checkpoint} no longer waits for a person.`)
      }
      case "validation.run": {
        const goal = store.goal(action.goal)
        if (!goal) return refuse(`There is no goal ${action.goal}.`)
        if (goal.state !== "done" && goal.state !== "done_with_exceptions") return refuse(`${goal.id} is ${goal.state.replaceAll("_", " ")}. A finished goal can be checked again; one that is not finished is checked when its work is merged.`)
        // Whoever asks for another look gets one, also at what was seen before.
        store.setSetting(triedUnder(goal.id), null)
        store.setGoal(goal.id, { state: "validating", held: null, tries: 0, reason: "Checking the agreed behaviours again in the product as it is now." }, `${actor} asked for another check`)
        return done(`${goal.id} is checked again.`, goal.id)
      }
      case "contract.freeze": return freeze(action.contract, action.decisions, actor)
      case "turn.deliver": case "turn.drop": case "names.set": case "work.hold": case "work.release": case "exchange.stop": case "exchange.allow": case "message.forget":
        return talk()?.act(action, actor, later) ?? refuse("This engine cannot do that yet. What it can do stands in its snapshot, under `can`.")
      default: return refuse(`There is no command ${JSON.stringify((action as { kind?: unknown }).kind)}.`)
    }
  }

  /**
   * Lifts what a person may lift, and only what this one saw. With more than one reason they have to be named, because each needs a look
   * of its own. What ends by itself, or outside, stays as it is.
   */
  function resume(lifts: unknown, actor: Principal): ActionResult {
    const held = engineHolds(store, flow, false, outside), mine = held.filter(item => item.lifts === "owner").map(item => item.reason)
    // A program lifts the pause that it put on itself. Everything else somebody has to have looked at.
    if (!isPerson(actor) && mine.length && !(mine.join() === "person" && ownPause(actor))) return onlyPerson(`Only a person lets the work go on. ${held.filter(item => item.lifts === "owner").map(item => item.why).join(" ")}`)
    if (lifts !== undefined) {
      if (!Array.isArray(lifts) || !lifts.every(isReason)) return refuse(`"lifts" is a list out of: ${Object.keys(LIFTED_BY).join(", ")}.`)
      const others = lifts.filter(reason => LIFTED_BY[reason] !== "owner")
      if (others.length) return refuse(`A person cannot lift this: ${others.join(", ")}. It ends when its cause is gone.`)
      if (new Set(lifts).size !== mine.length || !mine.every(reason => lifts.includes(reason))) return refuse(`What holds the work back has changed. A person can now lift: ${mine.join(", ") || "nothing"}. Look at it again first.`)
    } else if (mine.length > 1) return refuse(`More than one thing holds the work back. ${held.filter(item => item.lifts === "owner").map(item => item.why).join(" ")} Name what you have looked at and want to lift: ${mine.join(", ")}.`)
    if (mine.includes("restored") && !trying) try { outside.lift("restored") } catch (error) { return refuse(`The hold cannot be taken away: ${error instanceof Error ? error.message : String(error)}`) }
    for (const cause of ["person", "integrity"] as const) if (mine.includes(cause)) store.setSetting(stopName(cause), null)
    // The person has looked at the branch and wants to go on from where it is now.
    if (mine.includes("integrity")) store.setSetting(MERGED, null)
    if (mine.length) store.event("engine", "engine", `Resumed by ${actor}${mine.join() === "person" ? "" : `, who lifted: ${mine.join(", ")}`}`)
    const [rest] = engineHolds(store, flow, false, outside), lifted = mine.length ? "That is lifted, but" : "There is nothing here for a person to lift, and"
    if (rest?.reason === "limit") return done(`${lifted} today's limit is used up. Raise it to continue today.`)
    return done(rest ? `${lifted} work still waits. ${rest.why} ${wayOn(rest.reason)}` : "Work continues.")
  }

  /** What waits only because this model failed is tried again now. How often it failed stays on record, so another failure waits longer than the last. */
  function wake(name: unknown, actor: Principal, later: Later): ActionResult {
    if (!isText(name, 300)) return refuse("Say which model, by its name in the list of those that are left alone.")
    const { ok, note, woken } = rested.wake(name)
    if (!woken) return ok ? done(note) : refuse(note)
    later.push(async () => rested.reread(name))
    // A step can need more than one model, so every fault counts that came after the last thing that worked.
    const theirs = (attempts: Attempt[]): boolean => attempts.slice(attempts.findLastIndex(attempt => attempt.outcome !== "infra") + 1).some(attempt => woken(attempt.pick))
    const over = ({ heldTries, heldWhy, heldSame }: GoalRow | TaskRow) => ({ why: heldWhy ?? "", retryAt: now(), tries: heldTries, same: heldSame })
    for (const goal of store.goals()) if (goal.held && theirs((["plan", "validate"] as const).flatMap(stage => store.attemptsOn(goal.id, stage)).toSorted((a, b) => a.id - b.id))) store.setGoal(goal.id, { held: over(goal) }, `${name} is tried again now`)
    for (const task of store.tasks()) if (task.held && theirs(store.attemptsOf(task.id))) store.setTask(task.id, { held: over(task) }, `${name} is tried again now`)
    store.event("engine", "engine", `${name} is tried again, asked for by ${nameOf(actor)}`)
    return done(note)
  }

  const ownPause = (actor: Principal): boolean => { const { by } = JSON.parse(store.setting(stopName("person")) ?? "{}") as { by?: Principal }; return by !== undefined && sameActor(by, actor) }

  /** Work that already waited is looked at again under the new setting. */
  function reconsider(checkpoint: "plan" | "change" | "merge", mode: "ask" | "auto"): void {
    if (checkpoint === "plan") { if (mode === "auto") for (const goal of store.goals()) if (goal.state === "planned") flow.approvePlan(goal.id, "system", ""); return }
    for (const task of store.tasks()) {
      if (task.stage !== "merge" || task.status === "canceled" || store.leaseOf(task.id)) continue
      if (store.change(task.id, "code")!.cleared === "system") store.approveChange(task.id, "cleared", null)
      flow.withdraw(`change:${task.id}`, `merge:${task.id}`)
      flow.proceed(task.id)
    }
  }

  function approve(action: ApproveAction, actor: Principal): ActionResult {
    const task = openTask(action.task), who = whoIs(actor)
    if (typeof task === "string") return refuse(task)
    const change = store.change(task.id, "code"), lease = store.leaseOf(task.id), why = noteOf(action.note) || "No reason given."
    if (!change || (task.stage !== "sign" && task.stage !== "merge")) return refuse(`${task.id} has no change waiting for approval.`)
    if (who === "signer") {
      if (action.kind !== "change.approve" || lease?.stage !== "sign" || store.attempt(lease.attempt!)?.seat !== actor.slice("agent:".length)) return refuse(`${actor} is not the signer of ${task.id}.`)
      store.approveChange(task.id, "signed", actor)
      return done(`${task.id} is signed. It moves on when the signer finishes.`, task.id)
    }
    // A person cannot stand in for the signer: that is a technical judgement.
    if (task.stage === "sign") return refuse(`The signer checks ${task.id} first. That is not a person's decision.`)
    if (lease) return refuse(`${task.id} is being merged already.`)
    if (change.cleared) return done(`${task.id} is already approved.`, task.id)
    if (who === "person") {
      const pending = store.questionAbout(`change:${task.id}`) !== null, decisions = personal([store.change(task.id, "tests")?.patch, change.patch], profile)
      if (action.kind === "merge.approve" && pending) return refuse(`${task.id} first needs approval of the change itself.`)
      store.approveChange(task.id, action.kind === "change.approve" ? "approved" : "cleared", actor)
      flow.withdraw(action.kind === "change.approve" ? `change:${task.id}` : `merge:${task.id}`)
      // Every kind of decision is on record with its files and the exact change it was made about.
      const about = `Change ${change.patch.digest.slice(0, 16)}`
      if (action.kind === "merge.approve") store.addDecision({ class: "release", by: actor, summary: `Approved the merge of ${task.id}: ${task.spec.title}`, why: `${why} ${about}.`, task: task.id })
      else for (const item of decisions.length ? decisions : [{ class: "direction" as const, paths: [] }]) store.addDecision({ class: item.class, by: actor, summary: `Approved the change of ${task.id}: ${task.spec.title}`, why: `${why} ${about}${item.paths.length ? `, for ${item.paths.join(", ")}` : ""}.`, task: task.id })
    }
    // A program's yes is none. Where nobody has to be asked, the change went on by itself.
    const question = flow.proceed(task.id)
    if (question && who === "person") return done(`${task.id} is approved. The merge still waits for a person.`, task.id)
    return question ? asked(question, `${task.id} waits for a person.`) : done(`${task.id} may be merged.`, task.id)
  }

  function answer(action: Extract<EngineAction, { kind: "question.answer" }>, actor: Principal, later: Later): ActionResult {
    const question = isText(action.question, 60) ? store.question(action.question) : null, text = noteOf(action.text)
    if (!question || question.state !== "open") return refuse(question ? `${question.id} is already ${question.state}.` : `There is no question ${String(action.question)}.`)
    const option = question.options.find(item => item.key === action.option), decides = question.options.some(item => store.effect(question.id, item.key))
    if (action.option !== null && !option) return refuse(`Choose one of: ${question.options.map(item => item.key).join(", ")}.`)
    const no = answers.notTheirs(question, actor)
    if (no) return no
    if (!option && (decides || !text)) return refuse(decides ? `Choose one of: ${question.options.map(item => item.key).join(", ")}. You can add a note.` : "The answer is empty.")
    const effect = option ? (store.effect(question.id, option.key) as Effect | null) : null
    try {
      return store.write(() => {
        store.closeQuestion(question.id, "answered", [option?.label, text].filter(Boolean).join(". "))
        if (!effect) {
          if (!decides) decided(question, [option?.label, text].filter(Boolean).join(". "), actor, later)
          return done("The answer is saved.", question.id)
        }
        const result = apply("note" in effect ? { ...effect, note: text || (effect.note ?? "") } : effect, actor, later)
        // The answer did not fit any more. The question stays open, so nothing is lost.
        if (!result.ok) throw new Undo(result)
        return { ...result, id: question.id }
      })
    } catch (error) {
      if (error instanceof Undo) { later.length = 0; return error.result }
      throw error
    }
  }

  /** An agent asked and a person decided. It reaches those at work now, and work that was made without knowing it is made again. */
  function decided(question: Question, answer: string, actor: Principal, later: Later, before?: string): void {
    store.addDecision({ class: question.class, by: actor, summary: before === undefined ? question.question : `Another answer to: ${question.question}`, why: before === undefined ? answer : `${answer} Before it was: ${before}`, task: question.task })
    if (!question.task) return
    const news = before === undefined ? `The answer to "${question.question}" is: ${answer}` : `The answer to "${question.question}" is another one now: ${answer} Before it was: ${before} What was done by the first answer does not count.`
    store.addMessage({ from: actor, to: [], task: question.task, kind: "decision", body: news })
    const lease = store.leaseOf(question.task), attempt = lease?.attempt
    if (lease && ["review", "sign"].includes(lease.stage)) stopLease(lease, "A person answered a question about this task, so the change is made again.", later)
    else if (attempt) later.push(() => sessions.send(attempt, news))
    flow.heard(question.task)
  }

  function freeze(contract: Pick<Contract, "goal" | "version" | "assertions" | "digest"> & Told, decisions: NewDecision[], actor: Principal): ActionResult {
    const goal = store.goal(contract.goal), current = goal && store.contract(goal.id)
    if (!goal) return refuse(`There is no goal ${contract.goal}.`)
    if (CLOSED.includes(goal.state)) return refuse(`${goal.id} is ${goal.state.replaceAll("_", " ")}.`)
    if (contract.version !== (current?.version ?? 0) + 1) return refuse(`Version ${contract.version} of the contract is frozen already or skips one. A frozen contract cannot be edited; the next version is ${(current?.version ?? 0) + 1}.`)
    const faults = contractFaults(contract.assertions)
    if (faults.length) return refuse(faults.join(" "))
    if (contract.digest !== contractDigest(contract)) return refuse("The contract does not match its digest. It was changed after it was written.")
    if (current) {
      if (!decisions.length) return refuse("Say why the contract changes.")
      const said = ({ title, behaviour, surface, requires, who, given }: Assertion): string => JSON.stringify([title, behaviour, surface, requires.toSorted(), who ?? null, given ?? null])
      const next = new Map(contract.assertions.map(assertion => [assertion.id, said(assertion)])), weaker = current.assertions.filter(assertion => next.get(assertion.id) !== said(assertion)).map(assertion => assertion.id)
      // A list that a person sent back was never agreed to. The next one is asked about as a whole.
      if (weaker.length && whoIs(actor) !== "person" && flow.sentBack(goal.id) === null) return asked(store.addQuestion({
        class: "direction", goal: goal.id, task: null, question: `Change what was agreed for: ${goal.title}?`, advice: `Keep the agreement, unless these no longer matter to you: ${weaker.join(", ")}. The reason given: ${decisions[0]!.why}`,
        options: [{ key: "yes", label: "Change it", leadsTo: "The new version counts. The old one stays on record." }, { key: "no", label: "Keep it", leadsTo: "The work is judged by what was agreed." }],
      }, `contract:${goal.id}`, { yes: { kind: "contract.freeze", contract, decisions } satisfies Effect }), "Changing or removing what was agreed is a person's decision. The question is open.")
    }
    store.addContract(goal.id, contract.digest, contract.assertions, contract)
    for (const decision of decisions) store.addDecision({ ...decision, by: actor })
    if (whoIs(actor) === "person") flow.agreed(contract)
    if (goal.state === "draft") store.setGoal(goal.id, { state: "contract", held: null, reason: "Agreed what done means. Making the tasks." }, "Agreed what done means")
    if (goal.state === "planned") { flow.withdraw(`plan:${goal.id}`); store.setGoal(goal.id, { state: "contract", reason: "The agreement changed, so the plan is checked again." }, "The agreement changed before the plan was approved") }
    return done(`Version ${contract.version} of the contract is frozen.`, goal.id)
  }

  function correct(goalId: Id, changed: Pick<Assertion, "id" | "behaviour">[], decision: NewDecision, actor: Principal): ActionResult {
    const goal = store.goal(goalId), current = goal && store.contract(goal.id)
    if (!goal || !current) return refuse(`Nothing is agreed for ${goalId} yet.`)
    if (goal.state !== "running") return refuse(`${goalId} is ${goal.state.replaceAll("_", " ")}, so what was agreed stays as it is.`)
    const kept = `corrected:${goalId}`, before = JSON.parse(store.setting(kept) ?? "[]") as Id[], again = changed.filter(item => before.includes(item.id)).map(item => item.id)
    if (!changed.length || changed.some(item => !current.assertions.some(assertion => assertion.id === item.id && assertion.behaviour !== item.behaviour))) return refuse("A correction has to change behaviours that were agreed.")
    if (again.length) return refuse(`${again.join(", ")} was corrected before. A second time is for a person to decide.`)
    const assertions = current.assertions.map(assertion => ({ ...assertion, behaviour: changed.find(item => item.id === assertion.id)?.behaviour ?? assertion.behaviour })), faults = contractFaults(assertions)
    if (faults.length) return refuse(faults.join(" "))
    const next = { ...current, version: current.version + 1, assertions }, digest = contractDigest(next), agreed = !flow.mustAgree(goalId)
    store.addContract(goalId, digest, assertions, current)
    store.setSetting(kept, JSON.stringify([...before, ...changed.map(item => item.id)]))
    store.addDecision({ ...decision, by: actor })
    // The yes of a person was about the titles, and those are the same.
    if (agreed) flow.agreed({ goal: goalId, digest })
    return done(`Version ${next.version} of the contract is frozen.`, goalId)
  }

  const reached = (action: Extract<EngineAction, { kind: "agent.message" }>): Attempt | ActionResult => {
    const attempt = Number.isSafeInteger(action.attempt) ? store.attempt(action.attempt) : null
    if (!isText(action.text, 8000)) return refuse("The message must be text of at most 8000 characters.")
    return attempt?.outcome === "running" ? attempt : refuse(`Attempt ${String(action.attempt)} is not running.`)
  }

  async function message(action: Extract<EngineAction, { kind: "agent.message" }>, actor: Principal): Promise<ActionResult> {
    const attempt = reached(action)
    if (!("seat" in attempt)) return attempt
    const talks = isPerson(actor) || whoIs(actor) === "program" ? talk() : null, later: Later = []
    if (talks) {
      const given = store.write(() => talks.message(attempt, action.text, actor, later))
      await Promise.allSettled(later.map(work => work()))
      return given.ok ? done(`${attempt.seat} gets the message at the next step.`) : given
    }
    try { await sessions.send(attempt.id, action.text) } catch (error) { return refuse(`The message did not reach ${attempt.seat}: ${error instanceof Error ? error.message : String(error)}`) }
    store.addMessage({ from: actor, to: [`agent:${attempt.seat}`], task: attempt.task, kind: "notice", body: action.text })
    return done(`${attempt.seat} gets the message at its next turn.`)
  }

  const gate = (actor: Principal, allowed: readonly Who[], what: string): ActionResult | null => {
    const who = whoIs(actor)
    if (!who) return refuse(`${JSON.stringify(actor)} is not known here.`)
    if (who === "person" || allowed.includes(who)) return null
    if (who === "program") return onlyPerson(ONLY[what] ?? `Only a person decides this: ${what}.`)
    return refuse(allowed.length ? `${actor} may not do this: ${what}.` : `Only a person may do this: ${what}.`)
  }
  const record = (actor: Principal, kind: string, body: unknown, result: ActionResult, once: string | null = null): ActionResult => { store.addCommand(actor, kind, (JSON.stringify(body) ?? "").slice(0, 20_000), result, once); return result }
  const own = (allowed: readonly Who[], actor: Principal, kind: string, body: unknown, work: () => ActionResult): ActionResult => store.write(() => record(actor, kind, body, gate(actor, allowed, kind) ?? work()))

  /** Whether this may be tried at all, and with whose rights. */
  function known(action: EngineAction, actor: Principal, yes: Principal | null): { kind: string; refused: ActionResult | null; as: Principal } {
    const kind = String((action as { kind?: unknown } | null)?.kind), allowed = Object.hasOwn(MAY, kind) ? MAY[action.kind] : null, as = yes ?? actor
    if (yes !== null && !(isPerson(yes) && (isPerson(actor) || whoIs(actor) === "program"))) return { kind, as: actor, refused: refuse("Only a person says yes, and only to what somebody outside asked for.") }
    return { kind, as, refused: allowed ? gate(as, allowed, kind) : refuse(`There is no command ${JSON.stringify(kind)}.`) }
  }

  /**
   * A program's wish that needs a person leaves nothing behind, no question and no pause: whoever passed it on puts it to a person, with
   * the program's name at it. When that question is open already for a reason of the engine's own, the answer names it.
   */
  function carried(action: EngineAction, actor: Principal, later: Later, prepared?: Prepared): ActionResult {
    if (whoIs(actor) !== "program") return apply(action, actor, later, prepared)
    try { return store.write(() => { const result = apply(action, actor, later, prepared); if (result.needsPerson) throw new Undo(result); return result }) } catch (error) {
      if (!(error instanceof Undo)) throw error
      later.length = 0
      const { note, id } = error.result, open = id !== null && store.question(id)?.state === "open"
      return { ...error.result, id: open ? id : null, note: open ? note : note.replace(OPEN, "") }
    }
  }

  return {
    async run(action, actor, { yes = null, once = null, prepared = {} } = {}) {
      const { kind, refused, as } = known(action, actor, yes), body = bodyOf(action, yes), before = refused || !once ? null : store.answerTo(once)
      if (before) return before
      if (!refused && action.kind === "agent.message") { const result = await message(action, as); return store.write(() => record(actor, kind, body, result, once)) }
      const later: Later = []
      const result = store.write(() => (once && !refused && store.answerTo(once)) || record(actor, kind, body, refused ?? carried(action, as, later, { ...prepared, asker: actor }), once))
      // The record is already right. A session that cannot be reached has ended by itself.
      await Promise.allSettled(later.map(work => work()))
      return result
    },
    would(action, actor, prepared, yes = null) {
      const { refused, as } = known(action, actor, yes)
      if (refused) return refused
      if (action.kind === "agent.message") { const to = reached(action); return "seat" in to ? done(`${to.seat} gets the message at its next turn.`) : to }
      trying = true
      try { return store.write((): never => { throw new Undo(carried(action, as, [], { ...prepared, asker: actor })) }) } catch (error) {
        if (error instanceof Undo) return error.result
        throw error
      } finally { trying = false }
    },
    freeze: (contract, decisions, actor) => own(["system", "planner", "orchestrator"], actor, "contract.freeze", contract, () => freeze(contract, decisions, actor)),
    correct: (goal, changed, decision, actor) => own(["rescuer"], actor, "contract.correct", { goal, changed }, () => correct(goal, changed, decision, actor)),
    reshape: (goal, change, why, actor) => own(["system", "planner", "orchestrator", "rescuer"], actor, "plan.reshape", { goal, change }, () => flow.reshape(goal, change, { class: "scope", by: actor, ...why })),
    ask: (question, actor) => own(["planner", "tester", "coder", "senior", "reviewer", "signer", "user_tester", "rescuer", "explorer", "orchestrator"], actor, "question.ask", question, () => {
      // What a model writes as the class can bring a question to a person, never keep one away.
      const subject = classify({ paths: [], label: question.class }, profile)
      if (!forPerson(subject)) return refuse("That is yours to decide. Choose what an experienced engineer would choose and say so in your handoff.")
      if (!isText(question.question, QUESTION.question) || !isText(question.advice, QUESTION.advice)) return refuse("A question needs one clear question and your own advice.")
      const { options } = question
      if (!Array.isArray(options) || options.length < 2 || options.length > QUESTION.options || !options.every(item => isText(item?.key, 40) && isText(item.label, QUESTION.label) && isText(item.leadsTo, QUESTION.leadsTo)) || new Set(options.map(item => item.key)).size !== options.length)
        return refuse(`Give 2 to ${QUESTION.options} options, each with a different key, a short label and what it leads to.`)
      const task = question.task === null ? null : store.task(question.task), goal = task?.goal ?? question.goal
      if ((question.task !== null && !task) || goal === null || !store.goal(goal)) return refuse("The question must belong to an existing task or goal.")
      // The same question is not asked twice, and a different one is never taken for it.
      const topic = `ask:${task?.id ?? goal}:${subject}:${sha256(question.question.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim())}`, before = store.answered(topic)
      if (before) return refuse(`A person answered this already: ${before.answer}`)
      const back = store.takenBack(topic)
      if (back) return refuse(`Nobody answers this any more. ${back.answer} ${without(back)}`)
      return asked(store.addQuestion({ ...question, class: subject, goal }, topic, {}), "The question is open. Go on with whatever does not depend on it.")
    }),
    outside: ({ id, about, task, goal }, card) => store.write(() => store.addQuestion({
      class: about, task, goal, question: card.title, card,
      // What is sent stands here too, for a screen that does not know the card yet: nobody says yes to something that was not shown.
      advice: [...card.says, ...card.shows.map(({ label, text }) => `${label}: ${text}`), ...card.mind, "Say yes only when you would send exactly this yourself."].join("\n"),
      options: card.answers.map(({ key, label }) => ({ key, label, leadsTo: key === "yes" ? "It is sent once, exactly as it stands here." : key === "goal" ? "Calls like this one go through for the rest of this goal." : "Nothing is sent. The agent goes on without it." })),
    }, `outside:${id}`, Object.fromEntries(card.answers.map(({ key }) => [key, { kind: "outside.settle", call: id, answer: key } satisfies Effect])))),
    outOfBudget: goal => store.write(() => flow.outOfBudget(goal)),
    outOfTaskBudget: task => store.write(() => flow.outOfTaskBudget(task)),
    putDown: (attempt, why) => {
      const later: Later = []
      store.write(() => {
        const step = store.leaseOfAttempt(attempt), lease = step === null ? undefined : store.leases().find(item => item.id === step)
        if (!lease) return
        stopLease(lease, why, later)
        if (lease.task) store.setTask(lease.task, { reason: `${why}.` }, `${why}.`)
      })
      for (const work of later) void work().catch(() => {})
    },
    capTooLow: usd => store.write(() => {
      // Asked once per limit. A person who keeps it has decided that this step waits.
      const cap = flow.capUsd(), topic = `cap:${cap}`, to = Math.ceil(usd * 2)
      if (store.questionAbout(topic) || store.answered(topic) || store.takenBack(topic)) return
      store.addQuestion({
        class: "spend_limit", goal: null, task: null, question: `Raise the daily spending limit from $${cap} to $${to}?`, advice: `Raise it if this work is worth it. One step of it usually costs $${usd.toFixed(2)}, which is more than a whole day may cost now.`,
        options: [{ key: "yes", label: `Raise it to $${to}`, leadsTo: "The step can start. It counts from now on, every day." }, { key: "no", label: `Keep $${cap}`, leadsTo: "The step only runs on a day on which nothing else was started before it, and is cut off at the limit." }],
      }, topic, { yes: { kind: "cap.set", dayUsd: to } satisfies Effect })
    }),
    halt: (cause, why) => store.write(() => {
      if (store.setting(stopName(cause))) return
      store.setSetting(stopName(cause), JSON.stringify({ why, at: now() }))
      store.event("engine", "engine", `Stopped: ${why}`)
    }),
    mustAgree: goal => flow.mustAgree(goal),
    sentBack: goal => flow.sentBack(goal),
    more: goal => flow.more(goal),
    recovered: cause => store.write(() => {
      if (!store.setting(stopName(cause))) return
      store.setSetting(stopName(cause), null)
      store.event("engine", "engine", cause === "credentials" ? "The credentials work again. Work continues." : "Computers can be made again. Work continues.")
    }),
  }
}
