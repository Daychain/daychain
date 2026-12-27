// What a judge found, settled by somebody else than the judge. That takes one
// point away and approves nothing: a change that was held up by it goes through
// the checks and the review again, and the judges are told that it is settled.

import type { ActionResult, EngineAction, Finding, Id, Principal } from "../contract"
import { oneLine } from "../text"
import { SENT_BACK } from "./back"
import { done, onlyPerson, refuse } from "./flow"
import { noteOf, type Hands, type Later } from "./hands"
import { isPerson, isText, nameOf } from "./rules"
import type { TaskRow } from "./store"

/** Whether it holds work up. What is minor is only written down. */
const blocks = ({ state, severity }: Pick<Finding, "state" | "severity">): boolean => state === "open" && severity !== "minor"

export function createFindings({ store, flow, landing, stop, tell }: Hands, { send }: { send(attempt: number, text: string): Promise<void> }) {
  function settle({ finding: id, state, note }: Extract<EngineAction, { kind: "finding.settle" }>, actor: Principal, later: Later): ActionResult {
    const found = isText(id, 60) ? store.finding(id) : null, why = noteOf(note)
    if (!found) return refuse(`There is no finding ${String(id)}.`)
    if (state !== "fixed" && state !== "rejected") return refuse('A finding is "fixed" when it is dealt with, and "rejected" when it is no fault.')
    if (found.state === state) return done(`${found.id} is settled as that already.`, found.id)
    // A judge is there so that nobody waves their own work through. A program works for whoever began the work.
    if (found.severity !== "minor" && !isPerson(actor)) return onlyPerson(`Only a person settles this. ${found.id} holds up work until somebody deals with it.`)
    const held = blocks(found)
    store.setFinding(found.id, state, `${nameOf(actor)}${why ? `: ${why}` : ""}`)
    store.addDecision({ class: "direction", by: actor, summary: `${state === "rejected" ? "No fault" : "Dealt with"}: ${oneLine(found.what, 300)}`, why: why || "No reason given.", task: found.task })
    const says = state === "rejected" ? `${found.id} is no fault any more.` : `${found.id} counts as dealt with.`
    if (!held) return done(says, found.id)
    const task = found.task === null ? null : store.task(found.task)
    return done(`${says} ${(task ? onTask(task, found, state, why, actor, later) : onGoal(found.goal, found))}`.trim(), found.id)
  }

  /** What becomes of the task whose change it held up. */
  function onTask(task: TaskRow, found: Finding, state: "fixed" | "rejected", why: string, actor: Principal, later: Later): string {
    if (task.status === "done" || task.status === "canceled") return ""
    const lease = store.leaseOf(task.id), left = store.findings(task.goal, "open").filter(other => other.task === task.id && blocks(other)).length
    const news = `${nameOf(actor)} says about this that ${state === "rejected" ? "it is no fault, so leave it as it is" : "it is dealt with"}: ${oneLine(found.what, 600)}${why ? ` ${why}` : ""}`
    tell(actor, task.id, news)
    // Whoever judges it now was given the finding as open, and would refuse the change for it.
    if (lease && (lease.stage === "review" || lease.stage === "sign")) {
      if (store.attempt(found.by)?.role === store.attempt(lease.attempt!)?.role) { stop(lease, "A person settled a finding about this change, so it is judged again.", later); return `${task.id} is judged again without it.` }
      return ""
    }
    if (left || landing(lease) || !sentBackFor(task, found)) { if (lease?.attempt) { const { attempt } = lease; later.push(() => send(attempt, news)) } return left ? `${left === 1 ? "One more holds" : `${left} more hold`} ${task.id} up.` : "" }
    if (task.parked) return `${task.id} was set aside. Have it tried again when it should go on.`
    // Nobody has to make anything new. What was made goes on, and its maker did not fail after all.
    if (lease) stop(lease, "What was held against the change is settled, so it goes on as it was.", later)
    store.endAttempt(store.change(task.id, "code")!.attempt, "accepted", null, `What was held against it was settled by ${nameOf(actor)}.`)
    const reason = "What was held against the change is settled. Waiting for the checks."
    store.setTask(task.id, { stage: "check", status: "in_progress", tries: 0, held: null, reason }, reason)
    return `Nothing else holds the change of ${task.id} up, so it goes on as it was, through the checks and the review.`
  }

  /** Whether the change that is there was refused by judges, and nothing but what they found stands against it. */
  function sentBackFor(task: TaskRow, found: Finding): boolean {
    const change = store.change(task.id, "code"), made = change && store.attempt(change.attempt)
    return !!made && ["tests", "code", "rescue"].includes(task.stage) && found.by > made.id && made.outcome === "refused" && (made.reason === "review" || made.reason === "sign") && !made.detail.startsWith(SENT_BACK)
  }

  /** What was found in the work as a whole. Whoever reads it at this moment takes the word of a person: see run/whole.ts. */
  function onGoal(goal: Id, found: Finding): string {
    if (found.assertion !== null) return `${found.assertion} is still measured by what is seen when the product is tried.`
    const repairs = store.tasks(goal).filter(task => task.status !== "done" && task.status !== "canceled" && task.spec.goal.includes(oneLine(found.what, 900))).map(task => task.id)
    if (repairs.length) return `${repairs.join(", ")} repairs it and goes on. Cancel ${repairs.length === 1 ? "it" : "them"} if that is not needed.`
    return flow.cleared(goal) ? `Nothing stands against ${goal} any more, so it is done.` : ""
  }

  return { settle }
}
