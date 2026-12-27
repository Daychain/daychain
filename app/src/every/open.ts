// Opening the box of every operation, from wherever: the box itself, a menu, a button of a screen that has no form of its own
// for something. It knows no operation, so it is light enough for the first page.

import { createStore } from "../store"
import { current } from "../ui"

export type Asked = {
  /** The words to begin with. */
  words: string
  /** The form of this one, instead of the list. */
  name: string | null
  /** What is filled in already, by the names of its fields. */
  filled?: Record<string, unknown>
  /** Over the app, or in the page. */
  over: boolean
  /** A new number each time, so that the same thing asked for twice opens twice. */
  time: number
}
export const box = createStore<Asked | null>(null)

/** The window over the app, once the frame draws it. Without it everything opens as a page. */
let windows = 0
export const hereIsTheWindow = (): (() => void) => {
  windows += 1
  return () => void (windows -= 1)
}

let time = 0
function open(asked: Omit<Asked, "over" | "time">): void {
  box.set({ ...asked, over: windows > 0, time: (time += 1) })
  if (!windows) current().bench.open(asked.name ? `every:${asked.name}` : "every")
}
/** Everything that this factory can do, as a list. `words`: what to look for in it. */
export const openEvery = (words = ""): void => open({ words, name: null })
/** The form of one operation. */
export const openOperation = (name: string, filled?: Record<string, unknown>): void => open({ words: "", name, filled })
export const closeEvery = (): void => box.set(null)
