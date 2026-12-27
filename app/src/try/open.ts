// Going to the product of a goal. Whoever presses "Try it" wants it to run. A tab that comes back with the window does not:
// a copy takes memory of the computer, so there it waits for a press.

import type { Id } from "@protocol"
import type { Factory } from "../factory"
import { createStore } from "../store"
import { tabId } from "../tabs"

export type View = "use" | "pictures" | "beside" | "film"
export const isView = (value: unknown): value is View => ["use", "pictures", "beside", "film"].includes(value as string)
/** Where the chosen view of a goal is kept. */
export const viewOf = (project: Id, goal: Id): string => `try-view/${project}/${goal}`

/** The goals whose copy is to open as soon as their tab is there. */
export const wanted = createStore<readonly string[]>([])
export const wantedKey = (factory: Factory, project: Id, goal: Id): string => `${factory.id}/${project}/${goal}`

/** `view`: what to show first. `picture`: the proof to begin with, for who wants to point at a picture. */
export function toTry(factory: Factory, project: Id, goal: Id, view: View = "use", picture?: Id): void {
  factory.memory.setPick(viewOf(project, goal), view)
  if (picture) factory.memory.setPick(`try-picture/${project}/${goal}`, picture)
  if (view === "use") wanted.set((all) => [...new Set([...all, wantedKey(factory, project, goal)])])
  factory.bench.open(tabId("goal-try", goal), { ws: project })
}
