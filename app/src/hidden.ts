// What a person does not use can be hidden: a page that every workbench begins with, or a button. Nothing is lost by it:
// the box for everything still finds the page and does what the button did.

import { onElsewhere, readJson, writePref } from "./prefs"
import { createStore, useStore } from "./store"
import { nowCalled } from "./tabs"

export const HIDEABLE = [
  { id: "page.everyone", name: "Everyone", does: "The tab with what colleagues say to each other." },
  { id: "page.goal-plan", name: "Tasks", does: "The tab with every task of a project." },
  { id: "page.goal-changes", name: "Changes", does: "The tab with what was made in a project." },
  { id: "new-tab", name: "Open something here", does: "The plus beside the tabs." },
  { id: "panes", name: "This pane", does: "The button at the right of the tabs." },
  { id: "signs", name: "Signs of the search box", does: "The kinds under the field, once you typed a sign for one of them." },
] as const
export type Hideable = (typeof HIDEABLE)[number]["id"]
/** What was kept as hidden, under the name it has now. Null for what this version does not know. */
export function hideableOf(kept: unknown): Hideable | null {
  if (typeof kept !== "string") return null
  const id = kept.startsWith("page.") ? `page.${nowCalled(kept.slice(5))}` : kept
  return isHideable(id) ? id : null
}

const isList = (value: unknown): value is unknown[] => Array.isArray(value)
const kept = (): ReadonlySet<Hideable> => {
  const list = readJson("hidden", [], isList)
  return new Set(list.map(hideableOf).filter((id) => id !== null))
}
export const hidden = createStore<ReadonlySet<Hideable>>(kept())
onElsewhere((name) => {
  if (name !== null && name !== "hidden") return
  const next = kept()
  if ([...next].join() !== [...hidden.get()].join()) hidden.set(next)
})

const keep = (next: ReadonlySet<Hideable>) => {
  writePref("hidden", next.size ? JSON.stringify([...next]) : null)
  hidden.set(next)
}
export function setHidden(id: Hideable, on: boolean): void {
  const next = new Set(hidden.get())
  if (on) next.add(id)
  else next.delete(id)
  keep(next)
}
export const setAllHidden = (ids: Hideable[]) => keep(new Set(ids))
export const showAll = () => setAllHidden([])
export const useHidden = (id: Hideable): boolean => useStore(hidden, (all) => all.has(id))
export function isHideable(id: string): id is Hideable {
  return HIDEABLE.some((each) => each.id === id)
}
