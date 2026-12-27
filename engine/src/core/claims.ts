// A piece of the work that a person, or their own program, does themselves for a
// while. No agent begins on it meanwhile. When its time is over it is free
// again, so nothing waits for ever for somebody who went home. What comes back
// passes the same tests, checks and review as everybody's work.

import type { ActionResult, EngineAction, Id, Millis, Patch, Principal } from "../contract"
import { contentFault, pickFiles, secretFault } from "../git/patch"
import { span } from "../text"
import { done, refuse } from "./flow"
import { matches } from "./globs"
import type { createBack } from "./back"
import { noteOf, type Hands, type Later, type Prepared } from "./hands"
import { changeFault, isPerson, nameOf, programOf } from "./rules"
import type { TaskRow } from "./store"

const LONGEST_MS = 72 * 3_600_000
type Outside = { base: string; patch: Patch }
/** A person and the programs that work for them bring back what the other took. */
const personOf = (actor: Principal): string => programOf(actor)?.person ?? actor.replace(/^person:/, "")

export function createClaims({ store, flow, profile, now, landing, stop, openTask, openGoal, leasesOf, tell, whole }: Hands, { bring }: Pick<ReturnType<typeof createBack>, "bring">) {
  const inTime = (until: Millis): string => span(until - now())

  function take({ piece, until, note }: Extract<EngineAction, { kind: "work.take" }>, lies: Prepared["taken"], actor: Principal, later: Later): ActionResult {
    const isGoal = String(piece).startsWith("G"), found = isGoal ? openGoal(piece) : openTask(piece)
    if (typeof found === "string") return refuse(found)
    if (typeof until !== "number" || !Number.isFinite(until) || until <= now() || until > now() + LONGEST_MS + 60_000) return refuse(`Say until when you have it, at most ${LONGEST_MS / 3_600_000} hours from now.`)
    const goal = isGoal ? found.id : (found as TaskRow).goal, inIt = (other: Id): boolean => other === found.id || other === goal || (isGoal && store.task(other)?.goal === goal)
    const others = store.taken().filter(other => inIt(other.piece)), mine = others.find(other => other.piece === found.id && personOf(other.by) === personOf(actor)), foreign = others.find(other => other !== mine)
    if (foreign) return refuse(`${nameOf(foreign.by)} has ${foreign.piece} for another ${inTime(foreign.until)}. After that it is free again.`)
    if (mine) { store.keepUntil(found.id, Math.round(until)); return done(`${found.id} is yours for ${inTime(until)}.`, found.id) }
    const leases = isGoal ? leasesOf(goal) : [store.leaseOf(found.id)].filter(lease => lease !== null)
    if (leases.some(landing)) return refuse(`${isGoal ? "One of its changes" : found.id} is being merged right now. Try again in a moment.`)
    if (!lies) return refuse("The engine could not say where the work so far lies.")
    for (const lease of leases) stop(lease, `${nameOf(actor)} has taken it.`, later)
    store.take({ piece: found.id, by: actor, note: noteOf(note), until: Math.round(until), ...lies }, goal)
    return done(`${found.id} is yours for ${inTime(until)}. ${leases.length ? "The agent that worked on it was stopped. " : ""}No agent begins on it until then. The work so far is on the branch ${lies.branch}.`, found.id)
  }

  function giveBack({ piece, note, base }: Extract<EngineAction, { kind: "work.return" }>, work: Outside | undefined, actor: Principal, later: Later): ActionResult {
    const last = store.lastTaken(String(piece)), said = noteOf(note), brings = work !== undefined && work.patch.files.length > 0
    if (!last) return refuse(`Nobody has taken ${String(piece)}.`)
    // Changes that nobody takes in are said to be left out. To say yes would lose them.
    if (last.ended !== null) return brings || base ? refuse(`${last.piece} was given back already. Take it again first.`) : done(`${last.piece} was given back already.`, last.piece)
    // Somebody may be ill or gone. A person may free what another one has, but brings nothing into it.
    if (personOf(last.by) !== personOf(actor) && (brings || !isPerson(actor))) return refuse(`${nameOf(last.by)} has ${last.piece}, not you.`)
    const over = last.until <= now(), since = over ? workedSince(last.piece, last.until) : null
    if (brings && since) return refuse(`Its time was over, and ${since} has been worked on since. Hand your changes over as a goal of their own.`)
    if (!brings) {
      store.giveBack(last.piece, `Given back by ${nameOf(actor)}`)
      if (last.piece.startsWith("T")) tell(actor, last.piece, said)
      return done(`${last.piece} is given back without changes. The agents go on with it.`, last.piece)
    }
    return whole(later, () => {
      const result = last.piece.startsWith("T") ? intoTask(last.piece, work, actor, said) : intoGoal(last.piece, work, actor, said)
      if (result.ok) store.giveBack(last.piece, `Brought back by ${nameOf(actor)}`)
      return result
    })
  }

  /** The first task of it that an agent began on after that moment. */
  const workedSince = (piece: Id, since: Millis): Id | null =>
    (piece.startsWith("T") ? [piece] : store.tasks(piece).map(task => task.id)).find(id => store.attemptsOf(id).some(attempt => attempt.started >= since)) ?? null

  function intoTask(id: Id, { base, patch }: Outside, actor: Principal, note: string): ActionResult {
    const task = openTask(id)
    if (typeof task === "string") return refuse(task)
    const { spec } = task, inTests = (path: string): boolean => matches(path, spec.testPaths), tests = pickFiles(patch, inTests), code = pickFiles(patch, path => !inTests(path))
    const outside = code.files.map(file => file.path).filter(path => !matches(path, spec.paths))
    if (outside.length) return refuse(`It changes ${outside.join(", ")}, which does not belong to ${id}. Leave that out, or name it in the task first.`)
    const fault = (code.files.length ? changeFault(spec, "code", code, profile) : null) ?? (tests.files.length ? changeFault(spec, "tests", tests, profile) : null) ?? contentFault(patch, profile.limits.diffLines), secret = secretFault(patch)
    if (fault || secret) return refuse(fault?.detail ?? secret!)
    flow.withdraw(`change:${id}`, `merge:${id}`)
    if (code.files.length) bring(task.goal, id, actor, `Work on ${id}`, base, { tests: null, code })
    // What judges the code is written by somebody else than the code. Tests that came along are where they begin.
    if (tests.files.length) store.begin({ goal: task.goal, task: id, by: actor, base, patch: tests })
    const first = spec.testPaths.length > 0 && (tests.files.length > 0 || !store.change(id, "tests")), stage = first ? "tests" as const : code.files.length ? "check" as const : "code" as const
    const reason = first ? "Brought back. First a tester writes the tests that judge it." : stage === "check" ? "Brought back. Waiting for the checks." : "Brought back. Waiting for a coder."
    store.setTask(id, { stage, status: "in_progress", parked: false, tries: 0, held: null, reason }, `${nameOf(actor)} brought it back`)
    if (isPerson(actor)) store.freshBudget(id)
    tell(actor, id, note)
    return done(first ? `${id} is back with your changes. A tester writes the tests that judge them, then they are checked and reviewed.` : `${id} is back with your changes. They are checked and reviewed like all work.`, id)
  }

  /** Each open task gets what lies in its files. Without tasks the planner starts from it. */
  function intoGoal(id: Id, work: Outside, actor: Principal, note: string): ActionResult {
    const goal = openGoal(id)
    if (typeof goal === "string") return refuse(goal)
    const secret = secretFault(work.patch), tasks = store.tasks(id).filter(task => task.status !== "done" && task.status !== "canceled")
    if (secret) return refuse(secret)
    if (!tasks.length) {
      store.begin({ goal: id, task: null, by: actor, ...work })
      return done(`${id} is back with your changes. The planner makes the tasks, and those who do them go on from what you made.`, id)
    }
    const left = new Set(work.patch.files.map(file => file.path)), parts = tasks.flatMap(task => { const part = pickFiles(work.patch, path => left.has(path) && matches(path, [...task.spec.paths, ...task.spec.testPaths])); for (const { path } of part.files) left.delete(path); return part.files.length ? [{ task: task.id, patch: part }] : [] })
    if (left.size) return refuse(`It changes ${[...left].join(", ")}, which belongs to no open task of ${id}. Leave that out, or make a task for it first.`)
    for (const { task, patch } of parts) { const result = intoTask(task, { base: work.base, patch }, actor, note); if (!result.ok) return result }
    return { ...done(`${id} is back. Your changes went to ${parts.map(part => part.task).join(", ")}, and are tested, checked and reviewed like all work.`, id), ids: parts.map(part => part.task) }
  }

  return { take, giveBack }
}
