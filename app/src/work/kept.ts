// Lists that somebody keeps on this device: a filter with an order, under a name.

import { onElsewhere, readJson, writePref } from "../prefs"
import { createStore, useStore } from "../store"
import { isShown, type Shown } from "./entries"

export type Kept = { name: string; of: "goals" | "tasks"; shown: Shown }

const NAME = "work-lists"
const MOST = 20
const isKept = (value: unknown): value is Kept[] => Array.isArray(value) && value.every((each) => typeof each?.name === "string" && ["goals", "tasks"].includes(each.of) && isShown(each.shown))
const read = (): Kept[] => readJson(NAME, [], isKept)
const lists = createStore<readonly Kept[]>(read())
onElsewhere((name) => {
  if (name === null || name === NAME) lists.set((now) => (JSON.stringify(now) === JSON.stringify(read()) ? now : read()))
})

const save = (next: Kept[]): void => {
  writePref(NAME, next.length ? JSON.stringify(next) : null)
  lists.set(next)
}

export const useKept = (): readonly Kept[] => useStore(lists, (all) => all)
/** Under a name that is there already it takes the place of that one. */
export const keepList = (list: Kept): void => save([...read().filter((each) => each.name !== list.name || each.of !== list.of), list].slice(-MOST))
export const forgetList = (list: Kept): void => save(read().filter((each) => each.name !== list.name || each.of !== list.of))
