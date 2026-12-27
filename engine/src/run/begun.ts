// Work that somebody began outside: what the planner is told of it, and what whoever makes a task goes on from.

import type { Id, Patch, TaskSpec } from "../contract"
import type { Begun, Part, Store } from "../core"
import { matches, overlaps } from "../core/globs"
import { pickFiles } from "../git/patch"
import type { PlanTask } from "../plan/tasks"

/** The planner reads the goal and the product. Of long work it gets the names of the files and the beginning. */
const SHOWN = 12_000, NAMED = 200

type Text = { id: Id; title: string; body: string }

/** The goal as the planner reads it, with what is there already. */
export function withBegun(store: Pick<Store, "begun">, { id, title, body }: Text): Text {
  const begun = store.begun(id)
  if (!begun?.patch.files.length) return { id, title, body }
  const { files, text } = begun.patch, more = files.length > NAMED ? `\nand ${files.length - NAMED} more` : ""
  return { id, title, body: `${body}\n\nSomebody began with this already. It is not in the product yet. Whoever does a task goes on from what was changed in its files, so give each of these files to the task that it belongs to:\n${files.slice(0, NAMED).map(file => `- ${file.path}: ${file.added} lines more, ${file.removed} fewer`).join("\n")}${more}\n\n${text.length > SHOWN ? `The beginning of it:\n\n${text.slice(0, SHOWN)}` : text}` }
}

/** What lies in the files of one part of a task, of the work that was brought back for it or that its goal began with. Null when there is none. */
export function begunFor(begun: Begun | null, { paths, testPaths }: Pick<TaskSpec, "paths" | "testPaths">, part: Part): { patch: Patch; base: string } | null {
  const mine = (path: string): boolean => { const inTests = matches(path, testPaths); return part === "tests" ? inTests : !inTests && matches(path, paths) }, patch = begun && pickFiles(begun.patch, mine)
  return patch?.files.length ? { patch, base: begun!.base } : null
}

/** The goal for a planner who only plans what was agreed later, with the tasks that are there. */
export const withTasks = (goal: Text, tasks: { id: Id; status: string; spec: TaskSpec }[], failed = false): Text => ({
  ...goal, body: !tasks.length ? goal.body : `${goal.body}\n\nWork on this goal has begun${failed ? "" : ", and more was agreed since"}. Only the assertions below still need tasks. These tasks are there already and stay as they are:\n${tasks.map(({ id, status, spec }) => `- ${id}, ${status === "done" ? "merged" : "not merged yet"}: ${spec.title}. Its files: ${[...spec.paths, ...spec.testPaths].join(", ")}`).join("\n")}`,
})

/** The goal for a planner whose colleague did not get there. */
export const withFailed = (goal: Text, failed: string): Text => ({
  ...goal, body: `${goal.body}\n\nThis was planned before, and nobody could finish these tasks. They are gone, and nothing of them is in the product. Find out what stood in the way and plan another way round it: other files, smaller steps, another order. The same tasks once more would end the same way.\n${failed}`,
})

/** New tasks wait for the older ones that write in the same files, so that nobody undoes the work of somebody else. */
export const behind = (plan: PlanTask[], open: { id: Id; spec: TaskSpec }[]): PlanTask[] => plan.map(task => {
  const mine = [...task.spec.paths, ...task.spec.testPaths], before = open.filter(({ spec }) => [...spec.paths, ...spec.testPaths].some(path => mine.some(other => overlaps(path, other)))).map(({ id }) => id)
  return before.length ? { ...task, spec: { ...task.spec, depends: [...new Set([...task.spec.depends, ...before])] } } : task
})
