// What somebody does with a task that is not merged: other words, smaller
// parts, what it waits for, and which model writes it. An agent that is making
// it right now is stopped when it would go on making the wrong thing.

import type { ActionResult, EngineAction, Id, ModelPick, Principal, TaskSpec } from "../contract"
import { leavesJudge, pickName, authorsOf } from "../judges"
import { oneLine } from "../text"
import { done, refuse } from "./flow"
import { overlaps } from "./globs"
import type { Hands, Later } from "./hands"
import { cycle, nameOf, specFaults } from "./rules"

type Of<K extends EngineAction["kind"]> = Extract<EngineAction, { kind: K }>
const MERGING = "is being merged right now. Try again in a moment."
/** Whatever of a task the tests are written from. When one of these changes, the tests are written again. */
const MEASURE = ["goal", "accept", "testPaths", "check", "fulfils"] as const satisfies (keyof TaskSpec)[]
const MOST_PARTS = 20

export function createTaskEdits({ store, flow, profile, landing, stop, openTask, whole }: Hands) {
  const fields = (from: TaskSpec, to: TaskSpec): (keyof TaskSpec)[] => (Object.keys(from) as (keyof TaskSpec)[]).filter(key => JSON.stringify(from[key]) !== JSON.stringify(to?.[key]))

  function change({ task: id, spec }: Of<"task.change">, actor: Principal, later: Later): ActionResult {
    const task = openTask(id)
    if (typeof task === "string") return refuse(task)
    const other = spec && typeof spec === "object" ? fields(task.spec, spec) : ["goal" as const], lease = store.leaseOf(task.id)
    if (!other.length) return done(`${task.id} says that already.`, task.id)
    if (landing(lease)) return refuse(`${task.id} ${MERGING}`)
    const anew = MEASURE.some(key => other.includes(key))
    return whole(later, () => {
      if (lease) stop(lease, "The task was changed.", later)
      const kept = flow.reshape(task.goal, { update: [{ id: task.id, spec }], add: [], cancel: [] }, { class: "scope", by: actor, summary: `Changed ${task.id}: ${other.join(", ")}`, why: `Changed by ${nameOf(actor)}.`, task: task.id })
      if (!kept.ok) return kept
      const now = store.task(task.id)!
      if (anew && now.stage !== "ready") flow.startOver(task.id, spec, "The task changed, so it is made again.", true)
      return done(`${task.id} is changed.${lease ? " The agent that worked on it was stopped." : ""}${now.stage === "ready" ? "" : " It is made again from what is there."}`, task.id)
    })
  }

  /** The parts take its place: they wait for what it waited for, and what waited for it waits for all of them. */
  function split({ task: id, into }: Of<"task.split">, actor: Principal, later: Later): ActionResult {
    const task = openTask(id)
    if (typeof task === "string") return refuse(task)
    if (!Array.isArray(into) || into.length < 2 || into.length > MOST_PARTS) return refuse(`Name 2 to ${MOST_PARTS} parts.`)
    const lease = store.leaseOf(task.id)
    if (landing(lease)) return refuse(`${task.id} ${MERGING}`)
    return whole(later, () => {
      if (lease) stop(lease, "The task was split.", later)
      const ids = into.map(() => store.newTaskId())
      const before = (part: TaskSpec, index: number): Id[] => [...new Set([...task.spec.depends, ...(Array.isArray(part?.depends) ? part.depends : []).map(name => { const nth = /^#(\d+)$/.exec(String(name)); return nth && Number(nth[1]) <= index ? ids[Number(nth[1]) - 1]! : name })])]
      const add = into.map((part, index) => ({ id: ids[index]!, spec: { ...part, ...(task.spec.fixOf && part?.kind === "fix" ? { fixOf: task.spec.fixOf } : {}), depends: before(part, index) } }))
      const behind = store.tasks(task.goal).filter(other => other.status !== "done" && other.status !== "canceled" && other.spec.depends.includes(task.id)).map(other => ({ id: other.id, spec: { ...other.spec, depends: [...other.spec.depends.filter(name => name !== task.id), ...ids] } }))
      const made = flow.reshape(task.goal, { update: behind, add, cancel: [task.id] }, { class: "scope", by: actor, summary: `Split ${task.id} into ${ids.join(", ")}`, why: `Split by ${nameOf(actor)}.`, task: task.id })
      return made.ok ? { ...done(`${task.id} is split into ${ids.join(", ")}.${lease ? " The agent that worked on it was stopped." : ""}`, ids[0]!), ids } : made
    })
  }

  /** Only the order changes, so whoever works on it goes on. Before its next step it waits. */
  function depend({ task: id, on }: Of<"task.depend">, actor: Principal): ActionResult {
    const task = openTask(id)
    if (typeof task === "string") return refuse(task)
    const goal = store.goal(task.goal)!, names = Array.isArray(on) ? [...new Set(on)] : null, tasks = store.tasks(task.goal).filter(other => other.status !== "canceled")
    if (!names) return refuse("Name the tasks that have to be done before it, or none.")
    if (goal.state === "planned") return refuse(`The plan of ${goal.id} waits for approval. Send it back to change it.`)
    if (JSON.stringify(names) === JSON.stringify(task.spec.depends)) return done(`${task.id} waits for exactly these already.`, task.id)
    const spec = { ...task.spec, depends: names }, faults = specFaults(spec, store.contract(goal.id)!, other => tasks.some(known => known.id === other), profile)
    if (faults.length) return refuse(faults.join(" "))
    const loop = cycle(tasks.map(other => ({ id: other.id, depends: other.id === task.id ? names : other.spec.depends })))
    if (loop) return refuse(`These tasks wait for each other in a circle: ${loop.join(", ")}.`)
    const open = names.filter(name => tasks.find(other => other.id === name)!.status !== "done")
    store.setTask(task.id, { spec }, names.length ? `Waits for ${names.join(", ")}` : "Waits for no other task")
    if (goal.planned !== null) store.addDecision({ class: "scope", by: actor, summary: `${task.id} ${names.length ? `waits for ${names.join(", ")}` : "waits for no other task"}`, why: `Set by ${nameOf(actor)}.`, task: task.id })
    return done(!open.length ? `${task.id} waits for no other task.` : store.leaseOf(task.id) ? `The step that is running finishes. After that ${task.id} waits until ${open.join(", ")} ${open.length === 1 ? "is" : "are"} merged.` : `${task.id} waits until ${open.join(", ")} ${open.length === 1 ? "is" : "are"} merged.`, task.id)
  }

  function assign({ task: id, pick }: Of<"task.assign">, actor: Principal): ActionResult {
    const task = openTask(id), able = [...profile.roles.coder, ...profile.roles.senior]
    if (typeof task === "string") return refuse(task)
    if (pick === null) {
      if (task.pick) store.setTask(task.id, { pick: null }, `${nameOf(actor)} leaves the choice of the model to the factory`)
      return done(`The factory chooses who writes ${task.id}.`, task.id)
    }
    const same = (one: ModelPick): boolean => one.harness === pick?.harness && one.model === pick.model && (one.provider ?? null) === (pick.provider ?? null), chosen = able.find(same)
    if (!chosen) return refuse(`${pick?.model ? oneLine(String(pick.model), 80) : "That model"} is not set for writing code here. These are: ${[...new Set(able.map(pickName))].join(", ")}.`)
    const mayTouch = [...task.spec.paths, ...task.spec.testPaths].some(path => profile.paths.sensitive.some(other => overlaps(path, other)))
    if (!leavesJudge(profile, "coder", chosen, authorsOf(store.attemptsOf(task.id)), mayTouch)) return refuse(`If ${pickName(chosen)} writes ${task.id}, nobody is left to judge it, because nobody judges their own work here.`)
    if (task.pick && same(task.pick)) return done(`${pickName(chosen)} writes ${task.id} already.`, task.id)
    store.setTask(task.id, { pick: chosen }, `${nameOf(actor)} gives it to ${pickName(chosen)}`)
    return done(`${pickName(chosen)} writes the code of ${task.id}${store.leaseOf(task.id)?.stage === "code" ? " from the next try on. The step that is running finishes" : ""}. Tests and review stay with others${profile.roles.senior.length ? ", and a stronger model takes over when it does not get there" : ""}.`, task.id)
  }

  return { change, split, depend, assign }
}
