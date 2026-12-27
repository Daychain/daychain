// Work that goes back: a finished change to whoever makes it, with everything
// that was said about it, and a merged one out of the product again. A merge is
// never erased. What takes it out is a change of its own, which passes the same
// gate and the same review, and both stay in the history.

import type { ActionResult, Assertion, EngineAction, Patch, Principal, Remark, Route } from "../contract"
import { pickFiles } from "../git/patch"
import { oneLine } from "../text"
import { done, onlyPerson, refuse } from "./flow"
import { matches } from "./globs"
import { byHand, noteOf, type Hands, type Later, type Prepared } from "./hands"
import { contractDigest, isPerson, isText, nameOf } from "./rules"
import type { TaskRow } from "./store"

/** How the reason begins when somebody sent a change back. Then the maker gets all of it: see context/brief.ts. */
export const SENT_BACK = "Sent back by "
const REMARKS = 100, WORDS = 12_000
/** A goal has room for this much of a change that nobody could take out by itself. */
const SHOWN = 14_000

/** The route of a change that no model made. */
export const handRoute = (actor: Principal, why: string): Route => ({ pick: byHand(actor), p: 1, n: 0, source: "only", why })

export function createBack({ store, flow, profile, landing, stop, openTask, tell }: Hands) {
  function sendBack({ task: id, digest, note, remarks = [] }: Extract<EngineAction, { kind: "change.refuse" }>, actor: Principal, later: Later): ActionResult {
    const task = openTask(id), said = noteOf(note)
    if (typeof task === "string") return refuse(task)
    const change = store.change(task.id, "code"), lease = store.leaseOf(task.id)
    if (!change || !["check", "review", "sign", "merge"].includes(task.stage)) return refuse(change ? `The change of ${task.id} is not finished. ${task.stage === "rescue" ? "A rescuer looks at it first." : "Somebody is making it, and a remark on the change reaches them."}` : `${task.id} has no change yet.`)
    if (digest !== undefined && digest !== change.patch.digest) return refuse(`${task.id} has a newer change than the one you looked at. Look at it first.`)
    if (!Array.isArray(remarks) || remarks.length > REMARKS || !remarks.every((item: Remark) => isText(item?.file, 1000) && Number.isSafeInteger(item.line) && item.line > 0 && isText(item.text, 4000))) return refuse(`A remark names a file, a line and what is wrong there, and there are at most ${REMARKS} of them.`)
    if (!said && !remarks.length) return refuse("Say what is wrong. Whoever makes it again goes by that.")
    const words = [said, ...remarks.map(item => `- ${oneLine(item.file, 300)}, line ${item.line}: ${item.text.trim()}`)].filter(Boolean).join("\n")
    if (words.length > WORDS) return refuse(`That is ${words.length} characters, and one can be told at most ${WORDS} at a time. Keep what matters most, and send the rest when the change comes again.`)
    if (landing(lease)) return refuse(`${task.id} is being merged right now. Take it back afterwards, if it has to go.`)

    if (lease) stop(lease, "The change was sent back.", later)
    again(task, words, actor)
    return done(`It goes back to whoever makes it, with ${remarks.length ? `${said ? "your note and " : ""}${remarks.length} ${remarks.length === 1 ? "remark" : "remarks"}` : "your note"}. The new change is checked and reviewed again.`, task.id)
  }

  /** Back to the maker with these words. */
  function again(task: Pick<TaskRow, "id">, words: string, actor: Principal): void {
    const maker = flow.needsNoCode(task.id) ? "tests" as const : "code" as const, reason = `${SENT_BACK}${nameOf(actor)}${words ? `: ${oneLine(words, 300)}` : "."}`
    flow.withdrawAll({ task: task.id })
    // The work was judged and refused, so the attempt that made it was not a success after all. Its reason is what the next one reads.
    store.endAttempt(store.change(task.id, "code")!.attempt, "refused", "review", `${SENT_BACK}${nameOf(actor)}. ${words}`.trim())
    tell(actor, task.id, words.slice(0, 8000))
    if (!isPerson(actor)) return flow.sendBack(store.task(task.id)!, maker, "review", `${nameOf(actor)}: ${words}`)
    // A person's no is not one of the tries of a model, so nobody is set aside for it. One stays counted: the same work cannot come again unchanged.
    store.setTask(task.id, { stage: maker, status: "in_progress", tries: 1, held: null, reason }, reason)
    store.freshBudget(task.id)
  }

  function undo({ task: id, note }: Extract<EngineAction, { kind: "change.undo" }>, reverse: Prepared["reverse"], actor: Principal): ActionResult {
    const task = isText(id, 60) ? store.task(id) : null, why = noteOf(note)
    if (!task) return refuse(`There is no task ${String(id)}.`)
    if (task.status !== "done" || !task.commit) return refuse(`${task.id} is not merged, so there is nothing to take back.`)
    const under = `undone:${task.id}`, before = store.goal(store.setting(under) ?? "")
    if (before && before.state !== "canceled") return done(`${before.id} ${before.state === "done" ? "took it out already" : "is taking it out already"}.`, before.id)
    if (!isPerson(actor)) return onlyPerson("Only a person can take finished work out of the product.")
    if (!reverse) return refuse("The engine could not read that change.")
    if (!reverse.patch.files.length) return refuse(`Nothing of ${task.id} is left in ${profile.branch}.`)
    const from = store.goal(task.goal)!, title = oneLine(`Take back: ${task.spec.title}`, 200), budgetUsd = profile.budgets.goalUsd ?? from.budgetUsd, origin = { kind: "commit" as const, ref: task.commit }
    const said = why ? `\n\n${nameOf(actor)} says: ${why}` : ""
    if (reverse.conflicts.length) {
      const goal = store.addGoal({ title, budgetUsd, by: actor, origin, body: `What ${task.id} brought has to go out of the product again: ${task.spec.title}. It was merged as ${task.commit.slice(0, 12)}. Later work changed the same lines in ${reverse.conflicts.join(", ")}, so it cannot simply be taken out. What came later stays.${said}\n\nThis would take it out if nothing had come after it:\n\n${reverse.patch.text.slice(0, SHOWN)}` })
      store.setSetting(under, goal)
      store.addDecision({ class: "direction", by: actor, summary: `Take back ${task.id}: ${task.spec.title}`, why: why || "No reason given.", task: task.id })
      return done(`${goal} takes it out. Later work changed the same lines, so a planner looks at it first.`, goal)
    }

    const goal = store.addGoal({ title, budgetUsd, by: actor, origin, body: `What ${task.id} brought goes out of the product again: ${task.spec.title}. It was merged as ${task.commit.slice(0, 12)}.${said}` })
    const wanted: Assertion = { id: "VAL-UNDO-001", title: oneLine(`The product works without this: ${task.spec.title}`, 200), behaviour: `The project's own checks pass, and none of them expects any more what ${task.id} brought: ${oneLine(task.spec.title, 200)}.`, surface: "check", requires: ["command"] }
    const digest = contractDigest({ goal, version: 1, assertions: [wanted] })
    store.addContract(goal, digest, [wanted])
    flow.agreed({ goal, digest })
    const inTests = (path: string): boolean => matches(path, task.spec.testPaths), tests = pickFiles(reverse.patch, inTests), code = pickFiles(reverse.patch, path => !inTests(path))
    const made = store.addTask(goal, { ...task.spec, title, goal: oneLine(`Take out of the product what ${task.id} brought: ${task.spec.title}`, 8000), accept: ["The project's own checks pass without it."], fulfils: [wanted.id], depends: [], kind: "chore", fixOf: null, paths: [...new Set([...task.spec.paths, ...code.files.map(file => file.path)])] })
    store.setGoal(goal, { state: "running", planned: 1, reason: "" }, "What to take out is known, so there is nothing to plan")
    bring(goal, made, actor, `Takes ${task.id} back`, reverse.base, { tests: tests.files.length ? tests : null, code })
    store.setTask(made, { stage: "check", status: "in_progress", reason: `What takes ${task.id} out is ready. Waiting for the checks.` }, `Takes ${task.id} back`)
    store.setSetting(under, goal)
    store.addDecision({ class: "direction", by: actor, summary: `Take back ${task.id}: ${task.spec.title}`, why: why || "No reason given.", task: task.id })
    return done(`${goal} takes ${task.id} out of the product, with a change of its own. It passes the same checks and the same review, and the old one stays in the history.`, goal)
  }

  /** Puts work that no model made on record as an attempt, and as the change the task goes on with. */
  function bring(goal: string, task: string, actor: Principal, why: string, base: string, { tests, code }: { tests: Patch | null; code: Patch }): number {
    const attempt = store.addAttempt({ goal, task, stage: "code", role: "coder", seat: "person", route: handRoute(actor, why) })
    store.keepMade(attempt, "code", code, base)
    if (tests) store.setChange(task, "tests", attempt, tests, base)
    store.setChange(task, "code", attempt, code, base)
    store.endAttempt(attempt, "accepted", null, `${why}, by ${nameOf(actor)}.`)
    return attempt
  }

  return { sendBack, again, undo, bring }
}
