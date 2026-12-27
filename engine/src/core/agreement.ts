// Changing what was agreed. Somebody proposes the whole list as it should be,
// and it counts once a person said yes to exactly that list. The agreement in
// force is never edited: a new version comes after it, and what is being built
// is brought in line with it at once.

import type { ActionResult, Assertion, Contract, EngineAction, EngineSnapshot, Id, Millis, Principal, Told } from "../contract"
import { redactAll } from "../secrets"
import { done, moreUnder, onlyPerson, refuse, type More } from "./flow"
import { CLOSED, many, noteOf, type Hands, type Later } from "./hands"
import { contractDigest, contractFaults, isPerson, nameOf } from "./rules"
import type { GoalRow, Reader, TaskRow } from "./store"

/** A list that waits for a person. */
export type Proposal = { version: number; digest: string; assertions: Assertion[]; by: Principal; note: string; at: Millis }
const under = (goal: Id): string => `proposed:${goal}`
export const proposalOf = (read: Pick<Reader, "setting">, goal: Id): Proposal | null => JSON.parse(read.setting(under(goal)) ?? "null") as Proposal | null

type Difference = { added: Assertion[]; changed: Assertion[]; gone: Assertion[] }
const reads = ({ title, behaviour, surface, requires, who = "", given }: Assertion): string => JSON.stringify([title, behaviour, surface, requires.toSorted(), who.toLowerCase(), given ?? null])
/** What another list says that this one does not. */
export function difference(from: Assertion[], to: Assertion[]): Difference {
  const old = new Map(from.map(item => [item.id, item])), next = new Set(to.map(item => item.id))
  return { added: to.filter(item => !old.has(item.id)), changed: to.filter(item => old.has(item.id) && reads(old.get(item.id)!) !== reads(item)), gone: from.filter(item => !next.has(item.id)) }
}
/** Another list is still about the same wish, so how that was read goes with it. */
const beside = (current: Contract | null): Told => { const { says, assumed, absent, left } = current ?? {}; return { ...(says ? { says } : {}), ...(assumed ? { assumed } : {}), ...(absent ? { absent } : {}), ...(left ? { left } : {}) } }
const inWords = ({ added, changed, gone }: Difference): string => [added.length && `${added.length} new`, changed.length && `${changed.length} changed`, gone.length && `${gone.length} left out`].filter(Boolean).join(", ")

/** Those that can still be agreed to. */
export const proposalsIn = (read: Pick<Reader, "setting" | "contract">, goals: readonly GoalRow[]): EngineSnapshot["proposed"] => goals.flatMap(({ id, state }) => {
  const found = CLOSED.includes(state) ? null : proposalOf(read, id), current = found && read.contract(id)
  if (!found || found.version !== (current?.version ?? 0) + 1) return []
  return [{ goal: id, digest: found.digest, by: found.by, note: found.note, at: found.at, what: inWords(difference(current?.assertions ?? [], found.assertions)) }]
})

export function createAgreement({ store, flow, now, landing, stop, openGoal, leasesOf, tell }: Hands) {
  function propose({ goal: id, assertions, note }: Extract<EngineAction, { kind: "contract.propose" }>, actor: Principal): ActionResult {
    const goal = openGoal(id), faults = contractFaults(assertions)
    if (typeof goal === "string") return refuse(goal)
    if (faults.length) return refuse(faults.join(" "))
    // Who does it and how the world is stay as they were when a point comes back without them: not every app knows of them.
    const current = store.contract(goal.id), old = new Map(current?.assertions.map(item => [item.id, item]))
    const list = redactAll(assertions.map(({ id, title, behaviour, surface, requires, who = old.get(id)?.who, given = old.get(id)?.given }) => ({ id, title, behaviour, surface, requires, ...(who ? { who } : {}), ...(given ? { given } : {}) }))), other = difference(current?.assertions ?? [], list)
    // Proposing what counts already is how a list that was proposed before is taken back.
    if (!inWords(other)) { const before = proposalOf(store, goal.id); store.setSetting(under(goal.id), null); return done(`That is what counts already.${before ? " The other list that was proposed is gone." : ""}`, goal.id) }
    const version = (current?.version ?? 0) + 1, digest = contractDigest({ ...beside(current), goal: goal.id, version, assertions: list })
    store.setSetting(under(goal.id), JSON.stringify({ version, digest, assertions: list, by: actor, note: noteOf(note), at: now() } satisfies Proposal))
    store.event("goal", goal.id, `${nameOf(actor)} proposed another list: ${inWords(other)}`)
    return done(`Another list for ${goal.id} is proposed: ${inWords(other)}. It counts once a person agrees to it. Until then the work goes on as it was agreed.`, goal.id)
  }

  function agree({ goal: id, digest }: Extract<EngineAction, { kind: "contract.agree" }>, actor: Principal, later: Later): ActionResult {
    const goal = openGoal(id)
    if (typeof goal === "string") return refuse(goal)
    const current = store.contract(goal.id), proposal = proposalOf(store, goal.id)
    if (digest !== current?.digest && digest !== proposal?.digest) return refuse(`What ${goal.id} should do is not what you saw any more. Look at it again.`)
    if (!isPerson(actor)) return onlyPerson(`Only a person can agree to what ${goal.id} does.`)
    if (digest === current?.digest) {
      if (goal.state === "planned") return flow.approvePlan(goal.id, actor, "")
      if (flow.mustAgree(goal.id)) flow.agreed(current)
      return done(`What ${goal.id} does is agreed.`, goal.id)
    }
    if (proposal!.version !== (current?.version ?? 0) + 1) return refuse(`What was agreed for ${goal.id} changed after this was proposed. Propose it again.`)
    return adopt(goal, current, proposal!, actor, later)
  }

  function adopt(goal: GoalRow, current: Contract | null, { version, digest, assertions, note }: Proposal, actor: Principal, later: Later): ActionResult {
    const leases = leasesOf(goal.id), other = difference(current?.assertions ?? [], assertions), what = inWords(other)
    if (leases.some(landing)) return refuse("One of its changes is being merged right now. Try again in a moment.")
    if (goal.state === "paused" && store.questions().some(question => question.goal === goal.id && question.task === null)) return refuse(`${goal.id} waits for another answer first. ${goal.reason}`)
    for (const lease of leases) if (lease.task === null) stop(lease, "What was agreed changed.", later)
    store.addContract(goal.id, digest, assertions, beside(current))
    store.addDecision({ class: "direction", by: actor, summary: `Agreed to version ${version} of what ${goal.id} does: ${what}`, why: note || "No reason given.", task: null })
    flow.agreed({ goal: goal.id, digest })
    flow.withdraw(`plan:${goal.id}`, `contract:${goal.id}`)
    store.setSetting(under(goal.id), null)
    if (goal.planned === null) {
      flow.dropDraftTasks(goal.id, "What was agreed changed.")
      store.setGoal(goal.id, { state: "contract", tries: 0, held: null, reason: "What done means is agreed. Making the tasks." }, "What done means is agreed")
      return done(`Version ${version} counts from now on. The planner makes the tasks.`, goal.id)
    }
    const open = inLine(goal, other, actor, later)
    store.setSetting(moreUnder(goal.id), open.length ? JSON.stringify({ tasks: store.tasks(goal.id).filter(task => task.status !== "canceled").map(task => task.id), open } satisfies More) : null)
    if (open.length) store.setGoal(goal.id, { state: "contract", tries: 0, held: null, reason: `More was agreed. Making the tasks for ${open.join(", ")}.` }, "More was agreed")
    else { store.setGoal(goal.id, { state: "running", tries: 0, held: null, reason: "" }, "What was agreed changed"); flow.goalProgress(goal.id) }
    return done(`Version ${version} counts from now on: ${what}. ${open.length ? `The planner makes the tasks for ${many(open.length, "behaviour")}. The other work of ${goal.id} goes on after that.` : "The tasks that are there take care of it."}`, goal.id)
  }

  /** Brings the tasks in line with the new list. Returns the behaviours that need new tasks: nobody works on them, or whoever did is merged and made the old one. */
  function inLine(goal: GoalRow, { added, changed, gone }: Difference, actor: Principal, later: Later): Id[] {
    const lost = new Set(gone.map(item => item.id)), other = new Set(changed.map(item => item.id)), working = new Set<Id>()
    for (const task of store.tasks(goal.id)) {
      if (task.status === "canceled") continue
      const over = task.status === "done", left = task.spec.fulfils.filter(id => !lost.has(id)), less = left.length < task.spec.fulfils.length, touched = !over && left.some(id => other.has(id)), lease = store.leaseOf(task.id)
      if (!over) for (const id of left) working.add(id)
      if (!over && less && !left.length) {
        flow.cancelTask(task, "What it was for is not wanted any more.")
        if (lease) stop(lease, "What it was for is not wanted any more.", later)
        continue
      }
      const spec = { ...task.spec, fulfils: left }
      if (less) store.setTask(task.id, { spec }, `No longer for ${task.spec.fulfils.filter(id => lost.has(id)).join(", ")}`)
      if (touched) again({ ...task, spec }, lease !== null, () => stop(lease!, "What was agreed changed, so it is made again.", later), changed.filter(item => left.includes(item.id)), actor)
    }
    // What an earlier change left to be planned is still open when nobody got to it.
    const open = [...added, ...changed].map(item => item.id), before = (flow.more(goal.id)?.open ?? []).filter(id => !lost.has(id) && !open.includes(id))
    return [...before, ...open].filter(id => !working.has(id))
  }

  /** What was made for the old words begins again with the tests, because those say what it is measured by. Nothing is lost: whoever takes it up goes on from what is there. */
  function again(task: TaskRow, running: boolean, stopIt: () => void, changed: Assertion[], actor: Principal): void {
    if (running) stopIt()
    tell(actor, task.id, `What was agreed changed. This is what counts now:\n${changed.map(item => `- ${item.id}, ${item.title}: ${item.behaviour}`).join("\n")}`)
    if (store.task(task.id)!.stage !== "ready") flow.startOver(task.id, task.spec, "What was agreed changed, so it is made again.", true)
  }

  return { propose, agree }
}
