// What somebody changes by hand while the factory works: a goal, what was agreed for it, and its tasks. The engine takes each of these in one step and
// says what became of the work that was going on at that moment.

import type { ProjectPort } from "../../contract"
import type { Input, Name, Output } from "../../operations"
import type { At, MakeOwns } from "../kit"
import { refuse } from "../refuse"
import { count, line, quote, upper, usd, whole } from "../words"
import { act, again, byEngine, could, goalOf, noteOf, personFor, read, sameAs, taskOf, will } from "./shared"

type Goal = Output<"goals.change">
type Task = Output<"tasks.change">
type Contract = Output<"contracts.get">
/** Agents go on with it only with money of the goal. A program is asked for no sum, but when its day is used up it starts nothing more. */
const PAID = async (): Promise<{ goals: number; usd: number | null }> => ({ goals: 0, usd: null })
const STOPS = "Whoever works on it at that moment is stopped, and what they had not handed in is lost."

export const changingOwns: MakeOwns = kit => {
  const goalIn = async (port: ProjectPort, goal: string, at: At): Promise<Goal> => (await goalOf(port, goal, at.signal)).goal
  const taskIn = async (port: ProjectPort, task: string, at: At): Promise<Task> => (await taskOf(port, task, at.signal)).task
  const goalAfter = async (name: Name, input: { goal: string }, at: At) => { const port = kit.port(at); await goalIn(port, input.goal, at); await act(port, name, input, at); const data = await goalIn(port, input.goal, at); return { data, version: data.version } }
  const taskAfter = async (name: Name, input: { task: string }, at: At) => { const port = kit.port(at); await taskIn(port, input.task, at); await act(port, name, input, at); const data = await taskIn(port, input.task, at); return { data, version: data.version } }
  const called = ({ id, title }: { id: string; title: string }): string => `${id}, ${quote(title)}`

  // ── What was agreed ──
  const lists = async (port: ProjectPort, goal: string, at: At): Promise<Contract[]> => (await port.read("contracts.list", { project: port.id, goal, limit: 2 }, at.signal)).items
  /** The list with exactly this digest: the one that counts, or the one that was proposed after it. */
  const shown = async (port: ProjectPort, input: Input<"contracts.agree">, at: At): Promise<{ list: Contract; before: Contract | null }> => {
    const all = await lists(port, input.goal, at), list = all.find(({ digest }) => digest === input.seen) ?? refuse("changed", `What goal ${input.goal} should do is not what you saw any more.`, { at: "seen", now: all[0] ?? null })
    return { list, before: list.frozen === null ? all.find(({ frozen }) => frozen !== null) ?? null : null }
  }
  /** Every line of it as it would count, and what goes. Nobody says yes to a number of changes. */
  function inLines(to: Contract["assertions"], from: Contract["assertions"]): string[] {
    const old = new Map(from.map(item => [item.id, item])), same = (a: Contract["assertions"][number], b: Contract["assertions"][number]): boolean => a.title === b.title && a.behaviour === b.behaviour && a.surface === b.surface && a.given === b.given && a.requires.toSorted().join() === b.requires.toSorted().join()
    const say = (word: string, { id, title, behaviour, surface, requires, given }: Contract["assertions"][number]): string => `${word}, ${id}: ${whole(title)}. What a person sees: ${whole(behaviour)}${given ? ` ${given}` : ""}${word === "Left out" ? "" : ` ${surface === "check" ? "The project's own tests show it" : `It is tried as ${SURFACE[surface]}`}${requires.length ? `, with this as proof: ${requires.join(", ")}` : ""}.`}`
    const other = to.filter(item => old.has(item.id) && !same(old.get(item.id)!, item)), gone = from.filter(({ id }) => !to.some(item => item.id === id)), stays = to.length - other.length - to.filter(({ id }) => !old.has(id)).length
    return [...to.filter(({ id }) => !old.has(id)).map(item => say("New", item)), ...other.map(item => say("Changed", item)), ...gone.map(item => say("Left out", item)), ...(stays ? [`${upper(count(stays, "point stays", "points stay"))} as ${stays === 1 ? "it is" : "they are"}.`] : [])]
  }

  return {
    "goals.change": {
      async run(input, at) { sameAs(at, await goalIn(kit.port(at), input.goal, at), { byHand: true }); return goalAfter("goals.change", input, at) },
      async would(input, at) {
        const port = kit.port(at), goal = await goalIn(port, input.goal, at), { title, text, budgetUsd } = input, words = (title !== undefined && title.trim() !== goal.title) || (text !== undefined && text !== goal.text)
        sameAs(at, goal, { byHand: true })
        if (!words && (budgetUsd === undefined || budgetUsd === goal.budget)) refuse("wrong", `Goal ${goal.id} is like that already. Name a title, a text or a budget that is different.`)
        await could(port, "goals.change", input, at)
        const agreed = goal.state !== "draft" && goal.state !== "contract" && goal.state !== "planned" && goal.tasks.all > 0
        return will([`Changes goal ${called(goal)}.`, ...(title !== undefined && title.trim() !== goal.title ? [`Its title becomes: ${whole(title)}`] : []), ...(text !== undefined && text !== goal.text ? [`Its text becomes: ${whole(text) === "\"\"" ? "nothing" : whole(text)}`] : []),
          ...(words ? [agreed ? "What was agreed stays the same, and the work is measured by that. To change it, propose another list." : `The factory writes down again what will be true, and plans it anew. ${STOPS}`] : []),
          ...(budgetUsd !== undefined && budgetUsd !== goal.budget ? [`It may cost ${usd(budgetUsd)} in all. ${goal.budget === null ? "" : `Now it is ${usd(goal.budget)}.`}`.trim()] : [])], budgetUsd !== undefined && goal.budget !== null && budgetUsd > goal.budget ? `Up to ${usd(budgetUsd - goal.budget)} more.` : null)
      },
      decides: byEngine(kit, "goals.change"),
    },
    "goals.move": {
      run: (input, at) => goalAfter("goals.move", input, at),
      async would(input, at) { const port = kit.port(at), goal = await goalIn(port, input.goal, at); await could(port, "goals.move", input, at); return will(`Puts goal ${called(goal)}, at place ${input.position} among the goals that are not over. Its tasks get their turn in that order.`) },
    },
    "goals.pause": {
      run: (input, at) => goalAfter("goals.pause", input, at),
      async would(input, at) { const port = kit.port(at), goal = await goalIn(port, input.goal, at); await could(port, "goals.pause", input, at); return will(`Holds goal ${called(goal)}. A step that runs goes on to its end, and nothing new begins. The rest of the project goes on.${noteOf(input)}`) },
    },
    "goals.resume": {
      run: (input, at) => goalAfter("goals.resume", input, at),
      async would(input, at) {
        const port = kit.port(at), goal = await goalIn(port, input.goal, at)
        await could(port, "goals.resume", input, at)
        return will(`Goal ${called(goal)}, goes on.${goal.held ? ` ${line(kit.known(goal.held.by).name)} held it${goal.held.why ? `, and said why: ${whole(goal.held.why)}` : ""}.` : " Nobody holds it now."}`)
      },
      decides: byEngine(kit, "goals.resume"),
      spends: PAID,
    },
    "goals.finish": {
      async run(input, at) { sameAs(at, await goalIn(kit.port(at), input.goal, at)); return goalAfter("goals.finish", input, at) },
      async would(input, at) {
        const port = kit.port(at), { goal, tasks, contract, validation } = await goalOf(port, input.goal, at.signal), open = tasks.filter(task => !["done", "canceled"].includes(task.status))
        sameAs(at, goal)
        await could(port, "goals.finish", input, at)
        const unproven = (contract?.assertions ?? []).filter(({ id }) => validation?.verdicts.find(verdict => verdict.assertion === id)?.result !== "pass")
        return will([`Ends goal ${called(goal)}, with what is there. ${goal.tasks.done ? `${upper(count(goal.tasks.done, "task"))} of ${goal.tasks.all} ${goal.tasks.done === 1 ? "is" : "are"} merged.` : "Nothing of it is merged."}`, ...(open.length ? [`Nobody works on ${open.map(task => `${task.id}, ${quote(task.title)}`).join("; ")}. ${STOPS}`] : []),
          ...(unproven.length ? [`This was agreed and is not proven: ${unproven.map(({ id, title }) => `${id}, ${whole(title)}`).join("; ")}.`] : []), ...(input.note ? [noteOf(input).trim()] : [])])
      },
      found: again(kit),
    },

    "contracts.get": read(kit, "contracts.get"), "contracts.list": read(kit, "contracts.list"),
    "contracts.propose": {
      async run(input, at) { const port = kit.port(at); await act(port, "contracts.propose", input, at); return (await lists(port, input.goal, at))[0] ?? refuse("broken", "The engine took the list and does not show it.") },
      async would(input, at) {
        const port = kit.port(at), goal = await goalIn(port, input.goal, at), now = (await lists(port, input.goal, at)).find(({ frozen }) => frozen !== null)
        await could(port, "contracts.propose", input, at)
        return { ...will([`Proposes another list of what will be true after goal ${called(goal)}. It counts when a person agrees to it, and until then the work goes on by the old one.${noteOf(input)}`, ...inLines(input.assertions, now?.assertions ?? [])]), stands: ["assertions"] }
      },
      found: again(kit),
    },
    "contracts.agree": {
      async run(input, at) { const port = kit.port(at); await shown(port, input, at); await act(port, "contracts.agree", input, at); return port.read("contracts.get", { project: port.id, goal: input.goal }, at.signal) },
      async would(input, at) {
        const port = kit.port(at), goal = await goalIn(port, input.goal, at), { list, before } = await shown(port, input, at)
        await could(port, "contracts.agree", input, at)
        return will([`Agrees to version ${list.version} of what will be true after goal ${called(goal)}. From then on the work is measured by it.${before ? ` Work on what changed is made again, and work on what is left out stops. What is merged stays.` : ""}`, ...inLines(list.assertions, before?.assertions ?? [])], goal.budget === null ? null : `It is paid from the budget of goal ${goal.id}, which is ${usd(goal.budget)} in all.`)
      },
      found: again(kit),
    },

    "tasks.change": {
      async run(input, at) { sameAs(at, await taskIn(kit.port(at), input.task, at), { byHand: true }); return taskAfter("tasks.change", input, at) },
      async would(input, at) {
        const port = kit.port(at), { task, spec } = await taskOf(port, input.task, at.signal), was = spec as Record<string, unknown>
        sameAs(at, task, { byHand: true })
        await could(port, "tasks.change", input, at)
        const other = Object.entries(input.spec).filter(([field, value]) => JSON.stringify(value) !== JSON.stringify(was[field]))
        return { ...will([`Changes what task ${called(task)}, asks for. It is made again from its tests on. ${STOPS}`, ...other.map(([field, value]) => `${FIELD[field as keyof typeof FIELD] ?? upper(field)}: ${Array.isArray(value) ? value.map(one => whole(String(one))).join(" and ") || "none" : whole(String(value))}`)]), stands: ["spec"] }
      },
      spends: PAID,
    },
    "tasks.split": {
      async run(input, at) {
        const port = kit.port(at), { ids = [] } = await act(port, "tasks.split", input, at)
        return { items: await Promise.all(ids.map(id => taskIn(port, id, at))), next: null, mark: null }
      },
      async would(input, at) {
        const port = kit.port(at), task = await taskIn(port, input.task, at)
        await could(port, "tasks.split", input, at)
        const why = at.caller.kind === "person" ? null : await personFor(port, "tasks.split", input, at)
        return will([`Puts ${count(input.into.length, "task")} in the place of ${called(task)}: ${input.into.map(({ title }) => whole(title)).join(", ")}. Its work so far is not used. ${STOPS}`, "What waited for it waits for all of them.", ...(why === null ? [] : [why])])
      },
      decides: byEngine(kit, "tasks.split"),
      spends: PAID,
      found: again(kit),
    },
    "tasks.depend": {
      run: (input, at) => taskAfter("tasks.depend", input, at),
      async would(input, at) { const port = kit.port(at), task = await taskIn(port, input.task, at); await could(port, "tasks.depend", input, at); return will(input.on.length ? `Task ${called(task)}, begins its next step only when ${input.on.map(id => quote(id, 60)).join(", ")} ${input.on.length === 1 ? "is" : "are"} done.` : `Task ${called(task)}, waits for no other task.`) },
    },
    "tasks.assign": {
      run: (input, at) => taskAfter("tasks.assign", input, at),
      async would(input, at) {
        const port = kit.port(at), task = await taskIn(port, input.task, at), { pick } = input
        await could(port, "tasks.assign", input, at)
        return will(pick ? `The code of task ${called(task)}, is written by ${whole([pick.program, pick.model].filter(Boolean).join(", "))}, from its next step on. Somebody else still judges it.` : `The factory chooses again who writes the code of task ${called(task)}.`)
      },
    },
  }
}
const SURFACE = { web: "a page in a browser", http: "a call over the network", cli: "a command", desktop: "an app with windows" } as const
/** What a person reads in place of the name of the field. */
const FIELD = { title: "Its title", goal: "What has to be reached", accept: "It is right when", paths: "Files its maker may change", testPaths: "Files its tester may change", read: "Worth reading first", check: "The check that has to pass", fulfils: "What it makes true of what was agreed", depends: "What has to be done before", kind: "What it is", difficulty: "How hard it is, from 1 to 3", repairs: "The task it repairs" } as const satisfies Record<keyof Input<"tasks.change">["spec"], string>
