// What a person made of the app, as one file: how it looks, the keys, the layouts, what is hidden. To have the same on another
// computer, or to give a layout to somebody else. Nothing of a factory is in it, and no sign-in.

import { keptLayouts, readKept, setKept, type Kept } from "./bench/layouts"
import { hidden, hideableOf, setAllHidden, type Hideable } from "./hidden"
import { bringKeys, keyStore, readOwn, type KeySet } from "./keys"
import { LOOK, lookStore, setLook, type Look } from "./look"

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value)

export function writeOwn(): string {
  const { own, set } = keyStore.get()
  return `${JSON.stringify({ daychain: "settings", version: 1, look: lookStore.get(), keyset: set, keys: own, layouts: keptLayouts.get(), hidden: [...hidden.get()] }, null, 2)}\n`
}

/**
 * Takes such a file over. What it does not name stays as it is, and what cannot be read in it is left out. Layouts are added
 * to those that are there; one with the same name is replaced. Returns a sentence about what was done, or why nothing was.
 */
export function bringOwn(text: string): { ok: boolean; says: string } {
  let file: unknown
  try {
    file = JSON.parse(text)
  } catch {
    file = null
  }
  if (!isObject(file) || file.daychain !== "settings") return { ok: false, says: "This is not a file with settings of Daychain. Nothing was changed." }
  if (typeof file.version !== "number" || file.version > 1) return { ok: false, says: "This file is of a newer version of Daychain. Nothing was changed." }
  const done: string[] = []
  if (isObject(file.look)) {
    for (const { part, choices } of LOOK) {
      const value = file.look[part]
      if (choices.some((choice) => choice.id === value)) setLook(part, value as Look[typeof part])
    }
    done.push("the look")
  }
  if (isObject(file.keys)) {
    const set = file.keyset
    bringKeys(readOwn(file.keys), set === "mac" || set === "other" || set === "auto" ? (set as KeySet) : keyStore.get().set)
    done.push("the keys")
  }
  const layouts: Kept[] = readKept(file.layouts)
  if (layouts.length) {
    const names = new Set(layouts.map((each) => each.name))
    setKept([...keptLayouts.get().filter((each) => !names.has(each.name)), ...layouts])
    done.push(layouts.length === 1 ? "one layout" : `${layouts.length} layouts`)
  }
  if (Array.isArray(file.hidden)) {
    setAllHidden(file.hidden.map(hideableOf).filter((id): id is Hideable => id !== null))
    done.push("what is hidden")
  }
  return done.length ? { ok: true, says: `Taken over: ${done.join(", ")}.` } : { ok: false, says: "There was nothing in the file that could be read." }
}
