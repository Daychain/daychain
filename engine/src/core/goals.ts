// What somebody does with a goal that has begun: other words, another budget,
// another place in the row, a hold, and an end with what is there.

import type { ActionResult, EngineAction, GoalState, Id, Principal } from "../contract"
import { done, onlyPerson, refuse } from "./flow"
import { CLOSED, many, noteOf, type Hands, type Later } from "./hands"
import { isAmount, isPerson, isText, nameOf, whoIs } from "./rules"
import type { GoalRow } from "./store"

type Of<K extends EngineAction["kind"]> = Extract<EngineAction, { kind: K }>

/** What the planner is told of a list that was written for other words. */
const OTHER_WORDS = "The goal itself was changed after this list was written. Write the list for the goal as it reads now."

export function createGoals({ store, flow, now, landing, stop, openGoal, leasesOf }: Hands) {
  /** Somebody agreed to the list, or its tasks are made already. Then the list counts, whatever the words say. */
  const settled = (goal: GoalRow): boolean => goal.planned !== null || (store.contract(goal.id) !== null && store.setting(`agreed:${goal.id}`) === store.contract(goal.id)!.digest)

  /** Goes on with it where it stood before its money was used up. */
  function extend(goal: Id, budgetUsd: number, actor: Principal, why: string): void {
    const before = store.setting(`paused:${goal}`) as GoalState | null, was = store.goal(goal)!
    store.setGoal(goal, { budgetUsd, ...(before ? { state: before, reason: "" } : {}) }, `The budget is now $${budgetUsd}`)
    store.setSetting(`paused:${goal}`, null)
    flow.withdraw(`budget:${goal}`)
    store.addDecision({ class: "spend_limit", by: actor, summary: `${budgetUsd > was.budgetUsd ? "Raised" : "Lowered"} the budget of ${goal} to $${budgetUsd}`, why, task: null })
    flow.goalProgress(goal)
  }

  function change({ goal: id, title, body, budgetUsd }: Of<"goal.change">, actor: Principal, later: Later): ActionResult {
    const goal = openGoal(id), person = isPerson(actor)
    if (typeof goal === "string") return refuse(goal)
    if (title !== undefined && !isText(title, 200)) return refuse("The goal needs a title of at most 200 characters.")
    if (body !== undefined && (typeof body !== "string" || body.length > 20_000)) return refuse("The description of the goal must be text of at most 20,000 characters.")
    if (budgetUsd !== undefined && !isAmount(budgetUsd)) return refuse("The goal needs a budget above $0.")
    const words = { title: title?.trim() ?? goal.title, body: body ?? goal.body }, other = words.title !== goal.title || words.body !== goal.body, money = budgetUsd !== undefined && budgetUsd !== goal.budgetUsd ? budgetUsd : null
    if (!other && money === null) return done(`${goal.id} is like that already.`, goal.id)

    const agreed = settled(goal), spent = store.spentOnGoal(goal.id), says: string[] = []
    if (money !== null && money > goal.budgetUsd && !person) return onlyPerson(`Only a person can let ${goal.id} cost more than $${goal.budgetUsd}.`)
    if (other && agreed && !person) return onlyPerson(`What ${goal.id} will do is agreed, so only a person changes its words.`)
    if (money !== null && money <= spent) return refuse(`$${spent.toFixed(2)} is spent on ${goal.id} already, so $${money} would leave nothing. Finish it with what is there, or cancel it.`)

    if (money !== null) { extend(goal.id, money, actor, "Set by hand."); says.push(`It may cost $${money}.`) }
    if (other) {
      if (agreed) {
        store.setGoal(goal.id, words, `The words were changed by ${nameOf(actor)}`)
        store.addDecision({ class: "direction", by: actor, summary: `Changed the words of ${goal.id}: ${words.title}`, why: "What was agreed stays the same.", task: null })
        says.push("The words are changed. What was agreed stays, and that is what the work is measured by.")
      } else {
        for (const lease of leasesOf(goal.id)) stop(lease, "The goal was changed.", later)
        const contract = store.contract(goal.id), state: GoalState = contract ? "contract" : "draft"
        flow.withdraw(`plan:${goal.id}`)
        if (contract) { store.setSetting(`sentback:${goal.id}`, JSON.stringify({ version: contract.version, note: OTHER_WORDS })); flow.dropDraftTasks(goal.id, "The goal was changed.") }
        // With its money used up it still waits for more, and goes on from here after that.
        const waits = store.setting(`paused:${goal.id}`) !== null
        if (waits) store.setSetting(`paused:${goal.id}`, state)
        store.setGoal(goal.id, { ...words, ...(waits ? {} : { state, reason: "The goal was changed. The planner writes down again what done means." }), tries: 0, held: null }, `The goal was changed by ${nameOf(actor)}`)
        says.push("The goal is changed. The planner writes down what done means for it as it reads now.")
      }
    }
    return done(says.join(" "), goal.id)
  }

  /** `position` is counted among the goals that are not over, as people see them. */
  function move({ goal: id, position }: Of<"goal.move">, actor: Principal): ActionResult {
    const goal = openGoal(id)
    if (typeof goal === "string") return refuse(goal)
    if (!Number.isSafeInteger(position) || position < 1) return refuse("The place is a whole number, and 1 is the first.")
    const row = store.goals().filter(other => !CLOSED.includes(other.state)).toSorted((a, b) => a.position - b.position), others = row.filter(other => other.id !== goal.id), at = Math.min(position - 1, others.length)
    if (row.findIndex(other => other.id === goal.id) === at) return done(`${goal.id} is number ${at + 1} already.`, goal.id)
    const before = others[at - 1]?.position, after = others[at]?.position, between = before === undefined ? after! - 1 : after === undefined ? before + 1 : (before + after) / 2
    // Between two that are as close as numbers can be there is no room left, so all of them are counted anew.
    if (between === before || between === after) { const next = others.toSpliced(at, 0, goal); for (const [index, { id: each }] of next.entries()) store.setGoal(each, { position: index + 1 }, "The row was counted anew") }
    else store.setGoal(goal.id, { position: between }, `Moved by ${nameOf(actor)}`)
    return done(`${goal.id} is number ${at + 1} of ${row.length} now. Its tasks get their turn in that order. What is nearly finished still goes first.`, goal.id)
  }

  function pause({ goal: id, note }: Of<"goal.pause">, actor: Principal): ActionResult {
    const goal = openGoal(id)
    if (typeof goal === "string") return refuse(goal)
    if (goal.paused) return done(`${goal.id} is held already, by ${nameOf(goal.paused.by)}.`, goal.id)
    store.setGoal(goal.id, { paused: { by: actor, why: noteOf(note), at: now() } }, `Held by ${nameOf(actor)}`)
    const running = leasesOf(goal.id).length
    return done(`${goal.id} is held. ${running ? `${many(running, "step")} of it ${running === 1 ? "is" : "are"} running and ${running === 1 ? "finishes" : "finish"}; nothing new starts.` : "Nothing of it starts."} The rest of the work goes on.`, goal.id)
  }

  /** Lifts what somebody put on it. What keeps it back besides that stays, and is said. */
  function resume({ goal: id }: Of<"goal.resume">, actor: Principal): ActionResult {
    const goal = openGoal(id)
    if (typeof goal === "string") return refuse(goal)
    if (!goal.paused) return goal.state === "paused" ? refuse(`Nobody holds ${goal.id}. It waits for another reason: ${goal.reason}`) : done(`Nobody holds ${goal.id}. It goes on.`, goal.id)
    // One program lifts what another one put on, never what a person did.
    if (whoIs(actor) !== "person" && whoIs(goal.paused.by) === "person") return onlyPerson(`${nameOf(goal.paused.by)} holds ${goal.id}, so a person lets it go on.`)
    store.setGoal(goal.id, { paused: null }, `${nameOf(actor)} lets it go on`)
    return done(goal.state === "paused" || goal.state === "planned" ? `Nobody holds ${goal.id} any more, but it still waits. ${goal.reason}` : `${goal.id} goes on.`, goal.id)
  }

  function finish({ goal: id, note }: Of<"goal.finish">, actor: Principal, later: Later): ActionResult {
    const goal = openGoal(id)
    if (typeof goal === "string") return refuse(goal)
    const leases = leasesOf(goal.id), said = noteOf(note), tasks = store.tasks(goal.id), merged = tasks.filter(task => task.status === "done").length, open = tasks.filter(task => task.status !== "done" && task.status !== "canceled").map(task => task.id)
    if (leases.some(landing)) return refuse("One of its changes is being merged right now. Try again in a moment.")
    // The question about its budget has no note. Whoever answers it says why by answering.
    const why = note === undefined ? "A person stopped it when its budget was used up." : `${nameOf(actor)} accepted what is there.${said ? ` ${said}` : ""}`
    store.setSetting(`paused:${goal.id}`, null)
    flow.finishWithExceptions(goal.id, why)
    store.setGoal(goal.id, { paused: null }, "Nothing more is done for it")
    // What is left of it stays as it is, so that a person who thinks again only has one of its tasks tried.
    store.setSetting(`finished:${goal.id}`, actor)
    for (const lease of leases) stop(lease, why, later)
    if (note !== undefined) store.addDecision({ class: "direction", by: actor, summary: `Finished ${goal.id} with what is there: ${goal.title}`, why, task: null })
    return done(note === undefined ? `${goal.id} is finished.` : `${goal.id} is finished with what is there. ${merged ? `${many(merged, "task")} of it ${merged === 1 ? "is" : "are"} merged.` : "Nothing of it was merged."}${open.length ? ` ${open.join(", ")} ${open.length === 1 ? "is" : "are"} left as ${open.length === 1 ? "it is" : "they are"}. Having one of them tried again opens the goal.` : ""}`, goal.id)
  }

  return { change, extend, move, pause, resume, finish }
}
