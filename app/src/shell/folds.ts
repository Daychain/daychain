// Which groups of the column are folded, on this device.

import { onElsewhere, readJson, writePref } from "../prefs"
import { createStore, useStore } from "../store"

type Fold = "goals" | "messages"
const isList = (value: unknown): value is string[] => Array.isArray(value)
const read = () => readJson("column-folded", [], isList).join()
const folded = createStore(read())
onElsewhere((name) => (name === null || name === "column-folded") && folded.set(read()))

export const useFolded = (fold: Fold): boolean => useStore(folded, (all) => all.split(",").includes(fold))
export function turnFold(fold: Fold): void {
  const all = folded.get().split(",").filter(Boolean)
  const next = all.includes(fold) ? all.filter((each) => each !== fold) : [...all, fold]
  writePref("column-folded", next.length ? JSON.stringify(next) : null)
  folded.set(next.join())
}
