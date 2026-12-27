// The colour that a person gives a factory, so that they know at a glance whose work they see. It is kept on this device.
// Until they choose one it comes from the name, as everywhere else.

import { HUES, hueOf } from "../identity"
import { readPref, writePref } from "../prefs"
import { createStore, useStore } from "../store"

const NAMES = ["Red", "Orange", "Yellow", "Green", "Teal", "Blue", "Purple", "Pink"] as const
export const COLOURS = HUES.map((hue, i) => ({ hue: hue as number, name: NAMES[i]! }))

const key = (id: string): string => `colour/${encodeURIComponent(id)}`
/** Counts up with each change, so that every tile hears of it. */
const changes = createStore(0)

const kept = (id: string): number | null => {
  const hue = Number(readPref(key(id)) ?? NaN)
  return COLOURS.some((each) => each.hue === hue) ? hue : null
}

/** `own` is what the desktop app chose, which takes care that no two look the same. */
export const useHue = (id: string, name: string, own?: number): number => useStore(changes, () => kept(id)) ?? COLOURS[own ?? -1]?.hue ?? hueOf(name)

export function setHue(id: string, hue: number | null): void {
  writePref(key(id), hue === null ? null : String(hue))
  changes.set((n) => n + 1)
}
