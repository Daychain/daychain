// What is open on this page. The menu, the box and other pages open it as well.

import type { Factory } from "../factory"
import { createStore } from "../store"

export const PARTS = ["steps", "team", "skills", "made", "rules"] as const
export type Part = (typeof PARTS)[number]
export const isPart = (value: unknown): value is Part => PARTS.includes(value as Part)
export const PART = "how/part"
/** Which part of the page shows. It is kept, so whoever comes back is where they were. */
export const showPart = (factory: Factory, part: Part): void => factory.memory.setPick(PART, part)

/** One thing of the factory, in the sheet at the right. `key` is its name in the files, `id` its id in the memory. */
export type Sheet =
  | { is: "colleague"; key: string }
  | { is: "skill"; key: string }
  | { is: "rule"; id: string }
  | { is: "made"; id: string }
  /** The earlier versions of all of it. `at`: the one that is open. `about`: only those that say something about this. */
  | { is: "versions"; at?: string; about?: string }
export const sheet = createStore<Sheet | null>(null)
export const openSheet = (to: Sheet): void => sheet.set(to)
export const closeSheet = (): void => sheet.set(null)

/** What somebody writes in a window of its own. */
export type Form =
  /** `key`: a skill that is there already. */
  | { is: "skill"; key?: string; title: string; when: string; says: string; roles: string[] }
  | { is: "request"; id?: string; title: string; text: string }
  /** Words that are kept, about to be used. */
  | { is: "use"; id: string }
  | { is: "hire" }
export const form = createStore<Form | null>(null)
export const NEW_SKILL: Form = { is: "skill", title: "", when: "", says: "", roles: [] }
export const NEW_REQUEST: Form = { is: "request", title: "", text: "" }
