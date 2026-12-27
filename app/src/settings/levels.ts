// "Show what does not work yet": kept on this device, like the look. The map has settings that nothing follows yet. They are
// folded away until somebody wants to see them, and never look like one that works.

import { onElsewhere, readPref, writePref } from "../prefs"
import { createStore, useStore } from "../store"

const kept = (): boolean => readPref("levels") === "on"
const store = createStore(kept())
onElsewhere((name) => {
  if (name === null || name === "levels") store.set(kept())
})
export const useLevels = (): boolean => useStore(store, (on) => on)
export function setLevels(on: boolean): void {
  writePref("levels", on ? "on" : null)
  store.set(on)
}
