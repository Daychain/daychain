// Goals, plans and tasks: reading them, and beginning, trying again and dropping them. What somebody changes in them by hand is in changing.ts.

import type { ProjectPort } from "../../contract"
import type { Output } from "../../operations"
import { isAmbiguous, type At, type MakeOwns } from "../kit"
import { goalWords, taskWords } from "../pictures"
import { actorOf } from "../ports/shape"
import { refuse } from "../refuse"
import { count, few, quote, usd, whole } from "../words"
import { act, again, as, byEngine, goalOf, named, noteOf, personFor, read, taskOf, unpriced, will, type Input } from "./shared"

type Goal = Output<"goals.list">["items"][number]
type Task = Output<"tasks.list">["items"][number]
/** Agents work on it only with money of the goal. A program is asked for no sum, but when its day is used up it starts nothing more. */
const PAID = async (): Promise<{ goals: number; usd: number | null }> => ({ goals: 0, usd: null })
const stillOpen = (goal: Goal): void => { if (["done", "done_with_exceptions", "canceled"].includes(goal.state)) refuse("settled", `${goal.id} is ${goal.state === "canceled" ? "cancelled" : "done"} already.`, { now: goal }) }
/** As the engine decides it when a task is added. */
const takesTasks = (goal: Goal, agreed: boolean): void => {
  stillOpen(goal)
  const why = !agreed ? "has no agreed list of what will be true yet. Tasks come after it" : goal.state === "planned" ? "has a plan that waits for a yes. Send it back to change it" : goal.state === "paused" ? `stands still: ${goal.reason.replace(/\.$/, "")}` : null
  if (why) refuse("not-now", `${goal.id} ${why}.`, { now: goal })
}
const notOver = (task: Task): void => { if (["done", "canceled"].includes(task.status)) refuse("settled", `${task.id} is ${task.status === "done" ? "merged" : "dropped"} already.`, { now: task }) }

export const goalOwns: MakeOwns = kit => {
  const own = (at: At, goal: { by: { kind: string; id: string } }): boolean => at.caller.kind === "person" && goal.by.kind === "person" && goal.by.id === actorOf(as(at.caller)).id
  const after = async (port: ProjectPort, goal: string, at: At) => { const { goal: now } = await goalOf(port, goal, at.signal); return { data: now, version: now.version } }
  const taskAfter = async (port: ProjectPort, task: string, at: At) => { const { task: now } = await taskOf(port, task, at.signal); return { data: now, version: now.version } }
  /** What a program had done costs from its day. A task of a goal that it began counts with the goal already. */
  const counts = (at: At, port: ProjectPort, task: { id: string; goal: string | null; cost: number }): void => {
    if (at.caller.kind !== "program" || (task.goal && kit.programs.mine(at.caller.program.id, port.id, "goal", task.goal))) return
    kit.programs.began(at.caller.program.id, { project: port.id, kind: "task", id: task.id, budget: null, cost: task.cost })
  }
  const plan = (port: ProjectPort, goal: string, at: At) => port.read("plans.get", { project: port.id, goal }, at.signal)

  return {
    "goals.list": read(kit, "goals.list"),
    "goals.get": { async run(input, at) { const port = kit.port(at), [found, agents] = await Promise.all([port.read("goals.get", input, at.signal), port.can("agents.list") ? port.read("agents.list", { project: port.id, state: "working", limit: 200 } as never, at.signal).then(it => it.items, () => []) : []]); return { data: { ...found, words: goalWords(found, at.now, { agents, several: isAmbiguous(kit, at) }) }, version: found.goal.version } } },
    "goals.create": {
      async run(input, at) {
        const port = kit.port(at), budgetUsd = input.budgetUsd ?? at.budget ?? undefined, made = await act(port, "goals.create", { ...input, budgetUsd }, at).catch(unpriced(budgetUsd)), id = made.id ?? refuse("broken", "The engine made a goal and did not say which.")
        if (at.caller.kind === "program") kit.programs.began(at.caller.program.id, { project: port.id, kind: "goal", id, budget: budgetUsd ?? null, cost: 0 })
        return after(port, id, at)
      },
      async would(input, at) {
        const budget = input.budgetUsd ?? null
        return will([`Starts the goal ${whole(input.title)} in ${await named(kit.port(at), at.signal)}. The factory writes down what will be true, plans the tasks and does them.`, ...(input.text ? [`What it says: ${whole(input.text)}`] : [])], budget === null ? `What this project usually gives to one goal${at.caller.kind === "program" ? ", and not more than the program may" : ""}. Its engine does not say how much that is, or whether there is such an amount. A budget in the call makes it certain.` : `At most ${usd(budget)}.`)
      },
      spends: async input => ({ goals: 1, usd: input.budgetUsd ?? null }),
      found: again(kit),
    },
    "goals.cancel": {
      async run(input, at) { const port = kit.port(at); stillOpen((await goalOf(port, input.goal, at.signal)).goal); await act(port, "goals.cancel", input, at); return after(port, input.goal, at) },
      async would(input, at) {
        const { goal, tasks } = await goalOf(kit.port(at), input.goal, at.signal), open = tasks.filter(task => !["done", "canceled"].includes(task.status))
        stillOpen(goal)
        return will(`Cancels goal ${goal.id}, ${quote(goal.title)}. ${open.length ? `${count(open.length, "open task is", "open tasks are").replace(/^./, letter => letter.toUpperCase())} dropped, and the work on ${open.length === 1 ? "it" : "them"} is lost.` : "No task is open."} What is merged stays.${noteOf(input)}`)
      },
      async decides(input, at) { const port = kit.port(at), { goal } = await goalOf(port, input.goal, at.signal); return own(at, goal) ? null : personFor(port, "goals.cancel", input, at) },
    },
    "plans.get": read(kit, "plans.get"),
    "plans.approve": {
      async run(input, at) { const port = kit.port(at), { state } = await plan(port, input.goal, at); if (state !== "waits-for-yes") refuse("not-now", `No plan of ${input.goal} waits for a yes.`); await act(port, "plans.approve", input, at); return after(port, input.goal, at) },
      async would(input, at) {
        const port = kit.port(at), [{ state, tasks, seen }, { goal }] = await Promise.all([plan(port, input.goal, at), goalOf(port, input.goal, at.signal)])
        if (state !== "waits-for-yes") refuse("not-now", `No plan of ${input.goal} waits for a yes.`)
        // The digest stands in the sentences, so a plan that is made anew in between makes the request stale.
        return will([`Says yes to the plan of goal ${goal.id}, ${quote(goal.title)}, and work starts.`, tasks.length ? `The plan has ${count(tasks.length, "task")}: ${tasks.map(({ spec }) => whole(spec.title)).join(", ")}. Its mark is ${seen?.slice(0, 10)}.` : `What was agreed is fixed as it is now. Its mark is ${seen?.slice(0, 10)}.`], goal.budget === null ? null : `At most ${usd(goal.budget)} for this goal.`)
      },
      decides: byEngine(kit, "plans.approve"),
    },
    "plans.reject": {
      async run(input, at) { const port = kit.port(at); await act(port, "plans.reject", input, at); return after(port, input.goal, at) },
      async would(input, at) {
        const { goal, tasks } = await goalOf(kit.port(at), input.goal, at.signal)
        if (goal.state !== "planned" && !(goal.state === "paused" && tasks.every(task => task.stage === "waits"))) refuse("not-now", `${goal.id} has no plan that can be sent back.`, { now: goal })
        return will(`Sends the plan of goal ${goal.id}, ${quote(goal.title)}, back. The factory plans it anew.${noteOf(input)}`)
      },
      spends: PAID,
    },

    "tasks.list": read(kit, "tasks.list"), "tasks.why": read(kit, "tasks.why"),
    "tasks.get": { async run(input, at) { const port = kit.port(at), [found, agents] = await Promise.all([port.read("tasks.get", input, at.signal), port.can("agents.list") ? port.read("agents.list", { project: port.id, limit: 200 } as never, at.signal).then(it => it.items, () => []) : []]); return { data: { ...found, words: taskWords(found, at.now, new Map(agents.map(({ id, name }) => [id, name]))) }, version: found.task.version } } },
    "tasks.create": {
      async run(input, at) {
        const port = kit.port(at), { id } = await act(port, "tasks.create", await withCheck(port, input, at), at), task = id ?? refuse("broken", "The engine took the task and did not say which one it became.")
        counts(at, port, { id: task, goal: input.goal, cost: 0 })
        return taskAfter(port, task, at)
      },
      spends: PAID,
      async would(input, at) {
        const port = kit.port(at), { goal, contract } = await goalOf(port, input.goal, at.signal)
        takesTasks(goal, contract !== null)
        const why = await grows(input, at)
        return will([`Adds the task ${whole(input.spec.title)} to goal ${goal.id}, ${quote(goal.title)}.`, ...(why === null ? [] : [why])], goal.budget === null ? null : `It is paid from the budget of goal ${goal.id}, which is ${usd(goal.budget)} in all.`)
      },
      decides: grows,
      found: again(kit),
    },
    "tasks.move": {
      async run(input, at) { const port = kit.port(at); await act(port, "tasks.move", input, at); return taskAfter(port, input.task, at) },
      async would(input, at) { const { task } = await taskOf(kit.port(at), input.task, at.signal); notOver(task); return will(`Moves task ${task.id}, ${quote(task.title)}, to place ${input.position} among the open tasks.`) },
    },
    "tasks.retry": {
      async run(input, at) {
        const port = kit.port(at), before = await taskOf(port, input.task, at.signal)
        await act(port, "tasks.retry", input, at)
        counts(at, port, { id: input.task, goal: before.task.goal, cost: before.task.cost })
        return taskAfter(port, input.task, at)
      },
      async would(input, at) {
        const { task, attempts } = await taskOf(kit.port(at), input.task, at.signal)
        notOver(task)
        if (attempts.some(attempt => attempt.ended === null)) refuse("not-now", `${task.id} is being worked on.`, { now: task })
        return will(`Has task ${task.id}, ${quote(task.title)}, tried again. It was tried ${attempts.length === 1 ? "once" : `${few(attempts.length)} times`} and cost ${usd(task.cost)} so far.${noteOf(input)}`, "The same work costs money once more.")
      },
      decides: byEngine(kit, "tasks.retry"),
      spends: PAID,
    },
    "tasks.cancel": {
      async run(input, at) { const port = kit.port(at); notOver((await taskOf(port, input.task, at.signal)).task); await act(port, "tasks.cancel", input, at); return taskAfter(port, input.task, at) },
      async would(input, at) {
        const port = kit.port(at), { task } = await taskOf(port, input.task, at.signal)
        notOver(task)
        const why = await personFor(port, "tasks.cancel", input, at)
        return will([`Drops task ${task.id}, ${quote(task.title)}. Its work so far is not used.${noteOf(input)}`, ...(why === null ? [] : [why])])
      },
      decides: byEngine(kit, "tasks.cancel"),
    },
  }

  /** Whoever adds a task by hand has decided that the goal grows by it. Only one more repair of the same thing is asked of a person too. */
  async function grows(input: Input<"tasks.create">, at: At): Promise<string | null> {
    const port = kit.port(at)
    return at.caller.kind === "person" && input.spec.kind !== "fix" ? null : personFor(port, "tasks.create", await withCheck(port, input, at), at)
  }
  /** With the check of the tasks beside it, where the call names none. The engine takes no task without one. */
  async function withCheck(port: ProjectPort, input: Input<"tasks.create">, at: At): Promise<Input<"tasks.create">> {
    if (input.spec.check) return input
    for (const { id } of (await goalOf(port, input.goal, at.signal)).tasks.toReversed()) { const { spec } = await taskOf(port, id, at.signal); if (spec.check) return { ...input, spec: { ...input.spec, check: spec.check } } }
    return input
  }
}
